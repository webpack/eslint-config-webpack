import path from "node:path";
import {
	classMembers,
	constructorEvents,
	expandEvents,
	functionEvents,
	methodsCalledByConstructor,
} from "../utils/class-shape.js";
import {
	CACHE_DIRECTORY_SETTING,
	writeRecord,
} from "../utils/dependency-cache.js";
import {
	helperResolver,
	inheritedShape,
	moduleOf,
	startFile,
} from "../utils/module-graph.js";

/** @import { Rule } from "eslint" */
/** @import { Node, ClassDeclaration, ClassExpression, MethodDefinition } from "estree" */
/** @import { BranchStep, ShapeEvent } from "../utils/class-shape.js" */

/**
 * @typedef {object} Options
 * @property {string[]=} ignoreProperties regular expressions of property names to ignore
 * @property {string[]=} ignoreMethods regular expressions of method names whose assignments are not checked
 * @property {boolean=} checkConditional report properties the constructor creates on some paths only
 * @property {boolean=} checkDelete report `delete this.name`
 * @property {boolean=} checkDefineProperty report `Object.defineProperty(this, …)` calls that switch instances to dictionary mode
 * @property {boolean=} followNodeModules read parent classes from `node_modules`
 * @property {number=} maxDepth how many parent classes to follow
 */

/**
 * @param {string[]} patterns regular expressions
 * @returns {(name: string) => boolean} whether a name matches one of them
 */
const matcher = (patterns) => {
	const regexps = patterns.map((pattern) => new RegExp(pattern, "u"));

	return (name) => regexps.some((regexp) => regexp.test(name));
};

/**
 * What to put between an inserted statement and `node`: a line break with the
 * indentation of `node` when it starts its line, else a space.
 * @param {import("eslint").SourceCode} sourceCode source code
 * @param {Node} node node
 * @returns {string} the separator
 */
const separatorBefore = (sourceCode, node) => {
	const { loc } = /** @type {{ loc: import("estree").SourceLocation }} */ (
		node
	);
	const before = sourceCode.lines[loc.start.line - 1].slice(
		0,
		loc.start.column,
	);

	return /^\s*$/.test(before) ? `\n${before}` : " ";
};

/** @type {Rule.RuleModule} */
export const rule = {
	meta: {
		type: "suggestion",
		docs: {
			description:
				"Create every property of `this` in the constructor (or as a class field), unconditionally, and never delete it, so all instances of a class share one hidden class",
			recommended: false,
		},
		hasSuggestions: true,
		schema: [
			{
				type: "object",
				properties: {
					ignoreProperties: { type: "array", items: { type: "string" } },
					ignoreMethods: { type: "array", items: { type: "string" } },
					checkConditional: { type: "boolean" },
					checkDelete: { type: "boolean" },
					checkDefineProperty: { type: "boolean" },
					followNodeModules: { type: "boolean" },
					maxDepth: { type: "integer", minimum: 1 },
				},
				additionalProperties: false,
			},
		],
		messages: {
			late: "`this.{{name}}` is created outside the constructor, so instances change shape after they are created. Initialize it in the constructor (or as a class field), e.g. to `undefined`.",
			conditional:
				"`this.{{name}}` is created on some paths of the constructor only, so instances get different shapes. Initialize it on every path, e.g. to `undefined` first.",
			delete:
				"`delete this.{{name}}` changes the shape of the instance and can switch it to slow dictionary mode. Assign `undefined` instead.",
			redefine:
				"`this.{{name}}` already exists: turning it into a getter or setter switches the instance to slow dictionary mode. Define the accessor in place of creating the property, or on the prototype.",
			accessorClosure:
				"The getter or setter of `this.{{name}}` is a new function for every instance, so instances get different hidden classes and end up in slow dictionary mode. Use functions shared by all instances: a class getter or setter, or a descriptor created once (keep the state in a `WeakMap`).",
			initialize:
				"Initialize `this.{{name}}` to `undefined` in the constructor.",
			assignUndefined: "Assign `undefined` instead.",
		},
	},

	create(context) {
		/** @type {Options} */
		const options = context.options[0] ?? {};
		const isIgnoredProperty = matcher(options.ignoreProperties ?? []);
		const isIgnoredMethod = matcher(options.ignoreMethods ?? []);
		const checkConditional = options.checkConditional ?? true;
		const checkDelete = options.checkDelete ?? true;
		const checkDefineProperty = options.checkDefineProperty ?? true;

		const { sourceCode } = context;
		const filename = path.isAbsolute(context.filename)
			? context.filename
			: undefined;

		/**
		 * @param {Node} node node
		 * @returns {string} separator between `node` and a statement inserted next to it
		 */
		const separator = (node) => separatorBefore(sourceCode, node);

		startFile();

		/** @type {{ files: Set<string>, missing: Set<string> }} */
		const dependencies = { files: new Set(), missing: new Set() };

		const resolveOptions = {
			parser: context.languageOptions.parser,
			languageOptions: context.languageOptions,
			followNodeModules: options.followNodeModules ?? false,
			maxDepth: options.maxDepth ?? 10,
			dependencies,
		};

		/**
		 * @param {ClassDeclaration | ClassExpression} node class
		 */
		const checkClass = (node) => {
			const members = classMembers(node.body);
			const module = moduleOf(sourceCode.ast, filename ?? "");
			const resolveHelper = helperResolver(resolveOptions);
			const parent = inheritedShape(
				node,
				module,
				resolveOptions,
				sourceCode.getScope(node),
			);

			// Any property may come from a parent that cannot be read: only
			// `delete` can be checked then
			const { known } = parent;

			/** @type {Set<string>} */
			const initialized = new Set(parent.known ? parent.properties : []);

			for (const field of members.fields) initialized.add(field.name);
			for (const name of members.accessors) initialized.add(name);

			/**
			 * Properties the instance itself holds: an accessor defined over one
			 * of them switches the instance to dictionary mode.
			 * @type {Set<string>}
			 */
			const existing = new Set(parent.known ? parent.own : []);

			for (const field of members.fields) {
				if (field.node.type === "PropertyDefinition") existing.add(field.name);
			}

			/** @type {Set<string>} names already reported in this class */
			const reported = new Set();
			/** @type {Set<Node>} */
			const reportedNodes = new Set();

			/**
			 * @param {ShapeEvent} event delete event
			 */
			const reportDelete = (event) => {
				if (!checkDelete || reportedNodes.has(event.node)) return;
				reportedNodes.add(event.node);

				const parentNode = /** @type {Rule.Node} */ (event.node).parent;

				context.report({
					node: event.at ?? event.node,
					messageId: "delete",
					data: { name: event.name },
					suggest:
						!event.at && parentNode?.type === "ExpressionStatement"
							? [
									{
										messageId: "assignUndefined",
										fix: (fixer) =>
											fixer.replaceText(
												event.node,
												`${sourceCode.getText(
													/** @type {Node & { argument: Node }} */ (event.node)
														.argument,
												)} = undefined`,
											),
									},
								]
							: [],
				});
			};

			/**
			 * @param {ShapeEvent} event assignment
			 */
			const checkDefine = (event) => {
				const { define } = event;

				if (!checkDefineProperty || !define || isIgnoredProperty(event.name)) {
					return;
				}

				if (define.closure && !reportedNodes.has(define.closure)) {
					reportedNodes.add(define.closure);
					context.report({
						node: event.at ?? define.closure,
						messageId: "accessorClosure",
						data: { name: event.name },
					});
				}

				if (
					define.accessor &&
					existing.has(event.name) &&
					!reportedNodes.has(event.node)
				) {
					// Not reported again as a late or conditional property
					reportedNodes.add(event.node);
					context.report({
						node: event.at ?? event.node,
						messageId: "redefine",
						data: { name: event.name },
					});
				}
			};

			/**
			 * Inserts `this.name = undefined;` where it runs on every path: first
			 * in the constructor, after `super()`. Adds a constructor when the
			 * class has none.
			 * @param {Rule.RuleFixer} fixer fixer
			 * @param {string} name property name
			 * @returns {Rule.Fix} the fix
			 */
			const insertInitialization = (fixer, name) => {
				const line = `this.${name} = undefined;`;
				const ctor = /** @type {MethodDefinition | undefined} */ (
					members.constructor
				);

				if (!ctor) {
					const code = node.superClass
						? `constructor(...args) { super(...args); ${line} }`
						: `constructor() { ${line} }`;
					const [first] = node.body.body;

					if (first) {
						return fixer.insertTextBefore(first, `${code}${separator(first)}`);
					}

					return fixer.insertTextAfter(
						/** @type {import("eslint").AST.Token} */ (
							sourceCode.getFirstToken(/** @type {Node} */ (node.body))
						),
						` ${code} `,
					);
				}

				const statements = ctor.value.body.body;
				const superIndex = statements.findIndex(
					(statement) =>
						statement.type === "ExpressionStatement" &&
						statement.expression.type === "CallExpression" &&
						statement.expression.callee.type === "Super",
				);
				const target = statements[superIndex + 1];

				if (target) {
					return fixer.insertTextBefore(target, `${line}${separator(target)}`);
				}

				if (superIndex !== -1) {
					const superStatement = statements[superIndex];

					return fixer.insertTextAfter(
						superStatement,
						`${separator(superStatement)}${line}`,
					);
				}

				return fixer.insertTextAfter(
					/** @type {import("eslint").AST.Token} */ (
						sourceCode.getFirstToken(/** @type {Node} */ (ctor.value.body))
					),
					` ${line} `,
				);
			};

			/**
			 * @param {string} name property name
			 * @returns {Rule.SuggestionReportDescriptor} suggestion
			 */
			const initializeSuggestion = (name) => ({
				messageId: "initialize",
				data: { name },
				fix: (fixer) => insertInitialization(fixer, name),
			});

			/**
			 * @param {ShapeEvent} event assignment created after the constructor
			 */
			const reportLate = (event) => {
				if (
					!known ||
					initialized.has(event.name) ||
					reported.has(event.name) ||
					isIgnoredProperty(event.name) ||
					reportedNodes.has(event.node)
				) {
					return;
				}

				reported.add(event.name);
				reportedNodes.add(event.node);
				context.report({
					node: event.at ?? event.node,
					messageId: "late",
					data: { name: event.name },
					suggest: [initializeSuggestion(event.name)],
				});
			};

			// The constructor, with the methods it calls as `this.init()` and the
			// functions it passes the instance to as `helper(this)`
			const ctorEvents = constructorEvents(members, resolveHelper, module);

			/** @type {Set<Node>} `if`/`else` statements already compared */
			const settled = new Set();

			/**
			 * The new properties all paths of an `if`/`else` create first, in the
			 * same order: paths that agree that far share those hidden class
			 * transitions.
			 * @param {Node} id the `if` statement
			 * @param {number} depth how many `if`/`else` statements are around it
			 * @returns {{ names: string[], complete: boolean }} the common properties, and whether the paths create nothing else
			 */
			const commonProperties = (id, depth) => {
				/** @type {[string[], string[]]} */
				const sides = [[], []];
				let complete = true;

				for (const side of /** @type {const} */ ([0, 1])) {
					const names = sides[side];
					/** @type {Set<Node>} */
					const nested = new Set();
					// After paths of a nested `if`/`else` part, the order is unknown
					let diverged = false;

					for (const event of ctorEvents) {
						const step = event.branches?.[depth];

						if (
							diverged ||
							event.kind !== "assign" ||
							!step ||
							step.id !== id ||
							step.side !== side
						) {
							continue;
						}

						const inner = /** @type {BranchStep[]} */ (event.branches)[
							depth + 1
						];
						/** @type {string[]} */
						let found = [event.name];

						if (inner) {
							if (nested.has(inner.id)) continue;
							nested.add(inner.id);

							const result = commonProperties(inner.id, depth + 1);

							found = result.names;
							if (!result.complete) diverged = true;
						}

						for (const name of found) {
							if (!initialized.has(name) && !names.includes(name)) {
								names.push(name);
							}
						}
					}

					if (diverged) complete = false;
				}

				let length = 0;

				while (
					length < sides[0].length &&
					sides[0][length] === sides[1][length]
				) {
					length++;
				}

				return {
					names: sides[0].slice(0, length),
					complete:
						complete &&
						length === sides[0].length &&
						length === sides[1].length,
				};
			};

			/**
			 * The properties all paths of an `if`/`else` create first, in the same
			 * order, count as created on every path.
			 * @param {Node} id the outermost `if` statement
			 */
			const settleBranches = (id) => {
				if (settled.has(id)) return;
				settled.add(id);

				for (const name of commonProperties(id, 0).names) {
					initialized.add(name);
				}
			};

			/** @type {ShapeEvent[]} */
			const deferred = [];

			for (const event of ctorEvents) {
				if (event.kind === "delete") {
					reportDelete(event);
					continue;
				}

				if (event.kind !== "assign") continue;

				if (event.branches) settleBranches(event.branches[0].id);

				if (event.deferred) {
					deferred.push(event);
					continue;
				}

				checkDefine(event);
				existing.add(event.name);

				if (!event.conditional) {
					initialized.add(event.name);
					continue;
				}

				if (initialized.has(event.name)) continue;

				// Later assignments of the property are part of this problem
				const firstTime = !reported.has(event.name);

				reported.add(event.name);

				if (
					!checkConditional ||
					!known ||
					!firstTime ||
					isIgnoredProperty(event.name) ||
					reportedNodes.has(event.node)
				) {
					continue;
				}

				reportedNodes.add(event.node);

				context.report({
					node: event.at ?? event.node,
					messageId: "conditional",
					data: { name: event.name },
					suggest: [initializeSuggestion(event.name)],
				});
			}

			// Callbacks created in the constructor run after it
			for (const event of deferred) {
				checkDefine(event);
				reportLate(event);
			}

			// Methods the constructor calls were checked as part of it
			const calledByConstructor = methodsCalledByConstructor(members);

			for (const { name, fn, deferred: isDeferred } of members.functions) {
				const ignored = isIgnoredMethod(name);

				const events = expandEvents(functionEvents(fn, isDeferred), {
					members,
					followMethods: false,
					resolveHelper,
					context: module,
				});

				for (const event of events) {
					// Methods the constructor calls were checked where it calls them
					if (event.kind === "assign" && !calledByConstructor.has(fn)) {
						checkDefine(event);
					}

					if (event.kind === "delete") {
						reportDelete(event);
					} else if (
						event.kind === "assign" &&
						!ignored &&
						!calledByConstructor.has(fn)
					) {
						reportLate(event);
					}
				}
			}
		};

		return {
			ClassDeclaration: checkClass,
			ClassExpression: checkClass,
			"Program:exit"() {
				const cacheDirectory = context.settings[CACHE_DIRECTORY_SETTING];

				if (typeof cacheDirectory === "string" && filename) {
					writeRecord(cacheDirectory, filename, dependencies);
				}
			},
		};
	},
};

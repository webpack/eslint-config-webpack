/** @import { AST, Rule, Scope } from "eslint" */
/** @import { Comment, Expression, SourceLocation, VariableDeclaration } from "estree" */
import { findMovableCasts } from "../utils/declaration-casts.js";
import { recordProgram } from "../utils/type-cache.js";
import { getTypeServices } from "../utils/type-casts.js";

// The whole comment is one `@type` tag: `/** @type {T} */`
const TYPE_COMMENT = /^\*\s*@type\s*\{([\s\S]*)\}\s*$/;

/**
 * Reads the type of a comment that holds a single `@type` tag.
 * @param {Comment} comment a comment
 * @returns {string | undefined} the type as written, when the comment is one `@type` tag
 */
const getCastType = (comment) => {
	if (comment.type !== "Block") return undefined;

	const match = TYPE_COMMENT.exec(comment.value);

	if (!match) return undefined;

	const type = match[1].trim();
	let depth = 0;

	// `{A} desc {B}` matches the pattern too, but its braces close early
	for (const char of type) {
		if (char === "{") depth++;
		else if (char === "}" && --depth < 0) return undefined;
	}

	return depth === 0 && type !== "const" ? type : undefined;
};

/**
 * Splits a type into the members of its top-level union.
 * @param {string} type the type, as written
 * @returns {string[]} each member, trimmed
 */
const getUnionMembers = (type) => {
	/** @type {string[]} */
	const members = [];
	let depth = 0;
	let start = 0;
	/** @type {string | undefined} */
	let quote;

	for (let i = 0; i < type.length; i++) {
		const char = type[i];

		if (quote) {
			// A `|` inside a string literal type doesn't split the union
			if (char === "\\") i++;
			else if (char === quote) quote = undefined;
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if ("<{([".includes(char)) {
			depth++;
		} else if (">})]".includes(char)) {
			depth--;
		} else if (char === "|" && depth === 0) {
			members.push(type.slice(start, i).trim());
			start = i + 1;
		}
	}

	members.push(type.slice(start).trim());

	return members;
};

/**
 * Whether a member is a string literal type of exactly this value. A member
 * with an escape would need decoding, so it never matches.
 * @param {string} member a union member, as written
 * @param {string} value the string value
 * @returns {boolean} true when the member is the value, quoted
 */
const isStringLiteralOf = (member, value) =>
	member.length >= 2 &&
	(member[0] === '"' || member[0] === "'") &&
	member.endsWith(member[0]) &&
	!member.includes("\\") &&
	member.slice(1, -1) === value;

/**
 * Whether an identifier names a global, such as `undefined` or `Map`, not a
 * local binding.
 * @param {import("eslint").SourceCode} sourceCode the source code
 * @param {Expression} identifier the identifier
 * @returns {boolean} true when nothing in the file declares it
 */
const isGlobal = (sourceCode, identifier) => {
	const reference = sourceCode
		.getScope(identifier)
		.references.find((ref) => ref.identifier === identifier);
	const resolved = reference && reference.resolved;

	return !resolved || resolved.defs.length === 0;
};

/**
 * Whether the initializer is a fresh value the type visibly accepts, so the
 * same type on the declaration still accepts it. A named or branded type
 * can't be checked without type information, so its cast stays.
 * @param {import("eslint").SourceCode} sourceCode the source code
 * @param {Expression} init the initializer
 * @param {string[]} members the cast type's top-level union members
 * @returns {boolean} true when the cast can't be a narrowing assertion
 */
const isWidenedValue = (sourceCode, init, members) => {
	/**
	 * @param {...string} accepted members that accept the value
	 * @returns {boolean} true when a member is `any`, `*` or one of them
	 */
	const accepts = (...accepted) =>
		members.some(
			(member) =>
				member === "any" ||
				member === "*" ||
				member === "unknown" ||
				accepted.includes(member),
		);

	/**
	 * @param {string} value a string value
	 * @returns {boolean} true when a member accepts the string
	 */
	const acceptsString = (value) =>
		accepts("string") ||
		members.some((member) => isStringLiteralOf(member, value));

	switch (init.type) {
		case "Literal":
			if (init.value === null) {
				// `/** @type {Foo} */ (null)` claims a value that isn't there yet
				return members[0].startsWith("?") || accepts("null");
			}

			if (typeof init.value === "string") {
				return acceptsString(init.value);
			}

			if (typeof init.value === "number") {
				return accepts("number", init.raw || "");
			}

			if (typeof init.value === "boolean") {
				return accepts("boolean", String(init.value));
			}

			return false;
		case "Identifier":
			return (
				init.name === "undefined" &&
				isGlobal(sourceCode, init) &&
				(accepts("undefined") || members.some((member) => member.endsWith("=")))
			);
		case "TemplateLiteral": {
			if (init.expressions.length !== 0) return false;

			const { cooked } = init.quasis[0].value;

			return typeof cooked === "string" && acceptsString(cooked);
		}
		case "ArrayExpression":
			return init.elements.length === 0;
		case "NewExpression": {
			// `new Map()` takes its type arguments from the declared `Map<K, V>`
			const { callee } = init;

			return (
				init.arguments.length === 0 &&
				callee.type === "Identifier" &&
				isGlobal(sourceCode, callee) &&
				(accepts(callee.name) ||
					members.some((member) => member.startsWith(`${callee.name}<`)))
			);
		}
		case "CallExpression": {
			// `Object.create(null)` is `any`, which every type accepts
			const { callee } = init;
			const [argument] = init.arguments;

			return (
				callee.type === "MemberExpression" &&
				!callee.computed &&
				callee.object.type === "Identifier" &&
				callee.object.name === "Object" &&
				callee.property.type === "Identifier" &&
				callee.property.name === "create" &&
				isGlobal(sourceCode, callee.object) &&
				init.arguments.length === 1 &&
				argument.type === "Literal" &&
				argument.value === null
			);
		}
		default:
			return false;
	}
};

/**
 * Whether the variable's value leaves its function through a `return`.
 * TypeScript narrows a declared union to its initializer, and an inferred
 * return type would then keep the narrowed type instead of the union.
 * @param {Scope.Variable} variable the declared variable
 * @returns {boolean} true when a read sits inside a returned expression
 */
const isReturned = (variable) =>
	variable.references.some((reference) => {
		if (!reference.isRead()) return false;

		/** @type {Rule.Node} */
		let node = /** @type {Rule.Node} */ (reference.identifier);

		while (node.parent) {
			const { parent } = node;

			if (parent.type === "ReturnStatement") return true;

			if (parent.type === "ArrowFunctionExpression" && parent.body === node) {
				return true;
			}

			if (
				parent.type.endsWith("Statement") ||
				parent.type.endsWith("Declaration") ||
				parent.type.startsWith("Function")
			) {
				return false;
			}

			node = parent;
		}

		return false;
	});

/**
 * Whether the variable is assigned inside a function nested in its own scope.
 * TypeScript narrows a declared type to its initializer and doesn't see such
 * an assignment, so only the cast keeps the variable's wider type.
 * @param {Scope.Variable} variable the declared variable
 * @returns {boolean} true when a nested function writes it
 */
const isWrittenInNestedFunction = (variable) =>
	variable.references.some(
		(reference) =>
			reference.isWrite() &&
			!reference.init &&
			reference.from.variableScope !== variable.scope.variableScope,
	);

/** @type {Rule.RuleModule} */
export const rule = {
	meta: {
		type: "suggestion",
		docs: {
			description:
				"Require a variable's JSDoc type on its declaration, not as a cast of its initializer",
			recommended: true,
		},
		fixable: "code",
		messages: {
			preferDeclarationType:
				"Type the declaration instead of casting its initializer: `/** @type {{{type}}} */` above `{{kind}} {{name}} = …`.",
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const services = getTypeServices(sourceCode);

		recordProgram(context);

		// The type checker re-checks the file with the casts moved: it decides
		// alone, so a cast is reported only when its move keeps every type
		if (services) {
			const { ts, sourceFile } = services;

			return {
				Program() {
					for (const cast of findMovableCasts(
						services,
						sourceCode.parserServices.program,
					)) {
						const { statement, declaration, node, comment, type } = cast;
						const start = statement.getStart(sourceFile);
						const { line, column } = sourceCode.getLocFromIndex(start);
						const indent = sourceCode.lines[line - 1].slice(0, column);
						const { expression } = node;
						const inner = sourceCode.text
							.slice(expression.getStart(sourceFile), node.end - 1)
							.trimEnd();

						context.report({
							loc: {
								start: sourceCode.getLocFromIndex(
									declaration.getStart(sourceFile),
								),
								end: sourceCode.getLocFromIndex(declaration.end),
							},
							messageId: "preferDeclarationType",
							data: {
								type,
								kind:
									statement.declarationList.flags & ts.NodeFlags.Let
										? "let"
										: statement.declarationList.flags & ts.NodeFlags.Const
											? "const"
											: "var",
								name: declaration.name.getText(sourceFile),
							},
							// Only a statement opening its line has a line of its own above it
							fix: /^\s*$/.test(indent)
								? (fixer) => [
										fixer.insertTextBeforeRange(
											[start, start],
											`${comment.getText(sourceFile)}\n${indent}`,
										),
										fixer.replaceTextRange(
											[comment.getStart(sourceFile), node.end],
											// Only a comma expression needs its parens as an initializer
											ts.isBinaryExpression(expression) &&
												expression.operatorToken.kind ===
													ts.SyntaxKind.CommaToken
												? `(${inner})`
												: inner,
										),
									]
								: null,
						});
					}
				},
			};
		}

		return {
			/**
			 * @param {VariableDeclaration & Rule.NodeParentExtension} node a declaration
			 */
			VariableDeclaration(node) {
				const { parent } = node;

				if (
					node.declarations.length !== 1 ||
					(parent.type === "ForStatement" && parent.init === node) ||
					((parent.type === "ForInStatement" ||
						parent.type === "ForOfStatement") &&
						parent.left === node)
				) {
					return;
				}

				const [declarator] = node.declarations;
				const { id, init } = declarator;

				if (id.type !== "Identifier" || !init) return;

				// `= /** @type {T} */ (init)`, with nothing else inside the parens
				const equals = /** @type {AST.Token} */ (sourceCode.getTokenAfter(id));
				const comment = sourceCode.getTokenAfter(equals, {
					includeComments: true,
				});
				const open = comment
					? sourceCode.getTokenAfter(comment, { includeComments: true })
					: null;
				const close = sourceCode.getTokenAfter(init, {
					includeComments: true,
				});

				if (
					!comment ||
					!open ||
					open.value !== "(" ||
					sourceCode.getTokenAfter(open, { includeComments: true }) !==
						sourceCode.getFirstToken(init) ||
					!close ||
					close.type !== "Punctuator" ||
					close.value !== ")" ||
					close.range[1] !==
						/** @type {[number, number]} */ (declarator.range)[1]
				) {
					return;
				}

				const type = getCastType(/** @type {Comment} */ (comment));

				// A template literal type can nest quotes the union split can't follow
				if (type === undefined || type.includes("`")) return;

				const members = getUnionMembers(type);

				if (!isWidenedValue(sourceCode, init, members)) return;

				const statement =
					parent.type === "ExportNamedDeclaration" ? parent : node;

				if (
					sourceCode
						.getCommentsBefore(statement)
						.some((before) => /@type\b/.test(before.value))
				) {
					return;
				}

				const [variable] = sourceCode.getDeclaredVariables(declarator);

				if (
					variable &&
					((node.kind !== "const" && isWrittenInNestedFunction(variable)) ||
						// Only a union narrows to its initializer
						((members.length > 1 ||
							members[0].startsWith("?") ||
							members[0].endsWith("=")) &&
							isReturned(variable)))
				) {
					return;
				}

				const [start] = /** @type {[number, number]} */ (statement.range);
				const { line: lineNumber, column } = /** @type {SourceLocation} */ (
					statement.loc
				).start;
				const indent = sourceCode.lines[lineNumber - 1].slice(0, column);
				const [commentStart, commentEnd] = /** @type {[number, number]} */ (
					comment.range
				);

				context.report({
					node: declarator,
					messageId: "preferDeclarationType",
					data: { type, kind: node.kind, name: id.name },
					// Only a statement opening its line has a line of its own above it
					fix: /^\s*$/.test(indent)
						? (fixer) => [
								fixer.insertTextBeforeRange(
									[start, start],
									`${sourceCode.text.slice(commentStart, commentEnd)}\n${indent}`,
								),
								fixer.replaceTextRange(
									[commentStart, close.range[1]],
									sourceCode.getText(init),
								),
							]
						: null,
				});
			},
		};
	},
};

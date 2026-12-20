/** @import { AST, Rule, Scope } from "eslint" */
/** @import { Comment, Expression, SourceLocation, VariableDeclaration } from "estree" */
/** @import * as ts from "typescript" */
/** @import { TypeServices } from "../utils/type-casts.js" */

import {
	getCastTag,
	getTypeServices,
	isVarianceShortcut,
} from "../utils/type-casts.js";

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

/**
 * Whether a declaration could reject the value for an excess property, which
 * a cast never checks. Only a literal has them: an object literal with a key
 * the type lacks, or a literal nested in one, is assumed to.
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeChecker} checker the type checker
 * @param {ts.Expression} node the value
 * @param {ts.Type} type the type the declaration would check it against
 * @returns {boolean} true when the declaration could reject the value
 */
const mayHaveExcessProperties = (ts, checker, node, type) => {
	if (ts.isParenthesizedExpression(node)) {
		return mayHaveExcessProperties(ts, checker, node.expression, type);
	}

	if (ts.isConditionalExpression(node)) {
		return (
			mayHaveExcessProperties(ts, checker, node.whenTrue, type) ||
			mayHaveExcessProperties(ts, checker, node.whenFalse, type)
		);
	}

	if (ts.isBinaryExpression(node)) {
		return (
			mayHaveExcessProperties(ts, checker, node.left, type) ||
			mayHaveExcessProperties(ts, checker, node.right, type)
		);
	}

	/**
	 * @param {ts.Node} child an element or a property's value
	 * @returns {boolean} true when it is a literal of its own
	 */
	const isNestedLiteral = (child) =>
		ts.isObjectLiteralExpression(child) || ts.isArrayLiteralExpression(child);

	if (ts.isArrayLiteralExpression(node)) {
		return node.elements.some(isNestedLiteral);
	}

	if (!ts.isObjectLiteralExpression(node)) return false;

	return node.properties.some(
		(property) =>
			!ts.isPropertyAssignment(property) ||
			isNestedLiteral(property.initializer) ||
			(checker.getIndexInfosOfType(type).length === 0 &&
				!checker.getPropertyOfType(type, property.name.getText())),
	);
};

/**
 * Whether type information proves the value fits the cast's type and keeps
 * the same type on the declaration. Both give the value the same contextual
 * type, but only a union narrows to its initializer.
 * @param {TypeServices} services the type information
 * @param {Map<unknown, ts.Node>} nodeMap ESTree nodes to TypeScript nodes
 * @param {Expression} init the initializer inside the cast
 * @returns {boolean} true when the cast can't be a narrowing assertion
 */
const isWideningCast = ({ ts, checker }, nodeMap, init) => {
	const cast = nodeMap.get(init);
	const parent = cast && cast.parent;
	const tag = parent && getCastTag(ts, parent);

	if (!tag) return false;

	const { expression } = /** @type {ts.ParenthesizedExpression} */ (parent);
	const asserted = checker.getTypeFromTypeNode(tag.typeExpression.type);
	const actual = checker.getTypeAtLocation(expression);

	return (
		(!asserted.isUnion() || asserted === actual) &&
		!mayHaveExcessProperties(ts, checker, expression, asserted) &&
		checker.isTypeAssignableTo(actual, asserted) &&
		!isVarianceShortcut(ts, checker, actual, asserted)
	);
};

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

				if (
					!isWidenedValue(sourceCode, init, members) &&
					!(
						services &&
						isWideningCast(
							services,
							sourceCode.parserServices.esTreeNodeToTSNodeMap,
							init,
						)
					)
				) {
					return;
				}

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

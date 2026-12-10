/** @import { AST, Rule, Scope } from "eslint" */
/** @import { Comment, Expression, SourceLocation, VariableDeclaration } from "estree" */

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
 * Whether the initializer is a fresh value whose cast only widens it, so the
 * same type on the declaration still accepts it.
 * @param {Expression} init the initializer
 * @param {string} type the cast's type, as written
 * @returns {boolean} true when the cast can't be a narrowing assertion
 */
const isWidenedValue = (init, type) => {
	switch (init.type) {
		case "Literal":
			// `/** @type {Foo} */ (null)` claims a value that isn't there yet
			return init.value !== null || /^\?|\bnull\b/.test(type);
		case "Identifier":
			return init.name === "undefined" && /\bundefined\b|=$/.test(type);
		case "TemplateLiteral":
			return init.expressions.length === 0;
		case "ArrayExpression":
			return init.elements.length === 0;
		default:
			return false;
	}
};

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
			recommended: false,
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

				if (type === undefined || !isWidenedValue(init, type)) return;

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
					node.kind !== "const" &&
					variable &&
					isWrittenInNestedFunction(variable)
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

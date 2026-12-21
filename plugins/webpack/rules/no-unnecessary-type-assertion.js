/** @import { Rule } from "eslint" */
/** @import * as ts from "typescript" */

import { recordProgram } from "../utils/type-cache.js";
import {
	getCastTag,
	getTypeServices,
	isConstType,
	isContextFree,
} from "../utils/type-casts.js";

/**
 * Whether the cast initializes an unannotated variable inside a loop, where
 * it stops the variable's type depending on the loop's own flow.
 * @param {typeof ts} ts TypeScript
 * @param {ts.ParenthesizedExpression} node the cast
 * @returns {boolean} true when removing it can make the variable circular
 */
const typesLoopVariable = (ts, node) => {
	/** @type {ts.Expression} */
	let initializer = node;

	// `(/** @type {T} */ (value))` initializes the variable as much as the cast
	while (ts.isParenthesizedExpression(initializer.parent)) {
		initializer = initializer.parent;
	}

	const { parent } = initializer;

	if (
		!ts.isVariableDeclaration(parent) ||
		parent.initializer !== initializer ||
		parent.type
	) {
		return false;
	}

	/** @type {ts.Node | undefined} */
	let current = parent.parent;

	while (current && !ts.isFunctionLike(current)) {
		if (ts.isIterationStatement(current, false)) return true;
		current = current.parent;
	}

	return false;
};

/** @type {Rule.RuleModule} */
export const rule = {
	meta: {
		type: "suggestion",
		docs: {
			description:
				"Disallow a JSDoc type cast whose expression already has exactly the asserted type",
		},
		fixable: "code",
		messages: {
			unnecessaryTypeAssertion:
				"The expression already has the type `{{type}}`: remove the cast.",
		},
		schema: [],
	},
	create(context) {
		const { sourceCode } = context;
		const services = getTypeServices(sourceCode);

		recordProgram(context);

		if (!services) return {};

		const { ts, checker, sourceFile } = services;

		/**
		 * @param {ts.Node} node the node to be walked
		 * @returns {void}
		 */
		const walk = (node) => {
			const tag = getCastTag(ts, node);

			if (tag) {
				const cast = /** @type {ts.ParenthesizedExpression} */ (node);
				const typeNode = tag.typeExpression.type;

				if (
					!isConstType(ts, typeNode) &&
					// `(this).x = …` in a JS function makes it a constructor
					cast.expression.kind !== ts.SyntaxKind.ThisKeyword &&
					isContextFree(ts, checker, cast.expression) &&
					!typesLoopVariable(ts, cast)
				) {
					const asserted = checker.getTypeFromTypeNode(typeNode);
					const actual = checker.getTypeAtLocation(cast.expression);

					// A cast never just restates `any` or `unknown`
					if (
						asserted === actual &&
						(asserted.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0
					) {
						const comment = /** @type {ts.JSDoc} */ (tag.parent);
						const start = cast.getStart(sourceFile);

						context.report({
							loc: {
								start: sourceCode.getLocFromIndex(start),
								end: sourceCode.getLocFromIndex(cast.end),
							},
							messageId: "unnecessaryTypeAssertion",
							data: { type: typeNode.getText(sourceFile) },
							// The parens stay: a formatter drops those no longer needed. Any
							// other comment before them, a directive say, stays too
							fix: (fixer) => {
								const { end } = comment;
								const gap = sourceFile.text.slice(end, start);
								// Only spaces and tabs go: a line break can end a `return`,
								// and moving a line would change what a directive covers
								const removed = /\S|[\n\r\u2028\u2029]/.test(gap)
									? /** @type {RegExpExecArray} */ (/^[ \t]*/.exec(gap))[0]
											.length
									: gap.length;
								const range = /** @type {[number, number]} */ ([
									comment.getStart(sourceFile),
									end + removed,
								]);

								return fixer.replaceTextRange(
									range,
									sourceFile.text
										.slice(...range)
										.replaceAll(/[^\n\r\u2028\u2029]/g, ""),
								);
							},
						});
					}
				}
			}

			ts.forEachChild(node, walk);
		};

		return {
			Program() {
				walk(sourceFile);
			},
		};
	},
};

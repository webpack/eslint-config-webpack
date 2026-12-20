/** @import { Rule } from "eslint" */
/** @import * as ts from "typescript" */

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
	const { parent } = node;

	if (
		!ts.isVariableDeclaration(parent) ||
		parent.initializer !== node ||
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
							// The parens stay: a formatter drops those no longer needed
							fix: (fixer) =>
								fixer.removeRange([comment.getStart(sourceFile), start]),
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

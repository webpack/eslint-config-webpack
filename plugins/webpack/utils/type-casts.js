/** @import { SourceCode } from "eslint" */
/** @import * as ts from "typescript" */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** @type {typeof ts | undefined} */
let typescript;

/**
 * @typedef {object} TypeServices
 * @property {typeof ts} ts the TypeScript the parser built the program with
 * @property {ts.TypeChecker} checker the program's type checker
 * @property {ts.SourceFile} sourceFile the linted file, as TypeScript parsed it
 */

/**
 * Reads the type information `typescript-eslint` adds to a file parsed with a
 * project. `typescript` is an optional peer dependency, so it loads only here.
 * @param {SourceCode} sourceCode the linted file
 * @returns {TypeServices | undefined} the services, when the parser has a program
 */
export const getTypeServices = (sourceCode) => {
	const services = sourceCode.parserServices;

	if (!services || !services.program || !services.esTreeNodeToTSNodeMap) {
		return undefined;
	}

	const sourceFile = /** @type {ts.SourceFile} */ (
		services.esTreeNodeToTSNodeMap.get(sourceCode.ast)
	);

	if (!typescript) typescript = require("typescript");

	return {
		ts: /** @type {typeof ts} */ (typescript),
		checker: /** @type {ts.Program} */ (services.program).getTypeChecker(),
		sourceFile,
	};
};

/**
 * The JSDoc `@type` comment that casts this parenthesized expression, as
 * opposed to one TypeScript also reads as a cast but that types a statement.
 * @param {typeof ts} ts TypeScript
 * @param {ts.Node} node a node
 * @returns {ts.JSDocTypeTag | undefined} the cast's tag, when the node is a cast
 */
export const getCastTag = (ts, node) => {
	if (!ts.isParenthesizedExpression(node)) return undefined;

	const tag = ts.getJSDocTypeTag(node);

	return tag && ts.isJSDoc(tag.parent) && tag.parent.parent === node
		? tag
		: undefined;
};

/**
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeNode} typeNode a cast's type
 * @returns {boolean} true for `@type {const}`, which has no other form
 */
export const isConstType = (ts, typeNode) =>
	ts.isTypeReferenceNode(typeNode) &&
	ts.isIdentifier(typeNode.typeName) &&
	typeNode.typeName.text === "const";

/**
 * Whether an expression's type cannot come from its contextual type, so the
 * type it has under a cast is the one it keeps once the cast is gone.
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeChecker} checker the type checker
 * @param {ts.Expression} node the expression inside the cast
 * @returns {boolean} true when removing the cast cannot retype it
 */
export const isContextFree = (ts, checker, node) => {
	if (ts.isParenthesizedExpression(node)) {
		return (
			Boolean(ts.getJSDocTypeTag(node)) ||
			isContextFree(ts, checker, node.expression)
		);
	}

	if (
		ts.isIdentifier(node) ||
		ts.isPropertyAccessExpression(node) ||
		ts.isElementAccessExpression(node) ||
		ts.isNonNullExpression(node)
	) {
		return true;
	}

	if (ts.isAwaitExpression(node)) {
		return isContextFree(ts, checker, node.expression);
	}

	if (ts.isConditionalExpression(node)) {
		return (
			isContextFree(ts, checker, node.whenTrue) &&
			isContextFree(ts, checker, node.whenFalse)
		);
	}

	if (ts.isBinaryExpression(node)) {
		switch (node.operatorToken.kind) {
			case ts.SyntaxKind.BarBarToken:
			case ts.SyntaxKind.AmpersandAmpersandToken:
			case ts.SyntaxKind.QuestionQuestionToken:
				return (
					isContextFree(ts, checker, node.left) &&
					isContextFree(ts, checker, node.right)
				);
			case ts.SyntaxKind.CommaToken:
				return isContextFree(ts, checker, node.right);
			default:
				return false;
		}
	}

	if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
		// A generic signature can infer its type arguments from the cast
		const signature = checker.getResolvedSignature(node);
		const declaration = signature && signature.getDeclaration();

		if (
			!declaration ||
			ts.isJSDocSignature(declaration) ||
			ts.getEffectiveTypeParameterDeclarations(declaration).length > 0
		) {
			return false;
		}

		return (
			!ts.isConstructorDeclaration(declaration) ||
			ts.getEffectiveTypeParameterDeclarations(declaration.parent).length === 0
		);
	}

	return false;
};

/**
 * @param {typeof ts} ts TypeScript
 * @param {ts.Type} type a type
 * @returns {type is ts.TypeReference} true for an instantiation of a generic class or interface
 */
const isReference = (ts, type) => {
	if ((type.flags & ts.TypeFlags.Object) === 0) return false;

	const { objectFlags } = /** @type {ts.ObjectType} */ (type);

	return (objectFlags & ts.ObjectFlags.Reference) !== 0;
};

/**
 * Whether two instantiations of one generic type are assignable both ways
 * only because TypeScript compares their type arguments loosely, as with a
 * tuple read through an alias: that cast narrows.
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeChecker} checker the type checker
 * @param {ts.Type} actual the expression's type
 * @param {ts.Type} asserted the cast's type
 * @returns {boolean} true when the cast picks type arguments the value lacks
 */
export const isVarianceShortcut = (ts, checker, actual, asserted) => {
	if (actual === asserted) return false;

	const sameAlias =
		actual.aliasSymbol !== undefined &&
		actual.aliasSymbol === asserted.aliasSymbol;
	const sameTarget =
		isReference(ts, actual) &&
		isReference(ts, asserted) &&
		actual.target === asserted.target;

	if (
		(!sameAlias && !sameTarget) ||
		!checker.isTypeAssignableTo(asserted, actual)
	) {
		return false;
	}

	/**
	 * @param {ts.Type} type an instantiation of the generic type
	 * @returns {readonly ts.Type[]} its type arguments
	 */
	const argumentsOf = (type) =>
		sameAlias
			? type.aliasTypeArguments || []
			: checker.getTypeArguments(/** @type {ts.TypeReference} */ (type));
	const actualArguments = argumentsOf(actual);
	const assertedArguments = argumentsOf(asserted);

	// Equivalent arguments, `any` included, make the two the same type
	return assertedArguments.some(
		(type, index) =>
			index >= actualArguments.length ||
			!checker.isTypeAssignableTo(type, actualArguments[index]) ||
			!checker.isTypeAssignableTo(actualArguments[index], type),
	);
};

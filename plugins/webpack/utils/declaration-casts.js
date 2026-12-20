/** @import * as ts from "typescript" */
/** @import { TypeServices } from "./type-casts.js" */

import { getCastTag, isConstType, isVarianceShortcut } from "./type-casts.js";

/**
 * @typedef {object} DeclarationCast
 * @property {ts.VariableStatement} statement statement declaring the variable
 * @property {ts.VariableDeclaration} declaration the variable's declaration
 * @property {ts.ParenthesizedExpression} node the cast initializing it
 * @property {ts.JSDoc} comment the comment holding the cast's `@type`
 * @property {string} type the asserted type, as written
 * @property {boolean} union whether the declared type narrows to the initializer's
 * @property {number} newStart where the statement starts once rewritten
 * @property {DeclarationCast[]} nested the casts inside its initializer, checked once it stays
 */

/**
 * Finds the cast a declaration's type could replace: the only declarator of
 * a statement without its own `@type`, initialized by a widening cast.
 * @param {TypeServices} services the type information
 * @param {ts.VariableStatement} statement the statement
 * @returns {DeclarationCast | undefined} the cast, when it can move
 */
const getDeclarationCast = ({ ts, checker, sourceFile }, statement) => {
	const { declarations } = statement.declarationList;

	if (declarations.length !== 1 || ts.getJSDocTypeTag(statement)) return;

	const [declaration] = declarations;
	const node = declaration.initializer;

	if (
		!node ||
		!ts.isParenthesizedExpression(node) ||
		!ts.isIdentifier(declaration.name)
	) {
		return;
	}

	const tag = getCastTag(ts, node);

	if (
		!tag ||
		/** @type {ts.NodeArray<ts.JSDocTag>} */ (
			/** @type {ts.JSDoc} */ (tag.parent).tags
		).length !== 1
	) {
		return;
	}

	// A comment inside the parens or before them has no clear place once
	// they go: a directive moves off its line, a trailing `//` comment
	// swallows the code after it
	if (
		/\S/.test(
			sourceFile.text.slice(tag.parent.end, node.getStart(sourceFile)),
		) ||
		/\S/.test(
			sourceFile.text.slice(
				node.getStart(sourceFile) + 1,
				node.expression.getStart(sourceFile),
			),
		) ||
		/\S/.test(sourceFile.text.slice(node.expression.end, node.end - 1))
	) {
		return;
	}

	const typeNode = tag.typeExpression.type;

	// `@type {const}` has no declaration form
	if (isConstType(ts, typeNode)) return;

	const asserted = checker.getTypeFromTypeNode(typeNode);
	const actual = checker.getTypeAtLocation(node.expression);

	// A narrowing cast is a real assertion, a declaration type can't make it
	if (
		!checker.isTypeAssignableTo(actual, asserted) ||
		isVarianceShortcut(ts, checker, actual, asserted)
	) {
		return;
	}

	return {
		statement,
		declaration,
		node,
		comment: /** @type {ts.JSDoc} */ (tag.parent),
		type: typeNode.getText(sourceFile),
		union: asserted.isUnion(),
		newStart: -1,
		nested: [],
	};
};

/**
 * Moves each cast's comment above its statement and drops the cast's parens,
 * recording where each statement starts in the result.
 * @param {typeof ts} ts TypeScript
 * @param {ts.SourceFile} sourceFile the file
 * @param {DeclarationCast[]} items the casts in it, in source order
 * @returns {string} the rewritten source
 */
const rewrite = (ts, sourceFile, items) => {
	const source = sourceFile.text;
	let result = "";
	let last = 0;

	for (const item of items) {
		const { statement, node, comment } = item;
		const { expression } = node;
		const start = statement.getStart(sourceFile);
		const lineStart = source.lastIndexOf("\n", start - 1) + 1;
		const indent = source.slice(lineStart, start).replace(/\S[\s\S]*$/, "");
		const inner = source
			.slice(expression.getStart(sourceFile), node.end - 1)
			.trimEnd();

		result += `${source.slice(last, start)}${comment.getText(sourceFile)}\n${indent}`;
		item.newStart = result.length;
		result += source.slice(start, comment.getStart(sourceFile));
		// Only a comma expression needs its parens as an initializer
		result +=
			ts.isBinaryExpression(expression) &&
			expression.operatorToken.kind === ts.SyntaxKind.CommaToken
				? `(${inner})`
				: inner;
		last = node.end;
	}

	return result + source.slice(last);
};

/**
 * @param {typeof ts} ts TypeScript
 * @param {ts.Diagnostic} diagnostic a diagnostic
 * @returns {string} its code and message, without the position a rewrite moves
 */
const diagnosticKey = (ts, diagnostic) =>
	`${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;

/**
 * Finds the rewritten variables an error is about: the ones named in the
 * smallest node around the error that names any.
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeChecker} checker checker of the rewritten program
 * @param {ts.SourceFile} file the rewritten file
 * @param {number} position where the error starts
 * @param {Map<number, DeclarationCast>} byStart casts by rewritten statement start
 * @returns {Set<DeclarationCast>} the casts the error depends on
 */
const blame = (ts, checker, file, position, byStart) => {
	/** @type {Set<DeclarationCast>} */
	const blamed = new Set();

	/**
	 * @param {ts.Node} node a node around the error
	 * @returns {void}
	 */
	const collect = (node) => {
		if (ts.isIdentifier(node)) {
			const symbol = checker.getSymbolAtLocation(node);
			const declaration = symbol && symbol.valueDeclaration;

			if (declaration && ts.isVariableDeclaration(declaration)) {
				const statement = declaration.parent.parent;
				const cast = byStart.get(statement.getStart(file));

				if (cast) blamed.add(cast);
			}
		}

		ts.forEachChild(node, collect);
	};

	/** @type {ts.Node} */
	let node = file;
	// Descend to the innermost node holding the error, then widen back out
	/** @type {ts.Node[]} */
	const ancestors = [file];

	for (;;) {
		const child = ts.forEachChild(node, (child) =>
			child.getStart(file) <= position && position < child.end
				? child
				: undefined,
		);

		if (!child) break;

		ancestors.push(child);
		node = child;
	}

	for (let i = ancestors.length - 1; i > 0 && blamed.size === 0; i--) {
		collect(ancestors[i]);
	}

	return blamed;
};

/**
 * Prints the types a file hands to others: what it exports, every function's
 * return type and every class's members, unexported ones too, since a moved
 * cast can retype any of them and another file can reach each one.
 * @param {typeof ts} ts TypeScript
 * @param {ts.TypeChecker} checker the checker of the file's program
 * @param {ts.SourceFile & { symbol?: ts.Symbol }} file the module, with the symbol TypeScript binds a CommonJS one to
 * @returns {string} those types, in source order
 */
const reachableTypes = (ts, checker, file) => {
	/** @type {string[]} */
	const lines = [];

	/**
	 * @param {ts.Type} type a type
	 * @returns {string} the type, printed in full
	 */
	const print = (type) =>
		checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);

	/**
	 * @param {string} prefix what the members belong to
	 * @param {ts.Type} type a type
	 * @returns {void}
	 */
	const printMembers = (prefix, type) => {
		for (const property of type.getProperties()) {
			lines.push(
				`${prefix}.${property.name}: ${print(checker.getTypeOfSymbolAtLocation(property, file))}`,
			);
		}
	};

	const moduleSymbol = file.symbol;

	if (moduleSymbol && moduleSymbol.exports) {
		// `exports` holds `export=` too, which `getExportsOfModule` leaves out
		for (const symbol of moduleSymbol.exports.values()) {
			// `export { name }` is an alias, typed only through what it names
			const target =
				symbol.flags & ts.SymbolFlags.Alias
					? checker.getAliasedSymbol(symbol)
					: symbol;
			// A `@typedef` has no value, so only its declared type shows a change
			const type =
				target.flags & ts.SymbolFlags.Value
					? checker.getTypeOfSymbolAtLocation(target, file)
					: checker.getDeclaredTypeOfSymbol(target);

			lines.push(`${symbol.name}: ${print(type)}`);
			printMembers(symbol.name, type);
		}
	} else {
		// A script has no module: its top-level names are globals
		for (const symbol of checker.getSymbolsInScope(
			file,
			ts.SymbolFlags.Value,
		)) {
			if (
				!symbol.declarations ||
				!symbol.declarations.some((node) => node.getSourceFile() === file)
			) {
				continue;
			}

			const type = checker.getTypeOfSymbolAtLocation(symbol, file);

			lines.push(`${symbol.name}: ${print(type)}`);
			printMembers(symbol.name, type);
		}
	}

	/**
	 * @param {ts.Node} node the node to be walked
	 * @returns {void}
	 */
	const walk = (node) => {
		if (ts.isFunctionLike(node)) {
			const signature = checker.getSignatureFromDeclaration(node);

			if (signature) lines.push(`() => ${print(signature.getReturnType())}`);
		} else if (ts.isClassLike(node)) {
			printMembers("class", checker.getTypeAtLocation(node));
		}

		ts.forEachChild(node, walk);
	};

	walk(file);

	return lines.join("\n");
};

/**
 * Finds the casts in a file that can move to their declarations. A declared
 * union narrows on initialization where the cast's did not, so the file is
 * re-checked with the casts moved, and each cast an error depends on stays.
 * @param {TypeServices} services the type information
 * @param {ts.Program} program the program the file belongs to
 * @returns {DeclarationCast[]} the casts that can move, in source order
 */
export const findMovableCasts = (services, program) => {
	const { ts, sourceFile } = services;

	/**
	 * @param {DeclarationCast[]} list where the casts found go
	 * @returns {(node: ts.Node) => void} a walker filling it
	 */
	const walkInto = (list) => {
		/**
		 * @param {ts.Node} node the node to be walked
		 * @returns {void}
		 */
		const walk = (node) => {
			const cast =
				ts.isVariableStatement(node) && getDeclarationCast(services, node);

			if (!cast) {
				ts.forEachChild(node, walk);
				return;
			}

			list.push(cast);
			// Moving this one rewrites them from the original text, so they
			// are checked only if it stays, or on the next run
			ts.forEachChild(cast.node, walkInto(cast.nested));
		};

		return walk;
	};

	/** @type {DeclarationCast[]} */
	let casts = [];

	walkInto(casts)(sourceFile);

	if (casts.length === 0) return casts;

	// `@ts-nocheck` outranks `checkJs`, so no move would look unsafe; the
	// parser records only a real leading pragma, not one in a string
	const { checkJsDirective } =
		/** @type {ts.SourceFile & { checkJsDirective?: ts.CheckJsDirective }} */ (
			sourceFile
		);

	if (checkJsDirective && !checkJsDirective.enabled) return [];

	// Without `checkJs` a JavaScript file reports no type errors, so no move
	// would look unsafe
	const options = { ...program.getCompilerOptions(), checkJs: true };
	const host = ts.createCompilerHost(options);
	const getSourceFile = host.getSourceFile.bind(host);
	const { fileName } = sourceFile;
	let { text } = sourceFile;

	// WHY: every other file is read again, never taken from `program`: its
	// checker attaches symbols to the files it checked, and a second checker
	// reading those crashes on CommonJS modules.
	host.getSourceFile = (name, languageVersion, ...rest) =>
		name === fileName
			? ts.createSourceFile(name, text, languageVersion, true)
			: getSourceFile(name, languageVersion, ...rest);

	/**
	 * Checks the file with this text in place of its own.
	 * @param {string} newText the file's text
	 * @returns {{ program: ts.Program, checker: ts.TypeChecker, file: ts.SourceFile }} the program, its checker and the file in it
	 */
	const build = (newText) => {
		text = newText;

		const built = ts.createProgram({
			rootNames: program.getRootFileNames(),
			options,
			host,
			oldProgram: program,
		});

		return {
			program: built,
			checker: built.getTypeChecker(),
			file: /** @type {ts.SourceFile} */ (built.getSourceFile(fileName)),
		};
	};

	// The file as it is, checked the way each rewrite is: two checkers can
	// print one type differently, such as a union's members in another order
	/** @type {ReturnType<typeof build> | undefined} */
	let original;
	/** @type {Map<string, number> | undefined} */
	let baseline;
	/** @type {string | undefined} */
	let originalTypes;

	while (casts.length > 0) {
		const {
			program: rewrittenProgram,
			checker: rewrittenChecker,
			file,
		} = build(rewrite(ts, sourceFile, casts));
		/** @type {Map<number, DeclarationCast>} */
		const byStart = new Map(casts.map((cast) => [cast.newStart, cast]));
		/** @type {Set<DeclarationCast>} */
		const kept = new Set(
			// A rewrite that no longer parses keeps the file as it is
			rewrittenProgram.getSyntacticDiagnostics(file).length > 0 ? casts : [],
		);

		// Only a union narrows, so only its move can retype what another file reads
		if (casts.some((cast) => cast.union)) {
			if (originalTypes === undefined) {
				original ||= build(sourceFile.text);
				originalTypes = reachableTypes(ts, original.checker, original.file);
			}

			if (reachableTypes(ts, rewrittenChecker, file) !== originalTypes) {
				for (const cast of casts) if (cast.union) kept.add(cast);
			}
		}

		// Checking the file is most of the work: skip it once nothing can move,
		// and read the original's errors only when there are new ones to match
		const diagnostics =
			kept.size < casts.length
				? rewrittenProgram.getSemanticDiagnostics(file)
				: [];

		/** @type {Map<string, number>} */
		const unmatched = new Map();

		if (diagnostics.length > 0) {
			if (!baseline) {
				original ||= build(sourceFile.text);
				baseline = new Map();

				for (const diagnostic of original.program.getSemanticDiagnostics(
					original.file,
				)) {
					const key = diagnosticKey(ts, diagnostic);

					baseline.set(key, (baseline.get(key) || 0) + 1);
				}
			}

			for (const [key, count] of baseline) unmatched.set(key, count);
		}

		for (const diagnostic of diagnostics) {
			const key = diagnosticKey(ts, diagnostic);
			const count = unmatched.get(key) || 0;

			if (count > 0) {
				unmatched.set(key, count - 1);
				continue;
			}

			const blamed = blame(
				ts,
				rewrittenChecker,
				file,
				/** @type {number} */ (diagnostic.start),
				byStart,
			);

			// An error no moved variable explains keeps the file as it is
			for (const cast of blamed.size > 0 ? blamed : casts) kept.add(cast);
		}

		if (kept.size === 0) break;

		const remaining = casts.filter((cast) => !kept.has(cast));

		for (const cast of kept) remaining.push(...cast.nested);

		casts = remaining.toSorted((a, b) => a.node.pos - b.node.pos);
	}

	return casts;
};

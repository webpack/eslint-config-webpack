/**
 * Finds the class an `extends` clause refers to, also when it is imported from
 * another file: the import is resolved with `enhanced-resolve` (like webpack
 * does) and the file is parsed with the parser of the file being linted.
 * Every file read, and every path looked up but not found, is recorded, so the
 * result can be invalidated when one of them changes.
 */

import fs from "node:fs";
import path from "node:path";
import enhancedResolve from "enhanced-resolve";
import { classMembers, ownProperties } from "./class-shape.js";

/** @import { Node, Program, ClassDeclaration, ClassExpression, Identifier, Function as FunctionNode } from "estree" */
/** @import { ResolveHelper } from "./class-shape.js" */
/** @import { Scope, Linter } from "eslint" */

/** @typedef {ClassDeclaration | ClassExpression} ClassNode */

/**
 * @typedef {{ type: "class", node: ClassNode } | { type: "expression", node: Node } | { type: "member", object: Node, name: string } | { type: "import", source: string, imported: string } | { type: "function", node: FunctionNode } | { type: "other" }} Definition
 */

/**
 * @typedef {{ type: "local", node: Node } | { type: "reexport", source: string, imported: string }} ExportEntry
 */

/**
 * @typedef {object} ModuleInfo
 * @property {string | undefined} file absolute path, `undefined` for a file without one
 * @property {Program} ast AST
 * @property {Map<string, Definition>} definitions top-level bindings
 * @property {Map<string, ExportEntry>} named named exports (also `exports.name =`)
 * @property {Node | undefined} defaultExport `export default` value
 * @property {Node | undefined} commonjsExport `module.exports =` value
 * @property {string[]} starExports sources of `export * from`
 * @property {{ object: string, name: string, value: Node }[]} statics top-level `Name.name = value` assignments, like `Dependency.Template = class …`
 */

/**
 * @typedef {object} Dependencies
 * @property {Set<string>} files files read to get the result
 * @property {Set<string>} missing paths looked up but not found
 */

/**
 * @typedef {object} ResolveOptions
 * @property {Linter.Parser | undefined} parser parser of the linted file
 * @property {Linter.LanguageOptions} languageOptions language options of the linted file
 * @property {boolean} followNodeModules whether to read classes from `node_modules`
 * @property {number} maxDepth how many parent classes to follow
 * @property {Dependencies} dependencies collected dependencies
 */

/**
 * What a parent class is known to give its instances.
 * `properties` includes the getters and setters of the parents' prototypes;
 * `own` has only the properties the instances themselves hold.
 * @typedef {{ known: true, properties: Set<string>, own: Set<string> } | { known: false }} ParentShape
 */

// Own properties of the instances of built-in classes. An error gets `cause`
// only when one is passed, so it is not counted: `this.cause = …` later adds it.
/** @type {Record<string, string[]>} */
const BUILTINS = {
	Object: [],
	Array: ["length"],
	Map: [],
	Set: [],
	WeakMap: [],
	WeakSet: [],
	Promise: [],
	EventTarget: [],
	Error: ["message", "stack"],
	AggregateError: ["message", "stack", "errors"],
	EvalError: ["message", "stack"],
	RangeError: ["message", "stack"],
	ReferenceError: ["message", "stack"],
	SyntaxError: ["message", "stack"],
	TypeError: ["message", "stack"],
	URIError: ["message", "stack"],
};

// Shared by the lookups for one linted file only (see `startFile`): files
// may change between two files of a long-running ESLint, as in an editor.
const fileSystem = new enhancedResolve.CachedInputFileSystem(fs, 60000);

/**
 * Forgets what the resolver learned about the file system, before a file is
 * linted.
 * @returns {void}
 */
const startFile = () => fileSystem.purge();

const commonResolveOptions = {
	fileSystem,
	useSyncFileSystemCalls: true,
	extensions: [".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx"],
	// `import "./Foo.js"` in TypeScript means `./Foo.ts`
	extensionAlias: {
		".js": [".js", ".ts", ".tsx"],
		".mjs": [".mjs", ".mts"],
		".cjs": [".cjs", ".cts"],
	},
	mainFields: ["module", "main"],
};

const resolvers = {
	import: enhancedResolve.ResolverFactory.createResolver({
		...commonResolveOptions,
		conditionNames: ["import", "node", "default"],
	}),
	require: enhancedResolve.ResolverFactory.createResolver({
		...commonResolveOptions,
		conditionNames: ["require", "node", "default"],
	}),
};

/**
 * Resolves a request, recording the files and missing paths it depended on.
 * @param {string} from file the request is in
 * @param {string} request request
 * @param {"import" | "require"} kind how it is requested
 * @param {Dependencies} dependencies collected dependencies
 * @returns {string | undefined} the resolved file
 */
const resolveRequest = (from, request, kind, dependencies) => {
	/** @type {{ fileDependencies: Set<string>, missingDependencies: Set<string> }} */
	const resolveContext = {
		fileDependencies: new Set(),
		missingDependencies: new Set(),
	};

	/** @type {string | false | undefined} */
	let result;

	try {
		result = resolvers[kind].resolveSync(
			{},
			path.dirname(from),
			request,
			resolveContext,
		);
	} catch {
		result = undefined;
	}

	for (const file of resolveContext.fileDependencies) {
		dependencies.files.add(file);
	}

	for (const file of resolveContext.missingDependencies) {
		dependencies.missing.add(file);
	}

	return result || undefined;
};

/**
 * @param {Node | null | undefined} node node
 * @returns {string | undefined} the string, when the node is a string literal or a template without expressions
 */
const stringValue = (node) => {
	if (!node) return undefined;
	if (node.type === "Literal" && typeof node.value === "string") {
		return node.value;
	}
	if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
		return node.quasis[0].value.cooked ?? undefined;
	}
	return undefined;
};

/**
 * @param {Node} node node
 * @returns {string | undefined} the request when the node is `require("request")`
 */
const requireRequest = (node) =>
	node.type === "CallExpression" &&
	node.callee.type === "Identifier" &&
	node.callee.name === "require" &&
	node.arguments.length === 1
		? stringValue(/** @type {Node} */ (node.arguments[0]))
		: undefined;

/**
 * @param {Node} node node
 * @returns {boolean} whether the node is `module.exports`
 */
const isModuleExports = (node) =>
	node.type === "MemberExpression" &&
	!node.computed &&
	node.object.type === "Identifier" &&
	node.object.name === "module" &&
	node.property.type === "Identifier" &&
	node.property.name === "exports";

/**
 * @param {Node} node node
 * @returns {string | undefined} the name when the node is `exports.name` or `module.exports.name`
 */
const commonjsExportName = (node) => {
	if (node.type !== "MemberExpression") return undefined;

	const { object } = node;

	if (
		!(object.type === "Identifier" && object.name === "exports") &&
		!isModuleExports(object)
	) {
		return undefined;
	}

	if (!node.computed && node.property.type === "Identifier") {
		return node.property.name;
	}

	return stringValue(node.property);
};

/**
 * Collects the top-level bindings and the exports of a module.
 * @param {Program} ast AST
 * @param {string | undefined} file absolute path
 * @returns {ModuleInfo} module info
 */
const analyzeModule = (ast, file) => {
	/** @type {ModuleInfo} */
	const info = {
		file,
		ast,
		definitions: new Map(),
		named: new Map(),
		defaultExport: undefined,
		commonjsExport: undefined,
		starExports: [],
		statics: [],
	};

	/** @param {Node} declaration declaration */
	const define = (declaration) => {
		switch (declaration.type) {
			case "ClassDeclaration":
				if (declaration.id) {
					info.definitions.set(declaration.id.name, {
						type: "class",
						node: declaration,
					});
				}
				break;
			case "FunctionDeclaration":
				if (declaration.id) {
					info.definitions.set(declaration.id.name, {
						type: "function",
						node: declaration,
					});
				}
				break;
			case "VariableDeclaration":
				for (const declarator of declaration.declarations) {
					const { id, init } = declarator;

					if (id.type === "Identifier") {
						info.definitions.set(
							id.name,
							init ? { type: "expression", node: init } : { type: "other" },
						);
					} else if (id.type === "ObjectPattern" && init) {
						for (const property of id.properties) {
							if (
								property.type === "Property" &&
								property.value.type === "Identifier"
							) {
								const name =
									!property.computed && property.key.type === "Identifier"
										? property.key.name
										: stringValue(property.key);

								info.definitions.set(
									property.value.name,
									name === undefined
										? { type: "other" }
										: { type: "member", object: init, name },
								);
							}
						}
					}
				}
				break;
			default:
				break;
		}
	};

	/**
	 * `module.exports = …` and `exports.name = …`, also chained.
	 * @param {Node} expression expression statement
	 */
	const commonjs = (expression) => {
		let current = expression;

		/** @type {Node[]} */
		const targets = [];

		while (
			current.type === "AssignmentExpression" &&
			current.operator === "="
		) {
			targets.push(current.left);
			current = current.right;
		}

		for (const target of targets) {
			if (isModuleExports(target)) {
				info.commonjsExport = current;

				if (current.type === "ObjectExpression") {
					for (const property of current.properties) {
						if (property.type !== "Property") continue;

						const name =
							!property.computed && property.key.type === "Identifier"
								? property.key.name
								: stringValue(property.key);

						if (name !== undefined) {
							info.named.set(name, { type: "local", node: property.value });
						}
					}
				}
			} else {
				const name = commonjsExportName(target);

				if (name !== undefined) {
					info.named.set(name, { type: "local", node: current });
				} else if (
					target.type === "MemberExpression" &&
					target.object.type === "Identifier"
				) {
					const property =
						!target.computed && target.property.type === "Identifier"
							? target.property.name
							: stringValue(target.property);

					if (property !== undefined) {
						info.statics.push({
							object: target.object.name,
							name: property,
							value: current,
						});
					}
				}
			}
		}
	};

	for (const statement of ast.body) {
		switch (statement.type) {
			case "ImportDeclaration": {
				const source = String(statement.source.value);

				for (const specifier of statement.specifiers) {
					info.definitions.set(specifier.local.name, {
						type: "import",
						source,
						imported:
							specifier.type === "ImportDefaultSpecifier"
								? "default"
								: specifier.type === "ImportNamespaceSpecifier"
									? "*"
									: specifier.imported.type === "Identifier"
										? specifier.imported.name
										: String(specifier.imported.value),
					});
				}
				break;
			}
			case "ExportDefaultDeclaration": {
				// `export default class {}` has no name, but is still a class
				const { declaration } = /** @type {{ declaration: Node }} */ (
					/** @type {unknown} */ (statement)
				);

				define(declaration);
				info.defaultExport = declaration;
				break;
			}
			case "ExportNamedDeclaration":
				if (statement.declaration) {
					define(statement.declaration);

					const { declaration } = statement;

					if (
						(declaration.type === "ClassDeclaration" ||
							declaration.type === "FunctionDeclaration") &&
						declaration.id
					) {
						info.named.set(declaration.id.name, {
							type: "local",
							node: declaration,
						});
					} else if (declaration.type === "VariableDeclaration") {
						for (const declarator of declaration.declarations) {
							if (declarator.id.type === "Identifier" && declarator.init) {
								info.named.set(declarator.id.name, {
									type: "local",
									node: declarator.init,
								});
							}
						}
					}
				}

				for (const specifier of statement.specifiers) {
					const exported =
						specifier.exported.type === "Identifier"
							? specifier.exported.name
							: String(specifier.exported.value);
					const local =
						specifier.local.type === "Identifier"
							? specifier.local.name
							: String(specifier.local.value);

					info.named.set(
						exported,
						statement.source
							? {
									type: "reexport",
									source: String(statement.source.value),
									imported: local,
								}
							: {
									type: "local",
									node: /** @type {Identifier} */ ({
										type: "Identifier",
										name: local,
									}),
								},
					);
				}
				break;
			case "ExportAllDeclaration":
				if (!statement.exported) {
					info.starExports.push(String(statement.source.value));
				}
				break;
			case "ExpressionStatement":
				commonjs(statement.expression);
				break;
			default:
				define(statement);
				break;
		}
	}

	return info;
};

const RULE_TESTER_PARSER = Symbol.for("eslint.RuleTester.parser");

/** @type {Map<string, { mtimeMs: number, size: number, parser: unknown, info: ModuleInfo | undefined }>} */
const moduleCache = new Map();

/** @type {WeakMap<Program, ModuleInfo>} */
const linkedModules = new WeakMap();

/**
 * @param {Program} ast AST of the linted file
 * @param {string} file its path
 * @returns {ModuleInfo} module info of the linted file
 */
const moduleOf = (ast, file) => {
	let info = linkedModules.get(ast);

	if (!info) {
		info = analyzeModule(ast, file);
		linkedModules.set(ast, info);
	}

	return info;
};

/**
 * @param {string} code source
 * @param {string} file path
 * @param {ResolveOptions} options options
 * @returns {Program | undefined} the AST
 */
const parse = (code, file, options) => {
	const { languageOptions } = options;
	/** @typedef {Record<string, unknown>} ParserOptions */
	/** @typedef {{ parse?: (code: string, options: ParserOptions) => Program, parseForESLint?: (code: string, options: ParserOptions) => { ast: Program } }} Parser */
	const { parser: given } = /** @type {{ parser?: Parser }} */ (options);
	// `RuleTester` wraps the parser to check the linted AST: other files are
	// parsed with the parser itself
	const parser = /** @type {Parser | undefined} */ (
		/** @type {Record<symbol, unknown> | undefined} */ (given)?.[
			RULE_TESTER_PARSER
		] ?? given
	);

	const extension = path.extname(file);
	const sourceType =
		extension === ".cjs" || extension === ".cts"
			? "commonjs"
			: extension === ".mjs" || extension === ".mts"
				? "module"
				: languageOptions.sourceType;

	/** @type {Record<string, unknown>} */
	const parserOptions = {
		...languageOptions.parserOptions,
		ecmaVersion: languageOptions.ecmaVersion ?? "latest",
		sourceType: sourceType ?? "module",
		range: true,
		loc: true,
		filePath: file,
	};

	// Type information is not needed, and costs a TypeScript program
	delete parserOptions.project;
	delete parserOptions.projectService;
	delete parserOptions.programs;

	if (parser?.parseForESLint) {
		return parser.parseForESLint(code, parserOptions).ast;
	}

	if (parser?.parse) return parser.parse(code, parserOptions);

	return undefined;
};

/**
 * Parses a file with the parser of the linted file. Results are cached until
 * the file changes.
 * @param {string} file absolute path
 * @param {ResolveOptions} options options
 * @returns {ModuleInfo | undefined} the module, or `undefined` when it cannot be read or parsed
 */
const loadModule = (file, options) => {
	options.dependencies.files.add(file);

	/** @type {fs.Stats} */
	let stats;

	try {
		stats = fs.statSync(file);
	} catch {
		return undefined;
	}

	const cached = moduleCache.get(file);

	if (
		cached &&
		cached.mtimeMs === stats.mtimeMs &&
		cached.size === stats.size &&
		cached.parser === options.parser
	) {
		return cached.info;
	}

	/** @type {ModuleInfo | undefined} */
	let info;

	try {
		const code = fs.readFileSync(file, "utf8");
		const ast = parse(code, file, options);

		info = ast && analyzeModule(ast, file);
	} catch {
		info = undefined;
	}

	moduleCache.set(file, {
		mtimeMs: stats.mtimeMs,
		size: stats.size,
		parser: options.parser,
		info,
	});

	return info;
};

/**
 * @typedef {{ type: "class", node: ClassNode, module: ModuleInfo } | { type: "function", node: FunctionNode, module: ModuleInfo } | { type: "builtin", name: string } | { type: "null" } | { type: "unknown" }} Resolved
 */

/** @type {Resolved} */
const UNKNOWN = { type: "unknown" };

/**
 * The module a request points to.
 * @param {ModuleInfo} from module the request is in
 * @param {string} request request
 * @param {"import" | "require"} kind how it is requested
 * @param {ResolveOptions} options options
 * @returns {ModuleInfo | undefined} the module
 */
const requestedModule = (from, request, kind, options) => {
	if (!from.file) return undefined;

	const file = resolveRequest(from.file, request, kind, options.dependencies);

	if (!file) return undefined;

	if (
		!options.followNodeModules &&
		file.split(path.sep).includes("node_modules")
	) {
		return undefined;
	}

	return loadModule(file, options);
};

/**
 * @param {ModuleInfo} module module
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @returns {Resolved} what the default export (or `module.exports`) is
 */
const resolveDefault = (module, options, depth) => {
	const node = module.defaultExport ?? module.commonjsExport;

	// eslint-disable-next-line no-use-before-define -- mutually recursive
	return node ? resolveExpression(node, module, options, depth + 1) : UNKNOWN;
};

/**
 * @param {ModuleInfo} module module
 * @param {string} name export name
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @param {Set<ModuleInfo>} seen modules searched for `export *`
 * @returns {Resolved} what the export is
 */
const resolveExport = (module, name, options, depth, seen = new Set()) => {
	if (depth > options.maxDepth || seen.has(module)) return UNKNOWN;
	seen.add(module);

	const entry = module.named.get(name);

	if (entry?.type === "local") {
		// eslint-disable-next-line no-use-before-define -- mutually recursive
		return resolveExpression(entry.node, module, options, depth + 1);
	}

	if (entry?.type === "reexport") {
		const target = requestedModule(module, entry.source, "import", options);

		if (!target) return UNKNOWN;

		return entry.imported === "default"
			? resolveDefault(target, options, depth + 1)
			: resolveExport(target, entry.imported, options, depth + 1);
	}

	if (name === "default") return resolveDefault(module, options, depth);

	for (const source of module.starExports) {
		const target = requestedModule(module, source, "import", options);

		if (!target) continue;

		const result = resolveExport(target, name, options, depth + 1, seen);

		if (result.type !== "unknown") return result;
	}

	return UNKNOWN;
};

/**
 * A static member of a class: a `static name = …` field, or a top-level
 * `Class.name = …` assignment next to the class.
 * @param {{ node: ClassNode, module: ModuleInfo }} owner class
 * @param {string} name member name
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @returns {Resolved} what the member is
 */
const resolveStatic = (owner, name, options, depth) => {
	for (const member of owner.node.body.body) {
		if (
			member.type === "PropertyDefinition" &&
			member.static &&
			member.value &&
			(member.computed
				? stringValue(member.key) === name
				: member.key.type === "Identifier" && member.key.name === name)
		) {
			// eslint-disable-next-line no-use-before-define -- mutually recursive
			return resolveExpression(member.value, owner.module, options, depth + 1);
		}
	}

	for (const assignment of owner.module.statics) {
		if (assignment.name !== name) continue;

		// eslint-disable-next-line no-use-before-define -- mutually recursive
		const object = resolveName(
			assignment.object,
			owner.module,
			options,
			depth + 1,
		);

		if (object.type === "class" && object.node === owner.node) {
			// eslint-disable-next-line no-use-before-define -- mutually recursive
			return resolveExpression(
				assignment.value,
				owner.module,
				options,
				depth + 1,
			);
		}
	}

	return UNKNOWN;
};

/**
 * `object.name`, where `object` is a module or its namespace.
 * @param {Node} object object expression
 * @param {string} name property name
 * @param {ModuleInfo} module module the expression is in
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @returns {Resolved} what the property is
 */
const resolveMember = (object, name, module, options, depth) => {
	const request = requireRequest(object);

	if (request !== undefined) {
		const target = requestedModule(module, request, "require", options);

		if (!target) return UNKNOWN;

		const exported = resolveExport(target, name, options, depth + 1);

		if (exported.type !== "unknown") return exported;
	} else if (object.type === "Identifier") {
		const definition = module.definitions.get(object.name);

		if (definition?.type === "import" && definition.imported === "*") {
			const target = requestedModule(
				module,
				definition.source,
				"import",
				options,
			);

			return target ? resolveExport(target, name, options, depth + 1) : UNKNOWN;
		}

		if (definition?.type === "expression") {
			const result = resolveMember(
				definition.node,
				name,
				module,
				options,
				depth + 1,
			);

			if (result.type !== "unknown") return result;
		}
	}

	// A static member of a class: `extends Dependency.Template`
	// eslint-disable-next-line no-use-before-define -- mutually recursive
	const owner = resolveExpression(object, module, options, depth + 1);

	return owner.type === "class"
		? resolveStatic(owner, name, options, depth + 1)
		: UNKNOWN;
};

/**
 * @param {string} name name of a top-level binding or global
 * @param {ModuleInfo} module module
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @returns {Resolved} what the binding is
 */
const resolveName = (name, module, options, depth) => {
	const definition = module.definitions.get(name);

	if (!definition) {
		return Object.hasOwn(BUILTINS, name) ? { type: "builtin", name } : UNKNOWN;
	}

	switch (definition.type) {
		case "class":
			return { type: "class", node: definition.node, module };
		case "function":
			return { type: "function", node: definition.node, module };
		case "expression":
			// eslint-disable-next-line no-use-before-define -- mutually recursive
			return resolveExpression(definition.node, module, options, depth + 1);
		case "member":
			return resolveMember(
				definition.object,
				definition.name,
				module,
				options,
				depth + 1,
			);
		case "import": {
			if (definition.imported === "*") return UNKNOWN;

			const target = requestedModule(
				module,
				definition.source,
				"import",
				options,
			);

			if (!target) return UNKNOWN;

			return definition.imported === "default"
				? resolveDefault(target, options, depth + 1)
				: resolveExport(target, definition.imported, options, depth + 1);
		}
		default:
			return UNKNOWN;
	}
};

/**
 * @param {Node} node expression
 * @param {ModuleInfo} module module it is in
 * @param {ResolveOptions} options options
 * @param {number} depth how many references were followed
 * @returns {Resolved} what the expression is
 */
const resolveExpression = (node, module, options, depth) => {
	if (depth > options.maxDepth * 4) return UNKNOWN;

	switch (node.type) {
		case "ClassDeclaration":
		case "ClassExpression":
			return { type: "class", node, module };
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ArrowFunctionExpression":
			return { type: "function", node, module };
		case "Literal":
			return node.value === null ? { type: "null" } : UNKNOWN;
		case "Identifier":
			return resolveName(node.name, module, options, depth);
		case "CallExpression": {
			const request = requireRequest(node);

			if (request === undefined) return UNKNOWN;

			const target = requestedModule(module, request, "require", options);

			return target ? resolveDefault(target, options, depth + 1) : UNKNOWN;
		}
		case "MemberExpression": {
			const name =
				!node.computed && node.property.type === "Identifier"
					? node.property.name
					: stringValue(node.property);

			return name === undefined
				? UNKNOWN
				: resolveMember(node.object, name, module, options, depth + 1);
		}
		case "AssignmentExpression":
			return resolveExpression(node.right, module, options, depth + 1);
		case "SequenceExpression":
			return resolveExpression(
				/** @type {Node} */ (node.expressions.at(-1)),
				module,
				options,
				depth + 1,
			);
		default: {
			// TypeScript: `Foo as typeof Bar`, `Foo!`, `<T>Foo`
			const inner = /** @type {{ expression?: Node }} */ (node).expression;

			return inner && node.type.startsWith("TS")
				? resolveExpression(inner, module, options, depth + 1)
				: UNKNOWN;
		}
	}
};

/**
 * @param {ClassNode} classNode class
 * @param {ModuleInfo} module module it is in
 * @param {ResolveOptions} options options
 * @param {Scope.Scope=} scope scope of the class, when it is in the linted file
 * @returns {Resolved} its parent class
 */
const resolveSuperClass = (classNode, module, options, scope) => {
	const { superClass } = classNode;

	if (!superClass) return { type: "null" };

	// A local binding (a parameter, a variable in a function) is not in the
	// top-level definitions: only a class declared next to it can be followed.
	if (scope && superClass.type === "Identifier") {
		/** @type {Scope.Scope | null} */
		let current = scope;

		// CommonJS files have a function scope for the top level: it ends there too
		while (current && current.block.type !== "Program") {
			const variable = current.set.get(superClass.name);

			if (variable) {
				const [definition] = variable.defs;

				if (definition?.type === "ClassName") {
					return {
						type: "class",
						node: /** @type {ClassNode} */ (definition.node),
						module,
					};
				}

				if (
					definition?.type === "Variable" &&
					definition.node.id.type === "Identifier" &&
					definition.node.init
				) {
					return resolveExpression(definition.node.init, module, options, 0);
				}

				return UNKNOWN;
			}

			current = current.upper;
		}
	}

	return resolveExpression(superClass, module, options, 0);
};

/** @type {WeakMap<ResolveOptions, ResolveHelper>} */
const helperResolvers = new WeakMap();

/**
 * Finds the functions the instance is passed to, as in `helper(this)`, in the
 * linted file or in the modules it imports. The context is the module.
 * @param {ResolveOptions} options options
 * @returns {ResolveHelper} the resolver
 */
const helperResolver = (options) => {
	let resolver = helperResolvers.get(options);

	if (!resolver) {
		resolver = (callee, context) => {
			const resolved = resolveExpression(
				callee,
				/** @type {ModuleInfo} */ (context),
				options,
				0,
			);

			return resolved.type === "function"
				? { fn: resolved.node, context: resolved.module }
				: undefined;
		};
		helperResolvers.set(options, resolver);
	}

	return resolver;
};

/**
 * Properties the parents of a class give its instances.
 * @param {ClassNode} classNode class
 * @param {ModuleInfo} module module it is in
 * @param {ResolveOptions} options options
 * @param {Scope.Scope=} scope scope of the class, for a class in the linted file
 * @returns {ParentShape} the inherited properties, or `{ known: false }` when a parent cannot be read
 */
const inheritedShape = (classNode, module, options, scope) => {
	/** @type {Set<string>} */
	const properties = new Set();
	/** @type {Set<string>} */
	const own = new Set();
	const seen = new Set([classNode]);

	/** @type {Resolved} */
	let parent = resolveSuperClass(classNode, module, options, scope);

	for (let depth = 0; ; depth++) {
		if (parent.type === "null") return { known: true, properties, own };
		if (parent.type === "builtin") {
			for (const name of BUILTINS[parent.name]) {
				properties.add(name);
				own.add(name);
			}
			return { known: true, properties, own };
		}
		if (parent.type !== "class" || depth >= options.maxDepth) {
			return { known: false };
		}
		if (seen.has(parent.node)) return { known: false };

		seen.add(parent.node);

		const { accessors } = classMembers(parent.node.body);

		for (const name of ownProperties(
			parent.node.body,
			helperResolver(options),
			parent.module,
		)) {
			properties.add(name);
			// Assigning a getter or setter of the prototype adds nothing
			if (!accessors.has(name)) own.add(name);
		}

		parent = resolveSuperClass(parent.node, parent.module, options);
	}
};

export { helperResolver, inheritedShape, moduleOf, startFile };

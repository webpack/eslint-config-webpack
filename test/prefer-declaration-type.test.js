import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import { rule } from "../plugins/webpack/rules/prefer-declaration-type.js";

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
	languageOptions: { ecmaVersion: 2024, sourceType: "module" },
});

/**
 * @param {string} type the type as written
 * @param {string} kind `const`, `let` or `var`
 * @param {string} name the variable
 * @returns {import("eslint").RuleTester.TestCaseError} the reported error
 */
const error = (type, kind, name) => ({
	messageId: "preferDeclarationType",
	data: { type, kind, name },
});

ruleTester.run("prefer-declaration-type", rule, {
	valid: [
		"/** @type {Map<string, number> | null} */\nlet map = null;",
		// A narrowing cast is a real assertion
		"const module = /** @type {NormalModule} */ (dependency.module);",
		"const options = /** @type {Options} */ ({});",
		// Arguments, an alias or another class may narrow
		"const keys = /** @type {Set<SourceType>} */ (new Set(Object.keys(a)));",
		"const cache = /** @type {MergeCache} */ (new WeakMap());",
		"const map = /** @type {Set<string>} */ (new Map());",
		"const map = /** @type {MapLike<string>} */ (new Map());",
		"const map = /** @type {Map<string, number>} */ (new this.Map());",
		"const Map = Base;\nconst map = /** @type {Map<string, number>} */ (new Map());",
		"const object = /** @type {Record<string, number>} */ (Object.create(proto));",
		"const object = /** @type {Record<string, number>} */ (Object.create(null, {}));",
		"const object = /** @type {Record<string, number>} */ (Reflect.create(null));",
		"const Object = Base;\nconst object = /** @type {Record<string, number>} */ (Object.create(null));",
		"function f() {\n\tconst map = /** @type {Map<string, number> | null} */ (new Map());\n\treturn map;\n}",
		"const items = /** @type {Item[]} */ ([first]);",
		"let map = /** @type {Map<string, number>} */ (null);",
		"let value = /** @type {string} */ (undefined);",
		// The `${a}` is the linted code's own substitution
		// eslint-disable-next-line no-template-curly-in-string
		"const text = /** @type {Text} */ (`${a}`);",
		// `@type {const}` has no declaration form
		'const names = /** @type {const} */ (["a"]);',
		// The outer cast narrows what the inner one widened
		"let tree = /** @type {Tree} */ (/** @type {Tree | null} */ (null));",
		// A comment inside the parens has no clear place once they go
		"let map = /** @type {Map | null} */ (\n\t// note\n\tnull\n);",
		// The comment is more than one `@type` tag
		"let map = /** @type {Map | null} @see x */ (null);",
		"let map = /** Description */ (null);",
		"let a = /** @type {A | null} */ (null), b = 1;",
		"for (let i = /** @type {number | null} */ (null); ; ) {}",
		"/** @type {A | null} */\nlet a = /** @type {A | null} */ (null);",
		// TypeScript doesn't see a write in a callback, so it keeps `tree` `null`
		"let tree = /** @type {Tree | null} */ (null);\nrun(() => {\n\ttree = parse();\n});\nif (tree) tree.walk();",
		"let total = /** @type {number | null} */ (null) + 1;",
		// A named or branded type may not accept the literal
		"const id = /** @type {Id} */ (0);",
		'const id = /** @type {number & { __brand: "Id" }} */ (0);',
		"var name = /** @type {Name} */ (`a`);",
		'let kind = /** @type {"a" | "b"} */ ("c");',
		"let map = /** @type {{ a: string | null }} */ (null);",
		// The `|` belongs to the string literal type, not a union
		"const value = /** @type {'a|string|b'} */ ('x');",
		// eslint-disable-next-line no-template-curly-in-string
		"const value = /** @type {`prefix${`a|string|b`}`} */ ('x');",
		"function f() {\n\tconst value = /** @type {string[] | `none`} */ ([]);\n\treturn value;\n}",
		// The type is a newline; the value is a backslash and `n`
		"const value = /** @type {'\\n'} */ (\"\\\\n\");",
		"const value = /** @type {'\\n'} */ (`\\\\n`);",
		// A local `undefined` isn't the global value
		"function f(undefined) {\n\tlet x = /** @type {string | undefined} */ (undefined);\n}",
		// The inferred return type would narrow to `null`
		"function initialValue() {\n\tconst value = /** @type {number | null} */ (null);\n\treturn value;\n}",
		"const get = () => {\n\tlet value = /** @type {string=} */ (undefined);\n\treturn { value };\n};",
	],
	invalid: [
		{
			code: "const map = /** @type {Map<string, number>} */ (new Map());",
			output: "/** @type {Map<string, number>} */\nconst map = new Map();",
			errors: [error("Map<string, number>", "const", "map")],
		},
		{
			code: "let seen = /** @type {WeakSet<object> | undefined} */ (new WeakSet());",
			output:
				"/** @type {WeakSet<object> | undefined} */\nlet seen = new WeakSet();",
			errors: [error("WeakSet<object> | undefined", "let", "seen")],
		},
		{
			code: "const error = /** @type {Error} */ (new Error());",
			output: "/** @type {Error} */\nconst error = new Error();",
			errors: [error("Error", "const", "error")],
		},
		{
			code: "const object = /** @type {Record<string, number>} */ (Object.create(null));",
			output:
				"/** @type {Record<string, number>} */\nconst object = Object.create(null);",
			errors: [error("Record<string, number>", "const", "object")],
		},
		{
			// A type that isn't a union doesn't narrow, so returning it is safe
			code: "function f() {\n\tconst list = /** @type {Item[]} */ ([]);\n\treturn list;\n}",
			output:
				"function f() {\n\t/** @type {Item[]} */\n\tconst list = [];\n\treturn list;\n}",
			errors: [error("Item[]", "const", "list")],
		},
		{
			code: "let size = /** @type {number | undefined} */ (0);",
			output: "/** @type {number | undefined} */\nlet size = 0;",
			errors: [error("number | undefined", "let", "size")],
		},
		{
			code: 'let mode = /** @type {"a|b" | "c"} */ ("a|b");',
			output: '/** @type {"a|b" | "c"} */\nlet mode = "a|b";',
			errors: [error('"a|b" | "c"', "let", "mode")],
		},
		{
			code: "let flag = /** @type {boolean | null} */ (false);",
			output: "/** @type {boolean | null} */\nlet flag = false;",
			errors: [error("boolean | null", "let", "flag")],
		},
		{
			code: "let mode = /** @type {'a' | 'b'} */ ('a');",
			output: "/** @type {'a' | 'b'} */\nlet mode = 'a';",
			errors: [error("'a' | 'b'", "let", "mode")],
		},
		{
			code: "let value = /** @type {any} */ (1);",
			output: "/** @type {any} */\nlet value = 1;",
			errors: [error("any", "let", "value")],
		},
		{
			code: "let origins = /** @type {?Map<Module, Module | null>} */ (null);",
			output: "/** @type {?Map<Module, Module | null>} */\nlet origins = null;",
			errors: [error("?Map<Module, Module | null>", "let", "origins")],
		},
		{
			code: "function f() {\n\tlet map = /** @type {Map | null} */ (null);\n\tmap = new Map();\n}",
			output:
				"function f() {\n\t/** @type {Map | null} */\n\tlet map = null;\n\tmap = new Map();\n}",
			errors: [error("Map | null", "let", "map")],
		},
		{
			code: 'let hostType = /** @type {"html" | "js"} */ ("js");',
			output: '/** @type {"html" | "js"} */\nlet hostType = "js";',
			errors: [error('"html" | "js"', "let", "hostType")],
		},
		{
			code: "let value = /** @type {string | undefined} */ (undefined);",
			output: "/** @type {string | undefined} */\nlet value = undefined;",
			errors: [error("string | undefined", "let", "value")],
		},
		{
			code: "let value = /** @type {string=} */ (undefined);",
			output: "/** @type {string=} */\nlet value = undefined;",
			errors: [error("string=", "let", "value")],
		},
		{
			code: "const list = /** @type {Item[]} */ ([]);",
			output: "/** @type {Item[]} */\nconst list = [];",
			errors: [error("Item[]", "const", "list")],
		},
		{
			code: "var name = /** @type {string | null} */ (`a`);",
			output: "/** @type {string | null} */\nvar name = `a`;",
			errors: [error("string | null", "var", "name")],
		},
		{
			code: 'export const KIND = /** @type {"local"} */ ("local");',
			output: '/** @type {"local"} */\nexport const KIND = "local";',
			errors: [error('"local"', "const", "KIND")],
		},
		{
			code: "let pattern = /** @type {{ a: { b: RegExp } } | null} */ (\n\tnull\n);",
			output: "/** @type {{ a: { b: RegExp } } | null} */\nlet pattern = null;",
			errors: [error("{ a: { b: RegExp } } | null", "let", "pattern")],
		},
		{
			// A write in the same function stays visible to TypeScript
			code: "let count = /** @type {number | null} */ (null);\ncount = 1;",
			output: "/** @type {number | null} */\nlet count = null;\ncount = 1;",
			errors: [error("number | null", "let", "count")],
		},
		{
			// No line of its own to put the type on: reported without a fix
			code: "a(); let map = /** @type {Map | null} */ (null);",
			output: null,
			errors: [error("Map | null", "let", "map")],
		},
	],
});

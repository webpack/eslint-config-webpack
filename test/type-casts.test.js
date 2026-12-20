import path from "node:path";
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { rule as noUnnecessaryTypeAssertion } from "../plugins/webpack/rules/no-unnecessary-type-assertion.js";
import { rule as preferDeclarationType } from "../plugins/webpack/rules/prefer-declaration-type.js";

RuleTester.describe = describe;
RuleTester.it = it;

const fixtures = path.join(import.meta.dirname, "fixtures/type-casts");

// The project includes `file.js`; the project service opens it with each
// case's code, never reading the empty file on disk
const ruleTester = new RuleTester({
	languageOptions: {
		ecmaVersion: 2024,
		sourceType: "module",
		parser: tseslint.parser,
		parserOptions: {
			projectService: true,
			tsconfigRootDir: fixtures,
		},
	},
});

const filename = path.join(fixtures, "file.js");

/**
 * @param {string} code the case's code
 * @returns {{ code: string, filename: string }} the case, linted as `file.js`
 */
const valid = (code) => ({ code, filename });

const classes = "class A {}\nclass B extends A {\n\tb() {}\n}\n";

// A method's parameter makes `Box` bivariant, so `Box<string>` and
// `Box<"a">` are assignable both ways
const box =
	"/** @template T */\nclass Box {\n\t/** @param {T} value the value */\n\tset(value) {}\n}\n/** @type {Box<string>} */\nconst box = new Box();\n";

ruleTester.run("no-unnecessary-type-assertion", noUnnecessaryTypeAssertion, {
	valid: [
		valid("const a = 1;\nconst b = /** @type {string | number} */ (a);"),
		valid(`${classes}const b = new B();\nconst a = /** @type {A} */ (b);`),
		valid(
			"/** @type {any} */\nconst a = 1;\nconst b = /** @type {any} */ (a);",
		),
		valid('const names = /** @type {const} */ (["a"]);'),
		// The cast types what the expression infers from its context
		valid("const set = /** @type {Set<string>} */ (new Set());"),
		valid("const object = /** @type {{ a: number }} */ ({ a: 1 });"),
		// Without the cast the loop variable's type would depend on itself
		valid(
			"/** @type {number} */\nlet n = 1;\nfor (;;) {\n\tconst m = /** @type {number} */ (n);\n\tn = m;\n}",
		),
		// The extra parens don't stop the loop variable depending on the cast
		valid(
			"/** @typedef {{ next: Link | null }} Link */\n/** @type {Link | null} */\nlet n = { next: null };\nwhile (n) {\n\tconst m = (/** @type {Link | null} */ (n.next));\n\tn = m;\n}",
		),
		// The comment types the assigned name, not the parenthesized value
		valid("let x = 1;\n/** @type {number} */\nx = (x);"),
	],
	invalid: [
		{
			code: "/** @type {number} */\nlet n = 1;\nconst m = /** @type {number} */ /* keep */ (n);",
			filename,
			output: "/** @type {number} */\nlet n = 1;\nconst m = /* keep */ (n);",
			errors: [
				{ messageId: "unnecessaryTypeAssertion", data: { type: "number" } },
			],
		},
		{
			// The line break ends the `return`: removing it would return `n`
			code: "/** @param {number} n a number */\nfunction f(n) {\n\treturn /** @type {number} */\n\t(n);\n}",
			filename,
			output:
				"/** @param {number} n a number */\nfunction f(n) {\n\treturn \n\t(n);\n}",
			errors: [
				{ messageId: "unnecessaryTypeAssertion", data: { type: "number" } },
			],
		},
		{
			// A line break inside the comment is kept the same way
			code: "/** @param {number} n a number */\nfunction f(n) {\n\treturn /**\n\t * @type {number}\n\t */ (n);\n}",
			filename,
			output:
				"/** @param {number} n a number */\nfunction f(n) {\n\treturn \n\n(n);\n}",
			errors: [
				{ messageId: "unnecessaryTypeAssertion", data: { type: "number" } },
			],
		},
		{
			// The directive stays on its own line, covering what it covered
			code: "/** @type {number} */\nlet n = 1;\nconst m = /** @type {number} */\n\t// eslint-disable-line no-unused-vars\n\t(n);",
			filename,
			output:
				"/** @type {number} */\nlet n = 1;\nconst m = \n\t// eslint-disable-line no-unused-vars\n\t(n);",
			errors: [
				{ messageId: "unnecessaryTypeAssertion", data: { type: "number" } },
			],
		},
		{
			code: "/** @type {number} */\nlet n = 1;\nconst m = /** @type {number} */ (n);",
			filename,
			output: "/** @type {number} */\nlet n = 1;\nconst m = (n);",
			errors: [
				{ messageId: "unnecessaryTypeAssertion", data: { type: "number" } },
			],
		},
		{
			code: `${classes}const b = new B();\nconst c = /** @type {B} */ (b).b;`,
			filename,
			output: `${classes}const b = new B();\nconst c = (b).b;`,
			errors: [{ messageId: "unnecessaryTypeAssertion", data: { type: "B" } }],
		},
	],
});

/**
 * @param {string} code the case's code
 * @param {string} output the code once fixed
 * @param {string} type the cast's type
 * @param {string} kind `const`, `let` or `var`
 * @param {string} name the variable
 * @returns {import("eslint").RuleTester.InvalidTestCase} the case
 */
const moved = (code, output, type, kind, name) => ({
	code,
	filename,
	output,
	errors: [{ messageId: "preferDeclarationType", data: { type, kind, name } }],
});

ruleTester.run(
	"prefer-declaration-type with type information",
	preferDeclarationType,
	{
		valid: [
			// A narrowing cast is a real assertion
			valid(`${classes}const a = new A();\nconst b = /** @type {B} */ (a);`),
			valid(`${box}const narrowed = /** @type {Box<"a">} */ (box);`),
			valid('const names = /** @type {const} */ (["a"]);'),
			valid("let a = /** @type {number | null} */ (\n\t// note\n\tnull\n);"),
			valid(
				"/** @type {number | null} */\nlet a = /** @type {number | null} */ (null);",
			),
			// The declaration would reject the excess property
			valid("const object = /** @type {{ a: number }} */ ({ a: 1, b: 2 });"),
			// The declared union narrows to `null`: `a` would be `never` below
			valid(
				`${classes}let a = /** @type {A | null} */ (null);\nrun(() => {\n\ta = new A();\n});\nif (a) a.constructor;\n/** @param {() => void} f callback */\nfunction run(f) {}`,
			),
			// The exported typedef would narrow to `{ value: null }`
			valid(
				"export {};\nconst seed = null;\nconst value = /** @type {number | null} */ (seed);\nconst holder = { value };\n/** @typedef {typeof holder} Holder */",
			),
			// The re-exported binding would narrow to `{ value: null }`
			valid(
				"const seed = null;\nconst value = /** @type {number | null} */ (seed);\nconst holder = { value };\nexport { holder };",
			),
			// A script's top-level names are globals other files can write
			valid(
				"const seed = null;\nconst value = /** @type {number | null} */ (seed);\nconst holder = { value };",
			),
			// `@ts-nocheck` hides the error the move would add
			valid(
				"// @ts-nocheck\nlet a = /** @type {number | null} */ (null);\nrun(() => {\n\ta = 1;\n});\nif (a) a.toFixed();\n/** @param {() => void} f callback */\nfunction run(f) {}",
			),
			// The fix would delete the directive between the cast and its parens
			valid(
				"const a = /** @type {number | null} */ /* eslint-disable-line no-unused-vars */ (1);",
			),
			// The inferred return type would narrow to `null`
			valid(
				"function f() {\n\tconst value = /** @type {number | null} */ (null);\n\treturn value;\n}",
			),
		],
		invalid: [
			moved(
				`${classes}const b = new B();\nconst a = /** @type {A} */ (b);`,
				`${classes}const b = new B();\n/** @type {A} */\nconst a = b;`,
				"A",
				"const",
				"a",
			),
			moved(
				"const set = /** @type {Set<string>} */ (new Set());",
				"/** @type {Set<string>} */\nconst set = new Set();",
				"Set<string>",
				"const",
				"set",
			),
			moved(
				"const object = /** @type {{ a?: number }} */ ({});",
				"/** @type {{ a?: number }} */\nconst object = {};",
				"{ a?: number }",
				"const",
				"object",
			),
			moved(
				"let a = /** @type {number | null} */ (null);\na = 1;",
				"/** @type {number | null} */\nlet a = null;\na = 1;",
				"number | null",
				"let",
				"a",
			),
			moved(
				"var pair = /** @type {[number, number]} */ ((0, [1, 2]));",
				"/** @type {[number, number]} */\nvar pair = (0, [1, 2]);",
				"[number, number]",
				"var",
				"pair",
			),
			// Not on a line of its own, so no fix
			{
				code: "if (true) { let a = /** @type {number | null} */ (null); a = 1; }",
				filename,
				output: null,
				errors: [
					{
						messageId: "preferDeclarationType",
						data: { type: "number | null", kind: "let", name: "a" },
					},
				],
			},
			// The outer cast stays (the return type would narrow), the inner one moves
			moved(
				'function f() {\n\tconst value = /** @type {number | null} */ (\n\t\t(() => {\n\t\t\tconst inner = /** @type {string | number} */ ("a");\n\t\t\treturn null;\n\t\t})()\n\t);\n\treturn value;\n}',
				'function f() {\n\tconst value = /** @type {number | null} */ (\n\t\t(() => {\n\t\t\t/** @type {string | number} */\n\t\t\tconst inner = "a";\n\t\t\treturn null;\n\t\t})()\n\t);\n\treturn value;\n}',
				"string | number",
				"const",
				"inner",
			),
		],
	},
);

const uncheckedFixtures = path.join(
	import.meta.dirname,
	"fixtures/type-casts-unchecked",
);

new RuleTester({
	languageOptions: {
		ecmaVersion: 2024,
		sourceType: "module",
		parser: tseslint.parser,
		parserOptions: {
			projectService: true,
			tsconfigRootDir: uncheckedFixtures,
		},
	},
}).run("prefer-declaration-type without `checkJs`", preferDeclarationType, {
	valid: [
		// The move is checked as if `checkJs` were on: `a` would be `never` below
		{
			code: "let a = /** @type {number | null} */ (null);\nrun(() => {\n\ta = 1;\n});\nif (a) a.toFixed();\n/** @param {() => void} f callback */\nfunction run(f) {}",
			filename: path.join(uncheckedFixtures, "file.js"),
		},
	],
	invalid: [],
});

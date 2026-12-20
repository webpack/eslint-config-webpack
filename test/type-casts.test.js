import path from "node:path";
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { rule as noUnnecessaryTypeAssertion } from "../plugins/webpack/rules/no-unnecessary-type-assertion.js";
import { rule as preferDeclarationType } from "../plugins/webpack/rules/prefer-declaration-type.js";

RuleTester.describe = describe;
RuleTester.it = it;

const fixtures = path.join(import.meta.dirname, "fixtures/type-casts");

// The project includes `file.js`; the parser reads each case's code in its place
const ruleTester = new RuleTester({
	languageOptions: {
		ecmaVersion: 2024,
		sourceType: "module",
		parser: tseslint.parser,
		parserOptions: {
			project: "./tsconfig.json",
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
		// The comment types the assigned name, not the parenthesized value
		valid("let x = 1;\n/** @type {number} */\nx = (x);"),
	],
	invalid: [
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

ruleTester.run(
	"prefer-declaration-type with type information",
	preferDeclarationType,
	{
		valid: [
			// A narrowing cast is a real assertion
			valid(`${classes}const a = new A();\nconst b = /** @type {B} */ (a);`),
			// A declared union would narrow to the initializer's type
			valid(
				`${classes}const b = new B();\nconst a = /** @type {A | null} */ (b);`,
			),
			// The declaration would check the object literal's excess properties
			valid(`${classes}const a = /** @type {A} */ ({ a: 1 });`),
			valid(`${box}const narrowed = /** @type {Box<"a">} */ (box);`),
			valid(
				`${classes}/** @param {boolean} c a condition */\nfunction f(c) {\n\tconst a = /** @type {A} */ (c ? { a: 1 } : new B());\n}`,
			),
			valid("const list = /** @type {{ a: number }[]} */ ([{ a: 1, b: 2 }]);"),
			valid(
				"const base = { a: 1, b: 2 };\nconst object = /** @type {{ a: number }} */ ({ ...base });",
			),
			valid(
				`${classes}const b = new B();\nlet a = /** @type {A} */ (b);\nrun(() => {\n\ta = new A();\n});\n/** @param {() => void} f callback */\nfunction run(f) {}`,
			),
		],
		invalid: [
			{
				code: "const object = /** @type {{ a?: number }} */ ({});",
				filename,
				output: "/** @type {{ a?: number }} */\nconst object = {};",
				errors: [
					{
						messageId: "preferDeclarationType",
						data: { type: "{ a?: number }", kind: "const", name: "object" },
					},
				],
			},
			{
				code: "const record = /** @type {Record<string, number>} */ ({ a: 1 });",
				filename,
				output:
					"/** @type {Record<string, number>} */\nconst record = { a: 1 };",
				errors: [
					{
						messageId: "preferDeclarationType",
						data: {
							type: "Record<string, number>",
							kind: "const",
							name: "record",
						},
					},
				],
			},
			{
				code: `${classes}/** @param {A | undefined} x a value */\nfunction f(x) {\n\tconst list = /** @type {A[]} */ ([x || new B()]);\n}`,
				filename,
				output: `${classes}/** @param {A | undefined} x a value */\nfunction f(x) {\n\t/** @type {A[]} */\n\tconst list = [x || new B()];\n}`,
				errors: [
					{
						messageId: "preferDeclarationType",
						data: { type: "A[]", kind: "const", name: "list" },
					},
				],
			},
			{
				code: `${classes}const b = new B();\nconst a = /** @type {A} */ (b);`,
				filename,
				output: `${classes}const b = new B();\n/** @type {A} */\nconst a = b;`,
				errors: [
					{
						messageId: "preferDeclarationType",
						data: { type: "A", kind: "const", name: "a" },
					},
				],
			},
			{
				code: "/** @param {string | number} value a value */\nfunction f(value) {\n\tconst copy = /** @type {string | number} */ (value);\n}",
				filename,
				output:
					"/** @param {string | number} value a value */\nfunction f(value) {\n\t/** @type {string | number} */\n\tconst copy = value;\n}",
				errors: [
					{
						messageId: "preferDeclarationType",
						data: { type: "string | number", kind: "const", name: "copy" },
					},
				],
			},
		],
	},
);

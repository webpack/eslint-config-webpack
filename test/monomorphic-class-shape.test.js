import path from "node:path";
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import { rule } from "../plugins/performance/rules/monomorphic-class-shape.js";

RuleTester.describe = describe;
RuleTester.it = it;

const __dirname = import.meta.dirname;
const fixtures = path.join(__dirname, "fixtures/monomorphic-class-shape");

/**
 * @param {"late" | "conditional"} messageId message
 * @param {string} name property name
 * @param {string} output code after the suggestion
 * @returns {import("eslint").RuleTester.TestCaseError} expected error
 */
const error = (messageId, name, output) => ({
	messageId,
	data: { name },
	suggestions: [{ messageId: "initialize", data: { name }, output }],
});

const ruleTester = new RuleTester({
	languageOptions: { ecmaVersion: 2024, sourceType: "module" },
});

const commonjs = new RuleTester({
	languageOptions: { ecmaVersion: 2024, sourceType: "commonjs" },
});

ruleTester.run("monomorphic-class-shape", rule, {
	valid: [
		// Constructor and fields
		"class A { constructor() { this.a = 1; } set() { this.a = 2; } }",
		"class A { a; b = 1; set() { this.a = 1; this.b = 2; } }",
		"class A { constructor() { this.a = undefined; if (x) this.a = 1; } }",
		"class A { constructor(x) { this.a = x ? 1 : 2; } }",
		"class A { constructor() { [this.a, this.b] = f(); } m() { this.b = 1; } }",
		"class A { constructor() { Object.assign(this, { a: 1 }); } m() { this.a = 2; } }",
		"class A { constructor() { this.count = 0; } m() { this.count++; } }",
		"class A { constructor() { this['a-b'] = 1; } m() { this['a-b'] = 2; } }",
		// A method the constructor calls initializes for it
		"class A { constructor() { this.reset(); } reset() { this.a = 1; } m() { this.a = 2; } }",
		// A `throw` drops the instance: the rest of the constructor still runs on every kept path
		"class A { constructor(x) { if (!x) throw new Error(); this.a = x; } }",
		// Both sides of an `if`/`else` create the same properties in the same order
		"class A { constructor(c, r) { if (r) { this.c = c; this.r = r; } else { this.c = null; this.r = c; } } }",
		"class A { constructor(x) { this.a = 0; if (x) { this.a = 1; this.b = 2; } else { this.b = 3; } } }",
		"class A { constructor(x) { if (x) this.init(1); else this.init(2); } init(v) { this.v = v; } }",
		"class A { constructor(x) { if (x) { this.a = 1; } else { this.a = 2; } this.b = 1; } m() { this.a = 3; } }",
		"class A { constructor(x) { if (x === 1) { this.a = 1; } else if (x === 2) { this.a = 2; } else { this.a = 3; } } }",
		"class A { constructor(x, y) { if (x) { if (y) { this.a = 1; } else { this.a = 2; } this.b = 1; } else { this.a = 3; this.b = 2; } } }",
		// A constructor returning another object drops `this` on that path
		"class A { constructor(x) { if (x) return new B(); this.a = 1; } }",
		// Assigning an accessor calls the setter
		"class A { constructor() { this._loc = undefined; } get loc() { return this._loc; } set loc(v) { this._loc = v; } m() { this.loc = 1; } }",
		"class A { set loc(v) {} } class B extends A { m() { this.loc = 1; } }",
		// Another `this`
		"class A { m() { function f() { this.a = 1; } return f; } }",
		"class A { static m() { this.a = 1; } }",
		"class A { static { this.a = 1; } }",
		"class A { m() { return class { constructor() { this.a = 1; } }; } }",
		// Dynamic keys and private fields cannot change the shape in a way the rule can see
		"class A { #a; m(key) { this[key] = 1; this.#a = 1; } }",
		// Parent in the same file
		"class A { constructor() { this.a = 1; } } class B extends A { m() { this.a = 2; } }",
		"const A = class { constructor() { this.a = 1; } }; class B extends A { m() { this.a = 2; } }",
		"function f() { class A { constructor() { this.a = 1; } } return class extends A { m() { this.a = 2; } }; }",
		// Built-in parents
		"class E extends Error { m() { this.message = 'x'; this.stack = ''; } }",
		// A parent that cannot be read may create any property
		"class A extends mixin(B) { m() { this.a = 1; } }",
		"import B from 'missing-package'; class A extends B { m() { this.a = 1; } }",
		"function f(B) { return class extends B { m() { this.a = 1; } }; }",
		// Options
		{
			code: "class A { m() { this._cache = 1; } }",
			options: [{ ignoreProperties: ["^_"] }],
		},
		{
			code: "class A { get lazy() { return (this.value = 1); } }",
			options: [{ ignoreMethods: ["^lazy$"] }],
		},
		{
			code: "class A { constructor() { if (x) this.a = 1; } }",
			options: [{ checkConditional: false }],
		},
		{
			code: "class A { constructor() { this.a = 1; } m() { delete this.a; } }",
			options: [{ checkDelete: false }],
		},
		// `Object.defineProperty`: a new accessor with shared functions, or a
		// data property, keeps the instance fast
		"const g = () => 1; class A { constructor() { this.a = 1; Object.defineProperty(this, 'x', { get: g, configurable: true }); } }",
		"const D = { get() { return 1; } }; class A { constructor() { Object.defineProperty(this, 'x', D); } }",
		"class A { constructor() { this.x = 1; Object.defineProperty(this, 'x', { value: 2, enumerable: false }); } }",
		"class A { constructor() { Object.defineProperty(this, 'x', { value: 1, writable: true }); } m() { this.x = 2; } }",
		"class A { constructor() { Object.defineProperties(this, { x: { value: 1, writable: true } }); } m() { this.x = 2; } }",
		// A getter of the prototype is not a property of the instance
		"const g = () => 1; class A { get x() { return 1; } } class B extends A { constructor() { super(); Object.defineProperty(this, 'x', { get: g }); } }",
		{
			code: "class A { constructor() { this.x = 1; Object.defineProperty(this, 'x', { get() { return 1; } }); } }",
			options: [{ checkDefineProperty: false }],
		},
		// Functions the instance is passed to
		"function init(self) { self.a = 1; } class A { constructor() { init(this); } m() { this.a = 2; } }",
		"const init = (self, v = 1) => { self.a = v; }; class A { constructor() { init(this); } m() { this.a = 2; } }",
		"function init(x, self) { self.a = x; this.b = 1; } class A { constructor() { init(1, this); } m() { this.a = 2; } }",
		"function init(self) { if (self.x) { self.a = 1; } else { self.a = 2; } } class A { constructor() { init(this); } }",
		// Unknown functions are not followed
		"class A { constructor() { hooks.call(this); unknown(this); } }",
	],
	invalid: [
		{
			code: "class A { constructor() { this.a = 1; } m() { this.b = 2; } }",
			errors: [
				error(
					"late",
					"b",
					"class A { constructor() { this.b = undefined; this.a = 1; } m() { this.b = 2; } }",
				),
			],
		},
		{
			// A class without a constructor gets one
			code: "class A { m() { this.b = 2; } }",
			errors: [
				error(
					"late",
					"b",
					"class A { constructor() { this.b = undefined; } m() { this.b = 2; } }",
				),
			],
		},
		{
			code: "class A extends Error { m() { this.code = 'E'; } }",
			errors: [
				error(
					"late",
					"code",
					"class A extends Error { constructor(...args) { super(...args); this.code = undefined; } m() { this.code = 'E'; } }",
				),
			],
		},
		{
			// Reported once per property
			code: "class A { m() { this.b = 1; } n() { this.b = 2; this.c = 3; } }",
			errors: [
				{
					...error(
						"late",
						"b",
						"class A { constructor() { this.b = undefined; } m() { this.b = 1; } n() { this.b = 2; this.c = 3; } }",
					),
					line: 1,
					column: 17,
				},
				error(
					"late",
					"c",
					"class A { constructor() { this.c = undefined; } m() { this.b = 1; } n() { this.b = 2; this.c = 3; } }",
				),
			],
		},
		{
			code: "class A { get value() { return this._value ??= compute(); } }",
			errors: [
				error(
					"late",
					"_value",
					"class A { constructor() { this._value = undefined; } get value() { return this._value ??= compute(); } }",
				),
			],
		},
		{
			code: "class A { m() { this.count++; } }",
			errors: [
				error(
					"late",
					"count",
					"class A { constructor() { this.count = undefined; } m() { this.count++; } }",
				),
			],
		},
		{
			code: "class A { m() { Object.assign(this, { a: 1 }); } }",
			errors: [
				error(
					"late",
					"a",
					"class A { constructor() { this.a = undefined; } m() { Object.assign(this, { a: 1 }); } }",
				),
			],
		},
		{
			code: "class A { onChange = () => { this.changed = true; }; }",
			errors: [
				error(
					"late",
					"changed",
					"class A { constructor() { this.changed = undefined; } onChange = () => { this.changed = true; }; }",
				),
			],
		},
		{
			// Callbacks run after the constructor
			code: "class A { constructor(emitter) { emitter.on('x', () => { this.seen = true; }); } }",
			errors: [
				error(
					"late",
					"seen",
					"class A { constructor(emitter) { this.seen = undefined; emitter.on('x', () => { this.seen = true; }); } }",
				),
			],
		},
		{
			code: "const A = class { m() { this.b = 1; } };",
			errors: [
				error(
					"late",
					"b",
					"const A = class { constructor() { this.b = undefined; } m() { this.b = 1; } };",
				),
			],
		},
		{
			code: "class A { constructor() { this.a = 1; } } class B extends A { m() { this.b = 2; } }",
			errors: [
				error(
					"late",
					"b",
					"class A { constructor() { this.a = 1; } } class B extends A { constructor(...args) { super(...args); this.b = undefined; } m() { this.b = 2; } }",
				),
			],
		},
		{
			// An error has an own `cause` only when one is passed to its constructor
			code: "class E extends Error { restore(c) { this.cause = c; } }",
			errors: [
				error(
					"late",
					"cause",
					"class E extends Error { constructor(...args) { super(...args); this.cause = undefined; } restore(c) { this.cause = c; } }",
				),
			],
		},
		{
			code: "class A { constructor(x) { if (x) { this.a = 1; } } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (x) { this.a = 1; } } }",
				),
			],
		},
		{
			// Created in another order on each path
			code: "class A { constructor(x) { if (x) { this.a = 1; this.b = 2; } else { this.b = 2; this.a = 1; } } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (x) { this.a = 1; this.b = 2; } else { this.b = 2; this.a = 1; } } }",
				),
				error(
					"conditional",
					"b",
					"class A { constructor(x) { this.b = undefined; if (x) { this.a = 1; this.b = 2; } else { this.b = 2; this.a = 1; } } }",
				),
			],
		},
		{
			code: "class A { constructor(x) { x && (this.a = 1); this.b = x ? (this.c = 1) : 2; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; x && (this.a = 1); this.b = x ? (this.c = 1) : 2; } }",
				),
				error(
					"conditional",
					"c",
					"class A { constructor(x) { this.c = undefined; x && (this.a = 1); this.b = x ? (this.c = 1) : 2; } }",
				),
			],
		},
		{
			// Each side creates other properties
			code: "class A { constructor(x) { if (x) { this.a = 1; } else { this.b = 1; } } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (x) { this.a = 1; } else { this.b = 1; } } }",
				),
				error(
					"conditional",
					"b",
					"class A { constructor(x) { this.b = undefined; if (x) { this.a = 1; } else { this.b = 1; } } }",
				),
			],
		},
		{
			// One path of the chain misses `b`: all paths create `a` first
			code: "class A { constructor(x) { if (x === 1) { this.a = 1; this.b = 1; } else if (x === 2) { this.a = 2; } else { this.a = 3; this.b = 3; } } }",
			errors: [
				error(
					"conditional",
					"b",
					"class A { constructor(x) { this.b = undefined; if (x === 1) { this.a = 1; this.b = 1; } else if (x === 2) { this.a = 2; } else { this.a = 3; this.b = 3; } } }",
				),
			],
		},
		{
			// `a` comes after `b` on one path
			code: "class A { constructor(x) { if (x) { this.a = 1; this.b = 1; } else { this.b = 2; this.a = 2; } this.c = 1; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (x) { this.a = 1; this.b = 1; } else { this.b = 2; this.a = 2; } this.c = 1; } }",
				),
				error(
					"conditional",
					"b",
					"class A { constructor(x) { this.b = undefined; if (x) { this.a = 1; this.b = 1; } else { this.b = 2; this.a = 2; } this.c = 1; } }",
				),
			],
		},
		{
			// Returning `undefined` keeps `this`
			code: "class A { constructor(x) { if (!x) return undefined; this.a = 1; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (!x) return undefined; this.a = 1; } }",
				),
			],
		},
		{
			// A method is not a constructor: its `return` makes the rest conditional
			code: "class A { constructor(x) { this.init(x); } init(x) { if (x) return x; this.a = 1; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; this.init(x); } init(x) { if (x) return x; this.a = 1; } }",
				),
			],
		},
		{
			// After an early `return`
			code: "class A { constructor(x) { if (!x) return; this.a = 1; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (!x) return; this.a = 1; } }",
				),
			],
		},
		{
			code: "class A { constructor(list) { for (const x of list) this.last = x; } }",
			errors: [
				error(
					"conditional",
					"last",
					"class A { constructor(list) { this.last = undefined; for (const x of list) this.last = x; } }",
				),
			],
		},
		{
			code: "class A { constructor() { try { this.a = load(); } catch { this.a = null; } } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor() { this.a = undefined; try { this.a = load(); } catch { this.a = null; } } }",
				),
			],
		},
		{
			// Through a method the constructor calls
			code: "class A { constructor(x) { if (x) this.init(); } init() { this.a = 1; } }",
			errors: [
				error(
					"conditional",
					"a",
					"class A { constructor(x) { this.a = undefined; if (x) this.init(); } init() { this.a = 1; } }",
				),
			],
		},
		{
			code: "class A { constructor() { this.a = 1; } m() { delete this.a; } }",
			errors: [
				{
					messageId: "delete",
					data: { name: "a" },
					suggestions: [
						{
							messageId: "assignUndefined",
							output:
								"class A { constructor() { this.a = 1; } m() { this.a = undefined; } }",
						},
					],
				},
			],
		},
		{
			// `delete` is reported even when the parent cannot be read
			code: "class A extends mixin(B) { m() { return delete this.a; } }",
			errors: [{ messageId: "delete", suggestions: [] }],
		},
		// `Object.defineProperty` turning an own property into an accessor
		{
			code: "const g = () => 1; class A { constructor() { this.x = 1; Object.defineProperty(this, 'x', { get: g }); } }",
			errors: [{ messageId: "redefine", data: { name: "x" }, column: 86 }],
		},
		{
			code: "const g = () => 1; class A { x = 1; constructor() { Object.defineProperties(this, { x: { set: g } }); } }",
			errors: [{ messageId: "redefine", data: { name: "x" } }],
		},
		{
			code: "const g = () => 1; class A { constructor() { this.x = 1; } m() { Reflect.defineProperty(this, 'x', { get: g }); } }",
			errors: [{ messageId: "redefine", data: { name: "x" } }],
		},
		{
			code: "const g = () => 1; class E extends Error { constructor(m) { super(m); Object.defineProperty(this, 'stack', { get: g }); } }",
			errors: [{ messageId: "redefine", data: { name: "stack" } }],
		},
		{
			// Created on some paths only: still redefined on those
			code: "const g = () => 1; class A { constructor(v) { if (v) this.x = v; Object.defineProperty(this, 'x', { get: g }); } }",
			errors: [
				error(
					"conditional",
					"x",
					"const g = () => 1; class A { constructor(v) { this.x = undefined; if (v) this.x = v; Object.defineProperty(this, 'x', { get: g }); } }",
				),
				{ messageId: "redefine", data: { name: "x" } },
			],
		},
		// Getters and setters created for every instance
		{
			code: "class A { constructor() { Object.defineProperty(this, 'x', { get() { return 1; } }); } }",
			errors: [{ messageId: "accessorClosure", data: { name: "x" } }],
		},
		{
			code: "class A { constructor() { this.a = 1; Object.defineProperty(this, 'x', { set: (v) => {} }); } }",
			errors: [{ messageId: "accessorClosure", data: { name: "x" } }],
		},
		{
			code: "class A { constructor() { this.x = 1; Object.defineProperty(this, 'x', { get: function () { return 1; } }); } }",
			errors: [
				{ messageId: "redefine", data: { name: "x" } },
				{ messageId: "accessorClosure", data: { name: "x" } },
			],
		},
		// Functions the instance is passed to: reported at the call
		{
			code: "function wrap(error) { Object.defineProperty(error, 'details', { get() { return 1; } }); } class A { constructor() { this.details = undefined; wrap(this); } }",
			errors: [
				{ messageId: "accessorClosure", column: 144 },
				{ messageId: "redefine", column: 144 },
			],
		},
		{
			code: "function set(self) { self.b = 1; } class A { m() { set(this); } }",
			errors: [
				error(
					"late",
					"b",
					"function set(self) { self.b = 1; } class A { constructor() { this.b = undefined; } m() { set(this); } }",
				),
			],
		},
		{
			code: "function set(self) { self.b = 1; } class A { constructor(x) { if (x) set(this); } }",
			errors: [
				error(
					"conditional",
					"b",
					"function set(self) { self.b = 1; } class A { constructor(x) { this.b = undefined; if (x) set(this); } }",
				),
			],
		},
		{
			code: "function drop(self) { delete self.a; } class A { constructor() { this.a = 1; } m() { drop(this); } }",
			errors: [{ messageId: "delete", data: { name: "a" }, suggestions: [] }],
		},
	],
});

commonjs.run(
	"monomorphic-class-shape (parents in other CommonJS files)",
	rule,
	{
		valid: [
			{
				code: 'const Base = require("./Base"); class A extends Base { m() { this.fromBase = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				// A property the parent creates on some paths is reported in the parent only
				code: 'const Base = require("./Base"); class A extends Base { m() { this.conditionalInBase = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				// Two levels up
				code: 'const Middle = require("./Middle.js"); class A extends Middle { m() { this.fromBase = 2; this.fromMiddle = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				code: 'class A extends require("./Base") { m() { this.fromBase = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				code: 'const { Named, Dotted } = require("./named"); class A extends Named { m() { this.fromNamed = 2; } } class B extends Dotted { m() { this.fromDotted = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				code: 'const named = require("./named"); class A extends named.Named { m() { this.fromNamed = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				// Static members: `Class.Template = class …` and `static Inner = class …`
				code: 'const WithTemplate = require("./with-template"); class A extends WithTemplate.Template { m() { this.fromTemplate = 2; this.fromInner = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				code: 'const { WithStatic } = require("./with-template"); class A extends WithStatic.Inner { m() { this.fromStatic = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				code: "class B {} B.T = class { constructor() { this.x = 1; } }; class A extends B.T { m() { this.x = 2; } }",
				filename: path.join(fixtures, "index.js"),
			},
			{
				// `module.exports` is not a class the rule can read
				code: 'const Dynamic = require("./dynamic"); class A extends Dynamic { m() { this.anything = 1; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				// Not found
				code: 'const Missing = require("./missing"); class A extends Missing { m() { this.anything = 1; } }',
				filename: path.join(fixtures, "index.js"),
			},
			{
				// The parent creates it in a function in another file
				code: 'const HelperBase = require("./HelperBase"); class A extends HelperBase { m() { this.fromHelper = 2; } }',
				filename: path.join(fixtures, "index.js"),
			},
		],
		invalid: [
			{
				// A function in another file turns a property of the parent into an accessor
				code: 'const Base = require("./Base"); const wrap = require("./helper"); class A extends Base { constructor(e) { super(); wrap(this, e); } }',
				filename: path.join(fixtures, "index.js"),
				errors: [
					{ messageId: "redefine", data: { name: "fromBase" }, column: 116 },
					{
						messageId: "accessorClosure",
						data: { name: "details" },
						column: 116,
					},
				],
			},
			{
				code: 'const Base = require("./Base"); class A extends Base { m() { this.fromBase = 2; this.own = 1; } }',
				filename: path.join(fixtures, "index.js"),
				errors: [
					error(
						"late",
						"own",
						'const Base = require("./Base"); class A extends Base { constructor(...args) { super(...args); this.own = undefined; } m() { this.fromBase = 2; this.own = 1; } }',
					),
				],
			},
			{
				code: 'const Middle = require("./Middle.js"); class A extends Middle { m() { this.own = 1; } }',
				filename: path.join(fixtures, "index.js"),
				errors: [
					error(
						"late",
						"own",
						'const Middle = require("./Middle.js"); class A extends Middle { constructor(...args) { super(...args); this.own = undefined; } m() { this.own = 1; } }',
					),
				],
			},
			{
				code: 'const WithTemplate = require("./with-template"); class A extends WithTemplate.Template { m() { this.own = 1; } }',
				filename: path.join(fixtures, "index.js"),
				errors: [
					error(
						"late",
						"own",
						'const WithTemplate = require("./with-template"); class A extends WithTemplate.Template { constructor(...args) { super(...args); this.own = undefined; } m() { this.own = 1; } }',
					),
				],
			},
			{
				code: 'const { Named } = require("./named"); class A extends Named { m() { this.fromDotted = 1; } }',
				filename: path.join(fixtures, "index.js"),
				errors: [
					error(
						"late",
						"fromDotted",
						'const { Named } = require("./named"); class A extends Named { constructor(...args) { super(...args); this.fromDotted = undefined; } m() { this.fromDotted = 1; } }',
					),
				],
			},
		],
	},
);

ruleTester.run("monomorphic-class-shape (parents in other ES modules)", rule, {
	valid: [
		{
			code: 'import EsmBase from "./esm.mjs"; class A extends EsmBase { m() { this.fromField = 2; this.fromInit = 2; } }',
			filename: path.join(fixtures, "index.mjs"),
		},
		{
			code: 'import { EsmChild } from "./esm.mjs"; class A extends EsmChild { m() { this.fromField = 2; this.fromEsmChild = 2; } }',
			filename: path.join(fixtures, "index.mjs"),
		},
		{
			code: 'import { Renamed, Star } from "./reexport.mjs"; class A extends Renamed { m() { this.fromInit = 2; } } class B extends Star { m() { this.fromStar = 2; } }',
			filename: path.join(fixtures, "index.mjs"),
		},
		{
			code: 'import * as esm from "./esm.mjs"; class A extends esm.EsmChild { m() { this.fromEsmChild = 2; } }',
			filename: path.join(fixtures, "index.mjs"),
		},
		{
			// An ES module importing a CommonJS one gets `module.exports`
			code: 'import Base from "./Base.js"; class A extends Base { m() { this.fromBase = 2; } }',
			filename: path.join(fixtures, "index.mjs"),
		},
	],
	invalid: [
		{
			code: 'import { Renamed } from "./reexport.mjs"; class A extends Renamed { m() { this.fromStar = 1; } }',
			filename: path.join(fixtures, "index.mjs"),
			errors: [
				error(
					"late",
					"fromStar",
					'import { Renamed } from "./reexport.mjs"; class A extends Renamed { constructor(...args) { super(...args); this.fromStar = undefined; } m() { this.fromStar = 1; } }',
				),
			],
		},
		{
			code: 'import { Star } from "./reexport.mjs"; class A extends Star { m() { this.own = 1; } }',
			filename: path.join(fixtures, "index.mjs"),
			errors: [
				error(
					"late",
					"own",
					'import { Star } from "./reexport.mjs"; class A extends Star { constructor(...args) { super(...args); this.own = undefined; } m() { this.own = 1; } }',
				),
			],
		},
	],
});

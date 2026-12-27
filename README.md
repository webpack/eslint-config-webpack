[![npm][npm]][npm-url]
[![test][test]][test-url]
[![discussions](https://img.shields.io/github/discussions/webpack/webpack)](https://github.com/webpack/webpack/discussions)

<div align="center">
  <!-- replace with accurate logo e.g from https://worldvectorlogo.com/ -->
  <img width="200" height="200" alt="ESLint logo"
    src="https://cdn.worldvectorlogo.com/logos/eslint.svg">
  <a href="https://github.com/webpack/webpack">
    <img width="200" height="200" alt="webpack logo" src="https://webpack.js.org/assets/icon-square-big.svg">
  </a>
  <h1>ESLint Config Webpack</h1>
  <p>Provides Webpacks's eslint config as an extensible shared config.<p>
</div>

## Install

```bash
npm i -D eslint-config-webpack
```

## Usage

Webpack's eslint config contains all of our ESLint rules.

_In your eslint.config.js add ..._

```js
import { defineConfig } from "eslint/config";
import config from "eslint-config-webpack";

export default defineConfig([
	{
		extends: [config],
	},
]);
```

### TypeScript 7

typescript-eslint needs the compiler API of TypeScript 6, which TypeScript 7 no longer exposes.
This config bundles TypeScript 6.0 in its own `node_modules`, so your `tsc` stays on TypeScript 7.

When this config, the install of a dependency it resolves (such as `typescript-eslint`, linked workspace packages included) or a package they load requests `typescript` and would get TypeScript 7 or newer, it gets 6.0 instead: the bare `typescript`, and subpaths TypeScript 7 doesn't export, such as `typescript/lib/tsserverlibrary`.
Subpaths TypeScript 7 exports, such as `typescript/sync`, still load TypeScript 7.
Your own code and other tools, including their own installs of the same packages, keep loading your TypeScript 7, even in the ESLint process, unless they share an install this config loaded.
Worker threads that don't load this config themselves get no redirect.

This needs Node.js 22.15 or newer (`module.registerHooks`).
Import `eslint-config-webpack` before `typescript-eslint` in your ESLint config, so the redirect is in place before typescript-eslint loads.

### Prettier

The recommended config does not run Prettier: formatting every file again
inside ESLint is slow, and an editor already formats on save. Run Prettier
on its own, with the shared options:

```bash
npm i -D prettier
```

```js
// prettier.config.mjs
export { default } from "eslint-config-webpack/prettier-config.js";
```

Use `eslint-config-webpack/prettier-config-es5.js` instead for code that must
stay ES5 (trailing commas only where ES5 allows them).

```json
{
	"scripts": {
		"lint": "eslint --cache . && prettier --cache --check .",
		"fmt": "prettier --cache --write ."
	}
}
```

Run `lint` in CI, so unformatted code fails the build, and set your editor to
format on save with the Prettier extension. Files Prettier should skip go in
`.prettierignore`.

To report formatting as ESLint errors instead, as before, add the opt-in
`stylistic/prettier` config:

```js
import { defineConfig } from "eslint/config";
import config from "eslint-config-webpack";
import configs from "eslint-config-webpack/configs.js";

export default defineConfig([
	{
		extends: [config, configs["stylistic/prettier"]],
	},
]);
```

### Tests with `node:test`

If your `package.json` lists `jest` in `dependencies` or `devDependencies`, all recommended configs include `jest/recommended`. Otherwise, they include `node-test/recommended`.

`node-test/recommended` includes the recommended rules of [`eslint-node-test`](https://github.com/sindresorhus/eslint-node-test) for tests written with the built-in Node.js test runner, with the same choices as for Jest (`test` at the top level and `it` inside `describe`, lowercase titles except for `describe`, no commented-out tests; conditional assertions and `done` callbacks are allowed). Its rules only apply to files that import `node:test` (assertion rules also to files that import `node:assert`), so it needs no test file patterns. It can also be extended on its own:

```js
import { defineConfig } from "eslint/config";
import configs from "eslint-config-webpack/configs.js";

export default defineConfig([
	{
		extends: [configs["node-test/recommended"]],
	},
]);
```

### JSDoc `@import` tags

When `typescript` is installed, the `typescript/jsdoc` config of every recommended config checks JSDoc type imports and where a variable's type is written:

| Rule                              | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webpack/prefer-import-tag`       | `/** @import { Node } from "estree" */` instead of a `@typedef` that only aliases an `import()`, like `{import("estree").Node} Node` (autofixable). With `{ extension: "always" }` (set in `typescript/jsdoc`), a relative `@import` path also names its file with the extension: `"./Foo.js"`, not `"./Foo"`. With `{ inline: true }`, every `import()` in a JSDoc type is reported and the fix moves them all to `@import` tags; `{ typedefs: false }` leaves `@typedef` tags alone, for a module whose typedefs are its exports.                                                                                                                   |
| `webpack/no-duplicate-import-tag` | One `@import` per module in a file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `webpack/no-unused-import-tag`    | Every `@import` binding is referenced (autofixable).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `webpack/prefer-declaration-type` | `/** @type {Map \| null} */ let map = null;` instead of `let map = /** @type {Map \| null} */ (null);` (autofixable). Only casts of `null`, the global `undefined`, other literals and `[]` that the type visibly accepts are reported. A `let` a nested function assigns, or a union the function returns, keeps its cast: TypeScript would narrow it to the initializer. With type information (`typescript-eslint` with a project), it also reports a cast the type checker proves widening: the value fits the type, the type is not a union other than the value's own, and no object literal in the value could have a property the type lacks. |

### Performance

Every recommended config includes `performance/recommended`: rules that catch code
which is correct but slow. It can also be extended on its own:

```js
import { defineConfig } from "eslint/config";
import configs from "eslint-config-webpack/configs.js";

export default defineConfig([
	{
		extends: [configs["performance/recommended"]],
	},
]);
```

| Rule                                            | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `performance/no-case-insensitive-unicode-range` | No `i` flag on a regex with a character range past ASCII or a `\p{…}` escape. V8 case-folds each such range when it compiles the regex, about 0.1–0.4 ms per range; spell the ASCII letters in both cases (`a-zA-Z`) instead. Checks `new RegExp(…)` built from constants too.                                                                                                                                                                                                                                           |
| `performance/require-precompiled-schema`        | A precompiled check when validating options against a schema: `compiler.validate(schema, options, configuration, check)` in plugins, `this.getOptions(schema, check)` in loaders and `validate(schema, options, configuration, check)` from `schema-utils`. Without it `ajv` is loaded and compiles the schema on every start, about 150 ms for the first one; generate the check with `npx schema-utils precompile options.json`. Suggests passing `options.check.js` when it already exists next to a required schema. |

#### Class shapes

`performance/monomorphic-class-shape` is not in `performance/recommended`; enable it where hot classes live:

```js
import { defineConfig } from "eslint/config";
import config, { monomorphicCache } from "eslint-config-webpack";

export default defineConfig([
	{
		extends: [config],
	},
	{
		files: ["lib/**/*.js"],
		rules: {
			"performance/monomorphic-class-shape": "error",
		},
	},
	// Last, for `eslint --cache`: see below
	...monomorphicCache({ cwd: import.meta.dirname }),
]);
```

V8 gives every object a hidden class (its shape), from the properties it has and the order they were added in. While all instances of a class share one shape, property access is monomorphic and fast; once they differ, it becomes polymorphic or megamorphic. The rule reports:

- `this.x = …` (also `this.x++`, `Object.assign(this, { x })` and destructuring) in a method, getter, setter, arrow function field or callback, when the constructor and the class fields don't create `x`;
- `this.x = …` that the constructor runs on some paths only: in an `if` without `else`, a loop, a `try`, after an early `return`, in `&&`, `||` or `?:`. An `if`/`else` (or an `else if` chain) is fine when all its paths create the same properties in the same order;
- `delete this.x`; assign `undefined` instead.

The suggestions add `this.x = undefined;` first in the constructor (after `super()`), add a constructor when there is none, and replace `delete this.x` with `this.x = undefined`.

Properties created by a parent class count as created, also when the parent is in another file: `extends` is followed through `require()`, `import`, re-exports, `export *`, `module.exports = { … }`, `exports.x = …` and static members (`extends Dependency.Template`), and the import is resolved with `enhanced-resolve`, like webpack does. The files are parsed with the parser of the linted file. Methods the constructor calls as `this.init()` count as part of it, and assigning an accessor (`get`/`set`) calls its setter, so it adds no property. When a parent cannot be read (a mixin, a class in `node_modules`, a file that is not found), any property may come from it: only `delete` is reported then.

| Option              | Default | Description                                                                         |
| ------------------- | ------- | ----------------------------------------------------------------------------------- |
| `ignoreProperties`  | `[]`    | Regular expressions of property names not to report, e.g. `["^_cache"]`             |
| `ignoreMethods`     | `[]`    | Regular expressions of methods whose assignments are not checked, e.g. lazy getters |
| `checkConditional`  | `true`  | Report properties the constructor creates on some paths only                        |
| `checkDelete`       | `true`  | Report `delete this.x`                                                              |
| `followNodeModules` | `false` | Also read parent classes from `node_modules`                                        |
| `maxDepth`          | `10`    | How many parent classes (and re-exports) to follow                                  |

##### `eslint --cache`

ESLint caches the result of each file on its own: when only a parent class changes, `eslint --cache` would keep the old result of its subclasses. `monomorphicCache()` fixes that with ESLint's own APIs:

1. While linting, the rule writes, for each file, the files it read to find its parent classes and the paths it looked for but did not find, to `node_modules/.cache/eslint-config-webpack/monomorphic-class-shape` (or `cacheDirectory`). Without `monomorphicCache()` in the config, it writes nothing.
2. On every run, `monomorphicCache()` reads them and gives each file a setting with the hash of the current content of those files and of whether those paths exist.
3. ESLint reuses a cached result only for an unchanged configuration, so a file is linted again exactly when one of its parents changes, or when a file appears where its `extends` resolution looked.

Spread it last in `eslint.config.js`, with `cwd` set to the directory of the config file, so its `files` patterns match. On webpack, editing `lib/graph/Dependency.js` makes `eslint --cache` lint the 104 files whose classes extend it (directly or not) again, and nothing else.

### Webpack-specific configs

Three opt-in configs cover conventions only webpack's own repositories need.
They are not part of `recommended` — extend them explicitly:

```js
import { defineConfig } from "eslint/config";
import config from "eslint-config-webpack";
import configs from "eslint-config-webpack/configs.js";

export default defineConfig([
	{
		extends: [
			config,
			configs["webpack/special"],
			configs["webpack/schemas"],
			configs["webpack/types"],
		],
	},
]);
```

| Config             | Files                      | What it checks                                                                                                                                                                                                                                      |
| ------------------ | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webpack/special`  | source files               | `webpack/require-license-comment` — every file opens with the MIT license header.                                                                                                                                                                   |
| `webpack/schemas`  | `**/schemas/**/*.json`     | `webpack/valid-schema` — the JSON schema conventions webpack's declaration and validator generators rely on. `webpack/format-schema` — key order, and definitions kept in sync with the base schema (autofixable).                                  |
| `webpack/types`    | `**/lib/**/*.{js,mjs,cjs}` | `webpack/inherit-jsdoc` — an overriding method carries the JSDoc of the method it overrides (autofixable). `webpack/no-unnecessary-type-assertion` — no `/** @type {T} */ (value)` cast whose value already has exactly the type `T` (autofixable). |
| `webpack/comments` | source files               | `webpack/comment-length` — a plain comment spans at most three lines.                                                                                                                                                                               |

`webpack/valid-schema` accepts options for which keywords a schema may use.
`keywords` replaces the default set — webpack's own — outright, `allow` adds to
it and `disallow` removes from it:

```js
export default defineConfig([
	{
		extends: [configs["webpack/schemas"]],
		rules: {
			"webpack/valid-schema": [
				"error",
				{ allow: ["x-generator"], disallow: ["cli"] },
			],
		},
	},
]);
```

Every other check is unconditional. The rule reports a schema that uses a
keyword outside that set, puts anything next to a `$ref`, gives `type` more than one
value, uses `instanceof` without `tsType`, `absolutePath` off a string or
`properties` off a non-object, describes `properties` without
`additionalProperties`, nests or mis-sizes `oneOf`/`anyOf`/`allOf`, or leaves a
property without a description starting in uppercase and ending in a single dot.

`webpack/comment-length` caps how many lines one plain comment spans, so an
explanation that outgrows the code it sits above is split, cut or moved into the
JSDoc of what it describes. A run of `//` lines counts as one comment, and `max`
changes the limit:

```js
export default defineConfig([
	{
		files: ["lib/**/*.js", "test/**/*.js"],
		extends: [configs["webpack/comments"]],
		rules: {
			"webpack/comment-length": ["error", { max: 3 }],
		},
	},
]);
```

Three kinds of comment are exempt, because none of them is commentary on the
line below. A JSDoc block is a type contract and is multi-line by construction.
Every comment above the file's first statement documents the file, like the
license header — a `"use strict"` directive does not end that preamble. And a
`//` run opening with `WHY:` states why the code is shaped the way it is, which
is the one explanation that cannot be made shorter without losing it.

`webpack/inherit-jsdoc` and `webpack/no-unnecessary-type-assertion` need type
information, so `webpack/types` sets up
`@typescript-eslint/parser` with `projectService` — the project therefore needs
a `tsconfig.json` covering the linted files, and `typescript` installed. The
rule copies the base class method's JSDoc onto every override that is missing
it or has drifted from it, dropping `@abstract`. `stripTags` chooses which tags
are dropped:

```js
export default defineConfig([
	{
		extends: [configs["webpack/types"]],
		rules: {
			"webpack/inherit-jsdoc": [
				"error",
				{ stripTags: ["abstract", "virtual"] },
			],
		},
	},
]);
```

Getters, setters, static methods and methods overriding a declaration file (so
`Object.toString` or `Set.add`) are left alone. Inheritance is resolved through
the whole chain, so restoring a JSDoc that several classes deep an override
inherits takes more than one `--fix` run — repeat it until the tree stops
changing.

#### `eslint --cache` with type information

The rules that read types (`webpack/inherit-jsdoc`, `webpack/no-unnecessary-type-assertion` and `webpack/prefer-declaration-type`) depend on other files: when only a type in an imported file changes, `eslint --cache` would keep the old result of the files that use it. `typedCache()` fixes that the same way `monomorphicCache()` does:

1. While linting, each of these rules writes, once per TypeScript program, the files the program read, its `tsconfig.json` and the configurations it extends, and every `package.json` path above each file (one created later counts as a change), to `node_modules/.cache/eslint-config-webpack/types` (or `cacheDirectory`). Without `typedCache()` in the config, it writes nothing.
2. On every run, `typedCache()` reads them and gives the files matching `files` one setting with the hash of the current content of every recorded file.
3. So when any of them changes, every typed file is linted again; an unchanged project keeps every cached result.

```js
import { defineConfig } from "eslint/config";
import config, { typedCache } from "eslint-config-webpack";

export default defineConfig([
	config,
	// ...
	...typedCache({ cwd: import.meta.dirname, files: ["lib/**/*.js"] }),
]);
```

Spread it last, with `cwd` set to the directory of the config file and `files` set to the files linted with type information (by default, every file). The first run writes the records and the second run lints every typed file once more, as the setting appears. A file a program failed to resolve, or a new file a `tsconfig.json` `include` pattern now matches (such as an ambient declaration), is not recorded, so creating it is not seen until a recorded file changes. Two lint runs at once that share `cacheDirectory` can leave the older program's record in place, so run them one at a time or give each its own `cacheDirectory`.

[npm]: https://img.shields.io/npm/v/eslint-config-webpack.svg
[npm-url]: https://npmjs.com/package/eslint-config-webpack
[test]: https://github.com/webpack/eslint-config-webpack/actions/workflows/test.yml/badge.svg
[test-url]: https://github.com/webpack/eslint-config-webpack/actions/workflows/test.yml

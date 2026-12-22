# Changelog

## 5.5.0

### Minor Changes

- Add `typedCache()`, which makes `eslint --cache` lint typed files again when a file their TypeScript program read changes. (by [@alexander-akait](https://github.com/alexander-akait) in [#264](https://github.com/webpack/eslint-config-webpack/pull/264))

- Lint with a bundled TypeScript 6.0 when the project installs TypeScript 7, whose compiler API typescript-eslint can't use yet. (by [@alexander-akait](https://github.com/alexander-akait) in [#265](https://github.com/webpack/eslint-config-webpack/pull/265))

## 5.4.0

### Minor Changes

- Add `webpack/no-unnecessary-type-assertion` to `webpack/types`, and let `webpack/prefer-declaration-type` use type information to report more widening casts. (by [@alexander-akait](https://github.com/alexander-akait) in [#261](https://github.com/webpack/eslint-config-webpack/pull/261))

## 5.3.0

### Minor Changes

- Add `webpack/prefer-declaration-type`: type a variable on its declaration, not by casting its initializer. (by [@alexander-akait](https://github.com/alexander-akait) in [#255](https://github.com/webpack/eslint-config-webpack/pull/255))

## 5.2.0

### Minor Changes

- `jsdoc/no-restricted-syntax` reports the Closure nullable forms `?T`, `T?` and `!T`: write `T | null`, or `T`. (by [@alexander-akait](https://github.com/alexander-akait) in [#258](https://github.com/webpack/eslint-config-webpack/pull/258))

- Add `performance/monomorphic-class-shape` (not enabled by default): every property of `this` is created in the constructor or as a class field, on every path, and never deleted, so all instances of a class share one hidden class. Parent classes in other files are found with `enhanced-resolve` and read, and the new `monomorphicCache()` config makes `eslint --cache` lint a subclass again when one of its parents changes. (by [@alexander-akait](https://github.com/alexander-akait) in [#254](https://github.com/webpack/eslint-config-webpack/pull/254))

## 5.1.1

### Patch Changes

- Keep what an `eslint-disable` comment covers out of the `inline` fix of `webpack/prefer-import-tag`. (by [@alexander-akait](https://github.com/alexander-akait) in [#250](https://github.com/webpack/eslint-config-webpack/pull/250))

- Never bind an `inline` fix of `webpack/prefer-import-tag` to a lowercase JSDoc built-in name such as `regexp`. (by [@alexander-akait](https://github.com/alexander-akait) in [#249](https://github.com/webpack/eslint-config-webpack/pull/249))

## 5.1.0

### Minor Changes

- Add an `extension` option to `webpack/prefer-import-tag`; `"always"`, set in `typescript/jsdoc`, requires a relative `@import` path to name its file with the extension (`"./Foo.js"`, not `"./Foo"`) and autofixes it. (by [@alexander-akait](https://github.com/alexander-akait) in [#244](https://github.com/webpack/eslint-config-webpack/pull/244))

- Add `inline` and `typedefs` options to `webpack/prefer-import-tag`; `inline: true` reports every `import()` in a JSDoc type and autofixes the file to `@import` tags, and `typedefs: false` leaves `@typedef` tags alone. (by [@alexander-akait](https://github.com/alexander-akait) in [#246](https://github.com/webpack/eslint-config-webpack/pull/246))

## 5.0.2

### Patch Changes

- Disable broken rules. (by [@alexander-akait](https://github.com/alexander-akait) in [#242](https://github.com/webpack/eslint-config-webpack/pull/242))

## 5.0.1

### Patch Changes

- Fixed schema generation tag names. (by [@alexander-akait](https://github.com/alexander-akait) in [#240](https://github.com/webpack/eslint-config-webpack/pull/240))

## 5.0.0

### Major Changes

- Update ESLint to v10. (by [@alexander-akait](https://github.com/alexander-akait) in [#225](https://github.com/webpack/eslint-config-webpack/pull/225))

  Breaking changes:

  - requires `eslint` `>= 10.15.0` and Node.js `^22.13.0 || >= 24.0.0`
  - import rules now use `eslint-plugin-import-x`, rename `import/*` rule overrides and `eslint-disable` directives to `import-x/*` (e.g. `import/extensions` -> `import-x/extensions`)

### Minor Changes

- Enable more `unicorn` rules and `jsdoc/normalize-see-links`: (by [@alexander-akait](https://github.com/alexander-akait) in [#236](https://github.com/webpack/eslint-config-webpack/pull/236))

  - in every config: `consistent-conditional-object-spread`, `consistent-json-file-read`, `consistent-tuple-labels`, `no-accidental-bitwise-operator`, `no-duplicate-if-branches`, `no-duplicate-loops`, `no-incomplete-accessor-override`, `no-invalid-argument-count`, `no-invalid-file-input-accept`, `no-invalid-integrity`, `no-leading-empty-lines`, `no-mismatched-map-key`, `no-object-methods-with-collections`, `no-typeof-undefined`, `no-unreadable-iife`, `no-unused-iterator-helper`, `no-useless-concat`, `no-useless-recursion`, `no-useless-set-construction`, `prefer-set-size`, `switch-case-break-position`;
  - for the ECMAScript versions that have the API: `prefer-at` (ES2022), `prefer-url-can-parse` (ES2023), `prefer-group-by` and `prefer-promise-with-resolvers` (ES2024), `prefer-iterator-helpers`, `prefer-iterator-to-array` and `prefer-iterator-to-array-at-end` (ES2025), `prefer-promise-try` (ES2026, because Node.js 22 has no `Promise.try()`), `prefer-error-is-error` and `prefer-iterator-concat` (ES2026);
  - in `node/module`, when every Node.js version `engines.node` allows has `import.meta.dirname` (`^20.11.0 || >=21.2.0`): `prefer-import-meta-properties`.

- Enable `webpack/prefer-import-tag`, `webpack/no-duplicate-import-tag` and `webpack/no-unused-import-tag` in `typescript/jsdoc`, so every recommended config checks JSDoc `@import` tags when `typescript` is installed. `webpack/special` now only enables `webpack/require-license-comment`. (by [@alexander-akait](https://github.com/alexander-akait) in [#235](https://github.com/webpack/eslint-config-webpack/pull/235))

- Lint Markdown content, not only its code blocks. `markdown/recommended` now parses `**/*.md` with the GitHub-flavored Markdown language and enables the `@eslint/markdown` recommended rules, in the same ESLint run that lints the fenced code blocks. It also enables the `unicorn` rules that support Markdown and that we use for JavaScript (`no-abusive-eslint-disable`, `prefer-https`, `relative-url-style` with `"always"`), the Markdown-only `unicorn/no-empty-link-text` and `unicorn/no-javascript-url`, and reports unused `<!-- eslint-disable -->` comments as errors, as for JavaScript. (by [@alexander-akait](https://github.com/alexander-akait) in [#230](https://github.com/webpack/eslint-config-webpack/pull/230))

  The `browser/*`, `stylistic/*` and standalone `node/commonjs`, `node/module` and `node/dirty` configs now apply only to the JavaScript and TypeScript files the JavaScript config lints, so their rules and language options no longer reach Markdown files.

- Add the `node-test/recommended` config with the recommended rules of `eslint-node-test` for tests written with the built-in Node.js test runner, enabled in every recommended config. It makes the same choices as `jest/recommended` (`node-test/consistent-test-it`, `node-test/no-commented-tests`, `node-test/prefer-lowercase-title` except for `describe`, `node-test/no-unneeded-async-rejects-callback`; `node-test/no-conditional-assertion` and `node-test/no-done-callback` off). The rules only apply to files that import `node:test` (assertion rules also to files that import `node:assert`). (by [@alexander-akait](https://github.com/alexander-akait) in [#232](https://github.com/webpack/eslint-config-webpack/pull/232))

- Add the `performance/recommended` config with the `performance/no-case-insensitive-unicode-range` rule, enabled in every recommended config. (by [@alexander-akait](https://github.com/alexander-akait) in [#217](https://github.com/webpack/eslint-config-webpack/pull/217))

- Add the `performance/require-precompiled-schema` rule, enabled in every recommended config: options validated against a schema need a check precompiled with `schema-utils precompile`, in plugins (`compiler.validate`), loaders (`this.getOptions`) and direct `schema-utils` `validate` calls. (by [@alexander-akait](https://github.com/alexander-akait) in [#220](https://github.com/webpack/eslint-config-webpack/pull/220))

- Added markdown and json presets. (by [@alexander-akait](https://github.com/alexander-akait) in [#231](https://github.com/webpack/eslint-config-webpack/pull/231))

### Patch Changes

- Stop marking `webpack/require-license-comment` as fixable, since it has no fixer. (by [@alexander-akait](https://github.com/alexander-akait) in [#228](https://github.com/webpack/eslint-config-webpack/pull/228))

- Enable `unicorn/prefer-top-level-await` only for ECMAScript modules (`node/module`, `browser/recommended` and `browser/recommended-outdated-module`), so it no longer reports CommonJS files such as `.js` files in a package without `"type": "module"`, which can't use top-level `await`. (by [@alexander-akait](https://github.com/alexander-akait) in [#237](https://github.com/webpack/eslint-config-webpack/pull/237))

- Update `eslint-plugin-jsdoc` to `^65.5.0` and `@eslint-react/eslint-plugin` to `^5.30.5`. (by [@alexander-akait](https://github.com/alexander-akait) in [#229](https://github.com/webpack/eslint-config-webpack/pull/229))

## 4.15.0

### Minor Changes

- Move `prettier/prettier` out of the recommended configs into the opt-in `stylistic/prettier` config; run Prettier on its own instead. (by [@alexander-akait](https://github.com/alexander-akait) in [#212](https://github.com/webpack/eslint-config-webpack/pull/212))

### Patch Changes

- Turn off jsdoc rules that TypeScript already reports: `require-param-type`, `require-param-name`, `require-property-name` and `implements-on-classes`. (by [@alexander-akait](https://github.com/alexander-akait) in [#211](https://github.com/webpack/eslint-config-webpack/pull/211))

- Turn off `jsdoc/require-next-type`, `jsdoc/require-throws-type` and `jsdoc/require-yields-type`. (by [@alexander-akait](https://github.com/alexander-akait) in [#210](https://github.com/webpack/eslint-config-webpack/pull/210))

- Check `jsdoc/no-restricted-syntax` with one combined selector, so it lints faster. (by [@alexander-akait](https://github.com/alexander-akait) in [#208](https://github.com/webpack/eslint-config-webpack/pull/208))

## 4.14.0

### Minor Changes

- Add the `webpack/comment-length` rule and the `webpack/comments` config. (by [@alexander-akait](https://github.com/alexander-akait) in [#204](https://github.com/webpack/eslint-config-webpack/pull/204))

## 4.13.0

### Minor Changes

- Report a `minLength` other than 1 and a non-primitive `enum` value in `webpack/valid-schema`. (by [@alexander-akait](https://github.com/alexander-akait) in [#201](https://github.com/webpack/eslint-config-webpack/pull/201))

## 4.12.0

### Minor Changes

- Add the `webpack/inherit-jsdoc` rule and the `webpack/types` config. (by [@alexander-akait](https://github.com/alexander-akait) in [#198](https://github.com/webpack/eslint-config-webpack/pull/198))

- Add `webpack/prefer-import-tag`, `webpack/no-duplicate-import-tag` and `webpack/no-unused-import-tag`, which hold JSDoc type imports to a single `@import` per module with no unused bindings. (by [@avivkeller](https://github.com/avivkeller) in [#187](https://github.com/webpack/eslint-config-webpack/pull/187))

## 4.11.0

### Minor Changes

- Add the `webpack/format-schema` rule, porting `webpack/tooling`'s `format-schemas` with an ESLint auto-fix, and share one keyword table with `webpack/valid-schema` so `allOf` is no longer reported as unknown. (by [@alexander-akait](https://github.com/alexander-akait) in [#195](https://github.com/webpack/eslint-config-webpack/pull/195))

### Patch Changes

- Upgrade `@changesets/cli` to v3 so the release workflow works with `changesets/action` v2. (by [@alexander-akait](https://github.com/alexander-akait) in [#196](https://github.com/webpack/eslint-config-webpack/pull/196))

## 4.10.0

### Minor Changes

- Add the `webpack/valid-schema` rule and the `webpack/schemas` config, porting the checks from `webpack/tooling`'s `schemas-lint` and making the allowed keywords configurable. (by [@alexander-akait](https://github.com/alexander-akait) in [#192](https://github.com/webpack/eslint-config-webpack/pull/192))

## 4.9.6

### Patch Changes

- Set `reportUnusedDisableDirectives` to `"error"`. (by [@alexander-akait](https://github.com/alexander-akait) in [#146](https://github.com/webpack/eslint-config-webpack/pull/146))

- Ignore test module in `n/no-unsupported-features/node-builtins` rule. (by [@alexander-akait](https://github.com/alexander-akait) in [#157](https://github.com/webpack/eslint-config-webpack/pull/157))

- Respect minor `engines.node` versions when picking the ES feature set. The node-to-ES mapping now lives in `configs/utils/get-es-version-from-node.js` and uses `semver` ranges, so `>=7.6` lands on ES2017 (async/await) instead of ES2016, and `>=16.11` lands on ES2022 (`Object.hasOwn`) instead of older 16.x ranges that lack it. (by [@alexander-akait](https://github.com/alexander-akait) in [#156](https://github.com/webpack/eslint-config-webpack/pull/156))

## 4.9.5

### Patch Changes

- Update deps and enable useful rules. (by [@alexander-akait](https://github.com/alexander-akait) in [#139](https://github.com/webpack/eslint-config-webpack/pull/139))

## 4.9.4

### Patch Changes

- Update dependencies. (by [@alexander-akait](https://github.com/alexander-akait) in [#127](https://github.com/webpack/eslint-config-webpack/pull/127))

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [4.9.3](https://github.com/webpack/eslint-config-webpack/compare/v4.9.2...v4.9.3) (2026-02-02)

### Bug Fixes

- jest globals for browser and node envs ([#109](https://github.com/webpack/eslint-config-webpack/issues/109)) ([ad710ad](https://github.com/webpack/eslint-config-webpack/commit/ad710ad216c46390d62b04b47cb6ab9f7a25ffe6))

## [4.9.2](https://github.com/webpack/eslint-config-webpack/compare/v4.9.1...v4.9.2) (2026-02-02)

### Bug Fixes

- allow any variations of `expect` ([#108](https://github.com/webpack/eslint-config-webpack/issues/108)) ([c89c649](https://github.com/webpack/eslint-config-webpack/commit/c89c649519752dbf6453c7b42134fdc0ba932c84))

## [4.9.1](https://github.com/webpack/eslint-config-webpack/compare/v4.9.0...v4.9.1) (2026-01-24)

### Bug Fixes

- `jsdoc/type-formatting` setting for trailing comma ([#107](https://github.com/webpack/eslint-config-webpack/issues/107)) ([497e749](https://github.com/webpack/eslint-config-webpack/commit/497e749c6492f72ac3336c63be59991a0dcf0148))

## [4.9.0](https://github.com/webpack/eslint-config-webpack/compare/v4.8.5...v4.9.0) (2026-01-23)

### Features

- adding `jsdoc/type-formatting` rule ([#106](https://github.com/webpack/eslint-config-webpack/issues/106)) ([5a7fbcf](https://github.com/webpack/eslint-config-webpack/commit/5a7fbcff966629ff1e0bfb96d2f8b40489fcd0b0))

### Bug Fixes

- load react preset for preact ([#104](https://github.com/webpack/eslint-config-webpack/issues/104)) ([094e382](https://github.com/webpack/eslint-config-webpack/commit/094e382d290a46d0c4ed58c7bc30d3e6118a939c))

## [4.8.5](https://github.com/webpack/eslint-config-webpack/compare/v4.8.4...v4.8.5) (2026-01-20)

### Bug Fixes

- npm warning about typescript unmeet peer dep ([#103](https://github.com/webpack/eslint-config-webpack/issues/103)) ([d412226](https://github.com/webpack/eslint-config-webpack/commit/d41222643ca90b695b26312057f8ee69cb09493d))

## [4.8.4](https://github.com/webpack/eslint-config-webpack/compare/v4.8.3...v4.8.4) (2026-01-19)

### Bug Fixes

- files pattern for node configuration's ([#101](https://github.com/webpack/eslint-config-webpack/issues/101)) ([e2403b0](https://github.com/webpack/eslint-config-webpack/commit/e2403b0f866373a720b74b73da71512d85e4c657))
- improve some rules ([#102](https://github.com/webpack/eslint-config-webpack/issues/102)) ([e2ee202](https://github.com/webpack/eslint-config-webpack/commit/e2ee202a3826aee97db51f8b2b568edba5a76085))

## [4.8.3](https://github.com/webpack/eslint-config-webpack/compare/v4.8.2...v4.8.3) (2026-01-17)

### Bug Fixes

- fix files glob for jest configuration ([#100](https://github.com/webpack/eslint-config-webpack/issues/100)) ([eb7258c](https://github.com/webpack/eslint-config-webpack/commit/eb7258c2c6256c295272ee28611209f0d22b16d6))

## [4.8.2](https://github.com/webpack/eslint-config-webpack/compare/v4.8.1...v4.8.2) (2026-01-17)

### Bug Fixes

- adding react config to other recommendeds ([#99](https://github.com/webpack/eslint-config-webpack/issues/99)) ([7377760](https://github.com/webpack/eslint-config-webpack/commit/7377760887e3e6c2f301b80e4ff2227dc26e3bda))

## [4.8.1](https://github.com/webpack/eslint-config-webpack/compare/v4.8.0...v4.8.1) (2026-01-17)

### Bug Fixes

- always use ECMA modules for react files ([#98](https://github.com/webpack/eslint-config-webpack/issues/98)) ([c482d6d](https://github.com/webpack/eslint-config-webpack/commit/c482d6dce42aff2316855b0c8c6b352a70ae005f))

## [4.8.0](https://github.com/webpack/eslint-config-webpack/compare/v4.7.3...v4.8.0) (2026-01-17)

### Features

- added `eslint-plugin-react-hooks` plugin ([#96](https://github.com/webpack/eslint-config-webpack/issues/96)) ([d616e43](https://github.com/webpack/eslint-config-webpack/commit/d616e4398feeda79010e36807209d514335b4a55))
- use `dependencies` for eslint plugins instead `peerDependencies` ([#95](https://github.com/webpack/eslint-config-webpack/issues/95)) ([73ce999](https://github.com/webpack/eslint-config-webpack/commit/73ce999eb1fb87f0a72a6e035b758c633d006bef))

## [4.7.3](https://github.com/webpack/eslint-config-webpack/compare/v4.7.2...v4.7.3) (2025-12-15)

### Bug Fixes

- regression with `n/no-unsupported-features/es-syntax` rule and ES modules ([#94](https://github.com/webpack/eslint-config-webpack/issues/94)) ([fb4afb2](https://github.com/webpack/eslint-config-webpack/commit/fb4afb27ab501f0722b0c00e5c92a559b2560c8d))

## [4.7.2](https://github.com/webpack/eslint-config-webpack/compare/v4.7.1...v4.7.2) (2025-12-15)

### Bug Fixes

- always allow to user `error-cause` feature without errors ([#93](https://github.com/webpack/eslint-config-webpack/issues/93)) ([8605885](https://github.com/webpack/eslint-config-webpack/commit/8605885a722288dc2e2bc4c1836ef27cba96c4e0))

### [4.7.1](https://github.com/webpack/eslint-config-webpack/compare/v4.7.0...v4.7.1) (2025-12-15)

## Bug Fixes

- disable `unicorn/no-array-sort` rule for non supported ES versions ([#92](https://github.com/webpack/eslint-config-webpack/issues/92)) ([970d358](https://github.com/webpack/eslint-config-webpack/commit/970d358d9692c5c1ec50c83885d93e8799465a8e))

## [4.7.0](https://github.com/webpack/eslint-config-webpack/compare/v4.6.3...v4.7.0) (2025-12-15)

### Features

- new rules ([#91](https://github.com/webpack/eslint-config-webpack/issues/91)) ([76ea01f](https://github.com/webpack/eslint-config-webpack/commit/76ea01fb93bb5c782bec42078852135f306f096d))

## [4.6.3](https://github.com/webpack/eslint-config-webpack/compare/v4.6.2...v4.6.3) (2025-08-22)

### Bug Fixes

- typescript loading logic ([#90](https://github.com/webpack/eslint-config-webpack/issues/90)) ([a5018d6](https://github.com/webpack/eslint-config-webpack/commit/a5018d6038d2ed9a8adca6482939459b825c2d5d))

## [4.6.2](https://github.com/webpack/eslint-config-webpack/compare/v4.6.1...v4.6.2) (2025-08-22)

### Bug Fixes

- do not apply typescript preset without tsconfig ([#89](https://github.com/webpack/eslint-config-webpack/issues/89)) ([f883516](https://github.com/webpack/eslint-config-webpack/commit/f883516201d635ad9068d8bf6093ff8d0d3e8057))

## [4.6.1](https://github.com/webpack/eslint-config-webpack/compare/v4.6.0...v4.7.0) (2025-08-20)

### Bug Fixes

- allow to use any Node.js features and ECMA syntax in documentation ([#88](https://github.com/webpack/eslint-config-webpack/issues/88)) ([bb600e0](https://github.com/webpack/eslint-config-webpack/commit/bb600e06fba1f11d68de53edf7285526905fcdf2))

## [4.6.0](https://github.com/webpack/eslint-config-webpack/compare/v4.5.1...v4.6.0) (2025-08-12)

### Features

- new browsers configurations ([#86](https://github.com/webpack/eslint-config-webpack/issues/86)) ([494fd38](https://github.com/webpack/eslint-config-webpack/commit/494fd3873dfcaf215690aa6544a3a6cb288008f7))

### Bug Fixes

- disable `n/no-extraneous-import` due `import/no-extraneous-dependencies` ([#85](https://github.com/webpack/eslint-config-webpack/issues/85)) ([c600bab](https://github.com/webpack/eslint-config-webpack/commit/c600babfce7f0cec17e40f1afd7b921a77b5a9d0))

## [4.5.1](https://github.com/webpack/eslint-config-webpack/compare/v4.5.0...v4.5.1) (2025-07-25)

### Bug Fixes

- disable `unicorn/prefer-class-fields` for old es versions ([#84](https://github.com/webpack/eslint-config-webpack/issues/84)) ([83b9784](https://github.com/webpack/eslint-config-webpack/commit/83b978453d37f650caacffe2b68767e73b331544))

## [4.5.0](https://github.com/webpack/eslint-config-webpack/compare/v4.4.2...v4.5.0) (2025-07-23)

### Features

- update deps ([#82](https://github.com/webpack/eslint-config-webpack/issues/82)) ([651d96b](https://github.com/webpack/eslint-config-webpack/commit/651d96b6420e3d833baad8169a7bb543b0ba308d))

### Bug Fixes

- deprecation warning ([#81](https://github.com/webpack/eslint-config-webpack/issues/81)) ([d5f6101](https://github.com/webpack/eslint-config-webpack/commit/d5f61014038d59ad01e3fd91a7e5478a0bdf6a73))
- the `engines` field ([#83](https://github.com/webpack/eslint-config-webpack/issues/83)) ([abfc975](https://github.com/webpack/eslint-config-webpack/commit/abfc9758834f49336db1dd850d222feb125df2a3))

## [4.4.2](https://github.com/webpack/eslint-config-webpack/compare/v4.4.1...v4.4.2) (2025-07-22)

### Bug Fixes

- allow to use `any` in docs ([#79](https://github.com/webpack/eslint-config-webpack/issues/79)) ([e8056d7](https://github.com/webpack/eslint-config-webpack/commit/e8056d7aac139bb45c6ce7999133a0597a648dc7))

## [4.4.1](https://github.com/webpack/eslint-config-webpack/compare/v4.4.0...v4.4.1) (2025-07-17)

### Bug Fixes

- disable `unicorn/prefer-object-from-entries` for old es versions ([#78](https://github.com/webpack/eslint-config-webpack/issues/78)) ([bb28a00](https://github.com/webpack/eslint-config-webpack/commit/bb28a0039102ef8ec4bca29b37e68ee34d0d8f70))

## [4.4.0](https://github.com/webpack/eslint-config-webpack/compare/v4.3.4...v4.4.0) (2025-07-15)

### Features

- new browsers and universal presets ([63c9d13](https://github.com/webpack/eslint-config-webpack/commit/63c9d13326113a130c96af9a1cd1e09ea38f7bbf))

### Bug Fixes

- add `jest-environment-options` to ignore typescript jsdoc errors ([#76](https://github.com/webpack/eslint-config-webpack/issues/76)) ([08c3da3](https://github.com/webpack/eslint-config-webpack/commit/08c3da39aa47e7d1bcc82e30d6d936512bdc0779))

## [4.3.4](https://github.com/webpack/eslint-config-webpack/compare/v4.3.3...v4.3.4) (2025-07-14)

### Bug Fixes

- browser preset ([#75](https://github.com/webpack/eslint-config-webpack/issues/75)) ([9be2a9c](https://github.com/webpack/eslint-config-webpack/commit/9be2a9c78cbefdeae08c8a18fd235772e9920da0))

## [4.3.3](https://github.com/webpack/eslint-config-webpack/compare/v4.3.2...v4.3.3) (2025-07-14)

### Bug Fixes

- avoid jest special comments to lint ([#72](https://github.com/webpack/eslint-config-webpack/issues/72)) ([4fbe4b0](https://github.com/webpack/eslint-config-webpack/commit/4fbe4b0115c3603a568c1b899affa0d6a3076948))
- disable `@typescript-eslint/triple-slash-reference` for markdown ([#74](https://github.com/webpack/eslint-config-webpack/issues/74)) ([a11f2cb](https://github.com/webpack/eslint-config-webpack/commit/a11f2cb0019c9d3f5665b59d2df9c94ba7a8a8a7))
- disable `no-new` rule for markdown ([#73](https://github.com/webpack/eslint-config-webpack/issues/73)) ([4b2e171](https://github.com/webpack/eslint-config-webpack/commit/4b2e17151e543dac5cbc40329683088899952540))

## [4.3.2](https://github.com/webpack/eslint-config-webpack/compare/v4.3.1...v4.3.2) (2025-07-14)

### Bug Fixes

- loading react plugin ([44a2d90](https://github.com/webpack/eslint-config-webpack/commit/44a2d9096f0276ffff8561a2dc5549094d4dfec1))
- markdown files glob ([#71](https://github.com/webpack/eslint-config-webpack/issues/71)) ([fae0010](https://github.com/webpack/eslint-config-webpack/commit/fae0010e081100639d7d6df3f9b33e04df682d31))

## [4.3.1](https://github.com/webpack/eslint-config-webpack/compare/v4.3.0...v4.3.1) (2025-07-14)

### Bug Fixes

- disable `@typescript-eslint/no-unused-vars` for markdown files ([#69](https://github.com/webpack/eslint-config-webpack/issues/69)) ([fcbf2a3](https://github.com/webpack/eslint-config-webpack/commit/fcbf2a346ca6b39b591733bf078f0f617ef6bbd3))
- improve react support ([64c1204](https://github.com/webpack/eslint-config-webpack/commit/64c12048e4e5e9b543b83fff15f66a0014cbb320))
- improve typescript support ([#67](https://github.com/webpack/eslint-config-webpack/issues/67)) ([6750fc3](https://github.com/webpack/eslint-config-webpack/commit/6750fc3b2fe46933b8ca86956e38855b0159de37))

## [4.3.0](https://github.com/webpack/eslint-config-webpack/compare/v4.2.2...v4.3.0) (2025-07-01)

### Features

- added special webpack rule to check license comments ([#66](https://github.com/webpack/eslint-config-webpack/issues/66)) ([1a6a880](https://github.com/webpack/eslint-config-webpack/commit/1a6a8800e1cd5618440ce2043f6b3ab7d3eb6e24))

## [4.2.2](https://github.com/webpack/eslint-config-webpack/compare/v4.2.1...v4.2.2) (2025-07-01)

### Bug Fixes

- allow to use `process-exit` in docs ([#65](https://github.com/webpack/eslint-config-webpack/issues/65)) ([06570d4](https://github.com/webpack/eslint-config-webpack/commit/06570d4927d610e465798e7c12d29939e2522cf7))

## [4.2.1](https://github.com/webpack/eslint-config-webpack/compare/v4.2.0...v4.2.1) (2025-07-01)

### Bug Fixes

- allow to use `eval` in tests ([#62](https://github.com/webpack/eslint-config-webpack/issues/62)) ([9b98e49](https://github.com/webpack/eslint-config-webpack/commit/9b98e496afaec20d6a60bf7e4d056d1464ddf035))
- apply DOM rules only for the browser target ([#61](https://github.com/webpack/eslint-config-webpack/issues/61)) ([4607d8f](https://github.com/webpack/eslint-config-webpack/commit/4607d8f71032530485ae285d9058eb975dbbdd1a))
- disable `no-control-regex` for tests ([#60](https://github.com/webpack/eslint-config-webpack/issues/60)) ([71b3d96](https://github.com/webpack/eslint-config-webpack/commit/71b3d96662c737f0bf787697d3a8464945395830))
- relax test rules ([#64](https://github.com/webpack/eslint-config-webpack/issues/64)) ([98b7b67](https://github.com/webpack/eslint-config-webpack/commit/98b7b67628bc98f6a0e3027c18228c218cb984f0))
- use node.js recommended rules by default ([#63](https://github.com/webpack/eslint-config-webpack/issues/63)) ([4745549](https://github.com/webpack/eslint-config-webpack/commit/4745549aa7d706146b57d2357b69da5930d439ee))

## [4.2.0](https://github.com/webpack/eslint-config-webpack/compare/v4.1.4...v4.2.0) (2025-06-27)

### Features

- enable rule for order of imports and exports ([#59](https://github.com/webpack/eslint-config-webpack/issues/59)) ([387c167](https://github.com/webpack/eslint-config-webpack/commit/387c167b288384371039214cf74213870014b63e))
- plugin and rule to sort package.json properties ([ca57ab4](https://github.com/webpack/eslint-config-webpack/commit/ca57ab4feb40a9d99f96136365ef5d8d4599536f))

### Bug Fixes

- enable `reportUnusedInlineConfigs` ([#56](https://github.com/webpack/eslint-config-webpack/issues/56)) ([f53c2ba](https://github.com/webpack/eslint-config-webpack/commit/f53c2ba8cceca47d7e0ffee04eed9eccc47d22de))
- more path to ignore ([#57](https://github.com/webpack/eslint-config-webpack/issues/57)) ([8272ec4](https://github.com/webpack/eslint-config-webpack/commit/8272ec4d1bd98e65d4bbe38a6003ee1f6dbccbfd))

## [4.1.4](https://github.com/webpack/eslint-config-webpack/compare/v4.1.3...v4.1.4) (2025-06-25)

### Bug Fixes

- ignore ts extension for `require` in typescript code ([#55](https://github.com/webpack/eslint-config-webpack/issues/55)) ([1b2558f](https://github.com/webpack/eslint-config-webpack/commit/1b2558f7a8c9c07c0ddfe85809d1392dc83f38be))

## [4.1.3](https://github.com/webpack/eslint-config-webpack/compare/v4.1.2...v4.1.3) (2025-06-24)

### Bug Fixes

- better configuration for module/commonjs/dirty format ([#51](https://github.com/webpack/eslint-config-webpack/issues/51)) ([7de7ddf](https://github.com/webpack/eslint-config-webpack/commit/7de7ddf4cfcde0f64b99a39813b42fb1bfa5f5b1))
- disable `guard-for-in` for extra noise ([#52](https://github.com/webpack/eslint-config-webpack/issues/52)) ([0e894a5](https://github.com/webpack/eslint-config-webpack/commit/0e894a5302daeb9959ca7dadbd73bc1e69bcd511))
- improve jest `files` ([#50](https://github.com/webpack/eslint-config-webpack/issues/50)) ([90a979e](https://github.com/webpack/eslint-config-webpack/commit/90a979eb4ab3c5303908a11b06cfb38855c3a9f0))
- more newlines ([#49](https://github.com/webpack/eslint-config-webpack/issues/49)) ([7e17d6b](https://github.com/webpack/eslint-config-webpack/commit/7e17d6b83f79b7216afd435d1fd9acf39742f8ac))

## [4.1.2](https://github.com/webpack/eslint-config-webpack/compare/v4.1.1...v4.1.2) (2025-06-23)

### Bug Fixes

- do not apply typescript rules when emit disabled ([#48](https://github.com/webpack/eslint-config-webpack/issues/48)) ([5bed1ab](https://github.com/webpack/eslint-config-webpack/commit/5bed1ab9e3a8c7c350e4a929efe4ac3001f58253))

## [4.1.1](https://github.com/webpack/eslint-config-webpack/compare/v4.1.0...v4.1.1) (2025-06-20)

### Bug Fixes

- crash without `typescript-eslint` ([#47](https://github.com/webpack/eslint-config-webpack/issues/47)) ([9534172](https://github.com/webpack/eslint-config-webpack/commit/95341721e3c8a6588deb9787a97a97d5dcefed52))

## [4.1.0](https://github.com/webpack/eslint-config-webpack/compare/v4.0.10...v4.1.0) (2025-06-12)

### Features

- added `typescript/recommended` preset ([fea16fb](https://github.com/webpack/eslint-config-webpack/commit/fea16fbf6b1e789fd49fac270aed912988b71793))

## [4.0.10](https://github.com/webpack/eslint-config-webpack/compare/v4.0.9...v4.0.10) (2025-06-11)

### Bug Fixes

- use dirty parser configuration for markdown ([#46](https://github.com/webpack/eslint-config-webpack/issues/46)) ([404c7c8](https://github.com/webpack/eslint-config-webpack/commit/404c7c867f6e180e56521219bebecd5f63c584fb))

## [4.0.9](https://github.com/webpack/eslint-config-webpack/compare/v4.0.8...v4.0.9) (2025-06-11)

### Bug Fixes

- adding default prettier config for old projects ([86f7be6](https://github.com/webpack/eslint-config-webpack/commit/86f7be6aa2643d181c767246eda50fa654d46a4c))
- disable `no-console` for tests ([#45](https://github.com/webpack/eslint-config-webpack/issues/45)) ([ab1798f](https://github.com/webpack/eslint-config-webpack/commit/ab1798f77881a2dec90191c3d8488900d1d53320))

## [4.0.8](https://github.com/webpack/eslint-config-webpack/compare/v4.0.7...v4.0.8) (2025-06-11)

### Bug Fixes

- node 6 and node 7 support ([#44](https://github.com/webpack/eslint-config-webpack/issues/44)) ([c6f129f](https://github.com/webpack/eslint-config-webpack/commit/c6f129f069ba56bb1c31c2debcf9575f6a846abb))

## [4.0.7](https://github.com/webpack/eslint-config-webpack/compare/v4.0.6...v4.0.7) (2025-06-11)

### Bug Fixes

- `engines` in package.json ([#43](https://github.com/webpack/eslint-config-webpack/issues/43)) ([046a2b4](https://github.com/webpack/eslint-config-webpack/commit/046a2b40499c9f30c1df2f73aee1eb1c21b061d2))

## [4.0.6](https://github.com/webpack/eslint-config-webpack/compare/v4.0.5...v4.0.6) (2025-06-10)

### Bug Fixes

- lazy loading configs in different deps ([#42](https://github.com/webpack/eslint-config-webpack/issues/42)) ([8a855ab](https://github.com/webpack/eslint-config-webpack/commit/8a855abe8aa8210316a835c1b84675838424a452))

## [4.0.5](https://github.com/webpack/eslint-config-webpack/compare/v4.0.4...v4.0.5) (2025-06-10)

### Bug Fixes

- lazy load jest and typescript configuration ([#40](https://github.com/webpack/eslint-config-webpack/issues/40)) ([196e040](https://github.com/webpack/eslint-config-webpack/commit/196e040fff0661633070fab57c57dd2baa486d09))
- lazy load optional plugins ([#41](https://github.com/webpack/eslint-config-webpack/issues/41)) ([d634eaf](https://github.com/webpack/eslint-config-webpack/commit/d634eaf555be2b68a7b7079d8a928804b1589bdb))
- relax `jest/prefer-lowercase-title` ([#39](https://github.com/webpack/eslint-config-webpack/issues/39)) ([496c8e2](https://github.com/webpack/eslint-config-webpack/commit/496c8e2ff1b4337a65325568ce93596b99732572))

## [4.0.4](https://github.com/webpack/eslint-config-webpack/compare/v4.0.3...v4.0.4) (2025-06-10)

### Bug Fixes

- disable `require-await` rule ([a787ef9](https://github.com/webpack/eslint-config-webpack/commit/a787ef96d293382b90a0c0e107ebc037d64b2204))

## [4.0.3](https://github.com/webpack/eslint-config-webpack/compare/v4.0.2...v4.0.3) (2025-06-10)

### Bug Fixes

- add `test/outputs` to global ignore ([#36](https://github.com/webpack/eslint-config-webpack/issues/36)) ([2d3253b](https://github.com/webpack/eslint-config-webpack/commit/2d3253bf0a3156d360e5c84bb894abc74969dbc3))
- improve jest default configuration ([#37](https://github.com/webpack/eslint-config-webpack/issues/37)) ([e846ec3](https://github.com/webpack/eslint-config-webpack/commit/e846ec360179cc8551212714470ce3ad38d2a1b8))

## [4.0.2](https://github.com/webpack/eslint-config-webpack/compare/v4.0.1...v4.0.2) (2025-06-10)

### Bug Fixes

- adding `eslint-config-prettier` to peer deps ([#33](https://github.com/webpack/eslint-config-webpack/issues/33)) ([df28ab8](https://github.com/webpack/eslint-config-webpack/commit/df28ab8bd7c9a269ba35a8ff4fe1d9cd6d641998))
- disable `jest/no-done-callback` rule ([#35](https://github.com/webpack/eslint-config-webpack/issues/35)) ([cb2b634](https://github.com/webpack/eslint-config-webpack/commit/cb2b6342f66d9fc9c57bd99f07e53b3528941b07))
- unresolved import in `eslint-config` ([#34](https://github.com/webpack/eslint-config-webpack/issues/34)) ([a73ed8e](https://github.com/webpack/eslint-config-webpack/commit/a73ed8e6bba2dd76540f3af4e31aabdeb6e958dc))

## [4.0.1](https://github.com/webpack/eslint-config-webpack/compare/v4.0.0...v4.0.1) (2025-06-06)

### Bug Fixes

- publish ([36d0812](https://github.com/webpack/eslint-config-webpack/commit/36d0812ea29472e1ab9a8ea0e279199a1a7e94f8))

## [4.0.0](https://github.com/webpack/eslint-config-webpack/compare/v3.0.0...v4.0.0) (2025-06-06)

### ⚠ BREAKING CHANGES

- update all rules and switch to eslint@9 (#30)

### Features

- update all rules and switch to eslint@9 ([#30](https://github.com/webpack/eslint-config-webpack/issues/30)) ([fcddab9](https://github.com/webpack/eslint-config-webpack/commit/fcddab9409e5fa03d7062160d2c4b6842b332049))

## [2.0.0](https://github.com/webpack/eslint-config-webpack/compare/v3.0.0...v2.0.0) (2025-06-06)

### ⚠ BREAKING CHANGES

- update all rules and switch to eslint@9 (#30)

### Features

- update all rules and switch to eslint@9 ([#30](https://github.com/webpack/eslint-config-webpack/issues/30)) ([fcddab9](https://github.com/webpack/eslint-config-webpack/commit/fcddab9409e5fa03d7062160d2c4b6842b332049))

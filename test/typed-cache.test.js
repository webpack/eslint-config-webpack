import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REDUNDANT_CAST = "webpack/no-unnecessary-type-assertion";

const directory = fs.realpathSync(
	fs.mkdtempSync(path.join(os.tmpdir(), "typed-cache-")),
);

after(() => fs.rmSync(directory, { recursive: true, force: true }));

const VALUE = `/** @returns {string | number} the value */
const value = () => "a";

module.exports = value;
`;

const USE = `const value = require("./value");

module.exports = /** @type {string} */ (value());
`;

const TSCONFIG = JSON.stringify({
	extends: "./base.json",
	compilerOptions: { allowJs: true, checkJs: true, noEmit: true, types: [] },
	include: ["*.js"],
});

const BASE = JSON.stringify({ compilerOptions: { strict: true } });

// Without `strictNullChecks`, `string | null` is `string`: the cast is redundant
const NULLABLE = VALUE.replace("string | number", "string | null");

/**
 * Lints the project the way `eslint --cache` does: in a new process, since
 * `typescript-eslint` keeps its programs between runs in one process.
 * @param {string} project project directory
 * @param {boolean} withHelper whether the config uses `typedCache()`
 * @returns {Promise<Record<string, (string | null)[]>>} rule IDs of the messages per file, `"fatal"` for a parse error
 */
const lint = async (project, withHelper) => {
	const { stdout } = await execFileAsync(
		process.execPath,
		[fileURLToPath(new URL("./fixtures/typed-cache/lint.js", import.meta.url))],
		{
			env: {
				...process.env,
				PROJECT: project,
				WITH_HELPER: String(withHelper),
			},
		},
	);

	return JSON.parse(stdout);
};

/**
 * @param {string} name project name
 * @param {string=} value content of `value.js`
 * @returns {string} a new project with `value.js` and `use.js`
 */
const project = (name, value = VALUE) => {
	const root = path.join(directory, name);

	fs.mkdirSync(root);
	fs.writeFileSync(path.join(root, "tsconfig.json"), TSCONFIG);
	fs.writeFileSync(path.join(root, "base.json"), BASE);
	fs.writeFileSync(path.join(root, "value.js"), value);
	fs.writeFileSync(path.join(root, "use.js"), USE);

	return root;
};

/**
 * Changes a file, also making sure its modification time changes.
 * @param {string} file file
 * @param {string} content new content
 */
const change = (file, content) => {
	const { mtimeMs } = fs.statSync(file);

	fs.writeFileSync(file, content);
	fs.utimesSync(file, new Date(), new Date(mtimeMs + 2000));
};

/**
 * Narrows the return type of `value()`, so the cast in `use.js` is redundant.
 * @param {string} root project directory
 */
const narrow = (root) => {
	change(
		path.join(root, "value.js"),
		VALUE.replace("string | number", "string"),
	);
};

/**
 * Lints the project twice, so the records exist and ESLint cached a result
 * with them, and checks the cast is not reported.
 * @param {string} root project directory
 */
const warmUp = async (root) => {
	assert.deepEqual(await lint(root, true), { "use.js": [], "value.js": [] });
	// The second run is the first to read the records
	assert.deepEqual(await lint(root, true), { "use.js": [], "value.js": [] });
};

describe("typed rules with `eslint --cache`", () => {
	it("lints a file again when a type it reads changes", async () => {
		const root = project("with-helper");

		await warmUp(root);
		narrow(root);

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("lints a file again when `tsconfig.json` changes", async () => {
		const root = project("tsconfig", NULLABLE);

		await warmUp(root);
		change(
			path.join(root, "tsconfig.json"),
			TSCONFIG.replace('"noEmit":true', '"noEmit":true,"strict":false'),
		);

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("lints a file again when a configuration it extends changes", async () => {
		const root = project("extends", NULLABLE);

		await warmUp(root);
		change(path.join(root, "base.json"), BASE.replace("true", "false"));

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("lints a file again when an outer `package.json` resolves another file", async () => {
		const root = project("outer-package-json");
		const pkg = path.join(root, "pkg");
		const dist = path.join(pkg, "dist");

		fs.mkdirSync(dist, { recursive: true });
		fs.writeFileSync(path.join(pkg, "index.js"), "module.exports = 1;\n");
		fs.writeFileSync(
			path.join(dist, "wide.d.ts"),
			"declare const x: string | number;\nexport = x;\n",
		);
		fs.writeFileSync(
			path.join(dist, "narrow.d.ts"),
			"declare const x: string;\nexport = x;\n",
		);
		// The nearest `package.json` of the declaration files picks nothing
		fs.writeFileSync(path.join(dist, "package.json"), "{}");
		fs.writeFileSync(
			path.join(pkg, "package.json"),
			JSON.stringify({ types: "dist/wide.d.ts" }),
		);
		fs.writeFileSync(
			path.join(root, "use.js"),
			'const value = require("./pkg");\n\nmodule.exports = /** @type {string} */ (value);\n',
		);

		await warmUp(root);
		change(
			path.join(pkg, "package.json"),
			JSON.stringify({ types: "dist/narrow.d.ts" }),
		);

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("lints a file again when a `package.json` resolves another file", async () => {
		const root = project("package-json");
		const pkg = path.join(root, "pkg");

		fs.mkdirSync(pkg);
		fs.writeFileSync(path.join(pkg, "index.js"), "module.exports = 1;\n");
		fs.writeFileSync(
			path.join(pkg, "wide.d.ts"),
			"declare const x: string | number;\nexport = x;\n",
		);
		fs.writeFileSync(
			path.join(pkg, "narrow.d.ts"),
			"declare const x: string;\nexport = x;\n",
		);
		fs.writeFileSync(
			path.join(pkg, "package.json"),
			JSON.stringify({ types: "wide.d.ts" }),
		);
		fs.writeFileSync(
			path.join(root, "use.js"),
			'const value = require("./pkg");\n\nmodule.exports = /** @type {string} */ (value);\n',
		);

		await warmUp(root);
		// Neither declaration file changes: only which one resolves
		change(
			path.join(pkg, "package.json"),
			JSON.stringify({ types: "narrow.d.ts" }),
		);

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("lints a file again when a new `package.json` resolves another file", async () => {
		const root = project("new-package-json");
		const pkg = path.join(root, "pkg");

		fs.mkdirSync(pkg);
		fs.writeFileSync(path.join(pkg, "index.js"), "module.exports = 1;\n");
		fs.writeFileSync(
			path.join(pkg, "index.d.ts"),
			"declare const x: string | number;\nexport = x;\n",
		);
		fs.writeFileSync(
			path.join(pkg, "narrow.d.ts"),
			"declare const x: string;\nexport = x;\n",
		);
		fs.writeFileSync(
			path.join(root, "use.js"),
			'const value = require("./pkg");\n\nmodule.exports = /** @type {string} */ (value);\n',
		);

		await warmUp(root);
		// No recorded file changes: the new manifest only redirects the import
		fs.writeFileSync(
			path.join(pkg, "package.json"),
			JSON.stringify({ types: "narrow.d.ts" }),
		);

		assert.deepEqual(await lint(root, true), {
			"use.js": [REDUNDANT_CAST],
			"value.js": [],
		});
	});

	it("keeps a stale result without `typedCache()`", async () => {
		const root = project("without-helper");

		assert.deepEqual(await lint(root, false), { "use.js": [], "value.js": [] });

		narrow(root);

		// What the helper is for: ESLint did not lint `use.js` again
		assert.deepEqual(await lint(root, false), { "use.js": [], "value.js": [] });
	});

	it("writes no records without `typedCache()`", async () => {
		const root = project("no-records");

		await lint(root, false);

		assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
	});
});

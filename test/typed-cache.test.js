import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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
	compilerOptions: {
		allowJs: true,
		checkJs: true,
		noEmit: true,
		strict: true,
		types: [],
	},
	include: ["*.js"],
});

/**
 * Lints the project the way `eslint --cache` does: in a new process, since
 * `typescript-eslint` keeps its programs between runs in one process.
 * @param {string} project project directory
 * @param {boolean} withHelper whether the config uses `typedCache()`
 * @returns {Promise<Record<string, number>>} reported casts per file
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
 * @returns {string} a new project with `value.js` and `use.js`
 */
const project = (name) => {
	const root = path.join(directory, name);

	fs.mkdirSync(root);
	fs.writeFileSync(path.join(root, "tsconfig.json"), TSCONFIG);
	fs.writeFileSync(path.join(root, "value.js"), VALUE);
	fs.writeFileSync(path.join(root, "use.js"), USE);

	return root;
};

/**
 * Narrows the return type of `value()`, so the cast in `use.js` is redundant.
 * @param {string} root project directory
 */
const narrow = (root) => {
	const file = path.join(root, "value.js");
	const { mtimeMs } = fs.statSync(file);

	fs.writeFileSync(file, VALUE.replace("string | number", "string"));
	fs.utimesSync(file, new Date(), new Date(mtimeMs + 2000));
};

describe("typed rules with `eslint --cache`", () => {
	it("lints a file again when a type it reads changes", async () => {
		const root = project("with-helper");

		assert.deepEqual(await lint(root, true), { "use.js": 0, "value.js": 0 });
		// The second run is the first to read the records
		assert.deepEqual(await lint(root, true), { "use.js": 0, "value.js": 0 });

		narrow(root);

		assert.deepEqual(await lint(root, true), { "use.js": 1, "value.js": 0 });
	});

	it("keeps a stale result without `typedCache()`", async () => {
		const root = project("without-helper");

		assert.deepEqual(await lint(root, false), { "use.js": 0, "value.js": 0 });

		narrow(root);

		// What the helper is for: ESLint did not lint `use.js` again
		assert.deepEqual(await lint(root, false), { "use.js": 0, "value.js": 0 });
	});

	it("writes no records without `typedCache()`", async () => {
		const root = project("no-records");

		await lint(root, false);

		assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
	});
});

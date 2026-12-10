import { strict as assert } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { ESLint } from "eslint";
import plugin, { monomorphicCache } from "../plugins/performance/index.js";

const directory = fs.realpathSync(
	fs.mkdtempSync(path.join(os.tmpdir(), "monomorphic-class-shape-")),
);

after(() => fs.rmSync(directory, { recursive: true, force: true }));

const PARENT = `class Parent {
	constructor() {
		this.a = 1;
	}
}

module.exports = Parent;
`;

const CHILD = `const Parent = require("./Parent");

class Child extends Parent {
	update() {
		this.a = 2;
		this.b = 2;
	}
}

module.exports = Child;
`;

/**
 * Lints the project the way `eslint --cache` does, with a new `ESLint` (and a
 * new config) for each run.
 * @param {string} project project directory
 * @param {boolean} withHelper whether the config uses `monomorphicCache()`
 * @returns {Promise<Record<string, string[]>>} reported property names per file
 */
const lint = async (project, withHelper) => {
	const eslint = new ESLint({
		cwd: project,
		cache: true,
		cacheLocation: path.join(project, ".eslintcache"),
		overrideConfigFile: true,
		overrideConfig: [
			{
				files: ["**/*.js"],
				languageOptions: { sourceType: "commonjs" },
				plugins: { performance: plugin },
				rules: { "performance/monomorphic-class-shape": "error" },
			},
			...(withHelper ? monomorphicCache({ cwd: project }) : []),
		],
	});

	const results = await eslint.lintFiles(["*.js"]);

	return Object.fromEntries(
		results.map((result) => [
			path.basename(result.filePath),
			result.messages.map((message) => message.message.split("`", 2)[1]),
		]),
	);
};

/**
 * @param {string} name project name
 * @returns {string} a new project with `Parent.js` and `Child.js`
 */
const project = (name) => {
	const root = path.join(directory, name);

	fs.mkdirSync(root);
	fs.writeFileSync(path.join(root, "Parent.js"), PARENT);
	fs.writeFileSync(path.join(root, "Child.js"), CHILD);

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

describe("monomorphic-class-shape with `eslint --cache`", () => {
	it("lints a subclass again when its parent changes", async () => {
		const root = project("with-helper");

		assert.deepEqual(await lint(root, true), {
			"Child.js": ["this.b"],
			"Parent.js": [],
		});

		// The parent now creates `b`: the child is fine
		change(
			path.join(root, "Parent.js"),
			PARENT.replace("this.a = 1;", "this.a = 1;\n\t\tthis.b = 1;"),
		);

		assert.deepEqual(await lint(root, true), {
			"Child.js": [],
			"Parent.js": [],
		});

		// And back
		change(path.join(root, "Parent.js"), PARENT);

		assert.deepEqual(await lint(root, true), {
			"Child.js": ["this.b"],
			"Parent.js": [],
		});
	});

	it("lints a subclass again when a file it looked for appears", async () => {
		const root = project("missing");

		fs.writeFileSync(
			path.join(root, "Child.js"),
			CHILD.replace('require("./Parent")', 'require("./Other")'),
		);

		// `./Other` cannot be found: any property may come from it
		assert.deepEqual(await lint(root, true), {
			"Child.js": [],
			"Parent.js": [],
		});

		fs.writeFileSync(path.join(root, "Other.js"), PARENT);

		const results = await lint(root, true);

		assert.deepEqual(results["Child.js"], ["this.b"]);
	});

	it("keeps a stale result without `monomorphicCache()`", async () => {
		const root = project("without-helper");

		assert.deepEqual((await lint(root, false))["Child.js"], ["this.b"]);

		change(
			path.join(root, "Parent.js"),
			PARENT.replace("this.a = 1;", "this.a = 1;\n\t\tthis.b = 1;"),
		);

		// What the helper is for: ESLint did not lint `Child.js` again
		assert.deepEqual((await lint(root, false))["Child.js"], ["this.b"]);
	});

	it("writes no records without `monomorphicCache()`", async () => {
		const root = project("no-records");

		await lint(root, false);

		assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
	});
});

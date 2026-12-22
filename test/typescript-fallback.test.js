import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const directory = fs.realpathSync(
	fs.mkdtempSync(path.join(os.tmpdir(), "typescript-fallback-")),
);

after(() => fs.rmSync(directory, { recursive: true, force: true }));

const source = fileURLToPath(
	new URL("../configs/utils/typescript-fallback.js", import.meta.url),
);
const bundled = fs.realpathSync(
	fileURLToPath(new URL("../node_modules/typescript6", import.meta.url)),
);

const LOAD = "exports.load = (request) => require(request);\n";

/**
 * @param {string} directory package directory
 * @param {string} name package name
 * @param {string} code its `index.js`
 */
function writePackage(directory, name, code) {
	fs.mkdirSync(directory, { recursive: true });
	fs.writeFileSync(
		path.join(directory, "package.json"),
		JSON.stringify({ name, main: "index.js" }),
	);
	fs.writeFileSync(path.join(directory, "index.js"), code);
}

/**
 * Create a project with this config installed and a `typescript` that exposes only its version and `typescript/sync`, as TypeScript 7 does.
 * @param {string} name project directory name
 * @param {string | undefined} version installed `typescript` version, `undefined` for none
 * @returns {string} project directory
 */
function createProject(name, version) {
	const project = path.join(directory, name);
	const modules = path.join(project, "node_modules");
	const config = path.join(modules, "eslint-config-webpack");

	fs.mkdirSync(path.join(config, "configs", "utils"), { recursive: true });
	fs.writeFileSync(
		path.join(project, "package.json"),
		JSON.stringify({ name }),
	);
	fs.writeFileSync(
		path.join(config, "package.json"),
		JSON.stringify({
			name: "eslint-config-webpack",
			type: "module",
			dependencies: {
				"linked-dep": "*",
				"typescript-eslint": "*",
				typescript6: "*",
			},
		}),
	);
	fs.copyFileSync(
		source,
		path.join(config, "configs", "utils", "typescript-fallback.js"),
	);
	// A junction needs no rights on Windows
	fs.symlinkSync(bundled, path.join(modules, "typescript6"), "junction");

	// The project's own files, which ESLint loads by URL and others by path
	for (const file of ["by-url.cjs", "by-path.cjs"]) {
		fs.writeFileSync(path.join(project, file), LOAD);
	}

	// This config's `typescript-eslint` loads `inner-dep`; `other-tool` has its own copy
	writePackage(
		path.join(modules, "typescript-eslint"),
		"typescript-eslint",
		`${LOAD}exports.inner = require("inner-dep");\nexports.importUrl = (url) => import(url);\n`,
	);
	writePackage(path.join(modules, "inner-dep"), "inner-dep", LOAD);
	writePackage(
		path.join(modules, "other-tool"),
		"other-tool",
		`${LOAD}exports.copy = require("typescript-eslint");\n`,
	);
	writePackage(
		path.join(modules, "other-tool", "node_modules", "typescript-eslint"),
		"typescript-eslint",
		LOAD,
	);
	// A workspace package linked into `node_modules`, which Node.js reports by its real path
	writePackage(path.join(project, "workspace"), "linked-dep", LOAD);
	fs.symlinkSync(
		path.join(project, "workspace"),
		path.join(modules, "linked-dep"),
		"junction",
	);

	if (version) {
		const typescript = path.join(modules, "typescript");

		fs.mkdirSync(path.join(typescript, "lib"), { recursive: true });
		fs.writeFileSync(
			path.join(typescript, "package.json"),
			JSON.stringify({
				name: "typescript",
				version,
				exports: {
					".": "./lib/version.cjs",
					"./sync": "./lib/sync.cjs",
					"./package.json": "./package.json",
				},
			}),
		);
		fs.writeFileSync(
			path.join(typescript, "lib", "version.cjs"),
			`module.exports = { version: ${JSON.stringify(version)} };\n`,
		);
		fs.writeFileSync(
			path.join(typescript, "lib", "sync.cjs"),
			"module.exports = { sync: true };\n",
		);
	}

	return project;
}

/** @typedef {{ version: string | null, compilerApi: boolean, sync: boolean, json: boolean } | string} Loaded */

/**
 * Install the fallback in a fresh process, then load `typescript` and three subpaths from each requester in `project`.
 * @param {string} project project directory
 * @returns {Promise<Record<"byUrl" | "byPath" | "project" | "config" | "transitive" | "linked" | "other" | "otherCopy", Record<string, Loaded>>>} what each request loaded, or its error code
 */
async function loadTypeScript(project) {
	// The import takes a URL: on Windows, `import` refuses an absolute path such as `D:\...`
	const script = `
import module from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ${JSON.stringify(
		pathToFileURL(
			path.join(
				project,
				"node_modules",
				"eslint-config-webpack",
				"configs",
				"utils",
				"typescript-fallback.js",
			),
		).href,
	)};

const requireFrom = module.createRequire(path.join(${JSON.stringify(project)}, "index.js"));
const typescriptEslint = requireFrom("typescript-eslint");
const otherTool = requireFrom("other-tool");
const projectFile = (name) => path.join(${JSON.stringify(project)}, name);
const byUrl = await typescriptEslint.importUrl(pathToFileURL(projectFile("by-url.cjs")).href);
const requesters = {
	byUrl: byUrl.default.load,
	byPath: typescriptEslint.load(projectFile("by-path.cjs")).load,
	project: requireFrom,
	config: typescriptEslint.load,
	transitive: typescriptEslint.inner.load,
	linked: requireFrom("linked-dep").load,
	other: otherTool.load,
	otherCopy: otherTool.copy.load,
};
const result = {};

for (const [requester, load] of Object.entries(requesters)) {
	result[requester] = {};

	for (const request of ["typescript", "typescript/lib/tsserverlibrary", "typescript/lib/typesMap.json", "typescript/sync"]) {
		try {
			const loaded = load(request);

			result[requester][request] = {
				version: loaded.version || null,
				compilerApi: typeof loaded.createProgram === "function",
				sync: loaded.sync === true,
				json: typeof loaded.typesMap === "object",
			};
		} catch (error) {
			result[requester][request] = error.code;
		}
	}
}

console.log(JSON.stringify(result));
`;
	const { stdout } = await execFileAsync(
		process.execPath,
		["--input-type=module", "--eval", script],
		// Without `NODE_PATH`, a global TypeScript can't stand in for the project's
		{ cwd: project, env: { ...process.env, NODE_PATH: "" } },
	);

	return JSON.parse(stdout);
}

const hasRegisterHooks =
	typeof (await import("node:module")).default.registerHooks === "function";

const SYNC = { version: null, compilerApi: false, sync: true, json: false };

describe("typescript fallback", { skip: !hasRegisterHooks }, () => {
	it("loads the bundled TypeScript 6.0 in place of TypeScript 7 for this config only", async () => {
		const result = await loadTypeScript(createProject("seven", "7.1.2"));
		const bundled = {
			version: result.config.typescript.version,
			compilerApi: true,
			sync: false,
			json: false,
		};
		const redirected = {
			typescript: bundled,
			// typescript-eslint's project service loads it; TypeScript 7 doesn't export it
			"typescript/lib/tsserverlibrary": bundled,
			"typescript/lib/typesMap.json": {
				version: null,
				compilerApi: false,
				sync: false,
				json: true,
			},
			"typescript/sync": SYNC,
		};
		const untouched = {
			typescript: {
				version: "7.1.2",
				compilerApi: false,
				sync: false,
				json: false,
			},
			"typescript/lib/tsserverlibrary": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/lib/typesMap.json": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/sync": SYNC,
		};

		assert.match(bundled.version, /^6\.0\./);
		assert.deepEqual(result, {
			// Loaded by this config's dependency, yet still the project's own
			byUrl: untouched,
			byPath: untouched,
			project: untouched,
			config: redirected,
			transitive: redirected,
			linked: redirected,
			other: untouched,
			// Same name as this config's dependency, but another install
			otherCopy: untouched,
		});
	});

	it("keeps the error of a broken TypeScript 7 install", async () => {
		const project = createProject("broken", "7.1.2");

		fs.rmSync(
			path.join(project, "node_modules", "typescript", "lib", "version.cjs"),
		);

		const result = await loadTypeScript(project);

		assert.equal(result.config.typescript, "MODULE_NOT_FOUND");
	});

	it("keeps the project's TypeScript 6", async () => {
		const result = await loadTypeScript(createProject("six", "6.0.0"));
		const six = {
			typescript: {
				version: "6.0.0",
				compilerApi: false,
				sync: false,
				json: false,
			},
			"typescript/lib/tsserverlibrary": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/lib/typesMap.json": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/sync": SYNC,
		};

		assert.deepEqual(result, {
			byUrl: six,
			byPath: six,
			project: six,
			config: six,
			transitive: six,
			linked: six,
			other: six,
			otherCopy: six,
		});
	});

	it("does nothing without TypeScript", async () => {
		const result = await loadTypeScript(createProject("none", undefined));
		const none = {
			typescript: "MODULE_NOT_FOUND",
			"typescript/lib/tsserverlibrary": "MODULE_NOT_FOUND",
			"typescript/lib/typesMap.json": "MODULE_NOT_FOUND",
			"typescript/sync": "MODULE_NOT_FOUND",
		};

		assert.deepEqual(result, {
			byUrl: none,
			byPath: none,
			project: none,
			config: none,
			transitive: none,
			linked: none,
			other: none,
			otherCopy: none,
		});
	});
});

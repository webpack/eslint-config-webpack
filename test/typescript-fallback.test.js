import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const directory = fs.realpathSync(
	fs.mkdtempSync(path.join(os.tmpdir(), "typescript-fallback-")),
);

after(() => fs.rmSync(directory, { recursive: true, force: true }));

// A URL: on Windows, `import` refuses an absolute path such as `D:\\...`
const fallback = new URL(
	"../configs/utils/typescript-fallback.js",
	import.meta.url,
).href;

/**
 * Create a project whose `typescript` exposes only its version and `typescript/sync`, as TypeScript 7 does.
 * @param {string} name project directory name
 * @param {string | undefined} version installed `typescript` version, `undefined` for none
 * @returns {string} project directory
 */
function createProject(name, version) {
	const project = path.join(directory, name);

	fs.mkdirSync(path.join(project, "node_modules"), { recursive: true });

	if (version) {
		const typescript = path.join(project, "node_modules", "typescript");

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

/**
 * Install the fallback in a fresh process, then load `typescript` and three subpaths from `project`.
 * @param {string} project project directory
 * @returns {Promise<Record<string, { version: string | null, compilerApi: boolean, sync: boolean, json: boolean } | string>>} what each request loaded, or its error code
 */
async function loadTypeScript(project) {
	const script = `
import module from "node:module";
import path from "node:path";
import ${JSON.stringify(fallback)};

const requireFrom = module.createRequire(path.join(${JSON.stringify(project)}, "index.js"));
const result = {};

for (const request of ["typescript", "typescript/lib/tsserverlibrary", "typescript/lib/typesMap.json", "typescript/sync"]) {
	try {
		const loaded = requireFrom(request);

		result[request] = {
			version: loaded.version || null,
			compilerApi: typeof loaded.createProgram === "function",
			sync: loaded.sync === true,
			json: typeof loaded.typesMap === "object",
		};
	} catch (error) {
		result[request] = error.code;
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

describe("typescript fallback", { skip: !hasRegisterHooks }, () => {
	it("loads the bundled TypeScript 6.0 in place of TypeScript 7", async () => {
		const result = await loadTypeScript(createProject("seven", "7.1.2"));
		const bundled = {
			version: result.typescript.version,
			compilerApi: true,
			sync: false,
			json: false,
		};

		assert.match(bundled.version, /^6\.0\./);
		assert.deepEqual(result, {
			typescript: bundled,
			// typescript-eslint's project service loads it; TypeScript 7 doesn't export it
			"typescript/lib/tsserverlibrary": bundled,
			"typescript/lib/typesMap.json": {
				version: null,
				compilerApi: false,
				sync: false,
				json: true,
			},
			"typescript/sync": {
				version: null,
				compilerApi: false,
				sync: true,
				json: false,
			},
		});
	});

	it("keeps the error of a broken TypeScript 7 install", async () => {
		const project = createProject("broken", "7.1.2");

		fs.rmSync(
			path.join(project, "node_modules", "typescript", "lib", "version.cjs"),
		);

		const result = await loadTypeScript(project);

		assert.equal(result.typescript, "MODULE_NOT_FOUND");
	});

	it("keeps the project's TypeScript 6", async () => {
		const result = await loadTypeScript(createProject("six", "6.0.0"));

		assert.deepEqual(result, {
			typescript: {
				version: "6.0.0",
				compilerApi: false,
				sync: false,
				json: false,
			},
			"typescript/lib/tsserverlibrary": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/lib/typesMap.json": "ERR_PACKAGE_PATH_NOT_EXPORTED",
			"typescript/sync": {
				version: null,
				compilerApi: false,
				sync: true,
				json: false,
			},
		});
	});

	it("does nothing without TypeScript", async () => {
		const result = await loadTypeScript(createProject("none", undefined));

		assert.deepEqual(result, {
			typescript: "MODULE_NOT_FOUND",
			"typescript/lib/tsserverlibrary": "MODULE_NOT_FOUND",
			"typescript/lib/typesMap.json": "MODULE_NOT_FOUND",
			"typescript/sync": "MODULE_NOT_FOUND",
		});
	});
});

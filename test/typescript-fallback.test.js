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
	fs.mkdtempSync(path.join(os.tmpdir(), "typescript-fallback-")),
);

after(() => fs.rmSync(directory, { recursive: true, force: true }));

const fallback = fileURLToPath(
	new URL("../configs/utils/typescript-fallback.js", import.meta.url),
);

/**
 * Create a project whose `typescript` exposes only its version, as TypeScript 7 does.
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
					"./package.json": "./package.json",
				},
			}),
		);
		fs.writeFileSync(
			path.join(typescript, "lib", "version.cjs"),
			`module.exports = { version: ${JSON.stringify(version)} };\n`,
		);
	}

	return project;
}

/**
 * Install the fallback for `project` in a fresh process, then load `typescript` from it.
 * @param {string} project project directory
 * @returns {Promise<{ installed: boolean, version: string | null, compilerApi: boolean }>} what the process saw
 */
async function loadTypeScript(project) {
	const script = `
import module from "node:module";
import path from "node:path";
import { installTypeScriptFallback } from ${JSON.stringify(fallback)};

const project = ${JSON.stringify(project)};
const installed = installTypeScriptFallback(project);
const requireFrom = module.createRequire(path.join(project, "index.js"));
let typescript = null;

try {
	typescript = requireFrom("typescript");
} catch {}

console.log(JSON.stringify({
	installed,
	version: typescript && typescript.version,
	compilerApi: Boolean(typescript && typescript.createProgram),
}));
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
	it("loads the bundled TypeScript 6 in place of TypeScript 7", async () => {
		const result = await loadTypeScript(createProject("seven", "7.1.2"));

		assert.equal(result.installed, true);
		assert.match(result.version, /^6\.0\./);
		assert.equal(result.compilerApi, true);
	});

	it("keeps the project's TypeScript 6", async () => {
		const result = await loadTypeScript(createProject("six", "6.0.0"));

		assert.deepEqual(result, {
			installed: false,
			version: "6.0.0",
			compilerApi: false,
		});
	});

	it("does nothing without TypeScript", async () => {
		const result = await loadTypeScript(createProject("none", undefined));

		assert.deepEqual(result, {
			installed: false,
			version: null,
			compilerApi: false,
		});
	});
});

import { strict as assert } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";

for (const [description, node, expected] of [
	["missing package.json", undefined, "javascript/recommended"],
	["invalid engines.node", "invalid", "javascript/recommended"],
	["valid engines.node", ">=14", "javascript/es2020"],
]) {
	it(`selects ${expected} for ${description}`, async (t) => {
		const cwd = process.cwd();
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "webpack-config-"));
		t.after(() => {
			process.chdir(cwd);
			fs.rmSync(directory, { recursive: true, force: true });
		});
		process.chdir(directory);
		if (node) {
			fs.writeFileSync("package.json", JSON.stringify({ engines: { node } }));
		}

		const { default: configs } = await import(
			`../configs.js?case=${description}`
		);
		assert.ok(configs.recommended.includes(configs[expected]));
	});
}

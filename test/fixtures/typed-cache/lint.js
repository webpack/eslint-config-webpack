import path from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { typedCache } from "../../../index.js";
import plugin from "../../../plugins/webpack/index.js";

const project = /** @type {string} */ (process.env.PROJECT);

const eslint = new ESLint({
	cwd: project,
	cache: true,
	cacheLocation: path.join(project, ".eslintcache"),
	overrideConfigFile: true,
	overrideConfig: [
		{
			files: ["**/*.js"],
			languageOptions: {
				sourceType: "commonjs",
				parser: tseslint.parser,
				parserOptions: {
					project: "./tsconfig.json",
					tsconfigRootDir: project,
				},
			},
			plugins: { webpack: plugin },
			rules: { "webpack/no-unnecessary-type-assertion": "error" },
		},
		...(process.env.WITH_HELPER === "true"
			? typedCache({ cwd: project, files: ["**/*.js"] })
			: []),
	],
});

const results = await eslint.lintFiles(["*.js"]);

process.stdout.write(
	JSON.stringify(
		Object.fromEntries(
			results.map((result) => [
				path.basename(result.filePath),
				result.messages.length,
			]),
		),
	),
);

/**
 * Makes `eslint --cache` lint a file again when a file its type information
 * comes from changes, with the APIs ESLint has today.
 *
 * ESLint reuses a cached result only when the file and the configuration
 * computed for it are unchanged; the types a rule reads come from other
 * files, so:
 *
 * 1. While linting, the rules that read types write, once per TypeScript
 * program, the files the program read (`recordProgram`).
 * 2. `typedCache()`, called in `eslint.config.js` on every run, reads those
 * records and gives the typed files a setting with the hash of the current
 * state of every recorded file.
 * 3. When one of them changes, that hash changes, so ESLint lints every typed
 * file again.
 */

import crypto from "node:crypto";
import path from "node:path";
import {
	createFileHasher,
	hashRecord,
	readRecords,
	writeRecord,
} from "../../performance/utils/dependency-cache.js";

/** @import { Linter, Rule } from "eslint" */
/** @import * as ts from "typescript" */

/** Setting with the directory the records are kept in; its presence enables them */
const CACHE_DIRECTORY_SETTING = "webpack/types/cache";
/** Setting with the hash of every file the recorded programs read */
const SOURCES_SETTING = "webpack/types/sources";

/** @type {WeakSet<ts.Program>} */
const recordedPrograms = new WeakSet();

/**
 * Stores the files a linted file's TypeScript program read, once per program,
 * when `typedCache()` enabled the records.
 * @param {Rule.RuleContext} context the rule context
 */
const recordProgram = (context) => {
	const cacheDirectory = context.settings[CACHE_DIRECTORY_SETTING];
	const program = /** @type {ts.Program | null | undefined} */ (
		context.sourceCode.parserServices?.program
	);

	if (
		typeof cacheDirectory !== "string" ||
		!program ||
		recordedPrograms.has(program)
	) {
		return;
	}

	recordedPrograms.add(program);

	const configFile = program.getCompilerOptions().configFilePath;
	/** @type {Set<string>} */
	const files = new Set();

	if (typeof configFile === "string") files.add(path.resolve(configFile));

	for (const sourceFile of program.getSourceFiles()) {
		files.add(path.resolve(sourceFile.fileName));
	}

	// A program without a configuration file is inferred for the linted file
	writeRecord(
		cacheDirectory,
		typeof configFile === "string"
			? path.resolve(configFile)
			: context.physicalFilename,
		{ files, missing: new Set() },
	);
};

/**
 * @typedef {object} TypedCacheOptions
 * @property {string=} cwd directory `eslint.config.js` is in (default: `process.cwd()`)
 * @property {string[]=} files patterns of the files linted with type information (default: every file)
 * @property {string=} cacheDirectory where to keep the records (default: `node_modules/.cache/eslint-config-webpack/types`)
 */

/**
 * Configs that make `eslint --cache` lint the typed files again when a file
 * their TypeScript program read changes. Spread it at the end of
 * `eslint.config.js`.
 * @param {TypedCacheOptions=} options options
 * @returns {Linter.Config[]} configs
 */
const typedCache = (options = {}) => {
	const cwd = path.resolve(options.cwd ?? process.cwd());
	const cacheDirectory = path.resolve(
		cwd,
		options.cacheDirectory ??
			path.join("node_modules", ".cache", "eslint-config-webpack", "types"),
	);
	const files = options.files ? { files: options.files } : {};
	const hashFile = createFileHasher();
	const hash = crypto.createHash("sha1");

	for (const record of readRecords(cacheDirectory).toSorted((a, b) =>
		a.file < b.file ? -1 : a.file > b.file ? 1 : 0,
	)) {
		hash.update(`${record.file}\n`);
		hashRecord(hash, record, hashFile);
	}

	return [
		{
			name: "webpack/types/cache",
			...files,
			settings: {
				[CACHE_DIRECTORY_SETTING]: cacheDirectory,
				[SOURCES_SETTING]: hash.digest("hex"),
			},
		},
	];
};

export { CACHE_DIRECTORY_SETTING, SOURCES_SETTING, recordProgram, typedCache };

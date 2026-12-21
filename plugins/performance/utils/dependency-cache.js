/**
 * Makes `eslint --cache` lint a file again when a file it depends on changes,
 * with the APIs ESLint has today.
 *
 * ESLint reuses a cached result only when the file and the configuration
 * computed for it are unchanged, and that configuration includes `settings`.
 * So:
 *
 * 1. While linting, `performance/monomorphic-class-shape` writes, for each file,
 * the files it read to find its parent classes and the paths it looked for
 * but did not find (`writeRecord`).
 * 2. `monomorphicCache()`, called in `eslint.config.js` on every run, reads
 * those records and gives each file a setting with the hash of the current
 * state of its dependencies.
 * 3. When a dependency changes, that hash changes, so ESLint lints the file
 * again; the other files keep their cached results.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { threadId } from "node:worker_threads";

/** @import { Linter } from "eslint" */

/** Setting with the directory the records are kept in; its presence enables them */
const CACHE_DIRECTORY_SETTING = "performance/monomorphic-class-shape/cache";
/** Setting with the hash of the dependencies of a file */
const DEPENDENCIES_SETTING = "performance/monomorphic-class-shape/dependencies";

const RECORD_VERSION = 1;

/**
 * @typedef {object} DependencyRecord
 * @property {number} version format version
 * @property {string} file linted file
 * @property {string[]} files files its result depends on
 * @property {string[]} missing paths whose creation may change its result
 */

/**
 * @param {string} cwd directory ESLint runs in
 * @returns {string} default directory for the records
 */
const defaultCacheDirectory = (cwd) =>
	path.join(
		cwd,
		"node_modules",
		".cache",
		"eslint-config-webpack",
		"monomorphic-class-shape",
	);

/**
 * @param {string} cacheDirectory directory of the records
 * @param {string} file linted file
 * @returns {string} path of its record
 */
const recordPath = (cacheDirectory, file) =>
	path.join(
		cacheDirectory,
		`${crypto.createHash("sha1").update(file).digest("hex")}.json`,
	);

/**
 * Stores the dependencies of a linted file, or removes its record when it has
 * none. Leaves an unchanged record alone, so files are not rewritten on every run.
 * @param {string} cacheDirectory directory of the records
 * @param {string} file linted file
 * @param {{ files: Set<string>, missing: Set<string> }} dependencies its dependencies
 * @returns {boolean} whether the record on disk now matches
 */
const writeRecord = (cacheDirectory, file, dependencies) => {
	const target = recordPath(cacheDirectory, file);
	const files = [...dependencies.files]
		.filter((item) => item !== file)
		.toSorted();
	const missing = [...dependencies.missing].toSorted();

	try {
		if (files.length === 0 && missing.length === 0) {
			fs.rmSync(target, { force: true });
			return true;
		}

		/** @type {DependencyRecord} */
		const record = { version: RECORD_VERSION, file, files, missing };
		const content = JSON.stringify(record);

		try {
			if (fs.readFileSync(target, "utf8") === content) return true;
		} catch {
			// No record yet
		}

		fs.mkdirSync(cacheDirectory, { recursive: true });

		// Write and rename, so a parallel ESLint worker never reads half a record;
		// `--concurrency` workers are threads of one process
		const temporary = `${target}.${process.pid}.${threadId}.tmp`;

		fs.writeFileSync(temporary, content);
		fs.renameSync(temporary, target);

		return true;
	} catch {
		// The records only make the cache more precise: linting goes on without them
		return false;
	}
};

/**
 * @param {string} cacheDirectory directory of the records
 * @returns {DependencyRecord[]} every valid record
 */
const readRecords = (cacheDirectory) => {
	/** @type {string[]} */
	let names;

	try {
		names = fs.readdirSync(cacheDirectory);
	} catch {
		return [];
	}

	/** @type {DependencyRecord[]} */
	const records = [];

	for (const name of names) {
		if (!name.endsWith(".json")) continue;

		try {
			const record = JSON.parse(
				fs.readFileSync(path.join(cacheDirectory, name), "utf8"),
			);

			if (
				record?.version === RECORD_VERSION &&
				typeof record.file === "string" &&
				Array.isArray(record.files) &&
				Array.isArray(record.missing)
			) {
				records.push(record);
			}
		} catch {
			// Being written by another process, or broken: ignored
		}
	}

	return records;
};

/**
 * Creates a function that hashes file contents, reading each file once.
 * @returns {(file: string) => string} the hash of a file's content, or `-` when it cannot be read
 */
const createFileHasher = () => {
	/** @type {Map<string, string>} */
	const fileHashes = new Map();

	return (file) => {
		let hash = fileHashes.get(file);

		if (hash === undefined) {
			try {
				hash = crypto
					.createHash("sha1")
					.update(fs.readFileSync(file))
					.digest("hex");
			} catch {
				hash = "-";
			}

			fileHashes.set(file, hash);
		}

		return hash;
	};
};

/**
 * Adds the current state of a record's dependencies to a hash.
 * @param {crypto.Hash} hash the hash to update
 * @param {DependencyRecord} record the record
 * @param {(file: string) => string} hashFile hashes a file's content
 */
const hashRecord = (hash, record, hashFile) => {
	for (const file of record.files) {
		hash.update(`${file}\0${hashFile(file)}\n`);
	}

	for (const file of record.missing) {
		hash.update(`${file}\0${fs.existsSync(file) ? "+" : "-"}\n`);
	}
};

/**
 * Escapes a path for a glob pattern.
 * @param {string} value relative path
 * @returns {string} pattern that matches only that path
 */
const escapeGlob = (value) => value.replaceAll(/[!#$()*+?@[\\\]^{|}]/g, "\\$&");

/**
 * @typedef {object} MonomorphicCacheOptions
 * @property {string=} cwd directory `eslint.config.js` is in, which `files` patterns are relative to (default: `process.cwd()`)
 * @property {string=} cacheDirectory where to keep the records (default: `node_modules/.cache/eslint-config-webpack/monomorphic-class-shape`)
 */

/**
 * Configs that make `eslint --cache` lint a file again when one of the parent
 * classes `performance/monomorphic-class-shape` read for it changes.
 * Spread it at the end of `eslint.config.js`.
 * @param {MonomorphicCacheOptions=} options options
 * @returns {Linter.Config[]} configs
 */
const monomorphicCache = (options = {}) => {
	const cwd = path.resolve(options.cwd ?? process.cwd());
	const cacheDirectory = path.resolve(
		cwd,
		options.cacheDirectory ?? defaultCacheDirectory(cwd),
	);

	/** @type {Linter.Config[]} */
	const configs = [
		{
			name: "performance/monomorphic-class-shape/cache",
			settings: { [CACHE_DIRECTORY_SETTING]: cacheDirectory },
		},
	];

	const hashFile = createFileHasher();

	for (const record of readRecords(cacheDirectory)) {
		const relative = path.relative(cwd, record.file);

		if (
			relative === "" ||
			relative.startsWith("..") ||
			path.isAbsolute(relative)
		) {
			continue;
		}

		const hash = crypto.createHash("sha1");

		hashRecord(hash, record, hashFile);
		configs.push({
			name: `performance/monomorphic-class-shape/cache/${relative}`,
			files: [escapeGlob(relative.split(path.sep).join("/"))],
			settings: { [DEPENDENCIES_SETTING]: hash.digest("hex") },
		});
	}

	return configs;
};

export {
	CACHE_DIRECTORY_SETTING,
	DEPENDENCIES_SETTING,
	createFileHasher,
	defaultCacheDirectory,
	hashRecord,
	monomorphicCache,
	readRecords,
	writeRecord,
};

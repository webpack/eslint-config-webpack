import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// TODO: remove this file and the bundled `typescript6` dependency once typescript-eslint
// supports TypeScript 7: https://github.com/typescript-eslint/typescript-eslint/issues/10940

const require = module.createRequire(import.meta.url);

// Feature-detected below: `registerHooks` arrived in Node.js 22.15 and hooks `require()` too
// eslint-disable-next-line n/no-unsupported-features/node-builtins
const { registerHooks } = module;

/** TypeScript 7 exposes no compiler API at its bare entry, only its version. */
const FIRST_UNSUPPORTED_MAJOR = 7;

/** TypeScript 6.0, bundled so its `tsc` can't replace the project's in `node_modules/.bin` */
const FALLBACK = "typescript6";

const NODE_MODULES = `${path.sep}node_modules${path.sep}`;

const ROOT = fileURLToPath(new URL("../../", import.meta.url)).slice(0, -1);

/** @type {{ name: string, dependencies: Record<string, string> }} */
const manifest = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
);

/** Package names whose requests get the redirect, wherever they are installed */
const ownedNames = new Set([
	manifest.name,
	...Object.keys(manifest.dependencies),
]);

/** Directories of packages that an owned package loaded, such as `ts-api-utils` */
const ownedDirectories = new Set();

/** @typedef {{ directory: string, name: string }} Package */

/**
 * @param {string | undefined} url URL of a requesting or resolved module
 * @returns {Package | undefined} its package, `undefined` outside any
 */
const packageOf = (url) => {
	if (!url || !url.startsWith("file:")) return;

	const file = fileURLToPath(url);
	const index = file.lastIndexOf(NODE_MODULES);

	if (index === -1) {
		// This package's own checkout, as in development
		return file.startsWith(ROOT + path.sep)
			? { directory: ROOT, name: manifest.name }
			: undefined;
	}

	const start = index + NODE_MODULES.length;
	const parts = file.slice(start).split(path.sep);
	const length = parts[0].startsWith("@") ? 2 : 1;

	return {
		directory: file.slice(0, start) + parts.slice(0, length).join(path.sep),
		name: parts.slice(0, length).join("/"),
	};
};

/**
 * @param {Package | undefined} pkg a requester's package
 * @returns {boolean} `true` when this config loaded it, directly or through its dependencies
 */
const isOwned = (pkg) =>
	pkg !== undefined &&
	(ownedNames.has(pkg.name) || ownedDirectories.has(pkg.directory));

/** @type {Map<string, boolean>} */
const unsupportedByManifest = new Map();

/**
 * @param {string} manifestUrl URL of a `typescript` package's `package.json`
 * @returns {boolean} `true` when that TypeScript is 7 or newer
 */
const isUnsupported = (manifestUrl) => {
	let result = unsupportedByManifest.get(manifestUrl);

	if (result === undefined) {
		const { version } = JSON.parse(
			fs.readFileSync(fileURLToPath(manifestUrl), "utf8"),
		);

		result = Number.parseInt(version, 10) >= FIRST_UNSUPPORTED_MAJOR;
		unsupportedByManifest.set(manifestUrl, result);
	}

	return result;
};

/**
 * Resolve `typescript` and its subpaths to the bundled TypeScript 6.0 when this config
 * or a package it loaded requests them and would get TypeScript 7 or newer, which has no
 * compiler API. Subpaths TypeScript 7 exports itself, such as `typescript/sync`, stay on it.
 * @type {import("node:module").ResolveHookSync}
 */
const resolve = (specifier, context, nextResolve) => {
	if (!isOwned(packageOf(context.parentURL))) {
		return nextResolve(specifier, context);
	}

	if (specifier !== "typescript" && !specifier.startsWith("typescript/")) {
		const result = nextResolve(specifier, context);
		const resolved = packageOf(result.url);

		if (resolved) ownedDirectories.add(resolved.directory);

		return result;
	}

	let manifestUrl;

	try {
		manifestUrl = nextResolve("typescript/package.json", context).url;
	} catch {
		return nextResolve(specifier, context);
	}

	if (!isUnsupported(manifestUrl)) return nextResolve(specifier, context);

	if (specifier === "typescript") {
		// A broken TypeScript 7 install still fails as it would without this hook
		nextResolve(specifier, context);
	} else {
		try {
			return nextResolve(specifier, context);
		} catch (error) {
			// Such as `typescript/lib/tsserverlibrary`, which typescript-eslint's project service loads
			if (
				/** @type {NodeJS.ErrnoException} */ (error).code !==
				"ERR_PACKAGE_PATH_NOT_EXPORTED"
			) {
				throw error;
			}
		}
	}

	const target = require.resolve(
		`${FALLBACK}${specifier.slice("typescript".length)}`,
	);

	return {
		url: pathToFileURL(target).href,
		// Such as `typescript/lib/typesMap.json`, which CommonJS would parse as JavaScript
		format: target.endsWith(".json") ? "json" : "commonjs",
		shortCircuit: true,
	};
};

if (typeof registerHooks === "function") registerHooks({ resolve });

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

/** @type {Map<string, string | null>} */
const packageRootByDirectory = new Map();

/**
 * @param {string} directory directory of a module
 * @returns {string | null} the closest directory with a named `package.json`, `null` outside any
 */
const packageRootOf = (directory) => {
	let result = packageRootByDirectory.get(directory);

	if (result === undefined) {
		let name;

		try {
			({ name } = JSON.parse(
				fs.readFileSync(path.join(directory, "package.json"), "utf8"),
			));
		} catch {
			// No or unreadable `package.json`: look further up
		}

		const parent = path.dirname(directory);

		// A nameless `package.json`, such as `{ "type": "module" }` in `dist`, is no package root
		result = name
			? directory
			: parent === directory
				? null
				: packageRootOf(parent);
		packageRootByDirectory.set(directory, result);
	}

	return result;
};

/**
 * @param {string | undefined} url URL of a requesting or resolved module
 * @returns {string | null} the root directory of its package, `null` outside any
 */
const packageRootOfUrl = (url) =>
	url && url.startsWith("file:")
		? packageRootOf(path.dirname(fileURLToPath(url)))
		: null;

const ROOT = fs.realpathSync(fileURLToPath(new URL("../../", import.meta.url)));

/** @type {{ dependencies: Record<string, string> }} */
const { dependencies } = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
);

/**
 * Real root directories of this package, the dependencies it resolves and the packages
 * those load, such as `ts-api-utils`; other installs of the same names stay out.
 * @type {Set<string>}
 */
const ownedRoots = new Set([ROOT]);

for (const name of Object.keys(dependencies)) {
	// Node.js's lookup, without `exports`, which may hide `package.json`
	for (let directory = ROOT; ; directory = path.dirname(directory)) {
		const candidate = path.join(directory, "node_modules", name);

		if (fs.existsSync(path.join(candidate, "package.json"))) {
			// Real path, as Node.js reports a linked workspace package
			ownedRoots.add(fs.realpathSync(candidate));
			break;
		}

		if (path.dirname(directory) === directory) break;
	}
}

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
	const requester = packageRootOfUrl(context.parentURL);

	if (requester === null || !ownedRoots.has(requester)) {
		return nextResolve(specifier, context);
	}

	if (specifier !== "typescript" && !specifier.startsWith("typescript/")) {
		const result = nextResolve(specifier, context);
		const resolved = packageRootOfUrl(result.url);

		// By name only: ESLint imports each config file by URL, and its project isn't ours
		if (resolved !== null && !/^(?:\.|\/|[a-z][a-z\d+.-]*:)/i.test(specifier)) {
			ownedRoots.add(resolved);
		}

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

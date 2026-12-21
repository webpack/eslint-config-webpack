import fs from "node:fs";
import module from "node:module";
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
 * Resolve `typescript` and its subpaths to the bundled TypeScript 6.0 wherever
 * the requester would get TypeScript 7 or newer, which has no compiler API.
 * Subpaths TypeScript 7 exports itself, such as `typescript/sync`, stay on it.
 * @type {import("node:module").ResolveHookSync}
 */
const resolve = (specifier, context, nextResolve) => {
	if (specifier !== "typescript" && !specifier.startsWith("typescript/")) {
		return nextResolve(specifier, context);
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

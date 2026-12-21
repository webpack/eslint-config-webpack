import module from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

// TODO: remove this file and the `typescript6` dependency once typescript-eslint
// supports TypeScript 7: https://github.com/typescript-eslint/typescript-eslint/issues/10940

const require = module.createRequire(import.meta.url);

// Feature-detected below: `registerHooks` arrived in Node.js 22.15 and hooks `require()` too
// eslint-disable-next-line n/no-unsupported-features/node-builtins
const { registerHooks } = module;

/** TypeScript 7 exposes no compiler API at its bare entry, only its version. */
const FIRST_UNSUPPORTED_MAJOR = 7;

/**
 * Resolve `typescript` from `directory` and read its version.
 * @param {string} directory directory the request starts from
 * @returns {{ entry: string, version: string } | undefined} resolved entry and version, or `undefined` without TypeScript
 */
function resolveTypeScript(directory) {
	const requireFrom = module.createRequire(path.join(directory, "noop.js"));

	try {
		return {
			entry: requireFrom.resolve("typescript"),
			version: requireFrom("typescript/package.json").version,
		};
	} catch {
		return undefined;
	}
}

/**
 * Make bare `typescript` requests load the bundled TypeScript 6 when the one
 * resolved from `directory` is TypeScript 7 or newer, whose bare entry has no compiler API.
 * @param {string} directory directory typescript-eslint resolves `typescript` from
 * @returns {boolean} `true` when the redirect was installed
 */
export function installTypeScriptFallback(directory) {
	if (typeof registerHooks !== "function") return false;

	const resolved = resolveTypeScript(directory);

	if (
		!resolved ||
		Number.parseInt(resolved.version, 10) < FIRST_UNSUPPORTED_MAJOR
	) {
		return false;
	}

	const unsupportedUrl = pathToFileURL(resolved.entry).href;
	const fallbackUrl = pathToFileURL(require.resolve("typescript6")).href;

	registerHooks({
		resolve(specifier, context, nextResolve) {
			const result = nextResolve(specifier, context);

			if (specifier !== "typescript" || result.url !== unsupportedUrl) {
				return result;
			}

			return { url: fallbackUrl, format: "commonjs", shortCircuit: true };
		},
	});

	return true;
}

installTypeScriptFallback(
	path.dirname(require.resolve("typescript-eslint/package.json")),
);

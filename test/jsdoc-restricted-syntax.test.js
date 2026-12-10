import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Linter } from "eslint";
import configs from "../configs/typescript.js";

const RULE = "jsdoc/no-restricted-syntax";
const jsdocConfig = configs["typescript/jsdoc"];
const linter = new Linter({ configType: "flat" });

/**
 * @param {string} comment JSDoc block placed above a function
 * @returns {import("eslint").Linter.LintMessage[]} messages of the rule under test
 */
const lint = (comment) =>
	linter.verify(
		`${comment}\nfunction fn() {}\n`,
		[
			{
				...jsdocConfig,
				rules: { [RULE]: jsdocConfig.rules[RULE] },
			},
		],
		"file.js",
	);

describe(RULE, () => {
	for (const comment of [
		"/** @param {(a: string) => number} callback callback */",
		"/** @param {string=} arg optional argument */",
		"/** @returns {unknown} result */",
		"/** @param {object} options options */",
		"/** @typedef {object} Options */",
		"/** @typedef {{ a: number }} Options */",
		"/** @param {string | null} value value */",
		"/** @returns {Map<string, number | null> | null} result */",
		// A tuple's optional element
		"/** @returns {[string, number?]} result */",
		"/** @returns {[(string | null)?, ...number[]]} result */",
	]) {
		it(`allows ${comment}`, () => {
			assert.deepEqual(lint(comment), []);
		});
	}

	for (const comment of [
		"/** @param {function(string): number} callback callback */",
		"/** @param {string} [arg] optional argument */",
		"/** @param {?} value value */",
		"/** @returns {Object} result */",
		"/** @typedef {{ a: Object }} Options */",
		"/** @param {?string} value value */",
		"/** @param {string?} value value */",
		"/** @returns {Map<string, ?number>} result */",
		"/** @param {!string} value value */",
		"/** @returns {[?string]} result */",
		"/** @returns {[Array<string?>]} result */",
	]) {
		it(`reports ${comment}`, () => {
			const messages = lint(comment);
			assert.equal(messages.length, 1);
			assert.equal(messages[0].ruleId, RULE);
		});
	}
});

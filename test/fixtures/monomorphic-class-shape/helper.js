const getDetails = () => "details";

/**
 * @param {object} target object
 * @param {Error} error wrapped error
 */
function wrap(target, error) {
	Object.defineProperty(target, "fromBase", { get: getDetails });
	Object.defineProperty(target, "details", { get: () => error.message });
}

module.exports = wrap;

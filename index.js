import configs from "./configs.js";

export default configs.recommended;

export { monomorphicCache } from "./plugins/performance/index.js";
export { typedCache } from "./plugins/webpack/utils/type-cache.js";

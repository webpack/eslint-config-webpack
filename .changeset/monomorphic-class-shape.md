---
"eslint-config-webpack": minor
---

Add `performance/monomorphic-class-shape` (not enabled by default): every property of `this` is created in the constructor or as a class field, on every path, and never deleted, so all instances of a class share one hidden class, and accessors defined with `Object.defineProperty` keep instances out of dictionary mode. Functions the instance is passed to (`helper(this)`) are followed. Parent classes in other files are found with `enhanced-resolve` and read, and the new `monomorphicCache()` config makes `eslint --cache` lint a subclass again when one of its parents changes.

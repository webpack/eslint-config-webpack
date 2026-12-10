/**
 * Collects how the methods of a class create, change and delete the properties
 * of `this`: the data `performance/monomorphic-class-shape` needs, for the
 * class being linted and for its parent classes in other files alike. Works on
 * any ESTree AST, with or without `parent` links and scope analysis.
 */

/** @import { Node, Pattern, Function as FunctionNode, ClassBody, MethodDefinition, PropertyDefinition, MemberExpression } from "estree" */

/**
 * @typedef {object} ShapeEvent
 * @property {"assign" | "delete" | "call" | "helper"} kind what happens to the property; `helper` is a call that passes the instance to a function: `helper(this)`
 * @property {string} name property (or, for `call`, method) name; for `helper`, the index of the argument that is the instance
 * @property {Node} node node to report; for `helper`, the callee
 * @property {Node=} at for an event in a function the instance was passed to, the call in the class, where to report it
 * @property {boolean} conditional whether it only happens on some paths
 * @property {boolean} deferred whether it happens in a callback, so maybe after the constructor
 * @property {Node} statement statement of the function body it is in
 * @property {BranchStep[]=} branches for an event that happens on every path once the `if`/`else` statements around it chose a side: those statements, outermost first, and the sides it is on
 * @property {DefineInfo=} define for an `assign` made by `Object.defineProperty`: what the descriptor defines
 */

/**
 * @typedef {object} DefineInfo
 * @property {boolean} accessor whether the descriptor has a getter or a setter
 * @property {Node | undefined} closure a getter or setter created by the call, so a new one for every call
 */

/** @typedef {{ id: Node, side: 0 | 1 }} BranchStep */

/** @typedef {{ conditional: boolean, deferred: boolean, statement: Node, inConstructor: boolean }} WalkState */

const SKIPPED_KEYS = new Set([
	"parent",
	"loc",
	"range",
	"start",
	"end",
	"tokens",
	"comments",
	"leadingComments",
	"trailingComments",
	"typeAnnotation",
	"returnType",
	"typeParameters",
	"typeArguments",
	"decorators",
]);

/**
 * @param {unknown} value value
 * @returns {value is Node} whether the value is an AST node
 */
const isNode = (value) =>
	typeof value === "object" &&
	value !== null &&
	typeof (/** @type {{ type?: unknown }} */ (value).type) === "string";

/**
 * @param {Node} node node
 * @returns {Node[]} child nodes, in source order
 */
const childrenOf = (node) => {
	/** @type {Node[]} */
	const children = [];

	for (const key of Object.keys(node)) {
		if (SKIPPED_KEYS.has(key)) continue;

		const value = /** @type {Record<string, unknown>} */ (
			/** @type {unknown} */ (node)
		)[key];

		if (Array.isArray(value)) {
			for (const item of value) if (isNode(item)) children.push(item);
		} else if (isNode(value)) {
			children.push(value);
		}
	}

	return children;
};

/**
 * Name of a property in `this.name`, `this["name"]` or a class member key.
 * @param {Node} key key node
 * @param {boolean} computed whether the key is computed
 * @returns {string | undefined} the name, or `undefined` for a private or dynamic key
 */
const keyName = (key, computed) => {
	if (!computed && key.type === "Identifier") return key.name;

	if (
		key.type === "Literal" &&
		(typeof key.value === "string" || typeof key.value === "number")
	) {
		return String(key.value);
	}

	if (
		key.type === "TemplateLiteral" &&
		key.expressions.length === 0 &&
		key.quasis.length === 1
	) {
		return key.quasis[0].value.cooked ?? undefined;
	}

	return undefined;
};

// The parameter that holds the instance, while walking a function the
// instance is passed to, as in `helper(this)`: `this` means something else there
/** @type {string | undefined} */
let selfName;

/**
 * @param {Node} node node
 * @returns {boolean} whether it is the instance: `this`, or the parameter that holds it
 */
const isSelf = (node) =>
	selfName === undefined
		? node.type === "ThisExpression"
		: node.type === "Identifier" && node.name === selfName;

/**
 * @param {Node} node node
 * @returns {string | undefined} the property name when `node` is `this.name`
 */
const thisPropertyName = (node) => {
	if (node.type !== "MemberExpression" || !isSelf(node.object)) {
		return undefined;
	}

	return keyName(node.property, node.computed);
};

/**
 * Members of `this` a pattern (or plain assignment target) writes to.
 * @param {Pattern | Node} pattern assignment target
 * @param {MemberExpression[]} result collected members
 * @returns {MemberExpression[]} `result`
 */
const thisTargets = (pattern, result = []) => {
	switch (pattern.type) {
		case "MemberExpression":
			if (isSelf(pattern.object)) result.push(pattern);
			break;
		case "ArrayPattern":
			for (const element of pattern.elements) {
				if (element) thisTargets(element, result);
			}
			break;
		case "ObjectPattern":
			for (const property of pattern.properties) {
				thisTargets(
					property.type === "RestElement" ? property : property.value,
					result,
				);
			}
			break;
		case "AssignmentPattern":
			thisTargets(pattern.left, result);
			break;
		case "RestElement":
			thisTargets(pattern.argument, result);
			break;
		default:
			break;
	}

	return result;
};

/**
 * @param {Node} node a callee
 * @returns {boolean} whether it is `Object.assign`
 */
const isObjectAssign = (node) =>
	node.type === "MemberExpression" &&
	!node.computed &&
	node.object.type === "Identifier" &&
	node.object.name === "Object" &&
	node.property.type === "Identifier" &&
	node.property.name === "assign";

/**
 * @param {Node} node a callee
 * @param {string} object object name
 * @param {string} property method name
 * @returns {boolean} whether it is `object.property`
 */
const isStaticMethod = (node, object, property) =>
	node.type === "MemberExpression" &&
	!node.computed &&
	node.object.type === "Identifier" &&
	node.object.name === object &&
	node.property.type === "Identifier" &&
	node.property.name === property;

/**
 * What a property descriptor written as an object literal defines.
 * @param {Node | undefined} descriptor descriptor
 * @returns {DefineInfo} the accessor and its functions, if the descriptor can be read
 */
const describeDescriptor = (descriptor) => {
	/** @type {DefineInfo} */
	const info = { accessor: false, closure: undefined };

	if (!descriptor || descriptor.type !== "ObjectExpression") return info;

	for (const property of descriptor.properties) {
		if (property.type !== "Property") continue;

		const name = keyName(property.key, property.computed);

		if (name !== "get" && name !== "set") continue;

		info.accessor = true;

		if (
			!info.closure &&
			(property.value.type === "FunctionExpression" ||
				property.value.type === "ArrowFunctionExpression")
		) {
			info.closure = property.value;
		}
	}

	return info;
};

/**
 * Properties of `this` that `Object.defineProperty(this, …)`,
 * `Reflect.defineProperty(this, …)` or `Object.defineProperties(this, …)`
 * defines.
 * @param {import("estree").CallExpression} node call
 * @returns {{ name: string, node: Node, define: DefineInfo }[]} the properties with a static name
 */
const definedProperties = (node) => {
	const { callee } = node;
	const [target, key, descriptor] = node.arguments;

	if (!target || !isSelf(target)) return [];

	if (
		isStaticMethod(callee, "Object", "defineProperty") ||
		isStaticMethod(callee, "Reflect", "defineProperty")
	) {
		const name = key && keyName(key, true);

		return name === undefined
			? []
			: [
					{
						name,
						node: key,
						define: describeDescriptor(/** @type {Node} */ (descriptor)),
					},
				];
	}

	if (
		isStaticMethod(callee, "Object", "defineProperties") &&
		key &&
		key.type === "ObjectExpression"
	) {
		/** @type {{ name: string, node: Node, define: DefineInfo }[]} */
		const result = [];

		for (const property of key.properties) {
			if (property.type !== "Property") continue;

			const name = keyName(property.key, property.computed);

			if (name !== undefined) {
				result.push({
					name,
					node: property.key,
					define: describeDescriptor(property.value),
				});
			}
		}

		return result;
	}

	return [];
};

/**
 * @param {Node | null | undefined} argument argument of a `return`
 * @returns {boolean} whether it may return something else than `undefined`
 */
const returnsValue = (argument) => {
	if (!argument) return false;
	if (argument.type === "Identifier") return argument.name !== "undefined";

	return !(argument.type === "UnaryExpression" && argument.operator === "void");
};

/**
 * Walks the body of a function that has the class instance as `this`.
 * @param {Node} node node to walk
 * @param {WalkState} state where the node is
 * @param {ShapeEvent[]} events collected events
 * @returns {boolean} whether the node may return from the function
 */
const walk = (node, state, events) => {
	/**
	 * @param {Node | null | undefined} child child node
	 * @param {Partial<WalkState>=} change how the child's position differs
	 * @returns {boolean} whether the child may return
	 */
	const visit = (child, change) => {
		if (!child) return false;

		return walk(child, change ? { ...state, ...change } : state, events);
	};

	/**
	 * Default values in a destructuring target run only when a value is missing.
	 * @param {Node} pattern pattern
	 */
	const visitPatternDefaults = (pattern) => {
		for (const child of childrenOf(pattern)) {
			if (child.type === "AssignmentPattern") {
				visitPatternDefaults(child.left);
				visit(child.right, { conditional: true });
			} else if (child.type === "MemberExpression") {
				if (!isSelf(child.object)) visit(child);
			} else {
				visitPatternDefaults(child);
			}
		}
	};

	/**
	 * @param {Node[]} statements statements run in order
	 * @returns {boolean} whether one of them may return
	 */
	const visitStatements = (statements) => {
		let returned = false;

		for (const statement of statements) {
			// Everything after a statement that may return happens on some paths only
			if (visit(statement, { conditional: state.conditional || returned })) {
				returned = true;
			}
		}

		return returned;
	};

	switch (node.type) {
		// Their own `this`
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ClassDeclaration":
		case "ClassExpression":
			return false;
		case "ArrowFunctionExpression":
			// Called later, maybe never: `this` is the same but the constructor is over
			visit(node.body, {
				deferred: true,
				conditional: true,
				inConstructor: false,
			});
			return false;
		case "ReturnStatement":
			visit(node.argument);

			// A constructor returning an object drops `this`, like a `throw`
			return !(state.inConstructor && returnsValue(node.argument));
		case "BlockStatement":
		case "StaticBlock":
			return visitStatements(node.body);
		case "IfStatement": {
			visit(node.test);

			if (!node.alternate || state.conditional) {
				const consequent = visit(node.consequent, { conditional: true });
				const alternate = visit(node.alternate, { conditional: true });

				return consequent || alternate;
			}

			// `if (a) { this.x = 1; } else { this.x = 2; }` gives every instance
			// the same shape: tag what each side does on all its paths, so the
			// rule can compare the two sides
			let returned = false;

			for (const [side, branch] of /** @type {const} */ ([
				[0, node.consequent],
				[1, node.alternate],
			])) {
				/** @type {ShapeEvent[]} */
				const branchEvents = [];

				if (walk(branch, state, branchEvents)) returned = true;

				for (const event of branchEvents) {
					// On all paths of this side, or of a side of an `if`/`else` in it
					if (event.branches) {
						event.branches = [{ id: node, side }, ...event.branches];
					} else if (!event.conditional && !event.deferred) {
						event.branches = [{ id: node, side }];
					}

					event.conditional = true;
				}

				events.push(...branchEvents);
			}

			return returned;
		}
		case "ConditionalExpression":
			visit(node.test);
			visit(node.consequent, { conditional: true });
			visit(node.alternate, { conditional: true });
			return false;
		case "LogicalExpression":
			visit(node.left);
			visit(node.right, { conditional: true });
			return false;
		case "ChainExpression":
			// `this.a?.b(this.c = 1)` may stop before the assignment
			visit(node.expression, { conditional: true });
			return false;
		case "SwitchStatement": {
			visit(node.discriminant);
			let returned = false;

			for (const switchCase of node.cases) {
				visit(switchCase.test, { conditional: true });
				if (
					walk(
						{ type: "BlockStatement", body: switchCase.consequent },
						{ ...state, conditional: true },
						events,
					)
				) {
					returned = true;
				}
			}

			return returned;
		}
		case "ForStatement":
			visit(node.init);
			visit(node.test);
			return (
				visit(node.body, { conditional: true }) ||
				visit(node.update, { conditional: true })
			);
		case "ForInStatement":
		case "ForOfStatement":
			visit(node.right);
			visit(node.left, { conditional: true });
			return visit(node.body, { conditional: true });
		case "WhileStatement":
			visit(node.test);
			return visit(node.body, { conditional: true });
		case "TryStatement": {
			// A statement in `try` may throw before the ones after it run
			const block = visit(node.block, { conditional: true });
			const handler = visit(node.handler, { conditional: true });
			const finalizer = visit(node.finalizer);

			return block || handler || finalizer;
		}
		case "AssignmentExpression": {
			for (const target of thisTargets(node.left)) {
				const name = thisPropertyName(target);

				if (name !== undefined) {
					events.push({ kind: "assign", name, node: target, ...state });
				}

				visit(target.property);
			}

			if (node.left.type !== "MemberExpression") {
				visitPatternDefaults(node.left);
			} else if (!isSelf(node.left.object)) {
				visit(node.left);
			}

			// `this.a ||= x`: `x` only runs when `this.a` is falsy
			visit(node.right, {
				conditional: state.conditional || node.operator.length === 3,
			});

			return false;
		}
		case "UpdateExpression": {
			const name = thisPropertyName(node.argument);

			if (name !== undefined) {
				events.push({ kind: "assign", name, node: node.argument, ...state });
				return false;
			}

			return visit(node.argument);
		}
		case "UnaryExpression": {
			const name =
				node.operator === "delete"
					? thisPropertyName(node.argument)
					: undefined;

			if (name !== undefined) {
				events.push({ kind: "delete", name, node, ...state });
				return false;
			}

			return visit(node.argument);
		}
		case "CallExpression": {
			for (const child of childrenOf(node)) visit(child);

			const { callee } = node;
			const method = thisPropertyName(callee);

			if (method !== undefined) {
				events.push({ kind: "call", name: method, node, ...state });
			} else if (node.arguments[0] && isSelf(node.arguments[0])) {
				for (const defined of definedProperties(node)) {
					events.push({ kind: "assign", ...defined, ...state });
				}
			}

			const index = node.arguments.findIndex(isSelf);

			if (
				index !== -1 &&
				(callee.type === "Identifier" || callee.type === "MemberExpression") &&
				!(callee.type === "MemberExpression" && isSelf(callee.object)) &&
				!isStaticMethod(callee, "Object", "defineProperty") &&
				!isStaticMethod(callee, "Object", "defineProperties") &&
				!isStaticMethod(callee, "Reflect", "defineProperty") &&
				!isObjectAssign(callee)
			) {
				events.push({
					kind: "helper",
					name: String(index),
					node: callee,
					...state,
				});
			}

			if (
				isObjectAssign(callee) &&
				node.arguments.length > 1 &&
				isSelf(node.arguments[0])
			) {
				for (const source of node.arguments.slice(1)) {
					if (source.type !== "ObjectExpression") continue;

					for (const property of source.properties) {
						if (property.type !== "Property") continue;

						const name = keyName(property.key, property.computed);

						if (name !== undefined) {
							events.push({
								kind: "assign",
								name,
								node: property.key,
								...state,
							});
						}
					}
				}
			}

			return false;
		}
		default: {
			let returned = false;

			if ("body" in node && Array.isArray(node.body)) {
				return visitStatements(/** @type {Node[]} */ (node.body));
			}

			for (const child of childrenOf(node)) {
				if (visit(child)) returned = true;
			}

			return returned;
		}
	}
};

/**
 * @param {FunctionNode} fn function
 * @param {boolean} deferred whether it runs after the constructor
 * @param {boolean} constructor whether it is the constructor
 * @param {string | undefined} self the parameter that holds the instance, for a function the instance is passed to
 * @returns {ShapeEvent[]} events, not cached
 */
const collectFunctionEvents = (fn, deferred, constructor, self) => {
	/** @type {ShapeEvent[]} */
	const events = [];
	const outerSelf = selfName;

	selfName = self;

	try {
		for (const param of fn.params) {
			// Default parameter values run on some calls only
			walk(
				param,
				{
					conditional: true,
					deferred,
					statement: param,
					inConstructor: constructor,
				},
				events,
			);
		}

		if (fn.body.type === "BlockStatement") {
			let returned = false;

			for (const statement of fn.body.body) {
				if (
					walk(
						statement,
						{
							conditional: deferred || returned,
							deferred,
							statement,
							inConstructor: constructor,
						},
						events,
					)
				) {
					returned = true;
				}
			}
		} else {
			walk(
				fn.body,
				{
					conditional: deferred,
					deferred,
					statement: fn.body,
					inConstructor: constructor,
				},
				events,
			);
		}
	} finally {
		selfName = outerSelf;
	}

	return events;
};

// The events of a function never change: they are only read
/** @type {WeakMap<FunctionNode, ShapeEvent[][]>} */
const eventsCache = new WeakMap();

/**
 * Shape events of a function that has the instance as `this`, in source order.
 * The result is shared: do not change it.
 * @param {FunctionNode} fn constructor, method or arrow function
 * @param {boolean=} deferred whether the whole function runs after the constructor
 * @param {boolean=} constructor whether it is the constructor
 * @returns {ShapeEvent[]} events
 */
const functionEvents = (fn, deferred = false, constructor = false) => {
	const key = Number(deferred) * 2 + Number(constructor);
	let cached = eventsCache.get(fn);

	if (!cached) {
		cached = [];
		eventsCache.set(fn, cached);
	}

	return (cached[key] ??= collectFunctionEvents(
		fn,
		deferred,
		constructor,
		undefined,
	));
};

/** @type {WeakMap<FunctionNode, ShapeEvent[][]>} */
const helperEventsCache = new WeakMap();

/**
 * Shape events of a function the instance is passed to, as in `helper(this)`.
 * The result is shared: do not change it.
 * @param {FunctionNode} fn function
 * @param {number} index index of the parameter that holds the instance
 * @returns {ShapeEvent[]} events, none when that parameter is not a plain name
 */
const helperEvents = (fn, index) => {
	let cached = helperEventsCache.get(fn);

	if (!cached) {
		cached = [];
		helperEventsCache.set(fn, cached);
	}

	if (cached[index]) return cached[index];

	let param = /** @type {Node | undefined} */ (fn.params[index]);

	if (param?.type === "AssignmentPattern") param = param.left;

	return (cached[index] =
		param?.type === "Identifier"
			? collectFunctionEvents(fn, false, false, param.name)
			: []);
};

/**
 * @typedef {object} ClassMembers
 * @property {{ name: string, node: PropertyDefinition }[]} fields instance fields, in order
 * @property {MethodDefinition | undefined} constructor the constructor
 * @property {Map<string, FunctionNode>} methods instance methods by name, for `this.init()` calls in the constructor
 * @property {Set<string>} accessors names of instance getters and setters: assigning one calls the setter, it adds no property
 * @property {{ name: string, fn: FunctionNode, deferred: boolean }[]} functions every function run with the instance as `this`, except the constructor
 */

/**
 * @param {ClassBody} body class body
 * @returns {ClassMembers} its instance members
 */
const classMembers = (body) => {
	/** @type {ClassMembers} */
	const members = {
		fields: [],
		constructor: undefined,
		methods: new Map(),
		accessors: new Set(),
		functions: [],
	};

	for (const member of body.body) {
		if (member.type === "MethodDefinition") {
			if (member.static) continue;

			if (member.kind === "constructor") {
				members.constructor = member;
				continue;
			}

			const name = keyName(member.key, member.computed) ?? "[computed]";

			if (member.kind === "method") members.methods.set(name, member.value);
			else members.accessors.add(name);
			members.functions.push({ name, fn: member.value, deferred: false });
		} else if (
			member.type === "PropertyDefinition" ||
			/** @type {string} */ (member.type) === "AccessorProperty"
		) {
			if (member.static) continue;

			const name = keyName(member.key, member.computed);

			if (name !== undefined) {
				members.fields.push({ name, node: member });

				// `accessor x` defines a getter and a setter
				if (member.type !== "PropertyDefinition") members.accessors.add(name);
			}

			const { value } = member;

			if (
				value &&
				(value.type === "ArrowFunctionExpression" ||
					value.type === "FunctionExpression")
			) {
				members.functions.push({
					name: name ?? "[computed]",
					fn: value,
					// An arrow function field keeps the instance as `this`
					deferred: value.type === "ArrowFunctionExpression",
				});
			}
		}
	}

	return members;
};

const MAX_CALL_DEPTH = 4;

/**
 * Finds the function a `helper(this)` call calls.
 * @typedef {(callee: Node, context: unknown) => { fn: FunctionNode, context: unknown } | undefined} ResolveHelper
 * `context` is what the caller needs to resolve names: the module the
 * callee is in.
 */

/**
 * @typedef {object} ExpandOptions
 * @property {ClassMembers} members class members
 * @property {boolean} followMethods whether to replace `this.method()` calls with the events of the method
 * @property {ResolveHelper=} resolveHelper finds the functions of `helper(this)` calls
 * @property {unknown} context context of the outermost function, for `resolveHelper`
 */

/**
 * Replaces the `this.method()` and `helper(this)` calls of a function with
 * what the methods and helpers do, where they are called.
 * @param {ShapeEvent[]} events events of the function
 * @param {ExpandOptions} options options
 * @returns {ShapeEvent[]} expanded events
 */
const expandEvents = (events, options) => {
	const { members, followMethods, resolveHelper } = options;
	/** @type {Set<FunctionNode>} functions on the call stack */
	const seen = new Set();

	/**
	 * @param {ShapeEvent[]} current events of a function
	 * @param {unknown} context context of that function
	 * @param {ShapeEvent | undefined} call the call that runs the function, with where it runs
	 * @returns {ShapeEvent[]} expanded events
	 */
	const expand = (current, context, call) => {
		/** @type {ShapeEvent[]} */
		const result = [];

		for (const event of current) {
			/** @type {ShapeEvent} */
			const located = call
				? {
						...event,
						conditional: event.conditional || call.conditional,
						deferred: event.deferred || call.deferred,
						statement: call.statement,
						at: call.at ?? event.at,
						// What the function does on all its paths, it does where it is called
						branches:
							call.conditional && !call.branches
								? undefined
								: event.branches
									? [...(call.branches ?? []), ...event.branches]
									: event.conditional
										? undefined
										: call.branches,
					}
				: event;

			if (event.kind !== "call" && event.kind !== "helper") {
				result.push(located);
				continue;
			}

			if (seen.size >= MAX_CALL_DEPTH) continue;

			if (event.kind === "call") {
				const method = followMethods
					? members.methods.get(event.name)
					: undefined;

				// Only the class's own methods: a helper's `this.x()` is unrelated
				if (
					!method ||
					event.deferred ||
					seen.has(method) ||
					context !== options.context
				) {
					continue;
				}

				seen.add(method);
				result.push(...expand(functionEvents(method), context, located));
				seen.delete(method);
				continue;
			}

			const helper = resolveHelper?.(event.node, context);

			if (!helper || seen.has(helper.fn)) continue;

			seen.add(helper.fn);
			result.push(
				...expand(helperEvents(helper.fn, Number(event.name)), helper.context, {
					...located,
					// A helper may be in another file: report at the call
					at: located.at ?? event.node,
				}),
			);
			seen.delete(helper.fn);
		}

		return result;
	};

	return expand(events, options.context, undefined);
};

/**
 * Events of the constructor, with the events of the methods it calls as
 * `this.init()` and of the functions it passes the instance to as
 * `helper(this)` in place of those calls.
 * @param {ClassMembers} members class members
 * @param {ResolveHelper=} resolveHelper finds the functions of `helper(this)` calls
 * @param {unknown=} context context of the class, for `resolveHelper`
 * @returns {ShapeEvent[]} events, in the order they happen
 */
const constructorEvents = (members, resolveHelper, context) => {
	if (!members.constructor) return [];

	const fn = members.constructor.value;

	return expandEvents(functionEvents(fn, false, true), {
		members,
		followMethods: true,
		resolveHelper,
		context,
	});
};

/**
 * Methods the constructor calls (directly or through others) as `this.init()`.
 * Their assignments are checked as part of the constructor.
 * @param {ClassMembers} members class members
 * @returns {Set<FunctionNode>} the methods
 */
const methodsCalledByConstructor = (members) => {
	/** @type {Set<FunctionNode>} */
	const called = new Set();

	if (!members.constructor) return called;

	/** @param {FunctionNode} fn function */
	const visit = (fn) => {
		for (const event of functionEvents(fn)) {
			if (event.kind !== "call" || event.deferred) continue;

			const method = members.methods.get(event.name);

			if (method && !called.has(method) && called.size < MAX_CALL_DEPTH) {
				called.add(method);
				visit(method);
			}
		}
	};

	visit(members.constructor.value);

	return called;
};

/**
 * Properties every instance of the class gets from the class itself (fields
 * and constructor), not counting its parents. Properties the constructor
 * creates on some paths only are included: the class is reported for them, its
 * subclasses are not.
 * @param {ClassBody} body class body
 * @param {ResolveHelper=} resolveHelper finds the functions of `helper(this)` calls
 * @param {unknown=} context context of the class, for `resolveHelper`
 * @returns {Set<string>} property names
 */
const ownProperties = (body, resolveHelper, context) => {
	const members = classMembers(body);
	const names = new Set([
		...members.fields.map((field) => field.name),
		...members.accessors,
	]);

	for (const event of constructorEvents(members, resolveHelper, context)) {
		if (event.kind === "assign" && !event.deferred) names.add(event.name);
	}

	return names;
};

export {
	childrenOf,
	classMembers,
	constructorEvents,
	expandEvents,
	functionEvents,
	keyName,
	methodsCalledByConstructor,
	ownProperties,
};

/**
 * Collects how the methods of a class create, change and delete the properties
 * of `this`: the data `performance/monomorphic-class-shape` needs, for the
 * class being linted and for its parent classes in other files alike. Works on
 * any ESTree AST, with or without `parent` links and scope analysis.
 */

/** @import { Node, Pattern, Function as FunctionNode, ClassBody, MethodDefinition, PropertyDefinition, MemberExpression } from "estree" */

/**
 * @typedef {object} ShapeEvent
 * @property {"assign" | "delete" | "call"} kind what happens to the property
 * @property {string} name property (or, for `call`, method) name
 * @property {Node} node node to report
 * @property {boolean} conditional whether it only happens on some paths
 * @property {boolean} deferred whether it happens in a callback, so maybe after the constructor
 * @property {Node} statement statement of the function body it is in
 * @property {BranchStep[]=} branches for an event that happens on every path once the `if`/`else` statements around it chose a side: those statements, outermost first, and the sides it is on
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

/**
 * @param {Node} node node
 * @returns {string | undefined} the property name when `node` is `this.name`
 */
const thisPropertyName = (node) => {
	if (
		node.type !== "MemberExpression" ||
		node.object.type !== "ThisExpression"
	) {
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
			if (pattern.object.type === "ThisExpression") result.push(pattern);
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
				if (child.object.type !== "ThisExpression") visit(child);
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
			} else if (node.left.object.type !== "ThisExpression") {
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
			} else if (
				isObjectAssign(callee) &&
				node.arguments.length > 1 &&
				node.arguments[0].type === "ThisExpression"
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
 * @returns {ShapeEvent[]} events, not cached
 */
const collectFunctionEvents = (fn, deferred, constructor) => {
	/** @type {ShapeEvent[]} */
	const events = [];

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

	return (cached[key] ??= collectFunctionEvents(fn, deferred, constructor));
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
 * Events of the constructor, with the events of the methods it calls as
 * `this.init()` statements in place of those calls.
 * @param {ClassMembers} members class members
 * @returns {ShapeEvent[]} events, in the order they happen
 */
const constructorEvents = (members) => {
	if (!members.constructor) return [];

	/**
	 * @param {ShapeEvent[]} events events of a function
	 * @param {Set<FunctionNode>} seen functions on the call stack
	 * @param {boolean} conditional whether the function itself is called on some paths only
	 * @param {Node | undefined} statement constructor statement the call is in
	 * @param {BranchStep[] | undefined} branches sides of `if`/`else` statements the call is on, when it is not otherwise conditional
	 * @returns {ShapeEvent[]} expanded events
	 */
	const expand = (events, seen, conditional, statement, branches) => {
		/** @type {ShapeEvent[]} */
		const result = [];

		for (const event of events) {
			/** @type {ShapeEvent} */
			const located = {
				...event,
				conditional: event.conditional || conditional,
				statement: statement ?? event.statement,
				// What the method does on all its paths, it does where it is called
				branches:
					conditional && !branches
						? undefined
						: event.branches
							? [...(branches ?? []), ...event.branches]
							: event.conditional
								? undefined
								: branches,
			};

			if (event.kind !== "call") {
				result.push(located);
				continue;
			}

			const method = members.methods.get(event.name);

			if (
				method &&
				!event.deferred &&
				!seen.has(method) &&
				seen.size < MAX_CALL_DEPTH
			) {
				seen.add(method);
				result.push(
					...expand(
						functionEvents(method),
						seen,
						located.conditional,
						located.statement,
						located.branches,
					),
				);
				seen.delete(method);
			}
		}

		return result;
	};

	const fn = members.constructor.value;

	return expand(
		functionEvents(fn, false, true),
		new Set([fn]),
		false,
		undefined,
		undefined,
	);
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
 * @returns {Set<string>} property names
 */
const ownProperties = (body) => {
	const members = classMembers(body);
	const names = new Set([
		...members.fields.map((field) => field.name),
		...members.accessors,
	]);

	for (const event of constructorEvents(members)) {
		if (event.kind === "assign" && !event.deferred) names.add(event.name);
	}

	return names;
};

export {
	childrenOf,
	classMembers,
	constructorEvents,
	functionEvents,
	keyName,
	methodsCalledByConstructor,
	ownProperties,
};

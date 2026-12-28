/**
 * The plain key: the whole structure of an expression at a place, with no table and no kept result. It is the reference
 * of the tests of `src/scope-key.ts`. Two keys of one table are equal if and only if their plain keys are equal.
 */
import type { Expr, ExprOf } from "@mark1russell7/vex";
import { canonical, type KeyScope } from "../src/scope-key.ts";

/**
 * A place in the walk: the scope of the expression, and the names of each kind that the expression binds around the part.
 * One walk has one set of each kind. A copy of the set at each binder makes the key of a deep program too slow.
 */
interface Place {
  readonly scope: KeyScope;
  readonly names: Set<string>;
  readonly rounds: Set<string>;
}

/** This function gives the result of a part that sees more names of a kind. After the part, the set has the names from before it. */
function within<T>(bound: Set<string>, names: readonly string[], part: () => T): T {
  const fresh = names.filter((name) => !bound.has(name));
  for (const name of fresh) bound.add(name);
  const result = part();
  for (const name of fresh) bound.delete(name);
  return result;
}

/** This function gives the key data of an object that is not an expression, for example an axis or a record of names. */
function record(x: object, at: Place): unknown {
  return Object.fromEntries(Object.entries(x).map(([name, part]) => [name, data(part, at)]));
}

/** This function gives the key data of a part of an expression. An array or a record keeps its form, and an expression gets its key data. The text of -0 is not the text of 0. */
function data(x: unknown, at: Place): unknown {
  if (Array.isArray(x)) return x.map((part) => data(part, at));
  if (typeof x !== "object" || x === null) return Object.is(x, -0) ? { "-0": 0 } : x;
  return typeof (x as { tag?: unknown }).tag === "string" ? node(x as Expr, at) : record(x, at);
}

/** This function gives the key data of a literal or of an extension. Only these parts hold data of the program, so only they need the walk of `canonical` that finds each -0. */
function leaf(e: ExprOf<"lit"> | ExprOf<"ext">): unknown {
  if (e.tag === "lit" && typeof e.value !== "object" && !Object.is(e.value, -0)) return e;
  return JSON.parse(canonical(e, () => undefined));
}

/** This function gives the key data of the read of a name. A name of the run and a name of the code are two tokens, so one text in both does not give one key. */
function read(e: ExprOf<"var">, at: Place): unknown {
  if (at.names.has(e.name)) return e;
  const name = at.scope.env.get(e.name);
  return name === undefined ? { $$: e.name } : { $: name.code };
}

/** This function gives the key data of a loop over names: each part sees the names that its form gives it (LOOP.NAMES). */
function loop(e: ExprOf<"fold"> | ExprOf<"iterate">, at: Place): unknown {
  const outer = e.tag === "fold" ? { axis: data(e.axis, at), at: data(e.at, at) } : { limit: data(e.limit, at) };
  const init = record(e.init, at);
  const items = e.tag === "fold" ? (e.as ?? []) : [];
  const inner = within(at.names, Object.keys(e.init), () => ({
    ...(e.tag === "iterate" ? { until: data(e.until, at) } : {}),
    step: within(at.names, items, () => record(e.step, at)),
    result: node(e.result, at),
  }));
  return { ...e, ...outer, init, ...inner };
}

/** This function gives the key data of an expression. The scope of each form is the scope of the interpreter. */
function node(e: Expr, at: Place): unknown {
  const key = at.scope.keys.get(e);
  if (key !== undefined) return { "@": key.code };
  switch (e.tag) {
    case "lit":
    case "ext":
      return leaf(e);
    case "var":
      return read(e, at);
    case "last":
      return at.rounds.has(e.name) ? e : { "^": at.scope.columns.get(e.name)?.code };
    case "call":
      // A call of a function around the place gives the number of its binding, so two functions with one name give two keys.
      return at.names.has(e.fn) ? { ...e, args: data(e.args, at) } : { "()": e.fn, of: at.scope.fns.get(e.fn)?.id, args: data(e.args, at) };
    case "fn":
      return { ...e, body: within(at.names, e.params, () => node(e.body, at)) };
    case "let":
      // Each binding sees the outer names, so a binding does not see the other bindings (FN.BIND).
      return { ...e, bind: record(e.bind, at), body: within(at.names, Object.keys(e.bind), () => node(e.body, at)) };
    case "each":
      return { ...e, axis: data(e.axis, at), at: data(e.at, at), body: within(at.names, e.as ?? [], () => node(e.body, at)) };
    case "fold":
    case "iterate":
      return loop(e, at);
    case "fix":
      return { ...e, init: node(e.init, at), step: within(at.rounds, [e.name], () => node(e.step, at)) };
    case "ref":
    case "app":
    case "rec":
      return record(e, at);
  }
}

/** This function gives the plain key of an expression at a place. */
export function plainKey(e: Expr, scope: KeyScope): string {
  return JSON.stringify(node(e, { scope, names: new Set(), rounds: new Set() }));
}

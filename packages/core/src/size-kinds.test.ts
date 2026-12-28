/**
 * The kinds of the values in the check of sizes (LOOP.SIZE.OPS). The kind of a value selects the op of the interpreter.
 * An op with no size rule makes a loop not valid only when a value can have the kind that the op takes. So these tests
 * compare the kinds of the check with the kinds of the values that the interpreter gives.
 */
import { describe, expect, it } from "vitest";
import { defineDomain, type AnyDomain } from "./domain.ts";
import { evaluate } from "./evaluate.ts";
import { app, axes, each, fold, iterate, let_, lit, v, type Expr } from "./ir.ts";
import { isVexList, vexList, type VexList } from "./list.ts";
import { ok } from "./result.ts";
import { sizeError, type SizeOptions } from "./size.ts";
import { space } from "./space.ts";

const PRIMITIVES = ["number", "string", "boolean"] as const;
type Primitive = (typeof PRIMITIVES)[number];

/** A domain of one primitive kind. Its op `probe` takes each value of that kind, and it has no size rule. */
const probeOf = (primitive: Primitive): AnyDomain =>
  defineDomain({ name: `Probe_${primitive}`, primitive, is: (u: unknown): u is string => typeof u === primitive, ops: { probe: { fn: () => 0 } } });

/** A list of values with their positions as keys. */
const listOf = (...values: readonly unknown[]): VexList => vexList(values.map((x, i) => ({ key: String(i), result: ok(x) })));

/** The equality of texts, which the op `includes` needs. */
const TextEq = defineDomain({ name: "Text", primitive: "string", is: (u: unknown): u is string => typeof u === "string", ops: { eq: { fn: (a: string, b: string) => a === b, returns: "boolean" } } });

/** A domain of booleans. The domain of words names it as the kind of a result. */
const FlagDomain = defineDomain({ name: "Flag", primitive: "boolean", is: (u: unknown): u is boolean => typeof u === "boolean", ops: { not: { fn: (f: boolean) => !f, returns: "domain", size: "fixed" } } });

/** A domain of texts whose ops give a value of each kind that `returns` can state (KIND.RETURNS). */
const WordDomain = defineDomain({
  name: "Word",
  primitive: "string",
  is: (u: unknown): u is string => typeof u === "string",
  ops: {
    length: { fn: (w: string) => w.length, returns: "number" },
    initial: { fn: (w: string) => w.slice(0, 1), returns: "string", size: "fixed" },
    blank: { fn: (w: string) => w === "", returns: "boolean" },
    same: { fn: (w: string) => w, returns: "domain", size: { size: [1] } },
    flag: { fn: (w: string) => w === "a", returns: "domain:Flag", size: "fixed" },
  },
});

/** A step that gives the loop list and a value to an op with no size rule. The check refuses it when the op can take the value. */
const probed = (value: Expr): Expr => iterate(3, { xs: lit(listOf()) }, { xs: app("append", v("xs"), app("fill", lit(1), app("probe", value, v("xs")))) }, app("count", v("xs")));

/** This function gives the primitive kinds that a value can have in the check. */
const kindsInCheck = (value: Expr, opts: SizeOptions = {}): readonly Primitive[] =>
  PRIMITIVES.filter((p) => {
    const reason = sizeError(probed(value), { ...opts, domains: [...(opts.domains ?? []), probeOf(p)] });
    if (reason !== undefined) expect(reason).toContain('The op "probe" has no size rule (LOOP.SIZE.OPS)');
    return reason !== undefined;
  });

/** This function gives the items of a list or an array of the interpreter, or `undefined` for another value. */
function itemsOf(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) return value;
  return isVexList(value) ? value.items.map((item) => (item.result.ok ? item.result.value : undefined)) : undefined;
}

/** This function gives the depth of the lists in a value, and the primitive kinds of its innermost items. */
function kindsOfValue(value: unknown): { readonly depth: number; readonly kinds: readonly Primitive[] } {
  let depth = 0;
  let level: readonly unknown[] = [value];
  for (let items = level.map(itemsOf); items.every((x) => x !== undefined); items = level.map(itemsOf)) {
    level = items.flat();
    depth++;
  }
  return { depth, kinds: PRIMITIVES.filter((p) => level.some((x) => typeof x === p)) };
}

const DOMAINS: readonly AnyDomain[] = [FlagDomain, WordDomain];
const NUMBERS = lit(listOf(3, 1, 2));
const TEXTS = lit(listOf("b", "a", "c"));
const FLAGS = lit(listOf(true, false));
const MIXED = lit(listOf(1, "a"));
const LISTS = lit(listOf(listOf("a", "b"), listOf("c")));

describe("the kinds of the values in the check of sizes (LOOP.SIZE.OPS)", () => {
  const programs: Readonly<Record<string, Expr>> = {
    "a number": lit(1),
    "a text": lit("a"),
    "a boolean": lit(true),
    "an array of two kinds": lit([1, "a"]),
    "a list of two kinds": MIXED,
    "a list of lists": LISTS,
    count: app("count", TEXTS),
    sum: app("sum", NUMBERS),
    mean: app("mean", NUMBERS),
    min: app("min", NUMBERS),
    max: app("max", NUMBERS),
    indexOf: app("indexOf", TEXTS, lit("a")),
    any: app("any", FLAGS),
    all: app("all", FLAGS),
    none: app("none", FLAGS),
    includes: app("includes", TEXTS, lit("a")),
    join: app("join", TEXTS, lit("-")),
    values: app("values", NUMBERS),
    "keys of numbers": app("keys", NUMBERS),
    first: app("first", TEXTS),
    nth: app("nth", TEXTS, lit(1)),
    get: app("get", TEXTS, lit("1")),
    "first of a list of lists": app("first", LISTS),
    sortBy: app("sortBy", TEXTS, NUMBERS),
    take: app("take", TEXTS, lit(2)),
    drop: app("drop", TEXTS, lit(1)),
    without: app("without", TEXTS, lit(listOf("0"))),
    distinct: app("distinct", TEXTS),
    "append of the same kind": app("append", TEXTS, TEXTS),
    "append of another kind": app("append", TEXTS, NUMBERS),
    "setNth of another kind": app("setNth", TEXTS, lit(0), lit(1)),
    flat: app("flat", LISTS),
    group: app("group", NUMBERS, TEXTS),
    fill: app("fill", lit(2), lit(true)),
    and: app("and", lit(true), lit(false)),
    or: app("or", lit(true), lit(false)),
    "an op that returns a number": app("length", lit("ab")),
    "an op that returns a text": app("initial", lit("ab")),
    "an op that returns a boolean": app("blank", lit("ab")),
    "an op that returns its domain": app("same", lit("ab")),
    "an op that returns another domain": app("flag", lit("ab")),
    "an op of the domain that another op returns": app("not", app("flag", lit("ab"))),
    "a name of a let": let_({ a: lit("a"), b: lit(1) }, v("b")),
    "the items of each": each(axes.list(TEXTS), v("it"), undefined, ["it"]),
    "the positions of each": each(axes.list(TEXTS), v("i"), undefined, ["it", "i"]),
    "a fold over a list": fold(axes.list(TEXTS), { a: lit("") }, { a: v("it") }, v("a"), undefined, ["it"]),
    "a loop of two kinds": iterate(1, { a: lit("a"), b: lit(1) }, { a: v("a") }, v("b")),
  };

  it.each(Object.entries(programs))("LOOP.SIZE.OPS: the check gives the kinds of the interpreter to %s", (_name, program) => {
    const result = evaluate(program, { space: space.array([{ n: 1 }]), origin: "0", domains: [...DOMAINS, TextEq] });
    if (!result.ok) throw new Error(result.error.message);
    const { depth, kinds } = kindsOfValue(result.value);
    expect(kinds.length).toBeGreaterThan(0);
    const inner = Array.from({ length: depth }).reduce<Expr>((e) => app("first", e), program);
    expect(kindsInCheck(inner, { domains: DOMAINS })).toStrictEqual(kinds);
  });
});

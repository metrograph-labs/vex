/**
 * The check of sizes against the growth that the interpreter measures (LOOP.SIZE). The check runs before the program, so
 * it is correct only if its answer agrees with real runs. Each test applies a step 7 times and 14 times, outside a loop.
 * A size that doubles at each step becomes more than 100 times larger, and a list that adds the list before it becomes 29 times larger. A sum of a fixed number of items does not.
 */
import { describe, expect, it } from "vitest";
import { defineDomain, type AnyDomain } from "./domain.ts";
import { evaluate } from "./evaluate.ts";
import { app, axes, call, each, fn, fold, iterate, let_, lit, rec, v, type Expr } from "./ir.ts";
import { isVexList, vexList, type VexList } from "./list.ts";
import { ok } from "./result.ts";
import { sizeError } from "./size.ts";
import { space } from "./space.ts";

const listOf = (...values: readonly unknown[]): VexList => vexList(values.map((x, i) => ({ key: String(i), result: ok(x) })));

/** This function counts the values in a value. A value that is in two places counts two times. */
function sizeOf(value: unknown): number {
  if (isVexList(value)) return value.items.reduce((sum, item) => sum + (item.result.ok ? sizeOf(item.result.value) : 1), 1);
  if (typeof value === "object" && value !== null) return Object.values(value).reduce((sum: number, part) => sum + sizeOf(part), 1);
  return typeof value === "string" ? 1 + value.length : 1;
}

/** A value of a domain that is not a list of the core. */
class Box {
  readonly parts: readonly unknown[];
  constructor(...parts: readonly unknown[]) {
    this.parts = parts;
  }
}

/** A domain with ops that have the names of list ops. `first` gives its box two times, and `count` gives one number. */
const BoxDomain = defineDomain({
  name: "Box",
  is: (u: unknown): u is Box => u instanceof Box,
  ops: { first: { fn: (x: Box) => new Box(x, x) }, append: { fn: (x: Box, y: Box) => new Box(x, y, y) }, count: { fn: () => new Box(), size: "fixed", returns: "domain" } },
});

/** The names of a loop with their values before the first step. */
const START: Readonly<Record<string, unknown>> = { a: listOf(1, 2), b: listOf(3, 4), n: listOf(listOf(1, 2), listOf(3)), t: "ab", x: new Box(1) };

/** A domain that compares numbers. */
const NumberDomain = defineDomain({ name: "Number", primitive: "number", is: (u: unknown): u is number => typeof u === "number", ops: { gt: { fn: (p: number, q: number) => p > q, returns: "boolean" } } });

/** This function applies the steps a number of times, and it gives the size of the names. */
function sizeAfter(times: number, steps: Readonly<Record<string, Expr>>, domains: readonly AnyDomain[]): number {
  let values = START;
  for (let i = 0; i < times; i++) {
    const old = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, lit(value)]));
    values = Object.fromEntries(
      Object.entries(values).map(([name, value]) => {
        const step = steps[name];
        if (step === undefined) return [name, value];
        const result = evaluate(let_(old, step), { space: space.array([{ k: 1 }]), origin: "0", domains });
        if (!result.ok) throw new Error(result.error.message);
        return [name, result.value];
      }),
    );
  }
  return sizeOf(values);
}

const [a, b, n, t, box] = [v("a"), v("b"), v("n"), v("t"), v("x")];
const BOX = lit(new Box(1));
const add = (x: Expr, y: Expr): Expr => app("append", x, y);
const one = (x: Expr): Expr => app("fill", lit(1), x);
const two = (x: Expr): Expr => app("fill", lit(2), x);
const first = (x: Expr): Expr => app("first", x);
const [YES, NO] = [lit(true), lit(false)];
const when = (c: Expr, x: Expr, y: Expr): Expr => app("if", c, x, y);

/** The count of a loop with a step that a test gives. */
const inner = (next: Expr): Expr => app("count", iterate(14, { y: a }, { y: next }, v("y")));

type Case = readonly [steps: Readonly<Record<string, Expr>>, domains?: readonly AnyDomain[]];

const CASES: Readonly<Record<string, Case>> = {
  "a copy": [{ a }],
  "a swap of two names": [{ a: b, b: a }],
  "a list and one outside item": [{ a: add(a, one(lit(1))) }],
  "a list and its own first item": [{ a: add(a, one(first(a))) }],
  "a list and its own second item": [{ a: add(a, one(app("nth", a, lit(1)))) }],
  "a list and itself": [{ a: add(a, a) }],
  "a list and itself as one item": [{ a: add(a, one(a)) }],
  "a list and two old lists of another name": [{ a: add(a, add(b, b)) }],
  "a list of the list two times": [{ a: two(a) }],
  "a list of the list one time": [{ a: one(a) }],
  "a record of the list two times": [{ a: rec({ x: a, y: a }) }],
  "a record of the list one time": [{ a: rec({ x: a, y: lit(1) }) }],
  "two names that add each other": [{ a: add(a, b), b: add(b, a) }],
  "a name that adds a name with no step": [{ a: add(a, b) }],
  "a name that adds a name that grows": [{ a: add(a, b), b: add(b, one(lit(1))) }],
  "a branch with the list and itself": [{ a: when(NO, a, add(a, a)) }],
  "a branch with the list and itself first": [{ a: when(YES, add(a, a), a) }],
  "a branch with two copies": [{ a: when(YES, a, b), b: when(NO, a, b) }],
  "a branch with one more item": [{ a: when(YES, add(a, one(lit(1))), a) }],
  "a let with two uses": [{ a: let_({ x: a }, add(v("x"), v("x"))) }],
  "a let with one use": [{ a: let_({ x: a }, add(v("x"), one(lit(1)))) }],
  "each item two times": [{ n: each(axes.list(n), two(v("it")), undefined, ["it"]) }],
  "each item one time": [{ n: each(axes.list(n), v("it"), undefined, ["it"]) }],
  "the list at each of its two items": [{ n: app("take", each(axes.list(n), n, undefined, ["it"]), lit(2)) }],
  "the list at each item, up to its count": [{ n: app("take", each(axes.list(n), n, undefined, ["it"]), app("count", n)) }],
  "the list at one of its items": [{ n: app("take", each(axes.list(n), n, undefined, ["it"]), lit(1)) }],
  "a list and the list that it was before": [{ a: add(a, one(first(b))), b: one(a) }],
  "a branch with the list that it was before": [{ a: when(YES, add(a, one(first(b))), b), b: one(a) }],
  "the position of each item": [{ a: each(axes.list(a), v("i"), undefined, ["it", "i"]) }],
  "the flat list and one list": [{ n: one(app("flat", n)) }],
  "the flat list of two copies": [{ a: app("flat", two(a)) }],
  "a sorted list": [{ a: app("sortBy", a, a) }],
  "a sorted list and itself": [{ a: add(app("sortBy", a, a), a) }],
  "a list with its new first item": [{ a: app("setNth", a, lit(0), lit(1)) }],
  "a list with its count": [{ a: add(a, one(app("count", a))) }],
  "a text of the texts one time": [{ t: app("join", one(t), lit("-")) }],
  "a text of the texts two times": [{ t: app("join", two(t), lit("-")) }],
  "a fold that adds the list two times": [{ a: fold(axes.list(lit(listOf(1, 2))), { s: lit(listOf()) }, { s: add(v("s"), a) }, v("s"), undefined, ["it"]) }],
  "a loop of one step that adds the list": [{ a: iterate(1, { s: a }, { s: add(v("s"), one(lit(0))) }, v("s")) }],
  "a loop whose result has the list two times": [{ a: iterate(1, { s: a }, { s: v("s") }, add(v("s"), v("s"))) }],
  "the first item, by the op of the core": [{ a: add(a, one(first(b))), b: a }],
  "a box, by an op of a domain that gives it two times": [{ x: first(box) }, [BoxDomain]],
  "a box and an outside box, by an op of a domain": [{ x: app("append", BOX, box) }, [BoxDomain]],
  "a new box, by an op of a domain with a fixed size": [{ x: app("count", box) }, [BoxDomain]],
  "an old value in both branches of an inner loop": [{ a: iterate(1, { s: a, r: a }, { s: v("r") }, add(v("s"), v("r"))) }],
};

describe("the check of sizes against the measured growth (LOOP.SIZE)", () => {
  it.each(Object.entries(CASES))("LOOP.SIZE: the check refuses a step only if real runs grow by a factor: %s", (_name, [steps, domains = []]) => {
    const doubles = sizeAfter(14, steps, domains) > 16 * sizeAfter(7, steps, domains);
    const loop = iterate(14, Object.fromEntries(Object.entries(START).map(([name, value]) => [name, lit(value)])), steps, lit(0));
    expect(sizeError(loop, { domains }) !== undefined).toBe(doubles);
  });

  // The loop that doubles is a part of another node. Each place holds a loop that adds one item first, and that program has a value.
  const more = app("gt", inner(add(v("y"), v("y"))), lit(0));
  const less = app("gt", inner(add(v("y"), one(lit(1)))), lit(0));
  const places: Readonly<Record<string, (part: Expr) => Expr>> = {
    "the test of an axis": (part) => each(axes.where(axes.all, part), lit(1)),
    "the test of a reversed axis": (part) => each(axes.where(axes.reverse(axes.all), part), lit(1)),
    "the test that ends a loop": (part) => iterate(2, { z: lit(1) }, { z: lit(2) }, v("z"), part),
    "the first value of a loop": (part) => iterate(2, { z: part }, { z: v("z") }, v("z")),
    "the result of a loop": (part) => iterate(2, { z: lit(1) }, { z: v("z") }, part),
    "the condition of a branch": (part) => when(part, lit(1), lit(2)),
    "the second part of an and": (part) => app("and", YES, part),
    "the fallback of an error": (part) => app("ifError", lit(1), part),
    "a name that no part reads": (part) => let_({ z: part }, lit(1)),
    "a field of a record": (part) => rec({ z: part }),
    "the body of a function": (part) => let_({ f: fn(["p"], part) }, call("f", lit(1))),
    "an argument of a function": (part) => let_({ f: fn(["p"], lit(1)) }, call("f", part)),
  };
  it.each(Object.entries(places))("LOOP.SIZE: a loop that doubles is not valid in each part of a program: %s", (_name, place) => {
    const holding = (part: Expr): Expr => let_({ a: lit(listOf(1)) }, place(part));
    expect(evaluate(holding(less), { space: space.array([{ k: 1 }]), origin: "0", domains: [NumberDomain] }).ok).toBe(true);
    expect(sizeError(holding(more), { domains: [NumberDomain] })).toContain("(LOOP.SIZE)");
  });
});

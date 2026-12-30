/**
 * The limit of the work of one evaluation (WORK.UNIT and the rules after it). Each test runs the closure compiler, the
 * plan of the kernel and the reference interpreter of the kernel. The test kit compares them on random programs.
 */
import { describe, expect, it } from "vitest";
import { defineDomain, type AnyDomain } from "./domain.ts";
import { codeOf } from "./errors.ts";
import { compile, evaluate, explain, type EvalOptions } from "./evaluate.ts";
import { app, axes, call, each, ext, fix, fn, fold, iterate, key, last, let_, lit, ref, v, type Expr } from "./ir.ts";
import { toVexResult } from "./kernel.ts";
import { kernelPlan } from "./plan.ts";
import { isVexList, LIST_OPS, vexList } from "./list.ts";
import { ok, type Result } from "./result.ts";
import { space } from "./space.ts";
import { error, value } from "./test-support.ts";

const Num = defineDomain({
  name: "Num",
  size: "fixed",
  primitive: "number",
  is: (u: unknown): u is number => typeof u === "number",
  ops: {
    add: { fn: (a: number, b: number): number => a + b, params: ["number"], returns: "number", monotone: ["up", "up"] },
    gt: { fn: (a: number, b: number): boolean => a > b, params: ["number"], returns: "boolean" },
  },
});
const rows = space.record({ A: { n: 1 }, B: { n: 2 }, C: { n: 3 } });
const domains: readonly AnyDomain[] = [Num];
const at = { space: rows, origin: "A", domains };
const n = ref("n");
const inc = app("add", v("s"), lit(1));
const items = (count: number): Expr => app("fill", lit(count), lit(0));
const list = (count: number) => ({ t: "list", list: items(count) }) as const;

/** The number of the calls of `letters`. */
let calls = 0;

/** A domain of texts. Most of its ops state the largest size of their result (WORK.OP). */
const Text = defineDomain({
  name: "Text",
  primitive: "string",
  is: (u: unknown): u is string => typeof u === "string",
  ops: {
    concat: { fn: (a: string, b: string): string => a + b, params: ["string"], returns: "string", makes: (a: string, b: string) => ({ text: a.length + b.length }) },
    copy: { fn: (a: string): string => a.split("").join(""), returns: "string", makes: (a: string) => ({ text: a.length }) },
    eq: { fn: (a: string, b: string): boolean => a === b, returns: "boolean", makes: () => ({ items: 7 }) },
    size: { fn: (a: string): number => a.length, returns: "number" },
    letters: {
      fn: (a: string, times: number): readonly string[] => {
        calls++;
        return Array.from({ length: times }, () => a.split("")).flat();
      },
      params: ["number"],
      makes: (a: string, times: number) => ({ items: a.length * times }),
    },
    same: { fn: (a: string): string => a, makes: "none" },
    silent: { fn: (a: string): string => a.repeat(500) },
    half: { fn: (a: string): string => a, makes: () => ({ items: 0.5 }) },
    negative: { fn: (a: string): string => a, makes: () => ({ items: -1 }) },
    noNumber: { fn: (a: string): string => a, makes: () => ({ items: Number.NaN }) },
    noText: { fn: (a: string): string => a, makes: () => ({ text: Number.NaN }) },
    throws: {
      fn: (a: string): string => a,
      makes: () => {
        throw new Error("no size");
      },
    },
  },
});
const texts = { domains: [Num, Text] as readonly AnyDomain[] };

/** A call of an op of `Text` on the text `ab`. */
const onText = (op: string, ...args: readonly Expr[]): Expr => app(op, lit("ab"), ...args);

/** A text of `units` code units. */
const long = (units: number): Expr => lit("x".repeat(units));

/** Fifty texts of ten code units, all different. */
const WORDS = Array.from({ length: 50 }, (_x, i) => String.fromCodePoint(0x4e00 + i).repeat(10));

/** The second argument of each list op that has one, for a call on `WORDS`. */
const SECOND: Readonly<Record<string, Expr>> = {
  reduce: lit("concat"),
  take: lit(50),
  nth: lit(0),
  setNth: lit(0),
  drop: lit(0),
  append: v("xs"),
  without: lit([]),
  get: lit("0"),
  indexOf: lit(WORDS[0]),
  group: v("xs"),
  join: lit(","),
  includes: lit(WORDS[0]),
};

/** This function gives the list that an op reads: texts, or the kind of items that the op needs. */
function listFor(op: string): unknown {
  if (["sum", "min", "max", "mean"].includes(op)) return WORDS.map((_x, i) => i);
  if (["any", "all", "none"].includes(op)) return WORDS.map(() => true);
  if (op === "flat") return [WORDS];
  if (op !== "errors") return WORDS;
  return vexList(WORDS.map((word) => ({ key: word, result: { ok: false, error: { code: "#CALC!", kind: "threw", message: "x", path: [] } } })));
}

/** This function tells if a value is a list, or a text that is not in `WORDS`. */
const isNew = (made: unknown): boolean => isVexList(made) || Array.isArray(made) || (typeof made === "string" && !WORDS.includes(made));

/** The results of each tier: the closure compiler, a traced run, the plan of the kernel and its reference. */
function tiers(e: Expr, opts: Omit<EvalOptions, "trace">): readonly (Result<unknown>)[] {
  const plan = kernelPlan(e, opts);
  const { work, ...reference } = plan.reference(opts);
  return [evaluate(e, opts), explain(e, opts).result, plan.run(opts), { ...toVexResult(reference), ...(work === undefined ? {} : { work }) }];
}

/** This function gives the work of a program, after a check that each tier gives the same count. */
function workOf(e: Expr, opts: Partial<EvalOptions> = {}): number | undefined {
  const [first, ...rest] = tiers(e, { ...at, maxWork: Number.POSITIVE_INFINITY, ...opts }).map((r) => r.work);
  for (const other of rest) expect(other).toBe(first);
  return first;
}

/** The program of the gap: each loop is in its own limit, and the two together make 10 ** 10 steps. */
const nested = each(list(100_000), iterate(100_000, { s: lit(0) }, { s: inc }, v("s")));

/** An array of zeros, as a value of the program. */
const zeros = (count: number): Expr => lit(Array.from({ length: count }, () => 0));

/** A small program whose list doubles at each level: `levels` levels give 2 ** levels items. */
const doubled = (levels: number): Expr => {
  let e: Expr = app("count", v(`x${String(levels)}`));
  for (let i = levels; i > 0; i--) e = let_({ [`x${String(i)}`]: app("append", v(`x${String(i - 1)}`), v(`x${String(i - 1)}`)) }, e);
  return let_({ x0: items(1) }, e);
};

describe("the limit of the work", () => {
  it("WORK.UNIT: a call, a body, a test, a step, a row of a round and an item of fill are one point each [WORK.UNIT]", () => {
    const g = fn(["a"], app("add", v("a"), lit(1)));
    expect(workOf(app("add", n, lit(1)))).toBe(0);
    expect(workOf(let_({ g }, app("add", call("g", n), call("g", n))))).toBe(2);
    expect(workOf(each(axes.all, n))).toBe(3);
    expect(workOf(each(axes.where(axes.all, app("gt", n, lit(1))), n))).toBe(3 + 2);
    expect(workOf(fold(axes.all, { s: lit(0) }, { s: app("add", v("s"), n) }, v("s")))).toBe(3);
    expect(workOf(iterate(7, { s: lit(0) }, { s: inc }, v("s")))).toBe(7);
    // The test `until` is a part of its step, and it stops the loop after 4 steps.
    expect(workOf(iterate(7, { s: lit(0) }, { s: inc }, v("s"), app("gt", v("s"), lit(3))))).toBe(4);
    expect(workOf(items(5))).toBe(5);
    // The rows of init, and the rows of the one round, which changes no row.
    expect(workOf(fix("c", "max", n, last("c")))).toBe(3 + 3);
    // A data limit counts the tests of its axis.
    expect(workOf(iterate({ axis: axes.where(axes.all, app("gt", n, lit(1))) }, { s: lit(0) }, { s: inc }, v("s")))).toBe(3 + 2);
    expect(workOf(each(list(4), items(2)))).toBe(4 + 4 + 8);
  });

  it("WORK.UNIT: work that does not start costs nothing [WORK.UNIT]", () => {
    const g = fn(["a"], v("a"));
    expect(workOf(let_({ g }, call("g")))).toBe(0);
    expect(workOf(items(-1))).toBe(0);
    expect(workOf(items(100_001))).toBe(0);
    expect(workOf(app("fill", lit(3)))).toBe(0);
    expect(workOf(app("if", lit(true), n, items(9)))).toBe(0);
    // An error of the test of a target is an item, and the body does not run there.
    expect(workOf(each(axes.where(axes.all, lit(1)), items(9)))).toBe(3);
    expect(workOf(fold(axes.where(axes.all, lit(1)), { s: lit(0) }, { s: inc }, v("s")))).toBe(3);
  });

  it("WORK.LIST: an item of a list that a list op makes is one point [WORK.LIST]", () => {
    const xs = v("xs");
    const three = lit(vexList([0, 1, 2].map((i) => ({ key: String(i), result: ok(i) }))));
    const made = (op: string, ...rest: readonly Expr[]): number | undefined => workOf(let_({ xs: three }, app(op, xs, ...rest)));
    expect(made("append", lit([7, 8]))).toBe(5);
    expect(made("append", xs)).toBe(6);
    expect(made("take", lit(2))).toBe(2);
    expect(made("drop", lit(2))).toBe(1);
    expect(made("without", app("take", xs, lit(1)))).toBe(1 + 2);
    expect(made("setNth", lit(0), lit(9))).toBe(3);
    for (const op of ["sortBy", "distinct", "values", "keys"]) expect([op, made(op)]).toEqual([op, 3]);
    // Two groups, and the three items in them.
    expect(made("group", lit(["a", "b", "a"]))).toBe(2 + 3);
    // The one list of `fill`, and the two lists of three items that `flat` joins.
    expect(workOf(let_({ xs: three }, app("flat", app("fill", lit(2), xs))))).toBe(2 + 6);
    // The errors of a list are items too.
    expect(workOf(app("errors", each(axes.all, ref("missing"))))).toBe(3 + 3);
    // An array of the host is a list with its positions as keys.
    expect(workOf(app("take", v("array"), lit(2)), { vars: { array: [1, 2, 3] } })).toBe(2);
  });

  it("WORK.LIST: a list op that makes no list, and a call with an error, cost nothing on a short list [WORK.LIST]", () => {
    const three = lit([1, 2, 3]);
    for (const op of ["count", "sum", "min", "max", "mean", "first"]) expect([op, workOf(app(op, three))]).toEqual([op, 0]);
    // The value of `nth`, `first` and `get` is a list that is there already.
    expect(workOf(app("nth", app("fill", lit(1), three), lit(0)))).toBe(1);
    expect(workOf(app("append", three, lit(1)))).toBe(0);
    expect(workOf(app("take", three, lit(-1)))).toBe(0);
    // The first list of `flat` is good, and the second value is not a list.
    expect(workOf(app("flat", lit([[1, 2], 3])))).toBe(2);
  });

  it("WORK.READ: a list op costs one point for each 100 items that it reads [WORK.READ]", () => {
    expect(workOf(app("count", zeros(99)))).toBe(0);
    expect(workOf(app("count", zeros(100)))).toBe(1);
    expect(workOf(app("sum", zeros(299)))).toBe(2);
    expect(workOf(app("get", app("fill", lit(200), lit(0)), lit("7")))).toBe(200 + 2);
    // The second list of `without` and of `group` counts too.
    expect(workOf(app("without", lit([1]), zeros(300)))).toBe(3);
    expect(workOf(app("group", lit([1]), zeros(300)))).toBe(3);
    expect(workOf(app("append", lit([1]), zeros(300)))).toBe(3 + 301);
  });

  it("WORK.LIST: a list that doubles at each `let` stops at the limit [WORK.LIST] [WORK.LIMIT]", () => {
    for (const r of tiers(doubled(22), { ...at, maxWork: 1000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 1000]);
    // One `flat` of a `fill` of a list can also make more items than a computer can hold.
    const wide = let_({ xs: items(2000) }, app("count", app("flat", app("fill", lit(2000), v("xs")))));
    for (const r of tiers(wide, { ...at, maxWork: 10_000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 10_000]);
    // The copies of one list, one at each target of an axis.
    const copies = let_({ xs: items(2000) }, app("count", each(list(2000), app("sortBy", v("xs")))));
    for (const r of tiers(copies, { ...at, maxWork: 10_000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 10_000]);
  });

  it("WORK.OP: a domain op spends the points of its largest result before the call [WORK.OP]", () => {
    expect(workOf(onText("letters", lit(3)), texts)).toBe(6);
    // The op does not start above the limit, so no code of it makes the list.
    calls = 0;
    for (const r of tiers(onText("letters", lit(3)), { ...at, ...texts, maxWork: 5 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 5]);
    expect(calls).toBe(0);
    for (const r of tiers(onText("letters", lit(3)), { ...at, ...texts, maxWork: 6 })) expect(value(r)).toEqual(["a", "b", "a", "b", "a", "b"]);
    // A value that is there already, an op with no statement and a call with a wrong argument cost nothing.
    for (const op of ["same", "silent"]) expect([op, workOf(onText(op), texts)]).toEqual([op, 0]);
    expect(workOf(onText("letters", lit("x")), texts)).toBe(0);
  });

  it("WORK.OP: the ops that a list op starts spend their points too [WORK.OP]", () => {
    const words = lit(["b".repeat(100), "a".repeat(100), "c".repeat(100)]);
    // The two texts of `reduce` have 200 and 300 code units.
    expect(workOf(app("reduce", words, lit("concat")), texts)).toBe(2 + 3);
    // Three new texts, and the three items of the sorted list.
    expect(workOf(app("sortBy", words, lit({ by: "copy" })), texts)).toBe(3 + 3);
    // `includes` stops at the second item.
    expect(workOf(app("includes", words, lit("a".repeat(100))), texts)).toBe(2 * 7);
  });

  it("WORK.OP: a statement that is not a size stops each run with a limit, and one that throws is the error of the op [WORK.OP]", () => {
    for (const op of ["negative", "noNumber", "noText"]) {
      for (const r of tiers(onText(op), { ...at, ...texts, maxWork: 1e9 })) expect([op, error(r).code, r.work]).toEqual([op, "#WORK!", 1e9]);
      // The limit `Infinity` measures a run and stops none, so the count shows the bad statement.
      expect(workOf(onText(op), texts)).toBe(Number.POSITIVE_INFINITY);
      for (const r of tiers(onText(op), { ...at, ...texts })) expect(value(r)).toBe("ab");
    }
    for (const r of tiers(onText("throws"), { ...at, ...texts, maxWork: 9 })) expect([error(r).code, r.work]).toEqual(["#CALC!", 0]);
    // A part of an item is a whole item.
    expect(workOf(onText("half"), texts)).toBe(1);
  });

  it("WORK.TEXT: a new text costs one point for each 100 code units, also a text of join [WORK.TEXT]", () => {
    expect(workOf(app("concat", long(50), long(49)), texts)).toBe(0);
    expect(workOf(app("concat", long(50), long(50)), texts)).toBe(1);
    expect(workOf(app("concat", long(150), long(149)), texts)).toBe(2);
    // The separators count too: 3 texts of 30 and 2 separators of 5.
    const three = lit(["a", "b", "c"].map((c) => c.repeat(30)));
    expect(workOf(app("join", three, lit("-----")), texts)).toBe(1);
    expect(workOf(app("join", three, lit("----")), texts)).toBe(0);
    expect(workOf(app("join", lit([]), long(500)), texts)).toBe(0);
    expect(workOf(app("join", lit(["a"]), long(500)), texts)).toBe(0);
    expect(workOf(app("join", lit([1]), long(500)), texts)).toBe(0);
  });

  it("WORK.TEXT V-105: a text that doubles at each `let` stops at the limit [WORK.TEXT] [WORK.LIMIT]", () => {
    const twice: readonly ((x: Expr) => Expr)[] = [(x) => app("concat", x, x), (x) => app("join", app("fill", lit(2), x), lit(""))];
    for (const grow of twice) {
      let e: Expr = app("size", v("x40"));
      for (let i = 40; i > 0; i--) e = let_({ [`x${String(i)}`]: grow(v(`x${String(i - 1)}`)) }, e);
      for (const r of tiers(let_({ x0: lit("ab") }, e), { ...at, ...texts, maxWork: 1000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 1000]);
    }
  });

  it("WORK.LIST WORK.TEXT V-105: no op of the table of the list ops makes a list or a text for no points [WORK.LIST] [WORK.TEXT]", () => {
    const results = [...LIST_OPS].map((op) => {
      const args = [v("xs"), ...(SECOND[op] === undefined ? [] : [SECOND[op]]), ...(op === "setNth" ? [lit("x")] : [])];
      const r = evaluate(app(op, ...args), { ...at, ...texts, vars: { xs: listFor(op) }, maxWork: Number.POSITIVE_INFINITY });
      return { op, made: isNew(value(r)), work: r.work };
    });
    expect(results.filter((r) => r.made && r.work === 0)).toEqual([]);
    // The gate reads something: these ops make a new list or a new text.
    expect(results.filter((r) => r.made).map((r) => r.op)).toEqual(expect.arrayContaining(["reduce", "join", "append", "flat", "group", "errors"]));
  });

  it("WORK.READ: a loop that reads a long list at each step stops at the limit [WORK.READ] [WORK.LIMIT]", () => {
    const slow = let_({ xs: items(5000) }, iterate(5000, { s: lit(0) }, { s: app("add", v("s"), app("count", v("xs"))) }, v("s")));
    for (const r of tiers(slow, { ...at, maxWork: 12_000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 12_000]);
  });

  it("WORK.LIMIT: a run gives #WORK! exactly when its limit is below its work [WORK.LIMIT]", () => {
    const e = each(axes.all, iterate(2, { s: n }, { s: inc }, v("s")));
    const work = workOf(e) as number;
    expect(work).toBe(9);
    const free = value(evaluate(e, at));
    for (let maxWork = 0; maxWork <= work + 1; maxWork++) {
      for (const r of tiers(e, { ...at, maxWork })) {
        expect(r.work).toBe(Math.min(work, maxWork));
        const stopped = { code: "#WORK!", kind: "work", message: `the evaluation needs more work than its limit of ${String(maxWork)} points`, path: [], origin: "A", focus: "A" };
        expect(r.ok ? r.value : r.error).toEqual(maxWork >= work ? free : stopped);
      }
    }
  });

  it("WORK.LIMIT: nested loops stop at the limit, and the compiled program stays good for the next run [WORK.LIMIT]", () => {
    const program = compile(nested, { domains });
    const stopped = program.run({ ...at, maxWork: 1e6 });
    expect([error(stopped).code, stopped.work]).toEqual(["#WORK!", 1e6]);
    // The list has 100,000 items, so this limit stops the first loops. A small limit keeps the trace small.
    for (const r of tiers(nested, { ...at, maxWork: 110_000 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 110_000]);
    expect(program.run({ space: rows, origin: "Z", maxWork: 5 })).toMatchObject({ ok: false, error: { code: "#REF!" }, work: 0 });
  });

  it("WORK.STOP: no form of a program hides the stop [WORK.STOP]", () => {
    const hot = items(9);
    const hidden: readonly Expr[] = [
      app("ifError", hot, lit(0)),
      app("ifError", app("count", hot), lit(0)),
      app("count", each(axes.all, app("ifError", hot, lit(0)))),
      app("sum", each(axes.all, app("count", hot))),
      app("add", app("count", hot), ref("missing")),
      let_({ unused: hot }, lit(1)),
      app("errors", each(axes.all, app("count", hot))),
      app("count", each(axes.where(axes.all, app("gt", app("count", hot), lit(0))), n)),
      app("ifError", iterate({ axis: list(9) }, { s: lit(0) }, { s: inc }, v("s")), lit(0)),
    ];
    for (const e of hidden) {
      expect(tiers(e, at).every((r) => r.ok || r.error.code !== "#WORK!")).toBe(true);
      for (const r of tiers(e, { ...at, maxWork: 6 })) expect([error(r).code, r.work]).toEqual(["#WORK!", 6]);
    }
  });

  it("WORK.SPENT: only a run with the option gives its work, also when it gives an error [WORK.SPENT]", () => {
    for (const r of tiers(items(3), at)) expect("work" in r).toBe(false);
    expect(workOf(app("add", app("count", items(3)), ref("missing")))).toBe(3);
    expect(workOf({ tag: "nope" } as unknown as Expr)).toBe(0);
    expect(workOf(n, { origin: "Z" })).toBe(0);
  });

  it("WORK.OPTION: a value that is not a whole number from 0 or Infinity gives #VALUE! with its reason [WORK.OPTION]", () => {
    for (const bad of [-1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY, "9", null]) {
      const shown = typeof bad === "number" ? String(bad) : `of the type ${typeof bad}`;
      for (const r of tiers(n, { ...at, maxWork: bad as number })) {
        expect([error(r).code, error(r).kind, error(r).message, "work" in r]).toEqual(["#VALUE!", "bad-expression", `the option maxWork ${shown} is not a whole number from 0 or Infinity (WORK.OPTION)`, false]);
      }
    }
    expect(codeOf("work")).toBe("#WORK!");
  });

  it("WORK.RUN: a run inside another run has its own count [WORK.RUN]", () => {
    // The handler evaluates a program with the kernel, first with no limit and then with its own limit.
    const inner = kernelPlan(items(50), { domains });
    const seen: (number | undefined)[] = [];
    const extensions = {
      inner: (): Result<unknown> => {
        const free = inner.run({ space: rows, origin: "A" });
        const tight = inner.run({ space: rows, origin: "A", maxWork: 60 });
        seen.push(free.work, tight.work);
        return { ok: true, value: 1 };
      },
    };
    const e = app("add", ext("inner", null), app("count", items(4)));
    expect(workOf(e, { extensions, maxWork: 10 })).toBe(4);
    expect(new Set(seen)).toEqual(new Set([undefined, 50]));
    expect(workOf(ref("n", [key("B")]), { extensions })).toBe(0);
  });

  it("WORK.DEFAULT: without the option, a program of more than 200,000 points gives its value in each tier [WORK.DEFAULT]", () => {
    // 200,000 is the default limit of the kernel for its own documents.
    // The items of two lists of 100,000 give the points, and the two reads give 1000 points each.
    const e = app("count", app("take", items(100_000), lit(100_000)));
    expect(evaluate(e, { ...at, maxWork: Number.POSITIVE_INFINITY }).work).toBe(202_000);
    for (const r of tiers(e, at)) expect(value(r)).toBe(100_000);
    expect(kernelPlan(e, { domains }).agree(at)).toMatchObject({ ok: true, result: { ok: true, value: 100_000 } });
  });
});

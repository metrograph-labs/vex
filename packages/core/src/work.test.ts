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
import type { Result } from "./result.ts";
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
    const e = app("add", app("count", each(list(100_000), lit(1))), app("count", items(50_000)));
    for (const r of tiers(e, at)) expect(value(r)).toBe(150_000);
    expect(kernelPlan(e, { domains }).agree(at)).toMatchObject({ ok: true });
  });
});

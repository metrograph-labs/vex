/** Tier 2 on the default path (COMPILE.DEFAULT) and the adaptive program (COMPILE.ADAPT). */
import { app, axes, compile, compileTier1, each, evaluate, explain, lit, ref, setDefaultCompiler, space, SheetRun, vex, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";
import { arbExpr, arbOrigin, arbSpace, fromCore } from "@mark1russell7/vex-testkit";
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AFTER, installTier2 } from "./default.ts";
import { tiered, type TieredProgram } from "./tiers.ts";

const DOMAINS = [NumDomain];
const ROWS = space.array(Array.from({ length: 5 }, (_, i) => ({ n: i })));
const run = (e: Expr, origin = "1"): unknown => evaluate(e, { space: ROWS, origin, domains: DOMAINS });
const twice = (): Expr => app("multiply", ref("n"), lit(2));

afterEach(() => {
  setDefaultCompiler(undefined);
  vi.unstubAllGlobals();
});

describe("COMPILE.DEFAULT: tier 2 on the default path", () => {
  it("COMPILE.DEFAULT: evaluate, compile, the builder and a sheet run load tier 2 after the first runs", () => {
    const programs: TieredProgram[] = [];
    const stop = installTier2({ after: 2, onTier: (p) => programs.push(p) });
    const e = twice();
    expect([run(e, "1"), run(e, "2")]).toEqual([{ ok: true, value: 2 }, { ok: true, value: 4 }]);
    expect(programs).toEqual([]);
    expect(run(e, "3")).toEqual({ ok: true, value: 6 });
    expect(programs.map((p) => [p.expr, p.tier, p.stats])).toEqual([[e, 2, { runs: 3, fallbacks: 0 }]]);
    const p = compile(e, { domains: DOMAINS }) as TieredProgram;
    expect([p.tier, p.reason]).toEqual([1, undefined]);
    for (const origin of ROWS.keys) p.run({ space: ROWS, origin });
    expect(p.tier).toBe(2);
    const chain = vex(NumDomain).over(ROWS).from("n");
    for (const k of ROWS.keys) chain.result(k);
    expect(programs).toHaveLength(3);
    const sheet = new SheetRun(new Map([["twice", e]]), { space: ROWS, domains: DOMAINS });
    expect(ROWS.keys.map((k) => sheet.cell("twice", k))).toEqual([0, 2, 4, 6, 8].map((value) => ({ ok: true, value })));
    expect(programs).toHaveLength(4);
    stop();
    expect(run(e, "4")).toEqual({ ok: true, value: 8 });
    expect((compile(e) as TieredProgram).stats).toBeUndefined();
  });

  it("COMPILE.DEFAULT: the function of an install puts the earlier compiler back", () => {
    const outer: TieredProgram[] = [];
    const inner: TieredProgram[] = [];
    const stopOuter = installTier2({ after: 0, onTier: (p) => outer.push(p) });
    const stopInner = installTier2({ after: 0, onTier: (p) => inner.push(p) });
    run(twice());
    stopInner();
    run(twice());
    expect([outer.length, inner.length]).toEqual([1, 1]);
    stopOuter();
    run(twice());
    expect([outer.length, inner.length]).toEqual([1, 1]);
  });

  it("COMPILE.DEFAULT: one import of the entry gives tier 2 with the default count of runs", async () => {
    await import("./default-entry.ts");
    const p = compile(twice(), { domains: DOMAINS }) as TieredProgram;
    for (let i = 0; i < DEFAULT_AFTER; i++) p.run({ space: ROWS, origin: "1" });
    expect(p.tier).toBe(1);
    expect(p.run({ space: ROWS, origin: "3" })).toEqual({ ok: true, value: 6 });
    expect([p.tier, p.stats.fallbacks]).toEqual([2, 0]);
  });

  it("COMPILE.DEFAULT: random programs give the results of tier 1 at each run, before and after the load", async () => {
    const vec = fc.tuple(fc.integer({ min: -5, max: 5 }), fc.integer({ min: -5, max: 5 })).map(([x, y]) => new Vec2(x, y));
    const domains = [Vec2Domain, NumDomain, BoolDomain];
    const arb = fc.tuple(arbExpr({ domainValue: vec, ops: ["add", "divide", "gt", "not", "negate", "length"], maxDepth: 3 }), arbSpace(vec)).chain(([e, s]) => fc.tuple(fc.constant(e), fc.constant(s), fc.array(arbOrigin(s), { minLength: 1, maxLength: 5 })));
    let fast = 0;
    installTier2({ after: 1, onTier: (p) => (fast += p.tier === 2 ? 1 : 0) });
    await fc.assert(
      fc.property(arb, ([e, s, origins]) => {
        const slow = compileTier1(e, { domains });
        for (const origin of [...origins, ...origins]) expect(fromCore(evaluate(e, { space: s, origin, domains }))).toStrictEqual(fromCore(slow.run({ space: s, origin })));
      }),
    );
    expect(fast).toBeGreaterThan(0);
  });
});

describe("COMPILE.ADAPT: an adaptive program", () => {
  const RUN = { space: ROWS, origin: "1" };
  /** This program gives a list with an error item at each key, so tier 2 gives no result. */
  const badList = each(axes.all, ref("none"));

  it("COMPILE.ADAPT: a run with a trace is no run of tier 2, and it does not load tier 2", () => {
    const e = twice();
    installTier2({ after: 0 });
    expect(explain(e, { ...RUN, domains: DOMAINS }).result).toEqual({ ok: true, value: 2 });
    const p = tiered(e, { domains: DOMAINS, after: 0 });
    p.run({ ...RUN, trace: { events: [] } });
    expect(p.tier).toBe(1);
    p.run(RUN);
    expect(p.tier).toBe(2);
  });

  it("COMPILE.ADAPT: goes back to tier 1 when most of the runs are fallbacks, and tells it", () => {
    const told: (readonly [number, string | undefined])[] = [];
    const p = tiered(badList, { after: 0, onTier: (x) => told.push([x.tier, x.reason]) });
    const want = compileTier1(badList).run(RUN);
    for (let i = 0; i < 15; i++) expect(p.run(RUN)).toEqual(want);
    expect(p.tier).toBe(2);
    for (let i = 0; i < 5; i++) expect(p.run(RUN)).toEqual(want);
    expect([p.tier, p.reason, p.stats]).toEqual([1, "tier 2 gave no result for most of the runs", { runs: 20, fallbacks: 16 }]);
    expect(told).toEqual([[2, undefined], [1, "tier 2 gave no result for most of the runs"]]);
  });

  it("COMPILE.ADAPT: stays in tier 2 when half of the runs are fallbacks, and without the option after", () => {
    // The list has an error item only over the space with a record without the field.
    const e = each(axes.all, ref("n"));
    const holes = space.array([{ n: 1 }, {}]);
    const p = tiered(e, { after: 0 });
    for (let i = 0; i < 40; i++) p.run({ space: i % 2 === 0 ? ROWS : holes, origin: "1" });
    expect([p.tier, p.stats]).toEqual([2, { runs: 40, fallbacks: 20 }]);
    const fixed = tiered(badList);
    for (let i = 0; i < 40; i++) fixed.run(RUN);
    expect([fixed.tier, fixed.stats]).toEqual([2, { runs: 40, fallbacks: 40 }]);
  });

  it("COMPILE.ADAPT: tells the reason of a program that stays in tier 1, and an exception of the host changes no run", () => {
    const told: (string | undefined)[] = [];
    vi.stubGlobal("Function", () => {
      throw new EvalError("new Function is not permitted");
    });
    installTier2({
      after: 0,
      onTier: (p) => {
        told.push(p.reason);
        throw new Error("the host");
      },
    });
    const e = twice();
    expect([run(e), run(e)]).toEqual([{ ok: true, value: 2 }, { ok: true, value: 2 }]);
    expect(told).toEqual(["the page does not permit new Function"]);
  });
});

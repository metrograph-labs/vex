/** The limit of the work in the tiers of the compiler (WORK.TIERS). */
import { app, axes, each, evaluate, iterate, lit, ref, space, v } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { tiered } from "./tiers.ts";

const rows = space.record({ A: { n: 1 }, B: { n: 2 } });
const e = each(axes.all, iterate(3, { s: ref("n") }, { s: app("add", v("s"), lit(1)) }, v("s")));

describe("the limit of the work in tier 2", () => {
  it("WORK.TIERS: a run with maxWork uses tier 1, with the result of evaluate and no fallback [WORK.TIERS]", () => {
    const program = tiered(e, { domains: [NumDomain] });
    expect(program.tier).toBe(2);
    for (const maxWork of [0, 7, 8, Number.POSITIVE_INFINITY, -1]) {
      expect(program.run({ space: rows, origin: "A", maxWork })).toEqual(evaluate(e, { space: rows, origin: "A", domains: [NumDomain], maxWork }));
    }
    expect(program.run({ space: rows, origin: "A", maxWork: 7 })).toMatchObject({ ok: false, error: { code: "#WORK!" }, work: 7 });
    expect(program.run({ space: rows, origin: "A", maxWork: 8 })).toMatchObject({ ok: true, work: 8 });
    expect("work" in program.run({ space: rows, origin: "A" })).toBe(false);
    expect(program.stats).toMatchObject({ runs: 8, fallbacks: 0 });
  });

  it("WORK.TIERS COMPILE.ADAPT: a run with maxWork does not load tier 2 of an adaptive program [WORK.TIERS] [COMPILE.ADAPT]", () => {
    const program = tiered(e, { domains: [NumDomain], after: 1 });
    for (let i = 0; i < 3; i++) expect(program.run({ space: rows, origin: "A", maxWork: 8 })).toMatchObject({ ok: true, work: 8 });
    program.run({ space: rows, origin: "A" });
    expect(program.tier).toBe(1);
    program.run({ space: rows, origin: "A" });
    expect(program.tier).toBe(2);
    expect(program.run({ space: rows, origin: "A", maxWork: 7 })).toMatchObject({ ok: false, error: { code: "#WORK!" }, work: 7 });
  });
});

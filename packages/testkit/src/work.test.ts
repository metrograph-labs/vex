/**
 * The property of the limit of the work: each tier counts the same points, and each tier stops at the same limits. The
 * programs over numbers most often have a value, and the other programs reach the errors.
 */
import { evaluate, kernelPlan, toVexResult, type EvalOptions, type Expr, type Result } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbExpr, arbNumberExpr, arbNumberSpace, arbOrigin, arbSpace } from "./arbitraries.ts";
import { fromCore } from "./compare.ts";

const DOMAINS = [Vec2Domain, NumDomain, BoolDomain] as const;
const vec = fc.tuple(fc.integer({ min: -5, max: 5 }), fc.integer({ min: -5, max: 5 })).map(([x, y]) => new Vec2(x, y));
const OPS = ["add", "subtract", "scale", "length", "dot", "gt", "not", "and", "fill", "append", "flat", "take", "without", "values", "group", "count"];
const anyProgram = arbSpace(vec).chain((s) => fc.tuple(fc.constant(s), arbExpr({ domainValue: vec, ops: OPS }), arbOrigin(s)));
const numberProgram = arbNumberSpace.chain((s) => fc.tuple(fc.constant(s), arbNumberExpr(), arbOrigin(s)));

/** The results of the closure compiler, the plan of the kernel and its reference interpreter. */
function tiers(e: Expr, opts: EvalOptions): readonly Result<unknown>[] {
  const plan = kernelPlan(e, opts);
  const { work, ...reference } = plan.reference(opts);
  return [evaluate(e, opts), plan.run(opts), { ...toVexResult(reference), ...(work === undefined ? {} : { work }) }];
}

const shown = (r: Result<unknown>): unknown => [fromCore(r), r.work];

describe("the limit of the work", () => {
  it("P23 WORK.AGREES: each tier spends the same work, and gives #WORK! exactly when the limit is below that work [WORK.AGREES]", async () => {
    let limited = 0;
    await fc.assert(
      fc.property(fc.oneof(anyProgram, numberProgram), fc.double({ min: 0, max: 1, noNaN: true }), ([s, e, k], share) => {
        const opts = { space: s, origin: k, domains: DOMAINS };
        const [free, ...others] = tiers(e, { ...opts, maxWork: Number.POSITIVE_INFINITY }) as [Result<unknown>, ...Result<unknown>[]];
        for (const other of others) expect(shown(other)).toEqual(shown(free));
        // A limit does not change the result of a program that stays in it.
        expect(fromCore(free)).toEqual(fromCore(evaluate(e, opts)));
        const work = free.work as number;
        if (work > 0) limited++;
        for (const maxWork of new Set([0, Math.floor(share * work), Math.max(0, work - 1), work, work + 1])) {
          const expected = maxWork < work ? [{ ok: false, code: "#WORK!" }, maxWork] : shown(free);
          for (const r of tiers(e, { ...opts, maxWork })) expect(shown(r)).toEqual(expected);
        }
      }),
    );
    // The property reads nothing when no program spends work.
    expect(limited).toBeGreaterThan(0);
  });
});

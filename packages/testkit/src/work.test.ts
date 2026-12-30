/**
 * The property of the limit of the work: each tier counts the same points, and each tier stops at the same limits. The
 * programs over numbers most often have a value, and the other programs reach the errors.
 */
import { app, evaluate, kernelPlan, let_, lit, space, toVexResult, v, type EvalOptions, type Expr, type Result } from "@mark1russell7/vex";
import { BoolDomain, JsonDomain, NumDomain, TextDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";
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

/** Programs over texts of up to 90 code units. They make texts and lists that cost points (WORK.OP, WORK.TEXT). */
const { text: anyText } = fc.letrec<{ readonly text: Expr }>((tie) => ({
  text: fc.oneof(
    { maxDepth: 5, withCrossShrink: true },
    fc.tuple(fc.string({ maxLength: 3 }), fc.nat(30)).map(([t, n]) => lit(t.repeat(n))),
    fc.tuple(tie("text"), tie("text")).map(([a, b]) => app("concat", a, b)),
    fc.tuple(fc.constantFrom("upper", "lower", "trim"), tie("text")).map(([op, a]) => app(op, a)),
    fc.tuple(tie("text"), fc.integer({ min: -90, max: 90 })).map(([a, n]) => app("slice", a, lit(n))),
    fc.tuple(tie("text"), fc.nat(4), fc.string({ maxLength: 40 })).map(([a, n, sep]) => app("join", app("fill", lit(n), a), lit(sep))),
    fc.tuple(tie("text"), fc.nat(4)).map(([a, n]) => app("reduce", app("fill", lit(n), a), lit("concat"))),
    tie("text").map((a) => app("join", app("codePoints", a), lit("-"))),
  ),
}));
const textProgram = fc.tuple(arbNumberSpace, anyText, fc.constantFrom<(a: Expr) => Expr>((a) => a, (a) => app("codePoints", a), (a) => app("fields", a), (a) => app("sortBy", app("codePoints", a), lit({ by: "upper" })))).chain(([s, a, last]) => fc.tuple(fc.constant(s), fc.constant(last(a)), arbOrigin(s)));

const shown = (r: Result<unknown>): unknown => [fromCore(r), r.work];

/** The options of a run of a program over texts. */
const TEXTS = [TextDomain, JsonDomain, NumDomain] as const;

/** This function gives the result of each tier for a text that doubles at each of `levels` levels. */
function doubledText(levels: number): readonly unknown[] {
  let e: Expr = app("length", v(`x${String(levels)}`));
  for (let i = levels; i > 0; i--) e = let_({ [`x${String(i)}`]: app("concat", v(`x${String(i - 1)}`), v(`x${String(i - 1)}`)) }, e);
  return tiers(let_({ x0: lit("ab") }, e), { space: space.array([{}]), origin: "0", domains: TEXTS, maxWork: 1000 }).map((r) => fromCore(r));
}

describe("the limit of the work", () => {
  it("P23 WORK.AGREES WORK.TEXT: each tier spends the same work for the texts and the lists of the ops [WORK.AGREES] [WORK.OP] [WORK.TEXT]", async () => {
    let limited = 0;
    await fc.assert(
      fc.property(textProgram, fc.double({ min: 0, max: 1, noNaN: true }), ([s, e, k], share) => {
        const opts = { space: s, origin: k, domains: TEXTS };
        const [free, ...others] = tiers(e, { ...opts, maxWork: Number.POSITIVE_INFINITY }) as [Result<unknown>, ...Result<unknown>[]];
        for (const other of others) expect(shown(other)).toEqual(shown(free));
        expect(fromCore(free)).toEqual(fromCore(evaluate(e, opts)));
        const work = free.work as number;
        if (work > 0) limited++;
        for (const maxWork of new Set([Math.floor(share * work), Math.max(0, work - 1), work])) {
          const expected = maxWork < work ? [{ ok: false, code: "#WORK!" }, maxWork] : shown(free);
          for (const r of tiers(e, { ...opts, maxWork })) expect(shown(r)).toEqual(expected);
        }
      }),
    );
    expect(limited).toBeGreaterThan(0);
  });

  it("V-105: a text that doubles stops in each tier, and the text of a good program stays in the limit [WORK.TEXT]", () => {
    expect(doubledText(60)).toEqual(Array.from({ length: 3 }, () => ({ ok: false, code: "#WORK!" })));
    expect(doubledText(10)).toEqual(Array.from({ length: 3 }, () => ({ ok: true, value: 2048 })));
  });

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

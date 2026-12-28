/**
 * The functions of the nodes of the memo in the source of tier 2 (COMPILE.SOURCE.DEPTH). The code of such a node in a
 * loop is a function next to the function of the program. The interpreter decides each value and each error.
 */
import { app, axes, call, each, evaluate, fn, let_, lit, ref, space, v, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { generate, tiered } from "./tiers.ts";

const OPTIONS = { domains: [NumDomain, BoolDomain, TextDomain], schema: { fields: { n: "number" } } } as const;
const n = ref("n");
const own = ref("n", [{ t: "origin" }]);
const m = ref("m", [{ t: "origin" }]);
const STRICT = lit({ strict: true });

/** This function gives a sum over each key of the space. */
const sum = (body: Expr, strict = false): Expr => (strict ? app("sum", each(axes.all, body), STRICT) : app("sum", each(axes.all, body)));

/** The spaces: with no error, with a missing field, and with one record. */
const SPACES = [space.record({ A: { n: 1, m: 2 }, B: { n: 2, m: 0 }, C: { n: 3, m: 5 } }), space.record({ A: { n: 1, m: 2 }, B: { m: 1 }, C: { n: 0 } }), space.record({ A: { n: 4, m: 1 } })];

/** This function gives the functions of the source of a program, by their names. */
function functionsOf(e: Expr): readonly string[] {
  const g = generate(e, OPTIONS);
  if (!g.ok) throw new Error(g.reason);
  return [...g.source.matchAll(/^function (m\d+)\(/gm)].flatMap((x) => x.slice(1));
}

/** This function compares a program with the interpreter at each key of each space, and it runs each key two times. */
function compare(e: Expr): { readonly runs: number; readonly fallbacks: number; readonly errors: number } {
  const p = tiered(e, OPTIONS);
  let errors = 0;
  for (const s of SPACES) {
    for (const origin of [...s.keys, ...s.keys]) {
      const expected = evaluate(e, { ...OPTIONS, space: s, origin });
      expect(p.run({ space: s, origin })).toEqual(expected);
      if (!expected.ok) errors++;
    }
  }
  return { ...p.stats, errors };
}

/** The generated programs: loops in loops, with keys of the origin, names, functions and errors. */
const programs = fc.letrec<{ num: Expr }>((tie) => ({
  num: fc.oneof(
    { maxDepth: 5, depthSize: "small" },
    fc.constantFrom(n, own, m, lit(2), v("x")),
    fc.tuple(tie("num"), fc.boolean()).map(([body, strict]) => sum(body, strict)),
    fc.tuple(tie("num"), tie("num")).map(([a, b]) => sum(app("add", a, b))),
    fc.tuple(tie("num"), tie("num")).map(([a, b]) => app("divide", a, b)),
    fc.tuple(tie("num"), tie("num")).map(([a, b]) => app("ifError", a, b)),
    fc.tuple(tie("num"), tie("num")).map(([a, b]) => let_({ x: a }, app("add", b, v("x")))),
    fc.tuple(tie("num"), tie("num")).map(([a, b]) => let_({ f: fn(["x"], a) }, call("f", b))),
    tie("num").map((body) => app("sum", each({ t: "where", axis: axes.all, test: app("gt", n, lit(1)) }, body))),
  ),
})).num;

describe("COMPILE.SOURCE.DEPTH: the functions of the nodes", () => {
  it("COMPILE.SOURCE.DEPTH: a node in a loop is a function, and a node outside each loop is not", () => {
    expect(functionsOf(sum(n))).toEqual([]);
    expect(functionsOf(sum(sum(n)))).toEqual(["m0"]);
    expect(functionsOf(sum(sum(sum(app("add", n, own)))))).toHaveLength(2);
  });

  it("COMPILE.SOURCE.DEPTH: a function reads only the keys that its code uses, and it gives a part of its keys to the next level", () => {
    const g = generate(sum(app("add", sum(app("add", sum(app("add", n, own)), m)), own)), OPTIONS);
    expect(g.ok && g.source).toMatch(/ = l\d+\.slice\(/);
    expect(g.ok && g.source).toMatch(/ = l\d+\[\d+\];/);
  });

  it("COMPILE.SOURCE.DEPTH: a value and an error of nested loops are the results of the interpreter", () => {
    expect(compare(sum(app("add", sum(app("add", sum(app("add", n, own)), m)), own))).errors).toBe(0);
    expect(compare(sum(app("divide", sum(app("divide", lit(1), own), true), m), true)).errors).toBeGreaterThan(0);
    expect(compare(let_({ x: own }, sum(app("add", sum(app("add", v("x"), n)), v("x"))))).errors).toBeGreaterThanOrEqual(0);
    expect(compare(let_({ f: fn(["x"], sum(sum(app("add", v("x"), n)))) }, app("add", call("f", own), call("f", m)))).errors).toBeGreaterThanOrEqual(0);
  });

  it("COMPILE.SOURCE.DEPTH: each generated program gives the results of the interpreter in the two tiers", async () => {
    let functions = 0;
    let errors = 0;
    await fc.assert(
      fc.property(programs, (e) => {
        const g = generate(let_({ x: own }, e), OPTIONS);
        fc.pre(g.ok);
        if (g.ok && g.program.functions.length > 0) functions++;
        errors += compare(let_({ x: own }, e)).errors;
      }),
      { numRuns: 400 },
    );
    // The programs of the property have functions and errors, so the property reads the two.
    expect(functions).toBeGreaterThan(20);
    expect(errors).toBeGreaterThan(20);
  });
});

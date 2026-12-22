/**
 * The slope of a program in each tier (SLOPE.TIERS). The four programs are the terms of the energy of a layout. The
 * interpreter, tier 2 and a standalone module give the same slope, and a difference quotient gives the reference.
 */
import { app, axes, each, evaluate, let_, lit, ref, slopeOf, space, v, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain } from "@mark1russell7/vex-domains";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { generate } from "./index.ts";
import { emitModule } from "./module.ts";
import { tiered } from "./tiers.ts";

const DOMAINS = [NumDomain, BoolDomain];
const dir = mkdtempSync(join(tmpdir(), "vex-slope-"));
let files = 0;

const num = (op: string, ...args: readonly (Expr | number)[]): Expr => app(op, ...args.map((x) => (typeof x === "number" ? lit(x) : x)));
const X = v("x");
const Y = v("y");
const RECORDS = [
  { x: 1, y: 2, w: 1.5, h: 0.5 },
  { x: 4, y: -1, w: 1, h: 2 },
  { x: -3, y: 0.5, w: 2, h: 1 },
  { x: 40, y: 40, w: 1, h: 1 },
];
const SPACE = space.array(RECORDS);
const dx = num("subtract", X, ref("x"));
const dy = num("subtract", Y, ref("y"));
const REACH = 6;

/** The near items: the distance to the point is below the cutoff. */
const near = axes.where(axes.all, num("lt", num("hypot", dx, dy), REACH));
const falling = num("multiply", ref("w"), num("pow", num("subtract", 1, num("divide", num("hypot", dx, dy), REACH)), 2));

const PROGRAMS: readonly (readonly [string, Expr])[] = [
  ["a force that falls with the distance", app("sum", each(axes.all, falling))],
  ["a sum over the near items", app("sum", each(near, falling))],
  [
    "the distance to a box",
    app("sum", each(axes.all, let_({ ox: num("max", num("subtract", num("abs", dx), ref("w")), 0), oy: num("max", num("subtract", num("abs", dy), ref("h")), 0) }, num("hypot", v("ox"), v("oy"))))),
  ],
  [
    "the square of the cosine of an angle",
    app("mean", each(axes.all, num("pow", num("divide", num("add", num("multiply", X, dx), num("multiply", Y, dy)), num("multiply", num("hypot", X, Y), num("hypot", dx, dy))), 2))),
  ],
];

const POINTS: readonly (readonly [number, number])[] = [
  [0.3, 0.7],
  [2.2, -1.9],
  [-2.5, 3.1],
  [5.4, 0.2],
];

function value(e: Expr, x: number, y: number): number {
  const r = evaluate(e, { space: SPACE, origin: "0", domains: DOMAINS, vars: { x, y } });
  if (!r.ok) throw new Error(r.error.message);
  return r.value as number;
}

/** This function gives the run of a standalone module of a program. */
async function moduleRun(e: Expr): Promise<(records: unknown, vars: unknown) => readonly unknown[]> {
  const made = emitModule(e, { domains: DOMAINS, schema: { fields: { x: "number", y: "number", w: "number", h: "number" }, vars: { x: "number", y: "number" } } });
  if (!made.ok) throw new Error(made.reason);
  const file = join(dir, `m${files++}.mjs`);
  writeFileSync(file, made.source);
  return ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as { run: (records: unknown, vars: unknown) => readonly unknown[] }).run;
}

describe("the slope of a program in each tier (SLOPE.TIERS)", () => {
  it.each(PROGRAMS)("SLOPE.TIERS: %s has the same slope in the interpreter, in tier 2 and in a module", async (_name, e) => {
    for (const against of ["x", "y"] as const) {
      const made = slopeOf(e, { domains: DOMAINS, vars: { [against]: 1 } });
      if (!made.ok) throw new Error(made.reason);
      const { program } = made;
      expect(generate(program, { domains: DOMAINS }).ok).toBe(true);
      const run = await moduleRun(program);
      for (const [x, y] of POINTS) {
        const h = 1e-6;
        const want = against === "x" ? (value(e, x + h, y) - value(e, x - h, y)) / (2 * h) : (value(e, x, y + h) - value(e, x, y - h)) / (2 * h);
        const got = value(program, x, y);
        expect(got).toBeCloseTo(want, 6);
        const fast = tiered(program, { domains: DOMAINS }).run({ space: SPACE, origin: "0", vars: { x, y } });
        expect(fast).toEqual({ ok: true, value: got });
        expect(run(RECORDS, { x, y })[0]).toBe(got);
      }
    }
  });

  it("SLOPE.NUM: a term at the distance 0 has the guard value 0", () => {
    const made = slopeOf(app("sum", each(axes.where(axes.all, num("eq", ref("x"), 1)), falling)), { domains: DOMAINS, vars: { x: 1 } });
    expect(made.ok && value(made.program, 1, 2)).toBe(0);
  });
});

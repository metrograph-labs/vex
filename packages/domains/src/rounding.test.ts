/**
 * The rounding and the remainder of numbers and vectors. Each op has its rows with a negative number and with a half,
 * because there the rules differ. The rows of `floorMod` and `roundHalfAway` are the answers of a spreadsheet.
 */
import { app, evaluate, lit, space, type AnyDomain } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { NumDomain, Vec2, Vec2Domain, XYDomain } from "./index.ts";

const ONE = space.record({ A: {} });
/** This function gives the value of an op, or the code of its error. */
function run(domains: readonly AnyDomain[], self: unknown, op: string, ...args: readonly unknown[]): unknown {
  const r = evaluate(app(op, lit(self), ...args.map((a) => lit(a))), { space: ONE, origin: "A", domains });
  return r.ok ? r.value : r.error.code;
}

const VALUES = [2.4, 2.5, 2.6, 3.5, 0.5, -0.4, -0.5, -2.4, -2.5, -2.6, -3.5, 7, -7] as const;
/** The result of each op for each number of `VALUES`. */
const ROUNDED: Readonly<Record<string, readonly number[]>> = {
  floor: [2, 2, 2, 3, 0, -1, -1, -3, -3, -3, -4, 7, -7],
  ceil: [3, 3, 3, 4, 1, -0, -0, -2, -2, -2, -3, 7, -7],
  round: [2, 3, 3, 4, 1, -0, -0, -2, -2, -3, -3, 7, -7],
  roundHalfAway: [2, 3, 3, 4, 1, -0, -1, -2, -3, -3, -4, 7, -7],
};

/** The number, the divisor, `mod` and `floorMod`. */
const REMAINDERS: readonly (readonly [a: number, b: number, mod: number, floorMod: number])[] = [
  [7, 3, 1, 1],
  [-7, 3, -1, 2],
  [7, -3, 1, -2],
  [-7, -3, -1, -1],
  [5.5, 2, 1.5, 1.5],
  [-5.5, 2, -1.5, 0.5],
  [5.5, -2, 1.5, -0.5],
  [-2.5, 0.5, -0, -0],
  [6, -3, 0, 0],
  [0, 3, 0, 0],
];

describe("the rounding and the remainder (spec 7.7)", () => {
  it("NUM.FLOOR NUM.CEIL NUM.ROUND NUM.ROUND-HALF-AWAY: each op of NumDomain, with negative numbers and halves", () => {
    for (const [op, want] of Object.entries(ROUNDED)) expect(VALUES.map((x) => run([NumDomain], x, op)), `${op} of each number`).toStrictEqual(want);
  });

  it("VEC.ROUNDING: each op of Vec2Domain and XYDomain gives the op of NumDomain for each component", () => {
    for (const [op, want] of Object.entries(ROUNDED)) {
      for (const [i, x] of VALUES.entries()) {
        const other = VALUES.length - 1 - i;
        const [a, b] = [want[i] ?? Number.NaN, want[other] ?? Number.NaN];
        expect(run([Vec2Domain], new Vec2(x, VALUES[other] ?? 0), op), `${op} of ${String(x)}`).toStrictEqual(new Vec2(a, b));
        expect(run([XYDomain], { x, y: VALUES[other] ?? 0 }, op), `${op} of ${String(x)}`).toStrictEqual({ x: a, y: b });
      }
    }
  });

  it("NUM.MOD NUM.FLOOR-MOD: the sign of the remainder is the sign of the first number for mod, and of the divisor for floorMod", () => {
    for (const [a, b, mod, floorMod] of REMAINDERS) {
      expect([run([NumDomain], a, "mod", b), run([NumDomain], a, "floorMod", b)], `${String(a)} and ${String(b)}`).toStrictEqual([mod, floorMod]);
      // The quotient that belongs to each remainder: cut to zero for mod, and the floor for floorMod.
      expect(mod).toBeCloseTo(a - b * Math.trunc(a / b), 12);
      expect(floorMod).toBeCloseTo(a - b * Math.floor(a / b), 12);
    }
    expect([run([NumDomain], 7, "mod", 0), run([NumDomain], 7, "floorMod", 0)]).toEqual(["#NUM!", "#NUM!"]);
  });
});

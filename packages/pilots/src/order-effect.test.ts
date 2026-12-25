import type { PairedTime } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { orderEffect, orderEffectLine } from "../bench/order-effect.ts";

/** This function gives the records of one case. The arm costs `cost` more in the rounds where it starts second. */
function records(name: string, firsts: string, cost: number): readonly PairedTime[] {
  return Array.from(firsts, (first, round) => ({ case: name, round, first: first === "a" ? "a" : "b", a: 100, b: first === "a" ? 100 * Math.exp(cost) : 100 }));
}

describe("the order effect of a gate", () => {
  it("finds an injected cost of the second place, and the amount that the counts 4 and 3 move", () => {
    const read = orderEffect([...records("small", "ababab", 0.02), ...records("odd", "abababa", 0.02)]);
    expect(read.effect).toBeCloseTo(-0.02, 12);
    expect([read.aFirst, read.bFirst]).toEqual([7, 6]);
    expect(read.largest?.case).toBe("odd");
    expect(read.largest?.size).toBeCloseTo(0.02 / 14, 12);
  });

  it("reads 0 on arms with no cost of the place", () => {
    expect(orderEffect(records("flat", "abababa", 0))).toMatchObject({ effect: 0, largest: { case: "flat", size: 0 } });
  });

  it("prints the counts, the median effect and the case with the largest size", () => {
    expect(orderEffectLine("branch", [...records("small", "ababab", 0.02), ...records("odd", "abababa", 0.02)])).toBe(
      "order effect branch: 7 rounds with the base first, 6 with the arm first, median effect -0.0200, unequal counts move a mean by at most 0.0014 (odd)",
    );
  });

  it("states that a pair with one order has no read", () => {
    expect(orderEffectLine("branch", records("one", "aaa", 0.02))).toBe("order effect branch: 3 rounds with the base first, 0 with the arm first, no case in both orders");
  });
});

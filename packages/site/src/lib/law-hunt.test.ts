import { describe, expect, it } from "vitest";
import { hunt } from "./law-hunt.ts";

describe("the hunt of the law arena", () => {
  it("gives each step of the shrinking, down to two colors with a different alpha", async () => {
    for (const seed of [1, 2, 3]) {
      const steps = await hunt(seed);
      expect(steps.length).toBeGreaterThan(1);
      expect(steps.at(-1)).toMatch(/^a = OldColor\(r 0, a [\d.]+\), b = OldColor\(r 0, a [\d.]+\)$/);
    }
  });
});

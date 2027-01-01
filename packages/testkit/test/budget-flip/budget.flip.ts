/**
 * This file is the property of the flips of the needed runs (`scripts/gate-flip.ts`). The variable `FLIP_FAULT_ONE_IN`
 * gives it a fault that 1 of N draws shows, and with no value it has no fault. The variable `FLIP_WAIT_MS` is the time of
 * one draw, so a time budget can stop the property before its need. The normal test runs do not read this file.
 */
import * as fc from "fast-check";
import { it } from "vitest";

const oneIn = Number(process.env["FLIP_FAULT_ONE_IN"] ?? 0);
const wait = Number(process.env["FLIP_WAIT_MS"] ?? 0);

// oxlint-disable-next-line vitest/expect-expect -- the check is fc.assert, and the setup reads its time budget.
it("the property of the budget flip", async () => {
  await fc.assert(
    // The draw has no bias to its ends, so the fault shows in 1 of N draws.
    fc.property(fc.noBias(fc.integer({ min: 1, max: Math.max(1, oneIn) })), (draw) => {
      const end = performance.now() + wait;
      while (performance.now() < end);
      return oneIn === 0 || draw !== Math.ceil(oneIn / 2);
    }),
  );
});

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../bench/print-alloc.ts", import.meta.url));

/** The flags of the process. A new space of 32 MB holds the print, and one thread makes each run the same. */
const PRINT_ALLOC_FLAGS = ["--expose-gc", "--single-threaded", "--min-semi-space-size=32", "--max-semi-space-size=32"];

/** The version of Node.js of the job `modules` of `speed-gate.yml`. Each version has other bytes, so the limit is for this one. */
const GATE_NODE = "26";

/**
 * The limits of the heap bytes of the first print of three modules: the bytes of today plus 2 %, up to the next 10000. The
 * print of `bounds` has 2918296 bytes, and it had 3476032. The print of `shape` has 14705704 bytes, and it had 24417080.
 * That cut holds the limit of `shape` in `module-cost-limits.ts` on each CPU model. Three parts of the printer hold the bytes. They are the count through the samples of an op, the comparison of two flat records
 * (both in `module-copy.ts`) and the bound of zero in `join` (`size.ts`). Without one of them, a print of
 * `bounds` has 3083880 bytes or more. The print of `place` has 1839192 bytes, and it had 1972192. That module has no
 * statement that the last pass changes, so its print starts no rule of the pass (`tidyLines` in `module-tidy.ts`).
 */
const LIMITS = { bounds: 2_980_000, shape: 15_000_000, place: 1_880_000 };

describe("the heap bytes of a print in a fresh process (COMPILE.MODULE.COST)", () => {
  it.runIf(process.versions.node.split(".")[0] === GATE_NODE).each(Object.entries(LIMITS))("COMPILE.MODULE.COST: the first print of %s keeps its limit of heap bytes", (module, limit) => {
    const bytes = Number(execFileSync(process.execPath, [...PRINT_ALLOC_FLAGS, SCRIPT, module], { encoding: "utf8" }));
    // A collection in the window gives a small or a negative count, so a count far under the limit is a fault too.
    expect(bytes).toBeGreaterThan(limit / 2);
    expect(bytes).toBeLessThanOrEqual(limit);
  });
});

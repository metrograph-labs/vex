import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../bench/print-alloc.ts", import.meta.url));

/** The flags of the process. A new space of 32 MB holds the print, and one thread makes each run the same. */
const PRINT_ALLOC_FLAGS = ["--expose-gc", "--single-threaded", "--min-semi-space-size=32", "--max-semi-space-size=32"];

/** The version of Node.js of the job `modules` of `speed-gate.yml`. Each version has other bytes, so the limit is for this one. */
const GATE_NODE = "26";

/**
 * The limits of the heap bytes of the first print of four modules: the bytes of today plus 2 %, up to the next 10000. The
 * print of `between` has 2970424 bytes. It had 3913784 before the quick test of the loop sizes accepted its loops
 * (`sizeError` in `size.ts`). The print of `bounds` has 2295464 bytes, the print of `shape` has 12046936 bytes and the
 * print of `place` has 1953328 bytes. The check of the names (`module-names.ts`) has 188208 to 312592 of these bytes:
 * without it, the counts are 2710016, 2107256, 11734344 and 1723672. The other cuts are the count through the samples of an op and the comparison of
 * two flat records (both in `module-copy.ts`), and the bound of zero in `join` (`size.ts`). The module `place` has no
 * statement that the last pass changes, so its print starts no rule of the pass (`tidyLines` in `module-tidy.ts`).
 */
const LIMITS = { between: 3_030_000, bounds: 2_350_000, shape: 12_290_000, place: 2_000_000 };

describe("the heap bytes of a print in a fresh process (COMPILE.MODULE.COST)", () => {
  it.runIf(process.versions.node.split(".")[0] === GATE_NODE).each(Object.entries(LIMITS))("COMPILE.MODULE.COST: the first print of %s keeps its limit of heap bytes", (module, limit) => {
    const bytes = Number(execFileSync(process.execPath, [...PRINT_ALLOC_FLAGS, SCRIPT, module], { encoding: "utf8" }));
    // A collection in the window gives a small or a negative count, so a count far under the limit is a fault too.
    expect(bytes).toBeGreaterThan(limit / 2);
    expect(bytes).toBeLessThanOrEqual(limit);
  });
});

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../bench/print-alloc.ts", import.meta.url));

/** The flags of the process. A new space of 32 MB holds the print, and one thread makes each run the same. */
const PRINT_ALLOC_FLAGS = ["--expose-gc", "--single-threaded", "--min-semi-space-size=32", "--max-semi-space-size=32"];

/** The version of Node.js of the job `modules` of `speed-gate.yml`. Each version has other bytes, so the limit is for this one. */
const GATE_NODE = "26";

/**
 * The limit of the heap bytes of the first print of `bounds`: 2918296 bytes plus 2 %, up to the next 10000. Three
 * parts of the printer hold it. They are the count through the samples of an op, the comparison of two flat records
 * (both in `module-copy.ts`) and the bound of zero in `join` (`size.ts`). Without one of them, a print has 3083880
 * bytes or more.
 */
const LIMIT = 2_980_000;

describe("the heap bytes of a print in a fresh process (COMPILE.MODULE.COST)", () => {
  it.runIf(process.versions.node.split(".")[0] === GATE_NODE)("COMPILE.MODULE.COST: the first print of bounds keeps its limit of heap bytes", () => {
    const bytes = Number(execFileSync(process.execPath, [...PRINT_ALLOC_FLAGS, SCRIPT, "bounds"], { encoding: "utf8" }));
    // A collection in the window gives a small or a negative count, so a count far under the limit is a fault too.
    expect(bytes).toBeGreaterThan(LIMIT / 2);
    expect(bytes).toBeLessThanOrEqual(LIMIT);
  });
});

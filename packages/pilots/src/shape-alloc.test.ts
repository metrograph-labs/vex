/**
 * The gate of the heap bytes of the module of the shape (COMPILE.MODULE.FIELDS). It has no clock, so it gives the same
 * answer on each processor. The script `bench/shape-alloc.ts` counts the bytes in a fresh process.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shapeRow } from "./inputs.ts";
import { irekoSource } from "./ireko-modules.ts";

const SCRIPT = fileURLToPath(new URL("../bench/shape-alloc.ts", import.meta.url));

/** The flags of the process. A new space of 64 MB holds the counted calls, and one thread makes each run the same. */
const SHAPE_ALLOC_FLAGS = ["--expose-gc", "--single-threaded", "--min-semi-space-size=64", "--max-semi-space-size=64"];

/** The first version of Node.js with the limit. An older version has other bytes. A newer version also starts the gate, so it does not stop with no word. */
const GATE_NODE = 26;

/**
 * The limit of the bytes of the module, as a ratio to `joinShapes` of ireko. The rows give the ratios of the prints:
 *
 * - The module of today: 0.80, 0.82 and 0.83 at 25, 200 and 800 children on one level, and 0.90 at 25 on different levels.
 * - The module without the rule COMPILE.MODULE.FIELDS: 0.97, 0.99, 0.97 and 2.54.
 * - The module before the rule and before the finite band `nothing`: 1.69, 1.72 and 1.69 on one level.
 */
const LIMIT = 0.95;

/** The band `nothing` in the print, and the form with infinite fields. */
const FINITE = "({ from: 0, to: -1, min: 0, max: -1 })";
const INFINITE = "({ from: Infinity, to: -Infinity, min: Infinity, max: -Infinity })";

describe.runIf(Number.parseInt(process.versions.node, 10) >= GATE_NODE)("the heap bytes of the shape of one node (COMPILE.MODULE.FIELDS)", () => {
  let folder = "";
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "shape-alloc-"));
  });
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  /** This function gives the ratio of the bytes of a print to the bytes of the code of ireko, for a node with `children` children. */
  const ratioOf = (source: string, children: number, mixed: boolean): number => {
    const [print, kids] = [join(folder, "shape.mjs"), join(folder, "kids.json")];
    writeFileSync(print, source);
    writeFileSync(kids, JSON.stringify(shapeRow(children, mixed)));
    const [module, ireko] = [print, "ireko"].map((arm) => Number(execFileSync(process.execPath, [...SHAPE_ALLOC_FLAGS, SCRIPT, arm, kids], { encoding: "utf8" }))) as [number, number];
    // A collection in the window gives a small or a negative count. Each child has 12 bands, so a true count is larger.
    expect(Math.min(module, ireko)).toBeGreaterThan(children * 12 * 48);
    return module / ireko;
  };

  it.each([[25, "one level"], [200, "one level"], [800, "one level"], [25, "different levels"]] as const)("COMPILE.MODULE.FIELDS: the module makes fewer bytes than the code of ireko, for %i children on %s", (children, levels) => {
    expect(ratioOf(irekoSource("shape", "value"), children, levels === "different levels")).toBeLessThanOrEqual(LIMIT);
  }, 60_000);

  it("COMPILE.MODULE.FIELDS: one band with infinite fields makes the module fail the limit", () => {
    const source = irekoSource("shape", "value");
    expect(source.split(FINITE)).toHaveLength(2);
    expect(ratioOf(source.replace(FINITE, INFINITE), 200, false)).toBeGreaterThan(LIMIT);
  }, 60_000);
});

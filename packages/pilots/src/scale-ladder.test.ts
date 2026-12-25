/**
 * The test of the scale ladder (`ladders/vex.json`). It runs each rung and gives the records to `ladderVerdict` of
 * rigor-bench. The counts are the same on each machine, so this test needs no speed gate.
 */
import { readFileSync } from "node:fs";
import { compile, type CompileFn } from "@mark1russell7/vex";
import { checkLadder, ladderVerdict, type Ladder } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { gridRead, rungRecord, SCALE_MEASURES, SCALE_RUNS, tableRead, treeRead } from "./scale-ladder.ts";

const LADDER = JSON.parse(readFileSync(new URL("../../../ladders/vex.json", import.meta.url), "utf8")) as Ladder;
const STAMP = { commit: "work tree", at: "2026-12-25T00:00:00.000Z" };

/** This function gives the verdict of the ladder for the programs of the compiler `make`, on the rungs up to `top` records. */
const verdict = (top: number, make?: CompileFn): ReturnType<typeof ladderVerdict> =>
  ladderVerdict(LADDER, LADDER.rungs.filter((r) => (r.at["records"] ?? 0) <= top).map((r) => rungRecord(r, STAMP, make)), { now: STAMP.at });

/** A compiler with a wrong value in each run. */
const wrong: CompileFn = (expr, options) => ({ ...compile(expr, options), run: () => ({ ok: true, value: -1 }) });
/** A compiler with an error in each run. */
const broken: CompileFn = (expr, options) => ({ ...compile(expr, options), run: () => ({ ok: false, error: { code: "#VALUE!", message: "a fault of the test" } }) as ReturnType<ReturnType<CompileFn>["run"]> });

describe("the scale ladder", () => {
  it("has no problem, and each budget and each dimension has a run", () => {
    expect(checkLadder(LADDER)).toEqual([]);
    expect(LADDER.dimensions.map((d) => d.name)).toEqual(Object.keys(SCALE_RUNS));
    for (const rung of LADDER.rungs) {
      expect(rung.budgets.map((b) => b.measure).toSorted()).toEqual(Object.values(SCALE_MEASURES).toSorted());
      expect(rung.test).toBe("packages/pilots/src/scale-ladder.test.ts");
      expect(rung.locked).toBe(true);
    }
  });

  it("holds each rung, up to 10,000 records, tree nodes and grid cells", () => {
    const v = verdict(Infinity);
    expect(v.rungs.flatMap((r) => r.budgets.filter((b) => b.outcome !== "within"))).toEqual([]);
    expect(v).toMatchObject({ held: "10,000", next: undefined, failed: false });
  });

  it("reads the fields of one record the same number of times at each size", () => {
    for (const n of [100, 2500]) expect([tableRead(n).reads, treeRead(n).reads, gridRead(n).reads]).toEqual([2, 4, 9]);
  });

  it("fails for a program that computes the total again at each record", () => {
    // The interpreter does so: its reads are the size plus 1, and its values are correct.
    expect(tableRead(100, compile)).toEqual({ reads: 101, wrong: 0, fallbacks: 100 });
    const v = verdict(100, compile);
    expect(v.failed).toBe(true);
    expect(v.held).toBeUndefined();
    expect(v.rungs.find((r) => r.rung === "100")?.budgets.find((b) => b.measure === SCALE_MEASURES.reads)?.outcome).toBe("beyond");
  });

  it("fails for a wrong value and for a program that gives an error", () => {
    expect([tableRead(16, wrong).wrong, treeRead(16, wrong).wrong, gridRead(16, wrong).wrong]).toEqual([16, 48, 16]);
    expect(gridRead(16, broken).wrong).toBe(16);
  });

  it("refuses a grid that is not square and a dimension with no program", () => {
    expect(() => gridRead(10)).toThrow("not a square");
    for (const rung of LADDER.rungs) expect(() => rungRecord({ ...rung, at: { pages: 1 } }, STAMP)).toThrow("the dimension pages has no program");
  });
});

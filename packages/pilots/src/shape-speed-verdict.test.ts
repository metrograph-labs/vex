/**
 * The rule of the shape gate (`bench/shape-speed.ts`), with made records and no clock. The nightly run times the code.
 */
import { gateRecordOutcome, type PairedTime } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import reads from "../bench/shape-speed-jobs.json" with { type: "json" };
import { GAP_LIMIT, LIMIT, mergePairs, NOISE_CAP, openCases, pairsOf, readShapes, recordRows, type ShapePairs } from "../bench/shape-speed-verdict.ts";

const CASES = ["narrow", "wide"] as const;

/** This function gives the records of one case: the time of ireko is 10, and the arm takes `ratio` times that time, with a small turn in each round. */
const records = (name: string, ratio: number, turn = 0.01, rounds = 10): PairedTime[] =>
  Array.from({ length: rounds }, (_, round) => ({ case: name, round, first: round % 2 === 0 ? "a" : "b", a: 10, b: 10 * ratio * Math.exp(round % 2 === 0 ? turn : -turn) }));

/** This function gives the pairs of a run from the ratio of each arm, with the A/A noise `aa` on the case `narrow`. */
const run = (module: number, unfused: number, fast: number, aa = 0.01): ShapePairs => ({
  module: CASES.flatMap((c) => records(c, module)),
  unfused: CASES.flatMap((c) => records(c, unfused)),
  fast: CASES.flatMap((c) => records(c, fast)),
  aa: CASES.flatMap((c) => records(c, 1, c === "narrow" ? aa : 0.01)),
});

/** This function gives the records of the case `narrow`. */
const only = (all: readonly PairedTime[]): PairedTime[] => all.filter((p) => p.case === "narrow");

describe("COMPILE.MODULE.SHAPE.SPEED: the rule of the shape gate", () => {
  it("COMPILE.MODULE.SHAPE.SPEED: passes a module within 0.9 times the time of ireko, when the module with fusion off is beyond the limit", () => {
    expect([LIMIT, GAP_LIMIT]).toStrictEqual([0.9, 1.4]);
    const read = readShapes(run(0.7, 4, 0.5));
    expect([read.outcome, read.module.outcome, read.unfused.outcome]).toStrictEqual(["pass", "within", "beyond"]);
  });

  it("COMPILE.MODULE.SHAPE.SPEED: passes the medians of this print in CI, and blocks the medians of the print before it", () => {
    const now = reads.jobs.flatMap((job) => job.cases);
    expect(now).toHaveLength(8 * 5);
    for (const c of now) expect(c.bound, c.case).toBeLessThan(LIMIT);
    for (const c of now) expect(readShapes(run(c.ratio, 4, 0.5)).outcome).toBe("pass");
    // 200 children on one level, in the bench of ireko with the earlier print: EPYC 7763, Xeon 8370C, EPYC 9V74, EPYC
    // 9V45, Xeon 8573C.
    for (const before of [1.007, 1.061, 1.082, 1.103, 1.12]) expect(readShapes(run(before, 4, 0.5)).outcome).toBe("block");
  });

  it("blocks a module that is as slow as the module with fusion off", () => {
    const read = readShapes(run(4, 4, 0.5));
    expect(read.outcome).toBe("block");
    expect(read.module.cases.map((c) => c.outcome)).toStrictEqual(["beyond", "beyond"]);
  });

  it("blocks when the module with fusion off is within the limit, because the gate then sees no loss of the fusion", () => {
    const read = readShapes(run(0.7, 0.8, 0.5));
    expect([read.outcome, read.module.outcome]).toStrictEqual(["block", "within"]);
    expect(read.reason).toContain("cannot see the loss of the fusion");
    // One case is enough: the catch of the other case does not hide it.
    const pairs = run(0.7, 4, 0.5);
    const one = readShapes({ ...pairs, unfused: pairs.unfused.map((p) => (p.case === "narrow" ? { ...p, b: 7 } : p)) });
    expect([one.outcome, one.unfused.outcome]).toStrictEqual(["block", "beyond"]);
    expect(one.reason).toContain("for narrow");
  });

  it("gives no read, and not a pass or a block, when the A/A spread of a case is over the cap", () => {
    for (const module of [0.7, 4]) {
      const pairs = run(module, 4, 0.5, NOISE_CAP * 1.1);
      const quiet = { ...pairs, module: only(pairs.module), unfused: only(pairs.unfused), fast: only(pairs.fast) };
      expect(readShapes(quiet).outcome).toBe("no read");
    }
    const read = readShapes(run(0.7, 4, 0.5, NOISE_CAP * 1.1));
    expect(read.outcome).toBe("no read");
    // The second read times only the case with no outcome.
    expect(openCases(read)).toStrictEqual(["narrow"]);
  });

  it("gives no read when only the catch of one case has no outcome, and the second read then times that case", () => {
    const pairs = run(0.7, 4, 0.5);
    // Half of the rounds of the catch are fast, so its interval holds the limit.
    const read = readShapes({ ...pairs, unfused: pairs.unfused.map((p) => (p.case === "wide" && p.round % 2 === 0 ? { ...p, b: 7 } : p)) });
    expect([read.outcome, read.module.outcome, read.unfused.outcome]).toStrictEqual(["no read", "within", "beyond"]);
    expect(openCases(read)).toStrictEqual(["wide"]);
  });

  it("puts the second read of a case in the place of its first read, and keeps the other cases", () => {
    const first = run(0.7, 4, 0.5, NOISE_CAP * 1.1);
    const again = run(0.8, 4, 0.5);
    const merged = mergePairs(first, { module: only(again.module), unfused: only(again.unfused), fast: only(again.fast), aa: only(again.aa) });
    const read = readShapes(merged);
    expect(read.outcome).toBe("pass");
    expect(Object.fromEntries(read.module.cases.map((c) => [c.case, Number(c.ratio.toFixed(2))]))).toStrictEqual({ narrow: 0.8, wide: 0.7 });
  });

  it("gives the ratio against the hand code for speed from the two times of each round, and it does not decide the gate", () => {
    const pairs = run(0.7, 4, 0.35);
    expect(pairsOf(pairs.fast, pairs.module).every((p, i) => p.a === pairs.fast[i]?.b && p.b === pairs.module[i]?.b)).toBe(true);
    const read = readShapes(pairs);
    expect(read.gap.cases.map((c) => Number(c.ratio.toFixed(2)))).toStrictEqual([2, 2]);
    expect([read.gap.outcome, read.outcome]).toStrictEqual(["beyond", "pass"]);
    expect(() => pairsOf(pairs.fast.slice(1), pairs.module)).toThrow('the round 0 of "narrow" has no time of the other arm');
  });

  it("writes the catch as rows of their own kind, so a record of a pass is a pass", () => {
    const rows = recordRows(readShapes(run(0.7, 4, 0.5)));
    expect(rows.map((r) => [r.case, r.kind ?? "gate", r.outcome, r.limit])).toStrictEqual([
      ["narrow", "gate", "within", 0.9],
      ["wide", "gate", "within", 0.9],
      ["narrow, fusion off", "catch", "beyond", 0.9],
      ["wide, fusion off", "catch", "beyond", 0.9],
    ]);
    expect(gateRecordOutcome(rows)).toBe("pass");
    // The flip has a known cost in the module, so its record has no row that a reader takes as a read of the code.
    expect(recordRows(readShapes(run(4, 4, 0.5)), false).map((r) => r.kind)).toStrictEqual(["catch", "catch", "catch", "catch"]);
  });
});

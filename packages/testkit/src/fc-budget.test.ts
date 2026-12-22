import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { faultOf, needOf, parseRecords, rarestFault, recordOnlyOf, runsToCatch, runSummary, sharedKeys, verdict, type Needs, type RunRecord } from "./fc-budget.ts";

const NEEDS: Needs = { schema: "weekly-needs/1", miss: 0.001, fault: { fault: "a rare fault", oneIn: 1000 }, faults: { own: { fault: "the fault of own", oneIn: 10 } } };
const record = (key: string, runs: number, more: Partial<RunRecord> = {}): RunRecord => ({ key, runs, target: 1_000_000, interrupted: true, failed: false, cpu: "test", ...more });
/** This function gives the chance that some draws miss a fault that 1 of `oneIn` draws shows. */
const missOf = (oneIn: number, runs: number): number => (1 - 1 / oneIn) ** runs;

describe("the runs that catch a stated fault", () => {
  it("gives the least count of draws that miss the fault with at most the stated chance", () => {
    expect([runsToCatch(1, 0.001), runsToCatch(2, 0.25), runsToCatch(10, 0.001), runsToCatch(1000, 0.001), runsToCatch(9133, 0.001)]).toStrictEqual([1, 2, 66, 6905, 63_086]);
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 100_000 }), fc.integer({ min: 1, max: 999 }), (oneIn, k) => {
        const miss = k / 1000;
        const runs = runsToCatch(oneIn, miss);
        expect(missOf(oneIn, runs)).toBeLessThanOrEqual(miss * (1 + 1e-9));
        // At 0 runs the chance of a miss is 1, so the line also reads a need of 1 run.
        expect(missOf(oneIn, runs - 1)).toBeGreaterThan(miss * (1 - 1e-9));
      }),
    );
  });

  it("catches a fault in 1 of 50 draws about as often as it states", () => {
    // The need of a miss of 0.05 is 149 draws. In 4000 sets of 149 draws, the expected count of sets with no fault is 197.
    const need = runsToCatch(50, 0.05);
    expect(need).toBe(149);
    let state = 7;
    // This generator is mulberry32 with a fixed seed, so the count is the same in each run.
    const next = (): number => {
      state = (state + 0x6d2b79f5) | 0;
      let x = Math.imul(state ^ (state >>> 15), 1 | state);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
    };
    const missed = Array.from({ length: 4000 }, () => Array.from({ length: need }, next).every((x) => x >= 1 / 50)).filter(Boolean).length;
    expect(missed).toBeGreaterThan(140);
    expect(missed).toBeLessThan(260);
  });

  it("gives the rarest fault that a count of runs catches, the inverse of the need", () => {
    fc.assert(
      fc.property(fc.integer({ min: 7, max: 1_000_000 }), (runs) => {
        const oneIn = rarestFault(runs, 0.001);
        expect(runsToCatch(oneIn, 0.001)).toBeLessThanOrEqual(runs);
        expect(runsToCatch(oneIn + 1, 0.001)).toBeGreaterThan(runs);
      }),
    );
    expect(rarestFault(1, 0.001)).toBe(1);
  });

  it("refuses a value out of its range, because such a need cannot fail", () => {
    for (const oneIn of [0, 0.5, -1, Number.NaN, Infinity]) expect(() => runsToCatch(oneIn, 0.001)).toThrow(RangeError);
    for (const miss of [0, 1, -1, 2, Number.NaN]) {
      expect(() => runsToCatch(10, miss)).toThrow(RangeError);
      expect(() => rarestFault(10, miss)).toThrow(RangeError);
    }
    for (const runs of [0, Number.NaN, Infinity]) expect(() => rarestFault(runs, 0.001)).toThrow(RangeError);
  });

  it("gives a property its own fault, or the fault of all the properties", () => {
    expect([faultOf("own", NEEDS).fault, faultOf("a", NEEDS).fault]).toStrictEqual(["the fault of own", "a rare fault"]);
    expect([needOf("own", NEEDS), needOf("a", NEEDS)]).toStrictEqual([66, 6905]);
  });
});

describe("the gate of the weekly long run", () => {
  it("V-099: only 1 and true turn on the mode of records, and another value throws", () => {
    for (const value of [undefined, "", "0", "false"]) expect(recordOnlyOf(value)).toBe(false);
    for (const value of ["1", "true"]) expect(recordOnlyOf(value)).toBe(true);
    for (const value of ["no", "False", " 1"]) expect(() => recordOnlyOf(value)).toThrow(RangeError);
  });

  it("V-100: a key of more than one property has a line in the summary", () => {
    const records = [record("a", 7000), record("b", 7000), record("a", 9000)];
    expect(sharedKeys(records)).toStrictEqual(["a"]);
    expect(sharedKeys([record("a", 7000), record("b", 7000)])).toStrictEqual([]);
    expect(runSummary(records, NEEDS, false).slice(-2)).toStrictEqual(["- Keys of more than one property, so one need gates each of them: 1. Give each test a different name.", "  - a"]);
    expect(runSummary([record("a", 7000)], NEEDS, false)).toHaveLength(2);
  });

  it("tells a property under its need apart from a failed property in the summary of a run", () => {
    const records = [record("a", 700), record("own", 700), record("c", 5, { failed: true }), record("d", 1_000_000, { interrupted: false })];
    expect(runSummary(records, NEEDS, false)).toStrictEqual([
      "- Failed properties, each with a counterexample: 1 of 4.",
      "  - c",
      "- Properties that stopped at the budget: 2. Under the runs that catch their stated fault: 1.",
      "  - a: 700 of 6905 runs",
    ]);
    expect(runSummary(records, NEEDS, true).at(-1)).toBe("- Properties that stopped at the budget: 2. Under the runs that catch their stated fault: 0.");
  });

  it("fails a property under its need, and passes it at the need", () => {
    expect(verdict(record("a", 6904), NEEDS, false)).toBe(
      'The property "a" stopped at its time budget after 6904 of 1000000 runs. It needs 6905 runs to catch its stated fault: a rare fault (1 of 1000 draws). Make a run of the property cheaper, or give it more time.',
    );
    expect(verdict(record("a", 6905), NEEDS, false)).toBeUndefined();
    expect([verdict(record("own", 65), NEEDS, false), verdict(record("own", 66), NEEDS, false)]).toStrictEqual([expect.stringContaining("needs 66 runs"), undefined]);
  });

  it("passes a property that did all its runs, and applies no need when it only collects the records", () => {
    expect(verdict(record("a", 100, { target: 100, interrupted: false }), NEEDS, false)).toBeUndefined();
    expect(verdict(record("a", 1), NEEDS, true)).toBeUndefined();
  });

  it("reads one record on each line, and skips the empty lines", () => {
    const text = `${JSON.stringify(record("a", 5))}\n\n${JSON.stringify(record("b", 6))}\n`;
    expect(parseRecords(text).map((r) => r.key)).toEqual(["a", "b"]);
  });
});

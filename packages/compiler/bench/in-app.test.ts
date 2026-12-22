import { describe, expect, it } from "vitest";
import { parseReads, readLine, type ParsedReads } from "./gate-reads.ts";
import { inAppLines, inAppRecord } from "./in-app.ts";

const limits = { model: "other", value: { limit: 1.5, slow: 2, maxSlow: 2 } };
/** This function gives the reads of one process, with one ratio for each of the cases `a` and `b`. */
const reads = (a: number, b: number, aa: readonly [number, number] = [0.98, 1.02]): ParsedReads =>
  parseReads([a, b].map((ratio, i) => readLine({ case: "ab"[i] ?? "", ratio, aa, tier: 2, fallbacks: 0, limits })).join("\n"));

describe("the record of the gate cases in one process", () => {
  it("counts the slow processes of each case, and the processes with a slow case one time", () => {
    const record = inAppRecord([reads(1, 1), reads(2.5, 1), reads(2.5, 2.5), reads(1.6, 1)]);
    // The ratio 1.6 is above the limit of the gate, and it is not above the slow line.
    expect(record).toMatchObject({ processes: 4, slowProcesses: 2, cases: [{ case: "a", slow: 2, noisy: 0, slowLine: 2 }, { case: "b", slow: 1, noisy: 0 }] });
    expect(record.cases[0]?.median).toBeCloseTo(2.05, 10);
    expect(inAppLines(record)).toEqual(["in-app 2 of 4 processes had a slow case", "in-app a: 2 of 4 slow (above 2), 0 noisy, median 2.050, 1.000 to 2.500", "in-app b: 1 of 4 slow (above 2), 0 noisy, median 1.000, 1.000 to 2.500"]);
  });

  it("counts a noisy read as noisy, and not as slow", () => {
    expect(inAppRecord([reads(2.5, 1, [1.1, 1.3])])).toMatchObject({ slowProcesses: 0, cases: [{ slow: 0, noisy: 1 }, { slow: 0, noisy: 1 }] });
  });

  it("gives no record when a process has no read, a bad line or other cases", () => {
    expect(() => inAppRecord([])).toThrow("no read line");
    expect(() => inAppRecord([reads(1, 1), { reads: reads(1, 1).reads.slice(1), bad: [] }])).toThrow("process 2 did not give the cases");
    expect(() => inAppRecord([reads(1, 1), parseReads("read {")])).toThrow("process 2 gave a read line that is not valid");
  });
});

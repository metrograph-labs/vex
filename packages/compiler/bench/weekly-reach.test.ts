// The tests of the reach of the budget of the weekly long run on the slowest CPU model.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { needOf, type Needs, type RunRecord } from "../../testkit/src/fc-budget.ts";
import { probeFileOf, probesOfFile, probesOfRecords, reachLines, readReach, type ProbeFile } from "./weekly-reach.ts";

const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const NEEDS: Needs = { schema: "weekly-needs/1", miss: 0.001, fault: { fault: "a rare fault", oneIn: 1000 }, faults: { b: { fault: "a common fault", oneIn: 10 } } };
const record = (key: string, runs: number, more: Partial<RunRecord> = {}): RunRecord => ({ key, runs, target: 1_000_000, interrupted: true, failed: false, cpu: "fast", budgetMs: 1000, ...more });

describe("the reach of the budget on the slowest CPU model", () => {
  it("fails a property on the slowest model, also when the runner of the run is fast enough", () => {
    const need = needOf("a", NEEDS);
    const here = [record("a", need * 2)];
    const fast = readReach(["a"], NEEDS, probesOfRecords(here), 1000);
    expect(fast).toMatchObject([{ key: "a", model: "fast", runs: need * 2, reaches: true }]);
    const slow = readReach(["a"], NEEDS, probesOfRecords([...here, record("a", need - 1, { cpu: "slow" })]), 1000);
    expect(slow).toMatchObject([{ key: "a", model: "slow", runs: need - 1, reaches: false }]);
    expect(reachLines(slow, NEEDS, 1000)).toStrictEqual([
      "- Properties with a time on a CPU model: 1. The budget does not reach their needed runs on the slowest model: 1.",
      "  - a: 6904 of 6905 runs on slow, for a rare fault",
      "- The least reach is 6904 runs for a need of 6905 on slow. It catches a fault that 1 of 999 draws shows: a",
      "- The cost of the budget stops: 0.0 minutes. The needed runs of these properties cost 0.0 minutes on the slowest model of each one.",
    ]);
  });

  it("passes a model that reaches exactly the need, for each need", () => {
    for (const oneIn of [1, 2, 7, 1000, 9133, 123_457]) {
      const needs: Needs = { ...NEEDS, fault: { fault: "x", oneIn } };
      const need = needOf("a", needs);
      expect(readReach(["a"], needs, probesOfRecords([record("a", need, { budgetMs: 600_000 })]), 600_000)).toMatchObject([{ runs: need, reaches: true }]);
    }
  });

  it("reads each property with its own fault and its own slowest model, with the smallest reach first", () => {
    const probes = probesOfRecords([record("a", 70_000), record("a", 90_000, { cpu: "slow" }), record("b", 200), record("b", 90, { cpu: "slow" })]);
    expect(readReach(["a", "b", "b"], NEEDS, probes, 1000).map((r) => [r.key, r.model, r.runs, r.need, r.reaches])).toStrictEqual([
      ["b", "slow", 90, 66, true],
      ["a", "fast", 70_000, 6905, true],
    ]);
  });

  it("reads only the keys of the run, and a key with no time has no read", () => {
    const probes = probesOfRecords([record("old", 5), record("a", 70_000)]);
    expect(readReach(["a", "new"], NEEDS, probes, 1000).map((r) => r.key)).toStrictEqual(["a"]);
    expect(reachLines([], NEEDS, 1000)).toStrictEqual(["- No property has a time on a CPU model, so the budget has no read on the slowest model."]);
  });

  it("takes no time from a failed property, from a property that did all its runs, and from a record with no run", () => {
    expect(probesOfRecords([record("a", 5, { failed: true }), record("b", 1_000_000, { interrupted: false }), record("c", 0)])).toStrictEqual([]);
    const { budgetMs: _, ...old } = record("a", 600);
    expect(probesOfRecords([old])).toStrictEqual([{ job: "a", size: 1, model: "fast", ms: 1000 }]);
  });

  it("writes the mean time of each model in the order of the names, and reads it back", () => {
    const file = probeFileOf({ one: [record("b", 100), record("a", 100)], two: [record("a", 50), record("a2", 10, { cpu: "slow" })] });
    expect(file).toStrictEqual({ schema: "weekly-probes/1", sources: ["one", "two"], times: { a: { fast: 15 }, a2: { slow: 100 }, b: { fast: 10 } } });
    expect(Object.keys(file.times)).toStrictEqual(["a", "a2", "b"]);
    expect(probesOfFile(file)).toContainEqual({ job: "a", size: 1, model: "fast", ms: 15 });
  });

  it("V-100: refuses a set with one key for two properties", () => {
    expect(() => probeFileOf({ one: [record("a", 5), record("a", 6)] })).toThrow('weekly-probes: in the set one, more than one property has the key "a". Give each test a different name.');
  });

  it("the committed times reach the committed needs for each property", () => {
    const needs = JSON.parse(read("spec/weekly-needs.json")) as Needs;
    const file = JSON.parse(read("spec/weekly-probes.json")) as ProbeFile;
    const reaches = readReach(Object.keys(file.times), needs, probesOfFile(file), 600_000);
    expect(reaches).toHaveLength(Object.keys(file.times).length);
    expect(reaches.filter((r) => !r.reaches)).toStrictEqual([]);
    // A fault of one property names a property of the weekly. A key that a new title made stale stops here.
    for (const key of Object.keys(needs.faults)) expect(Object.keys(file.times)).toContain(key);
  });
});

/**
 * The rule of the read of a branch against the main of the day (COMPILE.MODULE.COST.DAY). The gate `bench/module-cost-day.ts`
 * takes the times. This file tests the rule on given times, with no measure of a time.
 */
import { armOrder, balancedRounds, gateRecordOutcome, gateRows } from "@mark1russell7/rigor-bench";
import { freshRun, type FreshRun } from "@mark1russell7/rigor-bench/fresh";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { changeOf, DAY_ADD, DAY_LIMIT, DAY_LOOKS, dayCatchFaults, dayFaults, dayNoReads, dayRecordCases, dayTimesOf, dayVerdict, isMergesFault, meanRatio, mergeSums, roundsOf, sumWarnings, withLook, type DayTimes } from "../bench/module-cost-day-limits.ts";
import { ARMS, gateRecords, medianLimit, moduleVerdict, recordLines, SHARED_LIMIT, TAIL_LINES, type ReadRow } from "../bench/module-cost-limits.ts";
import { IREKO_MODULES } from "./ireko-modules.ts";

const ROUNDS = 18;
const times = (ms: number, rounds = ROUNDS): readonly number[] => Array.from({ length: rounds }, () => ms);

/** This function gives a row with 100 ms for the main of the day, and with one ratio in each round of each other arm. */
function row(module: string, branch: number, { aa = 1, merges }: { readonly aa?: number; readonly merges?: number } = {}): DayTimes {
  return {
    module,
    shares: true,
    base: times(100),
    branch: times(100 * branch),
    aa: times(100 * aa),
    orders: Array.from({ length: ROUNDS }, (_round, round) => armOrder(ARMS, round)),
    ...(merges === undefined ? {} : { merges: times(100 * merges) }),
  };
}

const outcomes = (rows: readonly DayTimes[]): readonly string[] => dayVerdict(rows).rows.map((r) => r.outcome);

describe("COMPILE.MODULE.COST.DAY: the read against the main of the day", () => {
  it("COMPILE.MODULE.COST.DAY: a loss of 4 % fails its module, and a loss of 2.9 % does not", () => {
    const verdict = dayVerdict([row("measure", 1.04), row("shape", 1.029), row("grid", 0.9)]);
    expect(verdict.rows.map((r) => r.outcome)).toEqual(["loss", "ok", "ok"]);
    expect(dayFaults(verdict)).toEqual(["measure: the median ratio 1.040 against the main of the day is over the limit 1.030"]);
    expect(verdict.settled).toBe(false);
    expect(dayVerdict([row("shape", 1.029)]).settled).toBe(true);
  });

  it("COMPILE.MODULE.COST.DAY: the limit against the main of the day is lower than each limit over 1 against the fixed commit", () => {
    // Main is 10 % under the fixed commit, and the branch is 8 % over main. The fixed limit passes this loss.
    const fixed = { ...row("measure", 0.9 * 1.08), base: times(100) };
    expect(moduleVerdict([fixed, ...["a", "b", "c", "d"].map((m) => row(m, 1))], "a model").cases[0]?.outcome).toBe("within");
    expect(outcomes([row("measure", 1.08)])).toEqual(["loss"]);
    for (const line of [SHARED_LIMIT, ...Object.values(TAIL_LINES)]) expect(medianLimit(line, "a model")).toBeGreaterThan(DAY_LIMIT);
  });

  it("COMPILE.MODULE.COST.DAY: a loud A/A arm makes a small loss a no read, and a loss over its spread still fails", () => {
    for (const aa of [1.05, 1 / 1.05]) {
      const verdict = dayVerdict([row("measure", 1.04), row("shape", 1.06), row("grid", 1, { aa })]);
      expect(verdict.limit).toBeCloseTo(1.05, 10);
      expect(verdict.rows.map((r) => r.outcome)).toEqual(["no read", "loss", "ok"]);
      expect(dayNoReads(verdict)).toEqual(["measure: the ratio 1.040 is over 1.030, and the A/A arm of the run reads up to 1.050"]);
    }
  });

  it("COMPILE.MODULE.COST.DAY: a run with a loud A/A arm does not settle, and its pass has a warning", () => {
    const verdict = dayVerdict([row("measure", 1), row("grid", 1, { aa: 1.04 })]);
    expect(verdict.settled).toBe(false);
    expect(dayFaults(verdict)).toEqual([]);
    expect(dayNoReads(verdict)).toEqual(["the A/A arm of the run reads up to 1.040, so this run cannot tell a loss of 3 %"]);
    expect(dayNoReads(dayVerdict([row("measure", 1)]))).toEqual([]);
  });

  it("COMPILE.MODULE.COST.DAY: a run with no row, or with no time in a round, is a fault", () => {
    expect(() => dayVerdict([])).toThrow("the run has no module to compare");
    expect(() => dayVerdict([row("a", Number.NaN)])).toThrow("round 0, the time of arm b is a finite number above 0");
  });

  it("COMPILE.MODULE.COST.DAY: a later look adds its rounds to the first ones", () => {
    const first = [row("measure", 1.05, { merges: 0.98 })];
    const joined = withLook(withLook([], first), [row("measure", 1)]);
    expect(joined[0]?.branch).toEqual([...times(105), ...times(100)]);
    expect(joined[0]?.base).toHaveLength(2 * ROUNDS);
    expect(joined[0]?.aa).toHaveLength(2 * ROUNDS);
    expect(joined[0]?.orders).toHaveLength(2 * ROUNDS);
    // The tenth merge has the rounds of the first look only, and its sum reads these rounds.
    expect(mergeSums(joined)[0]?.withBranch).toBeCloseTo(1.05 / 0.98, 10);
    expect(() => withLook(first, [row("shape", 1)])).toThrow("measure: a later look has no times");
  });

  it("COMPILE.MODULE.COST.DAY: the count of the rounds balances the order of the arms of each look", () => {
    expect([roundsOf(3), roundsOf(4)]).toEqual([18, 16]);
    for (const arms of [3, 4]) expect(roundsOf(arms) % balancedRounds(arms)).toBe(0);
    expect(DAY_LOOKS).toBe(3);
  });
});

describe("COMPILE.MODULE.COST.DAY: the sum of the losses of the last merges", () => {
  it("COMPILE.MODULE.COST.DAY: ten losses of 1 % pass one at a time, and their sum gives a warning", () => {
    // Each merge is 1 % slower than the one before it. The tenth merge before main has 100 ms / 1.01 ** 10.
    const small = [row("measure", 1.01, { merges: 1.01 ** -10 }), row("shape", 0.95, { merges: 1.04 ** -1 })];
    expect(outcomes(small)).toEqual(["ok", "ok"]);
    expect(mergeSums(small).map((sum) => [sum.module, changeOf(sum.merges), changeOf(sum.withBranch)])).toEqual([["measure", "+10.5 %", "+11.6 %"], ["shape", "+4.0 %", "-1.2 %"]]);
    // The gain of this branch pays for the loss of `shape`, so only `measure` has a warning.
    expect(sumWarnings(small)).toEqual(["measure: the last 10 merges and this branch have a sum of +11.6 %"]);
  });

  it("COMPILE.MODULE.COST.DAY: one ratio of the two ends is the sum of the losses between them", () => {
    const steps = [1.02, 0.97, 1.05, 1.01];
    const sum = steps.reduce((total, ratio) => total + Math.log(ratio), 0);
    const ends = mergeSums([row("measure", 1, { merges: 1 / steps.reduce((total, ratio) => total * ratio, 1) })]).map((s) => Math.log(s.merges));
    expect(ends).toEqual([expect.closeTo(sum, 10)]);
  });

  it("COMPILE.MODULE.COST.DAY: a run with no times of the tenth merge gives no sum", () => {
    expect(mergeSums([row("measure", 1.2)])).toEqual([]);
    expect(sumWarnings([])).toEqual([]);
    expect(meanRatio([1.1, 1 / 1.1])).toBeCloseTo(1, 10);
    expect([changeOf(1), changeOf(0.958)]).toEqual(["+0.0 %", "-4.2 %"]);
  });
});

/** A child that prints its time at once: the case holds the time of each arm, and `skip` gives a skip line. */
const child = (arm: string): readonly string[] => [process.execPath, "-e", `const ms = JSON.parse(process.argv[process.argv.indexOf("--input") + 1])[${JSON.stringify(arm)}]; console.info(JSON.stringify(ms === "skip" ? { skipped: "a new module" } : { ms }));`, "--"];
const inputOf = (base: number | "skip", branch: number, merges: number | "skip"): string => JSON.stringify({ base, branch, merges });

const run = async (inputs: readonly string[], rounds: number): Promise<FreshRun> =>
  freshRun({ base: { id: "base", command: child("base") }, candidates: [{ id: "branch", command: child("branch") }, { id: "merges", command: child("merges") }], cases: inputs, rounds, order: "arms", skipScope: "child", args: (input) => ["--input", input] });

describe("COMPILE.MODULE.COST.DAY: the times of a run", () => {
  it("COMPILE.MODULE.COST.DAY: a module that a checkout does not have leaves the read, and the other arms stay", async () => {
    const rows: readonly ReadRow[] = [
      { module: "old", input: inputOf(10, 11, 8), shares: true },
      { module: "newer", input: inputOf(10, 12, "skip"), shares: true },
      { module: "new", input: inputOf("skip", 13, "skip"), shares: false },
    ];
    const read = dayTimesOf(await run(rows.map((r) => r.input), 2), rows, 2);
    expect(read.fresh).toEqual(["new"]);
    expect(read.times.map((r) => [r.module, r.base, r.branch, r.aa, r.merges])).toEqual([["old", [10, 10], [11, 11], [10, 10], [8, 8]], ["newer", [10, 10], [12, 12], [10, 10], undefined]]);
  });

  it("COMPILE.MODULE.COST.DAY: a tenth merge with a missing round is a fault", async () => {
    const input = inputOf(10, 11, 8);
    const rows: readonly ReadRow[] = [{ module: "old", input, shares: true }];
    const full = await run([input], 2);
    const cut = { ...full, pairs: { ...full.pairs, merges: (full.pairs["merges"] ?? []).slice(1) } };
    expect(() => dayTimesOf(cut, rows, 2)).toThrow("old: the arm of the tenth merge has 1 of 2 rounds");
    const moved = { ...full, pairs: { ...full.pairs, merges: (full.pairs["merges"] ?? []).map((r) => ({ ...r, a: r.a + 1 })) } };
    expect(() => dayTimesOf(moved, rows, 2)).toThrow("old: the arm of the tenth merge has another time of the main of the day");
  });

  it("COMPILE.MODULE.COST.DAY: a fault of the tenth merge does not block, and a fault of another arm stops the gate", async () => {
    const rows: readonly ReadRow[] = [{ module: "old", input: inputOf(10, 11, 8), shares: true }];
    const faultOf = async (arm: string): Promise<string> => {
      const broken = (id: string): readonly string[] => (id === arm ? [process.execPath, "-e", "process.exit(3)", "--"] : child(id));
      return freshRun({ base: { id: "base", command: broken("base") }, candidates: ["branch", "merges"].map((id) => ({ id, command: broken(id) })), cases: rows.map((r) => r.input), rounds: 1, order: "arms", skipScope: "child", args: (input) => ["--input", input] }).then(() => "no fault", (fault: unknown) => String(fault));
    };
    const faults = [await faultOf("merges"), await faultOf("branch"), await faultOf("base"), "old: the arm of the tenth merge has 1 of 2 rounds"];
    expect(faults.slice(0, 3).every((text) => text.includes("exited with the code 3"))).toBe(true);
    expect(faults.map(isMergesFault)).toEqual([true, false, false, true]);
  });

  it("COMPILE.MODULE.COST.DAY: the child of the gate gives a skip line for a module that its table does not have", async () => {
    const own = fileURLToPath(new URL("../bench/module-cost-child.ts", import.meta.url));
    const childRun = async (flags: readonly string[]): Promise<FreshRun> => freshRun({ base: { id: "base", command: [process.execPath, own] }, candidates: [], cases: ["no such module"], rounds: 1, order: "arms", skipScope: "child", args: (input) => ["--input", input, ...flags] });
    expect((await childRun(["--skip-new"])).skipped.map((skip) => skip.arm)).toContain("base");
    await expect(childRun([])).rejects.toThrow("the table of this commit does not have each module");
  });
});

describe("COMPILE.MODULE.COST.DAY: the read that tests the gate, and the records", () => {
  it("COMPILE.MODULE.COST.DAY: the added work is a small loss, and a gate that passes it is a fault", () => {
    for (const share of Object.values(DAY_ADD)) expect([share > DAY_LIMIT - 1, share <= 0.06]).toEqual([true, true]);
    expect(Object.keys(DAY_ADD).filter((module) => !IREKO_MODULES.some((m) => m === module))).toEqual([]);
    const caught = dayVerdict(Object.entries(DAY_ADD).map(([module, share]) => row(module, 1 + share)));
    expect(dayCatchFaults(caught)).toEqual([]);
    expect(dayCatchFaults(dayVerdict([row("grid", 1.06), row("shape", 1.02)]))).toEqual(["shape: the gate passes a loss of 6 %"]);
    expect(dayCatchFaults(dayVerdict([row("grid", 1.06)]))).toEqual(["shape: the gate passes a loss of 6 %"]);
  });

  it("COMPILE.MODULE.COST.DAY: the record of the run has one row for each module, and a no read is no pass", () => {
    const clean = dayRecordCases(dayVerdict([row("measure", 1)]), false);
    expect(clean).toEqual([{ case: "measure against the main of the day", outcome: "within", value: 1, limit: DAY_LIMIT, unit: "ratio" }]);
    expect(gateRecordOutcome(clean)).toBe("pass");
    expect(gateRecordOutcome(dayRecordCases(dayVerdict([row("measure", 1.04)]), false))).toBe("block");
    expect(gateRecordOutcome(dayRecordCases(dayVerdict([row("measure", 1.04), row("grid", 1, { aa: 1.05 })]), false))).toBe("no read");
    const added = dayRecordCases(dayVerdict([row("grid", 1.06)]), true);
    expect(added.map((c) => [c.outcome, c.kind])).toEqual([["beyond", "catch"]]);
    expect(gateRows({ cases: [...clean, ...added] })).toEqual(clean);
  });

  it("COMPILE.MODULE.RECORD: a line of this gate has the kind day, so it does not read as a row against the fixed commit", () => {
    const read = { read: 0, decided: true, cpu: "a model", cpuFacts: {}, node: "v26", commit: "a", baseCommit: "b", mergesCommit: "c" };
    const text = recordLines({ ...read, step: "day" }, [row("measure", 1, { merges: 0.9 })]) + recordLines({ ...read, step: "day-catch" }, [row("grid", 1.06)]) + recordLines({ ...read, step: "gate" }, [row("shape", 1)]);
    expect(text.trimEnd().split("\n").map((line) => (JSON.parse(line) as { kind: string }).kind)).toEqual(["day", "fault", "gate"]);
    expect(gateRecords(text).map((r) => r.module)).toEqual(["shape"]);
    expect(JSON.parse(text.slice(0, text.indexOf("\n")))).toMatchObject({ mergesCommit: "c", merges: times(90) });
  });
});

/**
 * The rule of the gate of the time of a print of each module (COMPILE.MODULE.COST). The gate `bench/module-cost.ts` runs
 * in the speed gate. This file tests the limits, the use of the home rule and the class of each module with no measure of a time.
 */
import { readFileSync } from "node:fs";
import { armOrder, gateRecordOutcome, gateRows, type GateRecordCase } from "@mark1russell7/rigor-bench";
import { freshRun, type FreshRun } from "@mark1russell7/rigor-bench/fresh";
import { describe, expect, it } from "vitest";
import { placesRead } from "../../compiler/src/unshared.ts";
import { AA_CAP, ARMS, BUILD_NO_AVOID_ROW, BUILD_ROW, CATCH_ADD, catchFaults, CATCH_LINES, CATCH_MUST_FAIL, ceilingOnly, falseFails, GAIN_BASE, GAIN_MODELS, limitFromReads, limitOf, medianLimit, MODULE_LINES, moduleCostFaults, moduleRecordCases, moduleTimesOf, moduleVerdict, orderCount, NOT_SHARED_LIMIT, readingOf, recordsOf, ROUND_ADD, roundReads, SHARED_LIMIT, TAIL_LINES, type ModuleTimes, type ReadRow, cpuFacts, gateRecords, readStep, RECORD_FORMAT, recordLines, unreadGains } from "../bench/module-cost-limits.ts";
import { IREKO_MODULES, irekoExprs } from "./ireko-modules.ts";

/** One job of `module-cost-reads.json`: each row is the median ratio and the second pair. */
interface ReadJob {
  readonly cpu: string;
  readonly node: string;
  readonly rows: Readonly<Record<string, readonly [number, number]>>;
}

/** The jobs that gave the limits. The jobs of `gainJobs` have the older reads of the model 9V45, for the rows with a gain. */
const { jobs: JOBS, gainJobs: GAIN_JOBS, laterReads: { jobs: LATER_JOBS } } = JSON.parse(readFileSync(new URL("../bench/module-cost-reads.json", import.meta.url), "utf8")) as { readonly jobs: readonly ReadJob[]; readonly gainJobs: readonly ReadJob[]; readonly laterReads: { readonly jobs: readonly ReadJob[] } };

/** This function gives the reads of a row that count: the later reads of a module replace its rows in the jobs. */
const readsOf = (module: string, jobs: readonly ReadJob[] = JOBS): readonly (readonly [number, number])[] => {
  const later = LATER_JOBS.flatMap((job) => (job.rows[module] === undefined ? [] : [job.rows[module]]));
  return later.length > 0 ? later : jobs.map((job) => job.rows[module] ?? [Number.NaN, Number.NaN]);
};

/** This function gives the two limits of a row from its reads. */
const derived = (module: string, jobs: readonly ReadJob[] = JOBS): readonly [number, number] => {
  const reads = readsOf(module, jobs);
  return [limitFromReads(reads.map(([ratio]) => ratio)), limitFromReads(reads.map(([, second]) => second))];
};

/** This function gives the smallest ratio of the reads of a module that count. */
const bestOf = (module: string): number => Math.min(...readsOf(module).map(([ratio]) => ratio));

/** A model where the reads show the gain. */
const HELD = "AMD EPYC 7763 64-Core Processor";

/** A model with no reads of the gain. */
const NOT_HELD = "a model with no reads";

/** This function gives the orders of the arms of the old harness for `rounds` rounds: `armOrder(ARMS, round)`. */
function oldOrders(rounds: number): readonly (readonly string[])[] {
  return Array.from({ length: rounds }, (_round, round) => armOrder(ARMS, round));
}

/** This function gives a row of 7 rounds with a base of 100 ms, and with the same ratio in each round of the branch. */
function row(ratio: number, module = "next", shares = true): ModuleTimes {
  return { module, shares, base: Array.from({ length: 7 }, () => 100), branch: Array.from({ length: 7 }, () => 100 * ratio), aa: Array.from({ length: 7 }, () => 100), orders: oldOrders(7) };
}

/** This function gives a row of 7 rounds with a ratio of 1. The 2 last rounds of the branch have the given ratio. */
function tail(second: number, module = "next"): ModuleTimes {
  return { ...row(1, module), branch: [100, 100, 100, 100, 100, 100 * second, 100 * second] };
}

/** This function gives a row with no cost, and with the given ratio in the 2 last rounds of the A/A arm. */
function loud(second: number, module = "other"): ModuleTimes {
  return { ...row(1, module), aa: [100, 100, 100, 100, 100, 100 * second, 100 * second] };
}

/** This function gives the words of the faults of the first row of a read. */
function faultsOf(rows: readonly ModuleTimes[], model = HELD): readonly string[] {
  const verdict = moduleVerdict(rows, model);
  const first = verdict.cases[0];
  return first === undefined ? [] : moduleCostFaults(first, verdict.aaTail);
}

/** The rows of a fake read of 3 modules. */
const FAKE_ROWS: readonly ReadRow[] = ["next", "grid", "shape"].map((module) => ({ module, input: module, shares: true }));

/** This function gives a fresh run of 7 rounds on `FAKE_ROWS` with a fake start. The time of a child is the place of its start in the run. */
async function fakeRun(): Promise<FreshRun> {
  let starts = 0;
  return freshRun({
    base: { id: "base", command: ["base"] },
    candidates: [{ id: "branch", command: ["branch"] }],
    cases: FAKE_ROWS.map((r) => r.input),
    rounds: 7,
    order: "arms",
    firstCase: 0,
    args: (input) => ["--input", input, "--warmup", "0"],
    start: async () => ({ stdout: `${JSON.stringify({ ms: ++starts })}\n`, stderr: "", code: 0 }),
  });
}

/** This function gives a module with a cost in the first 2 rounds of the branch only, as the read of the rounds adds it. A clean round has a ratio of 0.9, under each line. */
function costFirst(second: number, module: string): ModuleTimes {
  return { ...row(1, module), branch: [100 * second, 100 * second, 90, 90, 90, 90, 90] };
}

/** This function gives the rows of a read of the gate for the record of the run. */
const rowsOf = (rows: readonly ModuleTimes[]): readonly GateRecordCase[] => moduleRecordCases("gate", rows, moduleVerdict(rows, HELD), HELD);

/** This function gives one block of the text of `/proc/cpuinfo`. */
const block = (mhz: string, flags: string): string => `processor\t: 0\nstepping\t: 1\nmicrocode\t: 0xffffffff\ncpu MHz\t\t: ${mhz}\nflags\t\t: ${flags}\n`;

describe("COMPILE.MODULE.COST", () => {
  it("COMPILE.MODULE.COST: the table has 16 modules, and only direction and label have no shared object", () => {
    expect(IREKO_MODULES).toHaveLength(16);
    expect(IREKO_MODULES.filter((m) => !placesRead(irekoExprs(m)).shares)).toEqual(["direction", "label"]);
  });

  it("COMPILE.MODULE.COST: a limit from reads is the worst read plus the spread, rounded up", () => {
    expect(limitFromReads([1.02, 1.05, 1.03])).toBe(1.08);
    expect(limitFromReads([1.02, 1.051])).toBe(1.09);
    expect(limitFromReads([1.1])).toBe(1.1);
  });

  it("COMPILE.MODULE.COST: a row has a line only when its reads do not hold the target, or when it holds a gain", () => {
    const over = [...IREKO_MODULES, BUILD_ROW, BUILD_NO_AVOID_ROW].filter((module) => derived(module)[0] > SHARED_LIMIT.median);
    expect(Object.keys(MODULE_LINES).filter((module) => limitOf(module, true).ceiling === undefined)).toEqual(over);
  });

  it("COMPILE.MODULE.COST: each line with no gain has the limits of the recorded reads", () => {
    const lines = Object.entries(MODULE_LINES).filter(([, line]) => line.ceiling === undefined);
    expect(lines.map(([module, line]) => [module, line.median, line.second])).toEqual(lines.map(([module]) => [module, ...derived(module)]));
  });

  it("COMPILE.MODULE.COST: each recorded read passes the gate", () => {
    const replaced = new Set(LATER_JOBS.flatMap((job) => Object.keys(job.rows)));
    const counted = [...JOBS.map((job) => ({ cpu: job.cpu, rows: Object.fromEntries(Object.entries(job.rows).filter(([module]) => !replaced.has(module))) })), ...LATER_JOBS];
    const failed = counted.flatMap((job) => Object.entries(job.rows).filter(([module, [ratio, second]]) => ratio > medianLimit(limitOf(module, true), job.cpu) || second > limitOf(module, true).second).map(([module]) => module));
    expect(failed).toEqual([]);
    expect(new Set([...JOBS, ...LATER_JOBS].map((job) => job.node))).toEqual(new Set(["v26.15.0"]));
  });

  it("COMPILE.MODULE.COST: radial, straight, bounds and between have no line, because 5 or more later reads on 4 or more CPU models hold the target", () => {
    for (const module of ["radial", "straight", "bounds", "between"]) {
      const jobs = LATER_JOBS.filter((job) => job.rows[module] !== undefined);
      expect(jobs.length).toBeGreaterThanOrEqual(5);
      expect(new Set(jobs.map((job) => job.cpu)).size).toBeGreaterThanOrEqual(4);
      expect(derived(module)[0]).toBeLessThanOrEqual(SHARED_LIMIT.median);
      expect(limitOf(module, true)).toBe(SHARED_LIMIT);
      expect(faultsOf([row(1.105, module)])).toEqual([`${module}: the median ratio 1.105 is over the limit 1.100`]);
    }
  });

  it("COMPILE.MODULE.COST: measure, label and place have no line over the target, because each later read on 3 CPU models holds the target with the spread", () => {
    for (const module of ["measure", "label", "place"]) {
      expect(new Set(LATER_JOBS.filter((job) => job.rows[module] !== undefined).map((job) => job.cpu)).size).toBe(3);
      expect(derived(module)[0]).toBeLessThanOrEqual(SHARED_LIMIT.median);
      expect(limitOf(module, module !== "label").median).toBe(1.1);
      expect(faultsOf([row(1.105, module)])).toContain(`${module}: the median ratio 1.105 is over the limit 1.100`);
    }
  });

  it("COMPILE.MODULE.COST: measure and label keep the second pair limit of their old lines, under the one of the class", () => {
    expect(Object.entries(TAIL_LINES).map(([module, line]) => [module, line.median, line.second])).toEqual([["measure", 1.1, 1.17], ["label", 1.1, 1.1]]);
    for (const [module, line] of Object.entries(TAIL_LINES)) {
      expect(limitOf(module, true)).toBe(line);
      expect(line.second).toBeLessThan(SHARED_LIMIT.second);
      expect(derived(module)[1]).toBeLessThanOrEqual(line.second);
      expect(faultsOf([tail(1.18, module)])).toEqual([`${module}: the second pair 1.180 is over the limit ${line.second.toFixed(3)} and over the second pair 1.000 of the A/A arm of the run`]);
    }
  });

  it("COMPILE.MODULE.COST: no limit is over the cap of 1.25 without a ruling", () => {
    expect(Object.entries(MODULE_LINES).filter(([, l]) => Math.max(l.median, l.second, l.ceiling ?? 0) > 1.25)).toEqual([]);
  });

  it("COMPILE.MODULE.COST: a line of a module comes first, and the program of a new module picks its limit", () => {
    expect(limitOf("next", true)).toBe(SHARED_LIMIT);
    expect(limitOf("next", false)).toBe(NOT_SHARED_LIMIT);
    expect(limitOf("avoid", true)).toBe(MODULE_LINES["avoid"]);
    expect(limitOf("avoid", false)).toBe(MODULE_LINES["avoid"]);
    expect(limitOf("toString", true)).toBe(SHARED_LIMIT);
    expect(limitOf(BUILD_ROW, true)).toBe(MODULE_LINES[BUILD_ROW]);
  });

  it("COMPILE.MODULE.COST: each limit states its reason", () => {
    expect([SHARED_LIMIT, NOT_SHARED_LIMIT, ...Object.values(MODULE_LINES)].filter((l) => l.why === "")).toEqual([]);
  });

  it("COMPILE.MODULE.COST: a row reads the median of its ratios and the two largest ratios of one round on both arms", () => {
    const reading = readingOf({ module: "next", shares: true, base: [100, 200, 100, 100, 100], branch: [110, 110, 300, 110, 120], aa: [100, 100, 105, 102, 100], orders: oldOrders(5) });
    expect(reading.baseMs).toBe(100);
    expect(reading.branchMs).toBe(110);
    expect(reading.ratio).toBeCloseTo(1.1, 9);
    expect(reading.aa).toBeCloseTo(1, 9);
    expect(reading.worstPair).toBe(3);
    expect(reading.secondPair).toBe(1.2);
    expect(reading.aaWorst).toBe(1.05);
    expect(reading.aaSecond).toBe(1.02);
  });

  it("COMPILE.MODULE.COST: the median of a row is the median of its ratios, not a ratio of two medians", () => {
    const reading = readingOf({ module: "next", shares: true, base: [100, 100, 100, 200, 200], branch: [200, 200, 200, 200, 200], aa: [100, 100, 100, 200, 200], orders: oldOrders(5) });
    expect(reading.ratio).toBeCloseTo(2, 9);
    expect(reading.branchMs / reading.baseMs).toBe(2);
    const moved = readingOf({ module: "next", shares: true, base: [100, 100, 200, 200, 200], branch: [100, 100, 220, 220, 220], aa: [100, 100, 200, 200, 200], orders: oldOrders(5) });
    expect(moved.ratio).toBeCloseTo(1.1, 9);
    expect(moved.branchMs / moved.baseMs).toBeCloseTo(1.1, 9);
  });

  it("COMPILE.MODULE.COST: the first arm of each record is the arm that started first", async () => {
    const times = moduleTimesOf(await fakeRun(), FAKE_ROWS, 7);
    // The child gives the place of its start as its time, so the smaller time of a pair is the arm that started first.
    for (const side of ["branch", "aa"] as const) {
      const records = recordsOf(times, side);
      expect(records).toHaveLength(21);
      expect(records.map((r) => r.first)).toEqual(records.map((r) => (r.a < r.b ? "a" : "b")));
    }
  });

  it("COMPILE.MODULE.COST: the arms turn by the place of the module, so each pair of each row turns evenly", async () => {
    const times = moduleTimesOf(await fakeRun(), FAKE_ROWS, 7);
    expect(new Set(times.map((t) => t.orders[0]?.join("/"))).size).toBe(3);
    // 7 rounds cannot give equal counts, so each count of the base first is 3 or 4.
    for (const t of times) for (const side of ["branch", "aa"] as const) expect(["3:4", "4:3"]).toContain(orderCount(t, side));
  });

  it("COMPILE.MODULE.COST: a run with two times of one base, or with no order of a round, has no read", async () => {
    const run = await fakeRun();
    const aa = (run.pairs["base~aa"] ?? []).map((r) => ({ ...r, a: r.a + 0.5 }));
    expect(() => moduleTimesOf({ ...run, pairs: { ...run.pairs, "base~aa": aa } }, FAKE_ROWS, 7)).toThrow("next: the base of round 0 has two times");
    expect(() => moduleTimesOf({ ...run, orders: (run.orders ?? []).filter((o) => !(o.case === "grid" && o.round === 3)) }, FAKE_ROWS, 7)).toThrow("grid: the run has no order of round 3");
    expect(() => moduleTimesOf(run, FAKE_ROWS, 8)).toThrow("next: the pair branch has no record of round 7");
    expect(() => recordsOf([{ ...row(1), orders: [["base", "branch"], ...oldOrders(6)] }], "aa")).toThrow("next: round 0 has no order of the arm base~aa");
  });

  it("COMPILE.MODULE.COST: the read of the rounds passes only when the second pair clause fails each module alone", () => {
    const modules = Object.keys(ROUND_ADD);
    const rows = modules.map((module) => costFirst(1.3, module));
    expect(roundReads(rows, moduleVerdict(rows, HELD), HELD).map((r) => r.outcome)).toEqual(modules.map(() => "ok"));
    // The rounds set up the case, so a rule that does not fail the module alone is a fault.
    expect(roundReads(rows, moduleVerdict(modules.map((module) => row(0.9, module)), HELD), HELD).map((r) => r.outcome)).toEqual(modules.map(() => "fault"));
    const [one = "", other = ""] = modules;
    expect(roundReads([costFirst(1.3, one)], moduleVerdict([costFirst(1.3, one)], HELD), HELD).find((r) => r.module === other)?.outcome).toBe("fault");
  });

  it("COMPILE.MODULE.COST: a read whose rounds do not set up the case is a no read, not a pass and not a fault (ROUNDMARGIN)", () => {
    const [one = "", other = ""] = Object.keys(ROUND_ADD);
    // The clean rounds put the median at 1.25, over the limit, with no help from the cost.
    const noisy = { ...costFirst(1.3, other), branch: [130, 130, 125, 125, 125, 100, 100] };
    const reads = roundReads([costFirst(1.3, one), noisy], moduleVerdict([costFirst(1.3, one), noisy], HELD), HELD);
    expect(reads.map((r) => r.outcome)).toEqual(["ok", "no read"]);
    expect(reads[1]?.why).toContain("the clean rounds can put the median over its limit");
    // One round of the cost reads only 1.1, under the second pair limit.
    const faint = { ...costFirst(1.3, other), branch: [110, 130, 90, 90, 90, 90, 90] };
    expect(roundReads([costFirst(1.3, one), faint], moduleVerdict([costFirst(1.3, one), faint], HELD), HELD)[1]?.why).toContain("a round of the cost is not over the second pair limit");
  });

  it("COMPILE.MODULE.COST: the read of run 43632190156 on the 9V45 is a no read of the two modules under the lines of today (ROUNDMARGIN)", () => {
    // The rows of the rounds read of job Module cost 3, main 44cc548, in ms to 2 decimals. The median of shape is 1.192.
    // The old harness started round r in the order armOrder(ARMS, r).
    const rows: readonly ModuleTimes[] = [
      { module: "grid", shares: true, base: [22.74, 23.89, 24.79, 24.06, 23.02, 24.18, 23.5], branch: [33.94, 33.07, 23.6, 23.77, 24.24, 25.15, 23.26], aa: [22.52, 23.05, 23.68, 22.67, 22.47, 24.08, 22.2], orders: oldOrders(7) },
      { module: "shape", shares: true, base: [43.25, 42.56, 47.57, 44.65, 46.8, 44.48, 42.35], branch: [68.95, 64.27, 51.32, 53.23, 49.58, 47.88, 50.68], aa: [44.76, 45.56, 47.1, 44.34, 44.56, 47.64, 42.97], orders: oldOrders(7) },
    ];
    const verdict = moduleVerdict(rows, NOT_HELD);
    expect(verdict.cases.find((c) => c.case === "shape")?.overMedian).toBe(true);
    expect(roundReads(rows, verdict, NOT_HELD).map((r) => [r.module, r.outcome])).toEqual([
      ["grid", "no read"],
      ["shape", "no read"],
    ]);
  });

  it("COMPILE.MODULE.COST: a row prints the count of each order of each pair, because 7 rounds cannot give equal counts", () => {
    expect([orderCount(row(1), "branch"), orderCount(row(1), "aa")]).toEqual(["4:3", "4:3"]);
  });

  it("COMPILE.MODULE.COST: a value under the limit passes, and a value over the limit fails", () => {
    expect(faultsOf([row(1.099)])).toEqual([]);
    expect(faultsOf([row(1.11)])).toEqual(["next: the median ratio 1.110 is over the limit 1.100"]);
    expect(faultsOf([row(1.21)])).toEqual(["next: the median ratio 1.210 is over the limit 1.100", "next: the second pair 1.210 is over the limit 1.200 and over the second pair 1.000 of the A/A arm of the run"]);
  });

  it("COMPILE.MODULE.COST: a fault prints three decimals, so a row does not round on to its line", () => {
    expect(faultsOf([row(1.102)])).toEqual(["next: the median ratio 1.102 is over the limit 1.100"]);
  });

  it("COMPILE.MODULE.COST: one slow round does not fail a row, because the rule reads the second pair", () => {
    expect(faultsOf([{ ...row(1), branch: [100, 100, 100, 100, 100, 100, 200] }])).toEqual([]);
  });

  it("COMPILE.MODULE.COST: a second pair under the median limit fails alone, and only over the worst second pair of the A/A arm of the run", () => {
    expect(faultsOf([tail(1.25)])).toEqual(["next: the second pair 1.250 is over the limit 1.200 and over the second pair 1.000 of the A/A arm of the run"]);
    expect(faultsOf([tail(1.25), loud(1.3)])).toEqual([]);
  });

  it("COMPILE.MODULE.COST: one maximum of the A/A arm does not decide a row", () => {
    expect(moduleVerdict([{ ...row(1, "other"), aa: [100, 100, 100, 100, 100, 100, 900] }], HELD).aaTail).toBe(1);
  });

  it("COMPILE.MODULE.COST: a read over the cap of the A/A arm does not decide, and a read at the cap decides", () => {
    expect(moduleVerdict([loud(AA_CAP)], HELD).outcome).toBe("within");
    const over = moduleVerdict([loud(AA_CAP + 0.01)], HELD);
    expect(over.outcome).toBe("cannot decide");
    expect(over.reason).toContain("over the cap");
  });

  it("COMPILE.MODULE.COST: a read of 3 rows decides, because the read that tests the gate has 3 rows", () => {
    expect(moduleVerdict([row(0.9, "grid"), row(1, "radial"), row(1, "shape")], HELD).outcome).toBe("within");
  });

  it("COMPILE.MODULE.COST: a read of a row with few rounds does not decide", () => {
    const few: ModuleTimes = { module: "next", shares: true, base: [100, 100, 100], branch: [100, 100, 100], aa: [100, 100, 100], orders: oldOrders(3) };
    expect(moduleVerdict([few], HELD).outcome).toBe("cannot decide");
  });

  it("COMPILE.MODULE.COST: the count of false fails reads each A/A arm as a branch, against the other rows", () => {
    const quiet = row(1, "quiet");
    const spike = loud(1.3, "spike");
    expect(falseFails([quiet, spike], HELD).fails).toEqual(["spike"]);
    expect(falseFails([quiet, spike, { ...spike, module: "twin" }], HELD).fails).toEqual([]);
  });

  it("COMPILE.MODULE.COST: a row with a limit under 1 has no read in the count of false fails, on a model that reads its gain", () => {
    const rows = [row(1, "avoid"), row(1, "next")];
    expect(falseFails(rows, HELD).fails).toEqual([]);
    expect(falseFails(rows, HELD).gains.map((gain) => gain.case)).toEqual(["avoid"]);
    expect(falseFails(rows, NOT_HELD).gains).toEqual([]);
  });

  it("COMPILE.MODULE.COST: the read that tests the gate finds a module that the gate passes", () => {
    const failed = (module: string): ModuleTimes => row(1.3, module);
    expect(catchFaults(moduleVerdict([failed("grid"), failed("shape")], HELD))).toEqual([]);
    expect(catchFaults(moduleVerdict([failed("grid"), row(1, "shape")], HELD))).toEqual(["shape: the gate passes a module with an added cost"]);
    expect(catchFaults(moduleVerdict([failed("grid")], HELD))).toEqual(["shape: the gate passes a module with an added cost"]);
  });

  it("COMPILE.MODULE.COST: the read that tests the gate adds a cost in each module that must fail", () => {
    expect(CATCH_MUST_FAIL.filter((module) => !Object.hasOwn(CATCH_ADD, module))).toEqual([]);
  });

  it("COMPILE.MODULE.COST: each module that must fail has its own limit, lower than the limit of its class", () => {
    expect(Object.keys(CATCH_LINES)).toEqual(CATCH_MUST_FAIL);
    expect(Object.keys(CATCH_LINES).filter((module) => Object.hasOwn(MODULE_LINES, module))).toEqual([]);
    expect(Object.entries(CATCH_LINES).filter(([module, line]) => limitOf(module, true) !== line || line.median >= SHARED_LIMIT.median || line.second > SHARED_LIMIT.second)).toEqual([]);
  });

  it("COMPILE.MODULE.COST: the best read of each module that must fail, with 15 % of added work, is over its limit", () => {
    // A cut of the print makes a module cheaper. With its old limit, the gate then passes the added work, and only a lower limit repairs that.
    const passes = CATCH_MUST_FAIL.filter((module) => bestOf(module) * 1.15 <= limitOf(module, true).median);
    expect(passes).toEqual([]);
    expect(CATCH_MUST_FAIL.filter((module) => (CATCH_ADD[module] ?? 0) < 0.15)).toEqual([]);
  });

  it("COMPILE.MODULE.COST: a case of 1.09 on the target of 1.10 passes, and that is what the target lets through", () => {
    expect(faultsOf([row(1.09, "measure")])).toEqual([]);
    expect(faultsOf([row(1.12, "measure")])).toEqual(["measure: the median ratio 1.120 is over the limit 1.100"]);
  });

  it("COMPILE.MODULE.COST: the added work of the rounds comes over the second pair limit on the best read of each module (ROUNDMARGIN)", () => {
    // The reads of CI show at least 0.8 of the added share. A cut of the print makes the ratio smaller, so a share that no longer reaches the limit gives only no reads.
    const faint = Object.entries(ROUND_ADD).filter(([module, share]) => bestOf(module) * (1 + 0.8 * share) <= limitOf(module, true).second * 1.05);
    expect(faint).toEqual([]);
  });

  it("COMPILE.MODULE.COST: the limits read each module alone, so a fast module hides no slow module", () => {
    expect(moduleVerdict([row(0.5, "avoid"), row(1.14, "measure")], HELD).cases.map((c) => c.outcome)).toEqual(["within", "beyond"]);
  });

  it("COMPILE.MODULE.COST: a line of a module sets its limit", () => {
    expect(faultsOf([row(0.95, "grid")])).toEqual([]);
    expect(faultsOf([row(0.96, "grid")])).toEqual(["grid: the median ratio 0.960 is over the limit 0.950"]);
  });

  it("COMPILE.MODULE.COST: each row fails on its second pair", () => {
    expect([...IREKO_MODULES, BUILD_ROW, BUILD_NO_AVOID_ROW].filter((module) => faultsOf([tail(1.9, module)]).length === 0)).toEqual([]);
  });

  it("COMPILE.MODULE.COST: the line of the row of one process holds the gain", () => {
    expect(faultsOf([row(0.919, BUILD_ROW)])).toEqual([]);
    expect(faultsOf([row(0.93, BUILD_ROW)])).toEqual(["build: the median ratio 0.930 is over the limit 0.920"]);
  });

  it("COMPILE.MODULE.COST: the reads of each model hold the gain, and they give the limits of the two gain rows", () => {
    const jobs = [...JOBS, ...GAIN_JOBS];
    expect([derived("avoid", jobs)[0], derived(BUILD_ROW, jobs)[0]]).toEqual([limitOf("avoid", true).median, limitOf(BUILD_ROW, true).median]);
    expect(jobs.filter((job) => !GAIN_MODELS.has(job.cpu))).toEqual([]);
    expect(jobs.filter((job) => job.cpu.includes("9V45"))).toHaveLength(9);
    expect(limitOf("avoid", true).why).toContain(`${String(jobs.length)} reads of CI on ${String(new Set(jobs.map((job) => job.cpu)).size)} CPU models`);
  });

  it("COMPILE.MODULE.COST: a model outside the list reads the ceiling of a gain row, and that row does not read the gain", () => {
    expect(GAIN_MODELS.has(NOT_HELD)).toBe(false);
    expect(faultsOf([row(1.039, BUILD_ROW)], NOT_HELD)).toEqual([]);
    expect(faultsOf([row(1.05, BUILD_ROW)], NOT_HELD)).toEqual(["build: the median ratio 1.050 is over the limit 1.040"]);
    expect(faultsOf([row(1.029, "avoid")], NOT_HELD)).toEqual([]);
    expect(faultsOf([row(1.04, "avoid")], NOT_HELD)).toEqual(["avoid: the median ratio 1.040 is over the limit 1.030"]);
    expect(ceilingOnly(limitOf(BUILD_ROW, true), NOT_HELD)).toBe(true);
    expect(medianLimit(limitOf("avoid", true), NOT_HELD)).toBe(1.03);
    expect(ceilingOnly(limitOf(BUILD_ROW, true), HELD)).toBe(false);
    expect(medianLimit(limitOf("avoid", true), HELD)).toBe(0.84);
  });

  it("COMPILE.MODULE.COST: the rows that do not read their gain give one line of a no read, and a model of the list gives none", () => {
    const rows = [{ module: "grid", shares: true }, { module: "avoid", shares: true }, { module: BUILD_ROW, shares: true }];
    expect(unreadGains(rows, NOT_HELD)).toBe(`no read of the gain of 2 of 3 rows on ${NOT_HELD}: avoid, ${BUILD_ROW}. The gate holds only their ceiling.`);
    expect(unreadGains(rows, HELD)).toBeUndefined();
    expect(unreadGains([{ module: "grid", shares: true }], NOT_HELD)).toBeUndefined();
  });

  it("COMPILE.MODULE.COST: a row with no ceiling has one limit on each model", () => {
    expect(Object.keys(MODULE_LINES).filter((module) => limitOf(module, true).ceiling !== undefined)).toEqual(["avoid", BUILD_ROW]);
    expect(ceilingOnly(limitOf("measure", true), NOT_HELD)).toBe(false);
    expect(medianLimit(limitOf("measure", true), NOT_HELD)).toBe(1.1);
    expect(faultsOf([row(1.14, "measure")], NOT_HELD)).toEqual(["measure: the median ratio 1.140 is over the limit 1.100"]);
  });

  it("COMPILE.MODULE.COST: the fixed commit of the limits is the commit that the job of the gate checks out", () => {
    const workflow = readFileSync(new URL("../../../.github/workflows/speed-gate.yml", import.meta.url), "utf8");
    expect(workflow).toContain(`BASE: ${GAIN_BASE}`);
  });

  it("COMPILE.MODULE.RECORD: a read of the gate takes only the decided rows of the kind gate", () => {
    const read = { read: 0, cpu: HELD, cpuFacts: { stepping: "1" }, node: "v26", commit: "a", baseCommit: "b" };
    const text = [
      recordLines({ ...read, step: "gate", decided: false }, [row(1.5, "loud")]),
      recordLines({ ...read, step: "gate", decided: true }, [row(1, "kept")]),
      recordLines({ ...read, step: "catch", decided: true }, [row(1.2, "added")]),
      recordLines({ ...read, step: "rounds", decided: true }, [row(1.4, "added")]),
    ].join("");
    expect(text.trimEnd().split("\n")).toHaveLength(4);
    expect(gateRecords(text).map((r) => r.module)).toEqual(["kept"]);
    expect(text.trimEnd().split("\n").map((line) => (JSON.parse(line) as { kind: string }).kind)).toEqual(["gate", "gate", "fault", "fault"]);
    expect(gateRecords(text)[0]).toMatchObject({ format: RECORD_FORMAT, kind: "gate", step: "gate", decided: true, read: 0, cpu: HELD, commit: "a", baseCommit: "b", base: row(1).base, orders: row(1).orders });
  });

  it("COMPILE.MODULE.RECORD: a line with another format or no known kind is a fault", () => {
    expect(() => gateRecords(`${JSON.stringify(row(1))}\n`)).toThrow("a record has another format");
    expect(() => gateRecords(`${JSON.stringify({ ...row(1), format: RECORD_FORMAT })}\n`)).toThrow("a record has no known kind");
  });

  it("COMPILE.MODULE.RECORD: a line of format 1 reads with the orders of the old harness, and a line of format 2 needs its orders", () => {
    const { orders: _orders, ...old } = row(1, "kept");
    const fields = { kind: "gate", step: "gate", read: 0, decided: true, cpu: HELD, cpuFacts: {}, node: "v26", commit: "a", baseCommit: "b" };
    expect(gateRecords(`${JSON.stringify({ ...old, ...fields, format: 1 })}\n`)[0]?.orders).toEqual(oldOrders(7));
    expect(() => gateRecords(`${JSON.stringify({ ...old, ...fields, format: RECORD_FORMAT })}\n`)).toThrow("has no order of the arms for each round");
    expect(() => gateRecords(`${JSON.stringify({ ...old, ...fields, format: RECORD_FORMAT, orders: oldOrders(6) })}\n`)).toThrow("has no order of the arms for each round");
  });

  it("COMPILE.MODULE.RECORD: the facts of a processor come from its first block, and an empty text gives none", () => {
    expect(cpuFacts(`${block("2445.4", "fpu hypervisor avx")}\n${block("9.9", "fpu")}`)).toEqual({ stepping: "1", microcode: "0xffffffff", "cpu MHz": "2445.4", hypervisor: "true" });
    expect(cpuFacts(block("1", "fpu hypervisor-not"))).toMatchObject({ hypervisor: "false" });
    expect(cpuFacts("")).toEqual({});
  });

  it("COMPILE.MODULE.RECORD: the flags of a step give its name", () => {
    expect(readStep({ catch: false, rounds: false })).toBe("gate");
    expect(readStep({ catch: true, rounds: false })).toBe("catch");
    expect(readStep({ catch: false, rounds: true })).toBe("rounds");
  });

  it("COMPILE.MODULE.RECORD: each step of the gate writes the record, and the job saves it", () => {
    const workflow = readFileSync(new URL("../../../.github/workflows/speed-gate.yml", import.meta.url), "utf8");
    const steps = workflow.split("\n").filter((line) => line.includes("run module-cost "));
    expect(steps).toHaveLength(3);
    expect(steps.filter((line) => line.includes('--record "$PWD/module-cost.jsonl"'))).toHaveLength(3);
    expect(workflow).toMatch(/module-cost\.txt\n\s+module-cost\.jsonl\n/);
  });

  it("COMPILE.MODULE.RECORD: the record of the run has one row for each clause of each module, and the clause that fails is the block", () => {
    const clean = rowsOf([row(1), row(0.9, "grid")]);
    expect(clean.map((c) => [c.case, c.outcome])).toEqual([["next median", "within"], ["next second pair", "within"], ["grid median", "within"], ["grid second pair", "within"]]);
    expect(clean[0]).toEqual({ case: "next median", outcome: "within", value: 1, limit: limitOf("next", true).median, unit: "ratio" });
    expect(gateRecordOutcome(clean)).toBe("pass");
    expect(rowsOf([row(1), costFirst(1.5, "grid")]).filter((c) => c.outcome === "beyond").map((c) => c.case)).toEqual(["grid second pair"]);
    expect(rowsOf([row(1.4)]).map((c) => c.outcome)).toEqual(["beyond", "beyond"]);
  });

  it("COMPILE.MODULE.RECORD: a read that does not decide gives a record with no pass and no block", () => {
    const loudRead = [row(1.4), loud(AA_CAP + 0.01)];
    const verdict = moduleVerdict(loudRead, HELD);
    expect(verdict.outcome).toBe("cannot decide");
    for (const step of ["gate", "catch", "rounds"] as const) {
      const rows = moduleRecordCases(step, [...loudRead, row(1.4, "grid")], moduleVerdict([...loudRead, row(1.4, "grid")], HELD), HELD);
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map((c) => c.outcome))).toEqual(new Set(["cannot decide"]));
    }
  });

  it("COMPILE.MODULE.RECORD: a row with added work has the kind catch, so it does not read as a row of the gate", () => {
    const added = [row(1.3, "grid"), row(1.11, "radial"), row(1.3, "shape")];
    const caught = moduleRecordCases("catch", added, moduleVerdict(added, HELD), HELD);
    expect(caught.map((c) => [c.case, c.outcome, c.kind])).toEqual([["grid median with 20 % more", "beyond", "catch"], ["shape median with 20 % more", "beyond", "catch"]]);
    const first = [costFirst(1.5, "grid"), costFirst(1.5, "shape")];
    const rounds = moduleRecordCases("rounds", first, moduleVerdict(first, HELD), HELD);
    expect(rounds.map((c) => [c.case, c.outcome, c.kind])).toEqual([["grid second pair with 70 % more in 2 rounds", "beyond", "catch"], ["shape second pair with 70 % more in 2 rounds", "beyond", "catch"]]);
    const clean = moduleRecordCases("gate", [row(1)], moduleVerdict([row(1)], HELD), HELD);
    expect(gateRows({ cases: [...clean, ...caught, ...rounds] })).toEqual(clean);
    expect(gateRecordOutcome([...clean, ...caught, ...rounds])).toBe("pass");
  });

  it("COMPILE.MODULE.RECORD: a gate that passes the added work gives a no read, not a pass", () => {
    const clean = moduleRecordCases("gate", [row(1)], moduleVerdict([row(1)], HELD), HELD);
    const blind = [row(0.9, "grid"), row(1, "shape")];
    for (const step of ["catch", "rounds"] as const) expect(gateRecordOutcome([...clean, ...moduleRecordCases(step, blind, moduleVerdict(blind, HELD), HELD)])).toBe("no read");
  });

  it("COMPILE.MODULE.COST: no times, or arms with different rounds, are a fault", () => {
    expect(() => moduleVerdict([{ module: "next", shares: true, base: [], branch: [], aa: [], orders: [] }], HELD)).toThrow("next: the arms have 0 and 0 rounds");
    expect(() => moduleVerdict([{ ...row(1), branch: [100, 100] }], HELD)).toThrow("next: the arms have 7 and 2 rounds");
    expect(() => moduleVerdict([{ ...row(1), aa: [100, 100] }], HELD)).toThrow("next: the arms have 7 and 2 rounds");
  });
});

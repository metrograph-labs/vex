/**
 * The rule of the read of a branch against the main of the day (COMPILE.MODULE.COST.DAY). The gate `module-cost-day.ts`
 * takes the times, and this file has no clock.
 *
 * The limits of `module-cost-limits.ts` read against one fixed commit, and a gain gives room under them. So a request that
 * costs 12 % passed under its limit, and each later request can use the rest of the room. This rule reads against the last
 * commit of main, so an earlier gain gives no room.
 *
 * The limit of a row is 1.03. An A/A arm of the same rounds gives the spread: the largest distance of a row from 1 on the
 * scale of a logarithm. When the spread is larger than 3 %, the limit of the run is the spread. A row over 1.03 and under
 * that limit is a no read with a warning. It is not a pass, and it does not block.
 *
 * The A/A arms of 49 jobs of CI from 2026-12-24 to 2026-12-29 gave the counts of the rounds. In a simulation on their 882
 * rows, a run with no loss blocked in 2.6 % of the draws. A loss of 5 % on one module blocked in 98.6 % of the draws, and a
 * loss of 4 % in 82 %.
 */
import { aaSpread, balancedRounds, caseRatios, type GateRecordCase } from "@mark1russell7/rigor-bench";
import type { FreshRun } from "@mark1russell7/rigor-bench/fresh";
import { mean } from "@mark1russell7/rigor-statistics";
import { moduleTimesOf, recordsOf, type ModuleTimes, type ReadRow } from "./module-cost-limits.ts";

/** The most that the median ratio of a module to the main of the day can be. */
export const DAY_LIMIT = 1.03;

/** The count of the merges that the sum of the losses reads. */
export const SUM_MERGES = 10;

/** The most looks of a run. */
export const DAY_LOOKS = 3;

/** The fewest rounds of a look. */
const LOOK_ROUNDS = 16;

/**
 * This function gives the rounds of a look: 16 or more, and a multiple of `balancedRounds` of its arms. So each pair of arms
 * has each order the same count of times. A look with the arm of the tenth merge has 4 arms, and each other look has 3.
 */
export function roundsOf(arms: number): number {
  const balanced = balancedRounds(arms);
  return Math.ceil(LOOK_ROUNDS / balanced) * balanced;
}

/** The share of added work of each module in the read that tests this gate. The gate must fail each of these modules. */
export const DAY_ADD: Readonly<Record<string, number>> = { grid: 0.06, shape: 0.06 };

/** The times of one module against the main of the day. The arm `base` is that main. */
export interface DayTimes extends ModuleTimes {
  /** The times of the tenth merge before main in the rounds of the first look. A module that is newer has no such times. */
  readonly merges?: readonly number[];
}

/** The result of one row. A `no read` is over 1.03, but the A/A arm of the run is as far from 1. */
export type DayOutcome = "ok" | "loss" | "no read";

/** One row of a verdict. */
export interface DayRow {
  readonly module: string;
  /** The median of the ratios of the rounds of the branch to the main of the day. */
  readonly ratio: number;
  /** The same ratio for the second copy of the main of the day. */
  readonly aa: number;
  readonly outcome: DayOutcome;
}

/** The verdict of the rounds of a run so far. */
export interface DayVerdict {
  /** The largest ratio that passes no row: `DAY_LIMIT`, or the spread of the A/A arm when it is larger. */
  readonly limit: number;
  readonly rows: readonly DayRow[];
  /** This value is true when each row is ok and the A/A arm is quiet. Then more rounds change nothing. */
  readonly settled: boolean;
}

/** The sum of the losses of the last merges for one module. */
export interface MergeSum {
  readonly module: string;
  /** The ratio of the main of the day to the tenth merge before it. */
  readonly merges: number;
  /** The ratio of the branch to that merge. */
  readonly withBranch: number;
}

/** This function gives the median ratio of two arms of a row, over its rounds. */
function ratioOf(row: ModuleTimes, side: "branch" | "aa"): number {
  return caseRatios(recordsOf([row], side))[0]?.ratio ?? Number.NaN;
}

/**
 * This function gives the times of a look, and the modules that the main of the day does not have. Such a module is new, so
 * it has no time to compare. The fixed commit of the gate `module-cost.ts` holds it after the next move of that commit.
 */
export function dayTimesOf(run: Pick<FreshRun, "pairs" | "orders" | "skipped">, rows: readonly ReadRow[], rounds: number): { readonly times: readonly DayTimes[]; readonly fresh: readonly string[] } {
  const isSkipped = (arm: string, input: string): boolean => run.skipped.some((skip) => skip.arm === arm && skip.case === input);
  const known = rows.filter((row) => !isSkipped("base", row.input));
  const times = moduleTimesOf(run, known, rounds).map((row): DayTimes => {
    const input = known.find((r) => r.module === row.module)?.input;
    const own = (run.pairs["merges"] ?? []).filter((r) => r.case === input);
    const merges = Array.from({ length: rounds }, (_r, round) => own.filter((r) => r.round === round).map((r) => r.b)).flat();
    if (merges.length === 0) return row;
    if (merges.length !== rounds) throw new RangeError(`${row.module}: the arm of the tenth merge has ${String(merges.length)} of ${String(rounds)} rounds`);
    if (own.some((r) => r.a !== row.base[r.round])) throw new RangeError(`${row.module}: the arm of the tenth merge has another time of the main of the day`);
    return { ...row, merges };
  });
  return { times, fresh: rows.filter((row) => !known.includes(row)).map((row) => row.module) };
}

/** This function adds the rounds of a later look to the rows. The times of the tenth merge stay the ones of the first look. */
export function withLook(rows: readonly DayTimes[], next: readonly DayTimes[]): readonly DayTimes[] {
  if (rows.length === 0) return next;
  return rows.map((row) => {
    const more = next.find((r) => r.module === row.module);
    if (more === undefined) throw new RangeError(`${row.module}: a later look has no times`);
    return { ...row, base: [...row.base, ...more.base], branch: [...row.branch, ...more.branch], aa: [...row.aa, ...more.aa], orders: [...row.orders, ...more.orders] };
  });
}

/** This function gives the limit of a run from its A/A arm: 1.03, or the largest distance of a row from 1. */
function limitOfRun(rows: readonly ModuleTimes[]): number {
  return Math.max(DAY_LIMIT, Math.exp(aaSpread(recordsOf(rows, "aa"), 1)));
}

/** This function gives the verdict of the rounds of a run so far. A run with no row is a fault. */
export function dayVerdict(rows: readonly DayTimes[]): DayVerdict {
  if (rows.length === 0) throw new RangeError("module-cost-day: the run has no module to compare");
  const limit = limitOfRun(rows);
  const read = rows.map((row): DayRow => {
    const ratio = ratioOf(row, "branch");
    return { module: row.module, ratio, aa: ratioOf(row, "aa"), outcome: ratio <= DAY_LIMIT ? "ok" : ratio <= limit ? "no read" : "loss" };
  });
  return { limit, rows: read, settled: limit === DAY_LIMIT && read.every((row) => row.outcome === "ok") };
}

/**
 * This function gives the sum of the losses of the last ten merges for each module. The loss of a merge is the logarithm
 * of the ratio of two commits beside each other. In a sum of these losses each commit between the two ends goes, so one
 * ratio of the two ends is the sum. It has the noise of one read, and a sum of ten reads has the noise of ten.
 */
export function mergeSums(rows: readonly DayTimes[]): readonly MergeSum[] {
  return rows.flatMap((row) => {
    const { module, merges } = row;
    if (merges === undefined) return [];
    const rounds = merges.length;
    const orders = row.orders.slice(0, rounds);
    // The rows of `caseRatios` need the order of two arms, and the median does not read that order.
    const against = (times: readonly number[]): number => ratioOf({ ...row, orders, base: merges, branch: times.slice(0, rounds), aa: [] }, "branch");
    return [{ module, merges: against(row.base), withBranch: against(row.branch) }];
  });
}

/**
 * This function tells if a fault of a look is a fault of the arm of the tenth merge. That arm does not block. A fault of
 * another arm must stop the gate, so its text must not go into a warning about the sum of the losses.
 */
export const isMergesFault = (message: string): boolean => message.includes('the arm "merges"') || message.includes("the arm of the tenth merge");

/** This function gives the mean of ratios on the scale of a logarithm. */
export function meanRatio(ratios: readonly number[]): number {
  return Math.exp(mean(ratios.map((r) => Math.log(r))));
}

/** This function gives a ratio as a change with a sign, for example `+4.2 %`. */
export function changeOf(ratio: number): string {
  return `${ratio < 1 ? "-" : "+"}${(Math.abs(ratio - 1) * 100).toFixed(1)} %`;
}

/** This function gives the words of each module with a loss. */
export function dayFaults(verdict: DayVerdict): readonly string[] {
  return verdict.rows.filter((row) => row.outcome === "loss").map((row) => `${row.module}: the median ratio ${row.ratio.toFixed(3)} against the main of the day is over the limit ${verdict.limit.toFixed(3)}`);
}

/** This function gives the words of each result that is no pass and no block: a row with no read, and an A/A arm over 3 %. */
export function dayNoReads(verdict: DayVerdict): readonly string[] {
  const rows = verdict.rows.filter((row) => row.outcome === "no read").map((row) => `${row.module}: the ratio ${row.ratio.toFixed(3)} is over ${DAY_LIMIT.toFixed(3)}, and the A/A arm of the run reads up to ${verdict.limit.toFixed(3)}`);
  return rows.length > 0 || verdict.limit === DAY_LIMIT ? rows : [`the A/A arm of the run reads up to ${verdict.limit.toFixed(3)}, so this run cannot tell a loss of 3 %`];
}

/** This function gives the words of each module whose losses of the last ten merges have a sum over the limit of the run. */
export function sumWarnings(rows: readonly DayTimes[]): readonly string[] {
  const limit = rows.length === 0 ? DAY_LIMIT : limitOfRun(rows);
  return mergeSums(rows).filter((sum) => !(sum.withBranch <= limit)).map((sum) => `${sum.module}: the last ${String(SUM_MERGES)} merges and this branch have a sum of ${changeOf(sum.withBranch)}`);
}

/** This function gives a line for each module that the gate must fail and passes in the read with the added work. */
export function dayCatchFaults(verdict: DayVerdict): readonly string[] {
  return Object.entries(DAY_ADD).filter(([module]) => verdict.rows.find((row) => row.module === module)?.outcome !== "loss").map(([module, share]) => `${module}: the gate passes a loss of ${String(Math.round(share * 100))} %`);
}

/** The words of an outcome in the record of the run. */
const RECORD_WORDS = { ok: "within", loss: "beyond", "no read": "cannot decide" } as const;

/** This function gives the rows of the record of the run (`gate-run/1`). A row with added work has the kind `catch`. */
export function dayRecordCases(verdict: DayVerdict, testsTheGate: boolean): readonly GateRecordCase[] {
  return verdict.rows.map((row) => ({
    case: `${row.module} against the main of the day`,
    outcome: RECORD_WORDS[row.outcome],
    ...(Number.isFinite(row.ratio) ? { value: row.ratio } : {}),
    limit: verdict.limit,
    unit: "ratio",
    ...(testsTheGate ? { kind: "catch" as const } : {}),
  }));
}

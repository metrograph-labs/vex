/**
 * The reach of the time budget of the weekly long run on each CPU model. A run of the weekly reads one runner. This
 * module reads the times of a run of each property on each model, and tells if the budget reaches the needed runs on the
 * slowest one. `runCost` of `@mark1russell7/rigor-bench` gives the cost of the needed runs on each model. The script
 * `scripts/weekly-summary.ts` starts this read, and `scripts/weekly-probes.ts` writes the file of the times.
 */
import { runCost, type CostProbe } from "@mark1russell7/rigor-bench";
import { mean } from "@mark1russell7/rigor-statistics";
import { faultOf, needOf, rarestFault, sharedKeys, type Needs, type RunRecord } from "../../testkit/src/fc-budget.ts";
import { PROPERTY_BUDGET_MS } from "../../testkit/src/fc-timeout.ts";

/** The times of a run of each property on each CPU model: `spec/weekly-probes.json`. */
export interface ProbeFile {
  readonly schema: "weekly-probes/1";
  /** The runs of the weekly that gave the times. */
  readonly sources: readonly string[];
  /** The mean time of one run in ms, by the key of the property and then by the CPU model. */
  readonly times: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** The read of one property: its need, and the runs that the budget reaches on its slowest CPU model. */
export interface Reach {
  readonly key: string;
  readonly need: number;
  /** The slowest CPU model of the property. */
  readonly model: string;
  /** The count of runs that the budget reaches on that model. */
  readonly runs: number;
  /** The time of the needed runs on that model, in ms. */
  readonly needMs: number;
  /** This value is `true` when the needed runs are in the budget. */
  readonly reaches: boolean;
}

/** The size of each probe. A property has one size, because each run draws its own inputs. */
const SIZE = 1;

/**
 * This function gives a probe for each record that its budget stopped: the budget divided by the runs. A property that did
 * all its runs has no measured time, and its count of runs is far over its need. A failed property gives no probe, because
 * its time has the search for a small counterexample.
 */
export function probesOfRecords(records: readonly RunRecord[]): CostProbe[] {
  return records.filter((r) => r.interrupted && !r.failed && r.runs > 0).map((r) => ({ job: r.key, size: SIZE, model: r.cpu, ms: (r.budgetMs ?? PROPERTY_BUDGET_MS) / r.runs }));
}

/** This function gives the probes of the file of the times. */
export function probesOfFile(file: ProbeFile): CostProbe[] {
  return Object.entries(file.times).flatMap(([job, models]) => Object.entries(models).map(([model, ms]) => ({ job, size: SIZE, model, ms })));
}

/**
 * This function reads the budget of each property on its slowest CPU model. The properties are the `keys`, and a key with
 * no probe has no read. The result has the order of the reach, with the smallest reach first.
 */
export function readReach(keys: readonly string[], needs: Needs, probes: readonly CostProbe[], budgetMs: number): Reach[] {
  const cells = [...new Set(keys)].map((job) => ({ job, size: SIZE, cells: needOf(job, needs) }));
  const slowest = new Map<string, Reach>();
  for (const { model, jobs } of runCost(cells, probes, { calls: 1 }).models) {
    for (const { job: key, callMinutes } of jobs) {
      const needMs = callMinutes * 60_000;
      if (needMs <= (slowest.get(key)?.needMs ?? 0)) continue;
      const need = needOf(key, needs);
      // The factor removes the rounding of the division, so a budget of exactly n runs gives n.
      const runs = Math.floor((budgetMs / (needMs / need)) * (1 + 1e-9));
      slowest.set(key, { key, need, model, runs, needMs, reaches: runs >= need });
    }
  }
  // The type-aware lint does not have Array#toSorted, and sort() changes only the copy.
  // oxlint-disable-next-line unicorn/no-array-sort
  return [...slowest.values()].sort((a, b) => a.runs / a.need - b.runs / b.need);
}

/** This function gives a time in minutes with one decimal. */
const minutes = (ms: number): string => (ms / 60_000).toFixed(1);

/** This function gives the lines of the summary: each property that the budget does not reach, the least reach, and the cost of the stops. */
export function reachLines(reaches: readonly Reach[], needs: Needs, budgetMs: number): string[] {
  const [least] = reaches;
  if (least === undefined) return ["- No property has a time on a CPU model, so the budget has no read on the slowest model."];
  const short = reaches.filter((r) => !r.reaches);
  const needed = reaches.reduce((sum, r) => sum + r.needMs, 0);
  return [
    `- Properties with a time on a CPU model: ${String(reaches.length)}. The budget does not reach their needed runs on the slowest model: ${String(short.length)}.`,
    ...short.map((r) => `  - ${r.key}: ${String(r.runs)} of ${String(r.need)} runs on ${r.model}, for ${faultOf(r.key, needs).fault}`),
    `- The least reach is ${String(least.runs)} runs for a need of ${String(least.need)} on ${least.model}. It catches a fault that 1 of ${String(rarestFault(Math.max(1, least.runs), needs.miss))} draws shows: ${least.key}`,
    `- The cost of the budget stops: ${minutes(reaches.length * budgetMs)} minutes. The needed runs of these properties cost ${minutes(needed)} minutes on the slowest model of each one.`,
  ];
}

/** This function gives the mean of some times, with 6 digits. */
const meanTime = (xs: readonly number[]): number => Number(mean(xs).toPrecision(6));

/** This function gives the entries in the order of their names. */
function byName<T>(entries: Iterable<readonly [string, T]>): (readonly [string, T])[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- sort() changes only the copy.
  return [...entries].sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * This function gives the file of the times from sets of records. A model with more than one record of a property gets
 * the mean. A key of more than one property in one set throws a `RangeError`, because one time cannot tell two properties.
 */
export function probeFileOf(sets: Readonly<Record<string, readonly RunRecord[]>>): ProbeFile {
  const values = new Map<string, Map<string, number[]>>();
  for (const [source, records] of Object.entries(sets)) {
    const shared = sharedKeys(records);
    if (shared.length > 0) throw new RangeError(`weekly-probes: in the set ${source}, more than one property has the key "${shared.join('", "')}". Give each test a different name.`);
    for (const { job, model, ms } of probesOfRecords(records)) {
      const models = values.get(job) ?? new Map<string, number[]>();
      values.set(job, models.set(model, [...(models.get(model) ?? []), ms]));
    }
  }
  const times = Object.fromEntries(byName(values).map(([key, models]) => [key, Object.fromEntries(byName(models).map(([model, xs]) => [model, meanTime(xs)]))]));
  return { schema: "weekly-probes/1", sources: Object.keys(sets), times };
}

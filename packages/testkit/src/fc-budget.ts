/**
 * The runs that a property of the weekly long run needs (`docs/QUALITY-PLAN.md` §8). Each property has a time budget and
 * a stated fault: a fault that 1 of N draws shows. The need is the count of draws that catch this fault with a stated
 * chance of a miss. A property that its budget stops before its need fails. The need comes from the fault, and not from
 * the speed of an earlier run. This module is not a part of the API of the test kit: `fc-setup.ts` and the scripts of the
 * weekly use it.
 */

/** The record of one property in one run of the weekly. */
export interface RunRecord {
  /** The package, the name of the test and the place of the property in the test. */
  readonly key: string;
  /** The number of runs that the property did. */
  readonly runs: number;
  /** The number of runs that the property must do. */
  readonly target: number;
  /** This value is `true` when the time budget stopped the property. */
  readonly interrupted: boolean;
  /** This value is `true` when the property found a counterexample. */
  readonly failed: boolean;
  /** The model of the CPU of the runner. */
  readonly cpu: string;
  /** The time budget of the property, in ms. A record from before this field has the budget of the weekly. */
  readonly budgetMs?: number;
}

/** A fault that a property must catch, as the share of its draws that show it. */
export interface StatedFault {
  /** The words that tell the fault. */
  readonly fault: string;
  /** The fault shows in 1 of this count of draws. */
  readonly oneIn: number;
}

/** The stated faults of the properties: `spec/weekly-needs.json`. */
export interface Needs {
  readonly schema: "weekly-needs/1";
  /** The largest chance that the needed runs miss the stated fault. */
  readonly miss: number;
  /** The fault of each property that `faults` does not name. */
  readonly fault: StatedFault;
  /** The faults of the properties with a fault of their own, by the key of the property. */
  readonly faults: Readonly<Record<string, StatedFault>>;
}

/**
 * This function gives the least count of draws that miss a fault with the chance `miss` or less. The fault shows in 1 of
 * `oneIn` draws. The draws are independent, so `n` draws miss the fault with the chance (1 − 1 / oneIn)^n. A value out of
 * its range throws a `RangeError`, because such a need cannot fail.
 */
export function runsToCatch(oneIn: number, miss: number): number {
  if (!Number.isFinite(oneIn) || oneIn < 1) throw new RangeError(`runsToCatch: the fault shows in 1 of ${String(oneIn)} draws. Use a number of 1 or more.`);
  checkMiss(miss);
  return Math.max(1, Math.ceil(Math.log(miss) / Math.log1p(-1 / oneIn)));
}

/** This function gives the rarest fault that a count of draws catches: the largest `n` where `runsToCatch(n, miss)` is at most `runs`. */
export function rarestFault(runs: number, miss: number): number {
  if (!Number.isFinite(runs) || runs < 1) throw new RangeError(`rarestFault: ${String(runs)} runs. Use a number of 1 or more.`);
  checkMiss(miss);
  return Math.floor(-1 / Math.expm1(Math.log(miss) / runs));
}

/** This function throws a `RangeError` for a chance of a miss that is not between 0 and 1. */
function checkMiss(miss: number): void {
  if (!(miss > 0 && miss < 1)) throw new RangeError(`The chance of a miss is ${String(miss)}. Use a number between 0 and 1.`);
}

/** This function gives the fault that a property must catch. */
export function faultOf(key: string, needs: Needs): StatedFault {
  return needs.faults[key] ?? needs.fault;
}

/** This function gives the count of runs that a property needs. */
export function needOf(key: string, needs: Needs): number {
  return runsToCatch(faultOf(key, needs).oneIn, needs.miss);
}

/**
 * This function reads the variable `FC_RECORD_ONLY`. The values `1` and `true` turn on the mode, and no value, `0` and
 * `false` keep each need. Another value throws a `RangeError`, so a typing error does not turn off the gate.
 */
export function recordOnlyOf(value: string | undefined): boolean {
  if (value === undefined || value === "" || value === "0" || value === "false") return false;
  if (value === "1" || value === "true") return true;
  throw new RangeError(`FC_RECORD_ONLY is "${value}". Use 1 or true for the mode, or 0, false or no value for the needs.`);
}

/** This function gives each key that more than one record of one run has, in the order of the records. */
export function sharedKeys(records: readonly RunRecord[]): readonly string[] {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const r of records) (seen.has(r.key) ? shared : seen).add(r.key);
  return [...shared];
}

/**
 * This function gives the message of a failure for a record, or `undefined` when the record passes. A property that did
 * all its runs passes. With `recordOnly`, no need applies: a run that collects the times of the CPU models uses it.
 */
export function verdict(record: RunRecord, needs: Needs, recordOnly: boolean): string | undefined {
  if (!record.interrupted || recordOnly) return undefined;
  const need = needOf(record.key, needs);
  if (record.runs >= need) return undefined;
  const { fault, oneIn } = faultOf(record.key, needs);
  return `The property "${record.key}" stopped at its time budget after ${String(record.runs)} of ${String(record.target)} runs. It needs ${String(need)} runs to catch its stated fault: ${fault} (1 of ${String(oneIn)} draws). Make a run of the property cheaper, or give it more time.`;
}

/** This function gives the lines of the summary of a run. Each failed property has a line with its key, and each property under its need too. */
export function runSummary(records: readonly RunRecord[], needs: Needs, recordOnly: boolean): string[] {
  const failed = records.filter((r) => r.failed);
  const under = records.filter((r) => !r.failed && verdict(r, needs, recordOnly) !== undefined);
  const stopped = records.filter((r) => !r.failed && r.interrupted).length;
  const shared = sharedKeys(records);
  return [
    `- Failed properties, each with a counterexample: ${String(failed.length)} of ${String(records.length)}.`,
    ...failed.map((r) => `  - ${r.key}`),
    `- Properties that stopped at the budget: ${String(stopped)}. Under the runs that catch their stated fault: ${String(under.length)}.`,
    ...under.map((r) => `  - ${r.key}: ${String(r.runs)} of ${String(needOf(r.key, needs))} runs`),
    // Two tests in two files of one package can have one name. Then one need gates two properties.
    ...(shared.length === 0 ? [] : [`- Keys of more than one property, so one need gates each of them: ${String(shared.length)}. Give each test a different name.`, ...shared.map((k) => `  - ${k}`)]),
  ];
}

/** This function reads the records of one file, one JSON object on each line. */
export function parseRecords(text: string): RunRecord[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as RunRecord);
}

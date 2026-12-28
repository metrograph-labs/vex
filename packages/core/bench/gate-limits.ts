/**
 * The limits of the speed gate of the core (`gate.ts`), and its read line. This module has no side effects, so a test can
 * read the limits.
 */
import type { CaseAaStat, CaseLimit, CpuEntry, GateRecordCase } from "@mark1russell7/rigor-bench";

/** The limits of one case of the core gate. */
export interface CoreLimits {
  /** The largest ratio of the time of Vex to the time of the hand-written loops. */
  readonly limit: number;
  /**
   * The largest A/A spread of the rounds of the case, on a log scale, as `aaStats` of rigor-bench gives it. The cap also
   * limits the A/A median to `[-noiseCap, noiseCap]`. A run above the cap cannot decide. Without it, the gate has no cap.
   */
  readonly noiseCap?: number;
}

/** The rows of one case: one for each CPU model with 5 jobs or more, and `other` for each other model. */
export type CoreRows = Readonly<Record<string, CoreLimits>> & { readonly other: CoreLimits };

/** The names of the cases of the core gate, in the order of the gate. */
export const CORE_CASES = ["nearest", "life"] as const;

/** The name of a case of the core gate. */
export type CoreCase = (typeof CORE_CASES)[number];

/** The rows of each case of the core gate. */
export type CoreTable = Readonly<Record<CoreCase, CoreRows>>;

/**
 * The limits of each case for each CPU model. The ratio changes with the model, because the loops and Vex do not gain the
 * same on each model: `nearest` is about 15 on the Intel Xeon 6975P-C, and about 22 on the AMD EPYC 7763.
 *
 * `derive-limits.ts` gives this table from the CI jobs in `limit-jobs.json`: 51 jobs of main from 2026-11-19 to 2026-12-21.
 * `gate-limits.test.ts` gives it again, so the table and its jobs stay the same.
 *
 * - A CPU model with 5 quiet jobs or more has its own limit: the worst ratio plus the spread of the ratios of that model.
 * - `other` has the worst ratio of all the models plus the largest spread in one model.
 * - The noise cap of a case is one value for all the models.
 *
 * One limit for all the models came before (23.4 and 44.7, from 5 jobs). It failed 3 jobs with no slowdown. In 85 jobs of
 * pull requests that did not make the limits, these limits fail no quiet read.
 */
export const CORE_LIMITS = {
  nearest: {
    "7763": { limit: 23.7, noiseCap: 0.39 },
    "6975P-C": { limit: 15.7, noiseCap: 0.39 },
    "8573C": { limit: 23.9, noiseCap: 0.39 },
    "9V45": { limit: 21.9, noiseCap: 0.39 },
    "9V74": { limit: 25.5, noiseCap: 0.39 },
    other: { limit: 26.8, noiseCap: 0.39 },
  },
  life: {
    "7763": { limit: 41.8, noiseCap: 0.23 },
    "6975P-C": { limit: 40.1, noiseCap: 0.23 },
    "8573C": { limit: 44.6, noiseCap: 0.23 },
    "9V45": { limit: 45.6, noiseCap: 0.23 },
    "9V74": { limit: 45.2, noiseCap: 0.23 },
    other: { limit: 47, noiseCap: 0.23 },
  },
} as const satisfies CoreTable;

/**
 * The limit that sets the size of a batch (`batchMs`). It is the limit of each case before the rows of the CPU models. It
 * stays the same on each model and after a new derivation, so each ratio comes from the same work.
 */
export const BATCH_LIMIT: Readonly<Record<CoreCase, number>> = { nearest: 23.4, life: 44.7 };

/** The most reads of one case in a run of the gate. A read that is not quiet cannot decide, so the gate reads again. */
export const MOST_READS = 3;

/**
 * This function decides one case with at most `most` reads. `read` gives the decision of one read, or undefined when the
 * read is not quiet. The first quiet read decides. The argument of `read` is true for the last read.
 */
export function decide(most: number, read: (last: boolean) => boolean | undefined): boolean | undefined {
  for (let n = 1; n <= most; n++) {
    const ok = read(n === most);
    if (ok !== undefined) return ok;
  }
  return undefined;
}

/** This function tells if an A/A pair is quiet: its spread and its median are in the noise cap. */
export function isQuiet(aa: CaseAaStat, noiseCap: number): boolean {
  return aa.spread <= noiseCap && Math.abs(aa.median) <= noiseCap;
}

/** The read of one case of the core gate: the facts of its decision at full precision. */
export interface CoreRead {
  readonly case: CoreCase;
  /** The median ratio of the rounds: the time of Vex divided by the time of the loops. Lower is better. */
  readonly ratio: number;
  /** The A/A statistics of the rounds, as `aaStats` gives them, or `null` when the run has no A/A rounds. */
  readonly aa: CaseAaStat | null;
  /** The bound of `limitVerdict` with the A/A noise of the rounds, or `null` when the verdict has no case. It is a record. */
  readonly bound: number | null;
  /** The limits of the case for the CPU model of the runner, as `cpuEntry` gives them. */
  readonly limits: CpuEntry<CoreLimits>;
}

/**
 * This function gives the reason that a case cannot decide, or `undefined` when the case can decide. `c` is the case of
 * `limitVerdict` with the option `noiseCap` of `limits`. A case without a noise cap can always decide.
 */
export function noiseReason(c: CaseLimit | undefined, limits: CoreLimits): string | undefined {
  if (c === undefined) return "the limit verdict has no case";
  const check = c.noiseCheck;
  if (limits.noiseCap === undefined || check === undefined) return undefined;
  if (check.spread === undefined) return "the run has no A/A rounds";
  if (!check.noisy && !check.biased) return undefined;
  return `the A/A rounds are out of the noise cap ${String(limits.noiseCap)}: spread ${check.spread.toFixed(4)}, median ratio ${check.aaMedian?.toFixed(4) ?? "none"}`;
}

/** This function gives the row of one read for the record of the run. `ok` is the decision of the read: `undefined` when the read cannot decide. */
export function coreRecordCase(name: CoreCase, ratio: number, limit: number, ok: boolean | undefined): GateRecordCase {
  const outcome = ok === undefined ? "cannot decide" : ok ? "within" : "beyond";
  return { case: name, outcome, value: ratio, limit, unit: "ratio" };
}

/** This function gives the read line of one read: `read ` and the read as JSON. */
export function coreReadLine(read: CoreRead): string {
  return `read ${JSON.stringify(read)}`;
}

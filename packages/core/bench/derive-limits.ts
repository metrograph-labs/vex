/**
 * This script derives the limits of the core gate from the CI jobs in `limit-jobs.json`. With the log of a job of the
 * nightly or of the speed gate as an argument, it first adds the reads of that job to the file.
 * Give only jobs of main: a job of a pull request measures the code of that pull request.
 *
 * - Start: node packages/core/bench/derive-limits.ts [<run>-<job>.txt ...]
 * - A log comes from: gh api repos/<owner>/<repo>/actions/jobs/<job>/logs
 *
 * The script prints the table of `gate-limits.ts`. `gate-limits.test.ts` gives the same table from the same jobs.
 */
import { aaLimits, cpuEntry, runLimit, type CaseAaStat } from "@mark1russell7/rigor-bench";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { CORE_CASES, isQuiet, type CoreCase, type CoreLimits, type CoreTable } from "./gate-limits.ts";
import { addJobs, jobsText, MINIMUM, modelKey, otherLimit, readLog, type JobFacts, type JobLog } from "./limit-rows.ts";

/** One read of a case in one job: the ratio, and the median, the spread and the rounds of its A/A pair (`aaStats`). */
export type CoreJobRead = readonly [ratio: number, median: number, spread: number, rounds: number];

/** One CI job of `limit-jobs.json`. */
export interface CoreJob extends JobFacts {
  readonly cases: Readonly<Record<CoreCase, CoreJobRead>>;
}

/** The text of the field `reads` of `limit-jobs.json`. */
const READS = "each read is [ratio, A/A median, A/A spread, rounds]. The A/A values are on a log scale";

/** The decimals of a limit. A ratio of the core is from 15 to 50. */
const DIGITS = 1;

/** This function gives the A/A statistics of one read. */
export const aaOf = (name: string, [, median, spread, rounds]: CoreJobRead): CaseAaStat => ({ case: name, median, spread, rounds });

/** This function gives the record of one job from its log, or undefined when the log has no read of a case. */
export function coreJob({ lines, ...facts }: JobLog): CoreJob | undefined {
  const reads = new Map<string, CoreJobRead>();
  for (const line of lines) {
    if (!line.startsWith("read {")) continue;
    const read = JSON.parse(line.slice("read ".length)) as { readonly case: string; readonly ratio: number; readonly aa: CaseAaStat | null };
    // The record keeps the first read of a case, also when it is noisy. So the noise cap comes from all kinds of reads.
    if (read.aa !== null && !reads.has(read.case)) reads.set(read.case, [read.ratio, read.aa.median, read.aa.spread, read.aa.rounds]);
  }
  const [nearest, life] = [reads.get("nearest"), reads.get("life")];
  return nearest === undefined || life === undefined ? undefined : { ...facts, cases: { nearest, life } };
}

/**
 * This function gives the rows of one case.
 * - The noise cap is one value for all the models: the cap of `aaLimits` over the A/A spreads of all the jobs.
 * - A model with 5 quiet jobs or more has its own limit: the worst ratio plus the spread of the ratios (`runLimit`).
 * - The row `other` has the limit of `otherLimit`.
 */
export function deriveCase(jobs: readonly CoreJob[], name: CoreCase): Readonly<Record<string, CoreLimits>> & { readonly other: CoreLimits } {
  const noiseCap = aaLimits(
    jobs.map((j) => ({ job: j.job, cases: [aaOf(name, j.cases[name])] })),
    { minimum: MINIMUM, digits: 2 },
  ).fallback.noiseCap.limit;
  const quiet = jobs.filter((j) => isQuiet(aaOf(name, j.cases[name]), noiseCap));
  const byModel = Map.groupBy(quiet, (j) => modelKey(j.cpu));
  const ratios = [...byModel].map(([model, group]) => [model, group.map((j) => j.cases[name][0])] as const);
  const rows = ratios
    .filter(([, values]) => values.length >= MINIMUM)
    .map(([model, values]) => [model, { limit: runLimit(values, { minimum: MINIMUM, digits: DIGITS }).limit, noiseCap }] as const)
    .toSorted(([a], [b]) => a.localeCompare(b));
  const other = {
    limit: otherLimit(
      ratios.map(([, values]) => values),
      DIGITS,
    ),
    noiseCap,
  };
  return { ...Object.fromEntries(rows), other };
}

/** This function gives the table of the core gate from its jobs. */
export function deriveCoreLimits(jobs: readonly CoreJob[]): CoreTable {
  return { nearest: deriveCase(jobs, "nearest"), life: deriveCase(jobs, "life") };
}

/** The file of the jobs. */
export const JOBS_FILE: URL = new URL("limit-jobs.json", import.meta.url);

/** This function reads the jobs of `limit-jobs.json`. */
export function readJobs(): readonly CoreJob[] {
  return (JSON.parse(readFileSync(JOBS_FILE, "utf8")) as { readonly jobs: readonly CoreJob[] }).jobs;
}

if (import.meta.main) {
  const logs = process.argv.slice(2).flatMap((path) => coreJob(readLog(path, readFileSync(path, "utf8"))) ?? []);
  const jobs = addJobs(readJobs(), logs);
  if (logs.length > 0) writeFileSync(JOBS_FILE, jobsText(READS, jobs));
  const table = deriveCoreLimits(jobs);
  console.info(`${String(jobs.length)} jobs, ${String(logs.length)} logs`);
  for (const name of CORE_CASES) {
    console.info(name);
    for (const [model, limits] of Object.entries(table[name])) {
      const own = jobs.filter((j) => cpuEntry(table[name], j.cpu).model === model).length;
      console.info(`  ${JSON.stringify(model)}: ${JSON.stringify(limits)}, from ${String(own)} jobs of its own`);
    }
  }
}

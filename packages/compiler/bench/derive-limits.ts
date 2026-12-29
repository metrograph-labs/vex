/**
 * This script derives the limits of the compiler gate from the CI jobs in `limit-jobs.json`. With the log of a job of the
 * nightly or of the speed gate as an argument, it first adds the reads of that job to the file.
 * Give only jobs of main: a job of a pull request measures the code of that pull request.
 *
 * - Start: node packages/compiler/bench/derive-limits.ts [<run>-<job>.txt ...]
 * - A log comes from: gh api repos/<owner>/<repo>/actions/jobs/<job>/logs
 *
 * The script prints the table of `gate-limits.ts`. `gate-limits.test.ts` gives the same table from the same jobs.
 */
import { cpuEntry, processLimits, processNoiseCap, processVerdict, type JobReads, type ProcessLimits } from "@mark1russell7/rigor-bench";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { addJobs, jobsByModel, jobsText, MINIMUM, otherLimit, readLog, type JobFacts, type JobLog } from "../../core/bench/limit-rows.ts";
import { LIMITS, RULE_CASES, type LimitCase } from "./gate-limits.ts";
import { parseReads } from "./gate-reads.ts";

/** One read of `limit-jobs.json`: the process number, the ratio, and the low and the high end of the A/A band. */
export type Read = readonly [number, number, number, number];

/** One CI job of `limit-jobs.json`, with the reads of each case in the order of its processes. */
export interface LimitJob extends JobFacts {
  /** The kind of the lines that gave the reads: `read` lines at full precision, or older text lines with 2 decimals. */
  readonly lines: "read" | "text";
  /** With this mark, the job gives its reads to the row of its CPU model only, and not to `other`. */
  readonly only?: "model";
  readonly cases: Readonly<Record<string, readonly Read[]>>;
}

/** The text of the field `reads` of `limit-jobs.json`. */
const READS = "each read is [process, ratio, A/A low, A/A high], in the order of the processes";
/** The count of valid processes that decides a case, as in `gate-processes.ts`. */
export const K = 11;
/** The smallest decide rate of a noise cap. With a lower rate, too many quiet jobs give `no read`. */
const DECIDE = 0.95;
/** The decimals of a limit. */
const DIGITS = 2;

/**
 * The rows with a limit for each of two modes: the CPU models of each case. A row is here only when a second set of jobs,
 * which did not give the limits, shows the same two modes and passes the limits.
 *
 * - `linked` on the 9V74: the 5 jobs of the table show two modes at the cut 1.76, and 14 nightly jobs before 2026-12-23
 *   show them at 1.75. These 14 jobs and one later job all pass. A change of 5 % is beyond in 14 of the 15 jobs, and in 5
 *   with one limit. The 15 jobs are in `held-out-jobs.json`, and `gate-limits.test.ts` reads them.
 * - `tree` on the 6975P-C is not here: the search finds two modes in its 8 jobs, but not without one of 3 of these jobs. The
 *   limits from 7 of the jobs fail the job that is left out one time.
 */
export const TWO_MODES: Readonly<Partial<Record<LimitCase, readonly string[]>>> = { linked: ["9V74"] };

/** The cases with limits from jobs, in the order of the cases of `gate.ts`. */
export const DERIVED: readonly LimitCase[] = (Object.keys(LIMITS) as LimitCase[]).filter((c) => !RULE_CASES.includes(c));

/** This function gives the reads of one case of one job in the form of rigor-bench. */
export const readsOf = (job: LimitJob, c: string): JobReads => ({
  job: job.job,
  reads: (job.cases[c] ?? []).map(([p, ratio, low, high]) => ({ process: `p${String(p)}`, case: c, ratio, aa: [low, high] as const })),
});

/**
 * This function gives the record of one job from its log. A line of a process has its case and its number:
 * `  c0 p1 read {...}`. The result is undefined when a case has fewer than `K` reads, as in a run of one case.
 */
export function compilerJob({ lines, ...facts }: JobLog): LimitJob | undefined {
  const cases: Record<string, Read[]> = Object.fromEntries(DERIVED.map((c) => [c, []]));
  for (const line of lines) {
    const m = /^ {2}c(\d+) p(\d+) (read .*)$/u.exec(line);
    const read = parseReads(m?.[3] ?? "").reads[0];
    if (read !== undefined) cases[DERIVED[Number(m?.[1])] ?? ""]?.push([Number(m?.[2]), read.ratio, ...read.aa]);
  }
  return Object.values(cases).every((reads) => reads.length >= K) ? { ...facts, lines: "read", cases } : undefined;
}

/** This function gives the noise cap of one case from the jobs of one group, or undefined when too few quiet jobs decide with it. */
function groupCap(c: string, group: readonly LimitJob[]): number | undefined {
  const cap = processNoiseCap(
    group.map((j) => readsOf(j, c)),
    { k: K, bootstrap: { runs: 200 } },
  );
  return cap.source === "jobs" && cap.decideRate >= DECIDE ? cap.cap : undefined;
}

/** This function gives the limits of one case from the jobs of one group, with a noise cap. With `modes`, it searches for two modes. */
function groupLimits(c: string, group: readonly LimitJob[], noiseCap: number | undefined, modes = false): ProcessLimits {
  const fit = processLimits(
    group.map((j) => readsOf(j, c)),
    { k: K, minimum: MINIMUM, digits: DIGITS, modes, ...(noiseCap === undefined ? {} : { noiseCap }) },
  );
  if (fit.source !== "jobs") throw new RangeError(`The case ${c} has fewer than ${String(MINIMUM)} jobs.`);
  return fit.limits;
}

/** This function gives the median ratio of one case in one job, over its first valid processes, as the gate takes it. */
function jobMedian(job: LimitJob, c: string, noiseCap: number | undefined): number {
  const verdict = processVerdict(readsOf(job, c).reads, { k: K, limits: { limit: Number.MAX_VALUE, ...(noiseCap === undefined ? {} : { noiseCap }) } }).cases[0];
  return verdict?.median ?? Number.NaN;
}

/**
 * This function gives the rows of one case.
 * - A model with 5 jobs or more has its own limits from its jobs.
 * - A model with marked jobs (`"only": "model"`) has at least the noise cap of `other`. Its own cap comes from a few quiet
 *   jobs, so it is narrow by chance: with it, the gate cannot decide in some normal jobs.
 * - A model of `TWO_MODES` has a limit for each of the two modes of its reads. The row `other` never has modes.
 * - The row `other` has the noise cap, the slow line and the slow count from all the jobs with no mark. Its limit is the
 *   limit of `otherLimit`: the worst job median plus the largest spread of the job medians in one model.
 */
export function deriveCase(jobs: readonly LimitJob[], c: string): Readonly<Record<string, ProcessLimits>> {
  const byModel = jobsByModel(jobs);
  const shared = jobs.filter((j) => j.only !== "model");
  const capOfAll = groupCap(c, shared);
  const twoModes: readonly string[] = (TWO_MODES as Readonly<Record<string, readonly string[] | undefined>>)[c] ?? [];
  const rows = byModel
    .filter(([, group]) => group.length >= MINIMUM)
    .map(([model, group]) => {
      const own = groupCap(c, group);
      const later = group.some((j) => j.only === "model");
      return [model, groupLimits(c, group, later && own !== undefined && capOfAll !== undefined ? Math.max(own, capOfAll) : own, twoModes.includes(model))] as const;
    });
  const all = groupLimits(c, shared, capOfAll);
  const medians = byModel.map(([, group]) => group.filter((j) => j.only !== "model").map((j) => jobMedian(j, c, capOfAll)).filter((m) => Number.isFinite(m)));
  return { ...Object.fromEntries(rows), other: { ...all, limit: otherLimit(medians, DIGITS) } };
}

/** The file of the jobs. */
const JOBS_FILE = new URL("limit-jobs.json", import.meta.url);

/** This function reads the jobs of `limit-jobs.json`. */
export function readJobs(): readonly LimitJob[] {
  return (JSON.parse(readFileSync(JOBS_FILE, "utf8")) as { readonly jobs: readonly LimitJob[] }).jobs;
}

if (import.meta.main) {
  const logs = process.argv.slice(2).flatMap((path) => compilerJob(readLog(path, readFileSync(path, "utf8"))) ?? []);
  const jobs = addJobs(readJobs(), logs);
  if (logs.length > 0) writeFileSync(JOBS_FILE, jobsText(READS, jobs));
  console.info(`${String(jobs.length)} jobs, ${String(logs.length)} logs`);
  for (const c of DERIVED) {
    console.info(c);
    const table = deriveCase(jobs, c);
    for (const [model, limits] of Object.entries(table)) {
      const own = jobs.filter((j) => cpuEntry(table as { readonly other: ProcessLimits }, j.cpu).model === model).length;
      console.info(`  ${JSON.stringify(model)}: ${JSON.stringify(limits)}, from ${String(own)} jobs of its own`);
    }
  }
}

/**
 * This script derives the limits of the compiler gate from the CI jobs in `limit-jobs.json`. With the log of a job of the
 * nightly or of the speed gate as an argument, it first adds the reads of that job to the file.
 * Give only jobs of main: a job of a pull request measures the code of that pull request.
 *
 * - Start: node packages/compiler/bench/derive-limits.ts [<run>-<job>.txt ...]
 * - A log comes from: gh api repos/<owner>/<repo>/actions/jobs/<job>/logs
 *
 * The script prints the table of `gate-limits.ts`, with the smallest regression that each row catches (`caughtOf`).
 * `gate-limits.test.ts` gives the same table from the same jobs.
 */
import { cpuEntry, heldOutCheck, heldOutRowText, processLimits, processNoiseCap, type HeldOutCheck, type JobReads, type MixedRule, type ProcessLimits } from "@mark1russell7/rigor-bench";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { addJobs, jobsByModel, jobsText, MINIMUM, modelKey, readLog, type JobFacts, type JobLog } from "../../core/bench/limit-rows.ts";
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
  const reads = group.map((j) => readsOf(j, c));
  return limitsOf(c, processLimits(reads, { k: K, minimum: MINIMUM, digits: DIGITS, modes, ...(noiseCap === undefined ? {} : { noiseCap }) }));
}

/** This function gives the CPU model of each job by the name of the job. */
function modelsOf(jobs: readonly LimitJob[]): (reads: JobReads) => string {
  const models = new Map(jobs.map((j) => [j.job, modelKey(j.cpu)]));
  return (reads) => models.get(reads.job) ?? "";
}

/** The rules of the row `other`: the spread that the limit takes, and the spread that the slow line and the slow count take. */
export interface OtherRules {
  readonly limit: MixedRule;
  readonly slow: MixedRule;
}

/**
 * The rules of the row `other`. The limit and the slow line take `between-and-within`: the spread between the models
 * together with the spread within one model.
 *
 * The held-out check chooses this rule by its false fails: 1 of 140 good jobs. With `range` 2 jobs fail, with `between` 3 and
 * with `within` 12. The rule has a price: the row catches less. The median smallest regression caught is 15.4 %, and a smaller
 * value is better. With the limit from `within` and the slow line from `range`, 9 jobs fail, and it is 10.1 %.
 *
 * Two pairs of different rules also have 1 false fail, and they catch 14.2 % and 15.0 %. The row keeps one rule for its two
 * lines, because 140 jobs do not show that a mixed pair is better. `gate-limits.test.ts` holds these numbers.
 */
export const OTHER_RULES: OtherRules = { limit: "between-and-within", slow: "between-and-within" };

/**
 * This function gives the limits of a CPU model with no row, from the jobs of more than one model. The group of a job is its
 * model, and `rules` gives the spread.
 */
function mixedLimits(c: string, reads: readonly JobReads[], group: (reads: JobReads) => string, noiseCap: number | undefined, rules: OtherRules = OTHER_RULES): ProcessLimits {
  const of = (mixed: MixedRule): ProcessLimits =>
    limitsOf(c, processLimits(reads, { k: K, minimum: MINIMUM, digits: DIGITS, group, mixed, ...(noiseCap === undefined ? {} : { noiseCap }) }));
  return { ...of(rules.slow), limit: of(rules.limit).limit };
}

/** This function gives the limits of a derivation, and it throws when the case has too few jobs. */
function limitsOf(c: string, fit: ReturnType<typeof processLimits>): ProcessLimits {
  if (fit.source !== "jobs") throw new RangeError(`The case ${c} has fewer than ${String(MINIMUM)} jobs.`);
  return fit.limits;
}

/**
 * This function gives the rows of one case.
 * - A model with 5 jobs or more has its own limits from its jobs.
 * - A model with marked jobs (`"only": "model"`) has at least the noise cap of `other`. Its own cap comes from a few quiet
 *   jobs, so it is narrow by chance: with it, the gate cannot decide in some normal jobs.
 * - A model of `TWO_MODES` has a limit for each of the two modes of its reads. The row `other` never has modes.
 * - The row `other` comes from all the jobs with no mark, by `mixedLimits`.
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
  const reads = shared.map((j) => readsOf(j, c));
  return { ...Object.fromEntries(rows), other: mixedLimits(c, reads, modelsOf(shared), capOfAll) };
}

/**
 * This function gives the held-out check of the row `other` of one case. It holds out each CPU model in turn. The jobs of the
 * other models give the limits, and the jobs of the held-out model meet them, as the jobs of a model with no row do.
 * The noise cap comes from all the jobs, also from the jobs of the held-out model. So the check reads the limits, not the cap.
 * A model has no limits when the other models have too few jobs. Its jobs are then in the count `none` of the check.
 */
export function otherCheck(jobs: readonly LimitJob[], c: string, rules: OtherRules = OTHER_RULES): HeldOutCheck {
  return otherChecks(jobs, c)(rules);
}

/** This function gives `otherCheck` of one case for any rules. It finds the noise cap one time only, because the cap is slow to find and does not depend on the rules. */
export function otherChecks(jobs: readonly LimitJob[], c: string): (rules: OtherRules) => HeldOutCheck {
  const shared = jobs.filter((j) => j.only !== "model");
  const noiseCap = groupCap(c, shared);
  const group = modelsOf(shared);
  const reads = shared.map((j) => readsOf(j, c));
  return (rules) =>
    heldOutCheck(reads, group, (rest) => (rest.length < MINIMUM ? undefined : mixedLimits(c, rest, group, noiseCap, rules)), {
      k: K,
      ...(noiseCap === undefined ? {} : { noiseCap }),
    });
}

/**
 * This function gives the smallest regression that a row catches, as a share: 0.05 is 5 % slower. It is the change that
 * fails half of the jobs.
 * - For the row of a model, the jobs are the jobs of that model, and the limits are the limits of the row. The same jobs gave
 *   these limits, so a new job can need a larger regression. With 5 jobs, no job can be held out.
 * - For the row `other`, it is the median of the held-out models of `otherCheck`.
 * - A row with two modes has no value, because `heldOutCheck` reads limits with one mode only.
 */
export function caughtOf(jobs: readonly LimitJob[], c: string, model: string, limits: ProcessLimits): number | undefined {
  if (model === "other") return otherCheck(jobs, c).caught?.median;
  if (limits.modes !== undefined) return undefined;
  const own = jobs.filter((j) => modelKey(j.cpu) === model).map((j) => readsOf(j, c));
  const { noiseCap } = limits;
  return heldOutCheck(own, () => model, () => limits, { k: K, hold: "job", ...(noiseCap === undefined ? {} : { noiseCap }) }).caught?.median;
}

/** This function gives the text of the column "smallest regression caught". */
const caughtText = (caught: number | undefined): string => (caught === undefined ? "no value" : `${(100 * caught).toFixed(1)} %`);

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
      console.info(`  ${JSON.stringify(model)}: ${JSON.stringify(limits)}, from ${String(own)} jobs of its own, smallest regression caught: ${caughtText(caughtOf(jobs, c, model, limits))}`);
    }
    const check = otherCheck(jobs, c);
    console.info(`  "other" on held-out models: ${String(check.falseFails)} false fails of ${String(check.jobs)} jobs`);
    for (const row of check.rows) console.info(`    ${heldOutRowText(row)}`);
  }
}

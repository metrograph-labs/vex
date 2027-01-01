/**
 * This script derives the limits of the compiler gate from the CI jobs in `limit-jobs.json`. With the log of a job of the
 * nightly or of the speed gate as an argument, it first adds the reads of that job to the file.
 * Give only jobs that measure the code of main: a job of a pull request measures the code of that pull request. A job of a
 * pull request is good when its code of the compiler is the same as on main, as in an update of a dependency.
 *
 * - Start: node packages/compiler/bench/derive-limits.ts [--case <case>] [<run>-<job>.txt ...]
 * - The reads of a case of `OWN_JOBS` go to the file of that case, and the other reads go to `limit-jobs.json`. With
 *   `--case shapes`, the script adds only the reads of that case.
 * - A log with too few reads adds nothing. Then the script names the log, and its exit code is 1.
 * - A log comes from: gh api repos/<owner>/<repo>/actions/jobs/<job>/logs
 *
 * The script prints the table of `gate-limits.ts`, with the smallest regression that each row catches (`caughtOf`).
 * `gate-limits.test.ts` gives the same table from the same jobs.
 */
import { cpuEntry, heldOutCheck, heldOutRowText, processLimits, processNoiseCap, type HeldOutCheck, type JobReads, type MixedRule, type ProcessLimits } from "@mark1russell7/rigor-bench";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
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

/**
 * The cases with a file of jobs of their own. The reads of `shapes` in `limit-jobs.json` end on 2026-12-20. The module became
 * faster after that date in more than one change, and the last one is pull request 630 of 2026-12-29. Limits from the earlier
 * reads let all of that gain go again. `shapes-jobs.json` has reads of the module after pull request 630 only: 2 nightly jobs
 * of main, 6 jobs of pull request 635 and 5 jobs of updates of dependencies. Pull request 635 did not change the printed text.
 */
export const OWN_JOBS: Readonly<Partial<Record<LimitCase, string>>> = { shapes: "shapes-jobs.json" };

/** The cases that the file of a case records next to that case. `shapesPlain` has a rule and no derivation, so its reads are a record. */
const ALSO: Readonly<Partial<Record<LimitCase, readonly LimitCase[]>>> = { shapes: ["shapesPlain"] };

/** The cases with limits from `limit-jobs.json`. */
export const SHARED_JOBS: readonly LimitCase[] = DERIVED.filter((c) => OWN_JOBS[c] === undefined);

/**
 * The cases with no noise cap. The A/A band of `shapes` is wide on a model with a small cache, and its medians are steady: 1.02
 * to 1.16 in 13 jobs. The cap from the jobs is 0.41. With it, 3 of 11 processes of the job on the 8370C are valid, so the gate
 * can not decide that job with its 22 processes.
 */
export const NO_CAP: readonly LimitCase[] = ["shapes"];

/** The title of each derived case and of each case of `ALSO` in `gate.ts`. The number of a case changes when a case comes before it, and its title does not. */
const TITLES: readonly (readonly [LimitCase, RegExp])[] = [
  ["nearest", /^the nearest other box, at each of \d+ keys$/u],
  ["life", /^one step of the Game of Life /u],
  ["linked", /^the radial module of ireko, .*, linked$/u],
  ["nested", /^the radial module of ireko, .*, nested$/u],
  ["tree", /^a tree module, /u],
  ["shapes", /^the shapes module of ireko, /u],
  ["shapesPlain", /^the shapes module of ireko with plain lists, /u],
  ["share", /^the share of each value in the total$/u],
];

/** This function gives the case with a title of `gate.ts`, or undefined for a case with no reads in a file of jobs. */
export const caseOf = (title: string): LimitCase | undefined => TITLES.find(([, form]) => form.test(title))?.[0];

/** This function gives the reads of one case of one job in the form of rigor-bench. */
export const readsOf = (job: LimitJob, c: string): JobReads => ({
  job: job.job,
  reads: (job.cases[c] ?? []).map(([p, ratio, low, high]) => ({ process: `p${String(p)}`, case: c, ratio, aa: [low, high] as const })),
});

/**
 * This function gives the record of one job from its log, with the reads of the cases `names`. A line of a process has its
 * number and the title of its case: `  c0 p1 read {...}`. The result is undefined when a case has fewer than `K` reads, as in
 * a run of one case.
 */
export function compilerJob({ lines, ...facts }: JobLog, names: readonly LimitCase[] = DERIVED): LimitJob | undefined {
  const cases: Record<string, Read[]> = Object.fromEntries(names.map((c) => [c, []]));
  for (const line of lines) {
    const m = /^ {2}c\d+ p(\d+) (read .*)$/u.exec(line);
    const read = parseReads(m?.[2] ?? "").reads[0];
    if (read !== undefined) cases[caseOf(read.case) ?? ""]?.push([Number(m?.[1]), read.ratio, ...read.aa]);
  }
  return Object.values(cases).every((reads) => reads.length >= K) ? { ...facts, lines: "read", cases } : undefined;
}

/** This function gives the noise cap of one case from the jobs of one group, or undefined when too few quiet jobs decide with it. */
export function groupCap(c: string, group: readonly LimitJob[]): number | undefined {
  const cap = processNoiseCap(
    group.map((j) => readsOf(j, c)),
    { k: K, bootstrap: { runs: 200 } },
  );
  return cap.source === "jobs" && cap.decideRate >= DECIDE ? cap.cap : undefined;
}

/** This function gives the noise cap of a row of the table: the cap of `groupCap`, or undefined for a case of `NO_CAP`. */
const rowCap = (c: string, group: readonly LimitJob[]): number | undefined => ((NO_CAP as readonly string[]).includes(c) ? undefined : groupCap(c, group));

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
  const capOfAll = rowCap(c, shared);
  const twoModes: readonly string[] = (TWO_MODES as Readonly<Record<string, readonly string[] | undefined>>)[c] ?? [];
  const rows = byModel
    .filter(([, group]) => group.length >= MINIMUM)
    .map(([model, group]) => {
      const own = rowCap(c, group);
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

/**
 * This function gives `otherCheck` of one case for any rules. It finds the noise cap one time only, because the cap is slow to
 * find and does not depend on the rules. `capOf` gives the cap: the cap of the row, or `groupCap` in the study of the rules.
 */
export function otherChecks(jobs: readonly LimitJob[], c: string, capOf: typeof groupCap = rowCap): (rules: OtherRules) => HeldOutCheck {
  const shared = jobs.filter((j) => j.only !== "model");
  const noiseCap = capOf(c, shared);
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

/** This function gives the file of the jobs of a case, or `limit-jobs.json` with no case. */
const jobsFile = (c?: LimitCase): URL => new URL((c === undefined ? undefined : OWN_JOBS[c]) ?? "limit-jobs.json", import.meta.url);

/** This function reads the jobs that give the limits of the case `c`. With no case, it reads `limit-jobs.json`. */
export function readJobs(c?: LimitCase): readonly LimitJob[] {
  return (JSON.parse(readFileSync(jobsFile(c), "utf8")) as { readonly jobs: readonly LimitJob[] }).jobs;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { case: { type: "string" } } });
  const one = DERIVED.find((c) => c === values.case);
  if (values.case !== undefined && (one === undefined || OWN_JOBS[one] === undefined)) throw new RangeError(`The case "${values.case}" has no file of its own.`);
  const logs = positionals.map((path) => readLog(path, readFileSync(path, "utf8")));
  const withFile = one === undefined ? DERIVED.filter((c) => OWN_JOBS[c] !== undefined) : [one];
  // Each file of jobs takes the reads of its cases only.
  for (const c of one === undefined ? [undefined, ...withFile] : withFile) {
    const names = c === undefined ? SHARED_JOBS : [c, ...(ALSO[c] ?? [])];
    const made = logs.map((log) => compilerJob(log, names));
    const found = made.flatMap((j) => j ?? []);
    if (found.length > 0) writeFileSync(jobsFile(c), jobsText(READS, addJobs(readJobs(c), found)));
    for (const [i, j] of made.entries()) {
      if (j !== undefined) continue;
      console.error(`${positionals[i] ?? ""} has fewer than ${String(K)} reads of one of these cases: ${names.join(", ")}`);
      process.exitCode = 1;
    }
  }
  for (const c of DERIVED) {
    const jobs = readJobs(c);
    console.info(`${c}, ${String(jobs.length)} jobs`);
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

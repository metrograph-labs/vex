/**
 * The parts that the derivations of the gate limits share (`derive-limits.ts` of the core and of the compiler). The
 * limits come from the logs of CI jobs. Each log gives one record in a `limit-jobs.json`, and the records give the limits.
 */
import { runLimit } from "@mark1russell7/rigor-bench";
import { basename } from "node:path";

/** The fewest jobs of a CPU model that give it its own limits. */
export const MINIMUM = 5;

/** The facts of one CI job of a gate. */
export interface JobFacts {
  readonly job: string;
  readonly run: string;
  readonly at: string;
  readonly cpu: string;
  readonly node: string;
}

/** The log of one CI job: its facts, and its lines without the time of each line. */
export interface JobLog extends JobFacts {
  readonly lines: readonly string[];
}

/**
 * This function reads the log of a CI job. The name of its file is `<run>-<job>.txt`, because a log names no job. The
 * line `runner:` of `measure.ts` gives the CPU model and the version of Node.js.
 */
export function readLog(path: string, text: string): JobLog {
  const name = /^(\d+)-(\d+)\.txt$/u.exec(basename(path));
  if (name === null) throw new RangeError(`The file ${basename(path)} is not a log with the name <run>-<job>.txt.`);
  const stamped = text.split("\n").map((line) => /^(\S+?)(?:\.\d+)?Z (.*)$/u.exec(line.trimEnd()));
  const lines = stamped.flatMap((m) => (m?.[2] === undefined ? [] : [m[2]]));
  const runner = lines.flatMap((line) => /^runner: (.+?) \(\d+ cores\), Node\.js (v[\d.]+),/u.exec(line) ?? []);
  const [, cpu, node] = runner;
  const at = stamped.find((m) => m !== null)?.[1];
  if (cpu === undefined || node === undefined || at === undefined) throw new Error(`The log ${basename(path)} has no line of its runner.`);
  return { job: name[2] ?? "", run: name[1] ?? "", at: `${at}Z`, cpu, node, lines };
}

/** This function adds jobs to the jobs of a file, in the order of their times. A job that the file has stays as it is. */
export function addJobs<T extends JobFacts>(old: readonly T[], more: readonly T[]): T[] {
  const known = new Set(old.map((j) => j.job));
  // oxlint-disable-next-line unicorn/no-array-sort -- the lint has no toSorted for this folder, and the array is new.
  return [...old, ...more.filter((j) => !known.has(j.job))].sort((a, b) => a.at.localeCompare(b.at) || a.job.localeCompare(b.job));
}

/** This function gives the text of a file of jobs, with one job on each line, so a change of one job is a change of one line. */
export function jobsText(reads: string, jobs: readonly JobFacts[]): string {
  return `{\n  "reads": ${JSON.stringify(reads)},\n  "jobs": [\n${jobs.map((j) => `    ${JSON.stringify(j)}`).join(",\n")}\n  ]\n}\n`;
}

/** This function gives the part of a CPU name that is the key of its row, for example `7763` or `6975P-C`. */
export function modelKey(cpu: string): string {
  return /\b\d{4}[A-Z]?(?:-[A-Z])?\b|\b\d[A-Z]\d{2}\b/u.exec(cpu)?.[0] ?? cpu;
}

/** This function gives the jobs of each CPU model, in the order of the names of the models. */
export function jobsByModel<T extends JobFacts>(jobs: readonly T[]): readonly (readonly [string, readonly T[]])[] {
  const models = new Map<string, T[]>();
  for (const j of jobs) {
    const key = modelKey(j.cpu);
    const group = models.get(key);
    if (group === undefined) models.set(key, [j]);
    else group.push(j);
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- the lint has no toSorted for this folder, and the array is new.
  return [...models].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * This function gives the limit for a CPU model with no limits of its own. It is the worst value of all the models plus
 * the largest spread in one model. The spread between the models is not noise, so it does not make the limit higher.
 * Only a model with `MINIMUM` values or more has a known spread.
 */
export function otherLimit(byModel: readonly (readonly number[])[], digits: number): number {
  const spreads = byModel.filter((v) => v.length >= MINIMUM).map((v) => runLimit(v, { minimum: MINIMUM }).spread);
  if (spreads.length === 0) throw new RangeError(`The limit of other needs a CPU model with ${String(MINIMUM)} jobs or more.`);
  // The rounding of the shared function: up to the next value with the decimals.
  return runLimit([Math.max(...byModel.flat()) + Math.max(...spreads)], { minimum: 1, digits }).limit;
}

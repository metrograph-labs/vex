// The measured times of the lane (LANE.TIMES). This script reads the jobs of a full run and adds the minutes of each part to
// times.json. The cut of the parts then follows the measured times. The names of the parts hold for the cut of the commit
// of the run, so the script also needs a checkout of that commit. Start it from the root of the repository.
//
//   gh api "repos/<owner>/<repository>/actions/runs/<run>/jobs?per_page=100" > jobs.json
//   git worktree add --detach ../lane-run <commit of the run>
//   node tools/mutation/time-map.ts <run> jobs.json ../lane-run
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { STOP_MINUTES } from "./lane-cost.ts";
import { cutOfLane, laneParts, minutesOfPart } from "./layout.ts";
import type * as Layout from "./layout.ts";
import { laneTimes, TIMES_FILE, withRun } from "./times.ts";

/** The fields of a job of a run that this script reads. */
export interface Job {
  readonly name: string;
  readonly conclusion: string | null;
  readonly started_at: string;
  readonly completed_at: string | null;
}

/** The name of a job of a part: `mutation (core.base.2)`. */
const PART_JOB = /^mutation \(([^)]+)\)$/u;

/**
 * This function gives the minutes of each part from the jobs of a run. A job that failed before its stop gives no time of
 * its part, so the part has no entry. A job that failed at its stop gives its time, and that time is a low bound.
 */
export function partTimes(jobs: readonly Job[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const job of jobs) {
    const part = PART_JOB.exec(job.name)?.[1];
    if (part === undefined || job.completed_at === null) continue;
    const minutes = Math.round((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 60_000);
    if (job.conclusion === "success" || minutes >= STOP_MINUTES) out[part] = minutes;
  }
  return out;
}

/** This function adds a run to the times, and it gives 1 when the jobs do not fit the cut of the commit. */
async function main(run: string | undefined, file: string | undefined, commit: string): Promise<number> {
  const read = file === undefined ? [] : (JSON.parse(readFileSync(file, "utf8")) as { readonly jobs: readonly Job[] }).jobs;
  const minutes = partTimes(read);
  if (run === undefined || Object.keys(minutes).length === 0) {
    console.error("The jobs give no time of a part. Name the run, the file of its jobs and the folder of its commit.");
    return 1;
  }
  // The commit cuts its parts with its own code.
  const theirs = (await import(pathToFileURL(join(commit, "tools", "mutation", "layout.ts")).href)) as Pick<typeof Layout, "laneParts" | "mutateOf">;
  const parts = theirs.laneParts();
  const unknown = Object.keys(minutes).filter((part) => !parts.includes(part));
  if (unknown.length > 0) {
    console.error(`The commit does not have the parts ${unknown.join(", ")} of the run. Name the folder of the commit of the run.`);
    return 1;
  }
  const root = process.cwd();
  const cut = cutOfLane(commit, parts.map((part) => [part, theirs.mutateOf(commit, part)]));
  writeFileSync(join(root, "tools", "mutation", TIMES_FILE), `${JSON.stringify(withRun(laneTimes(root), cut, run, minutes), null, 1)}\n`);
  console.log(`The times of run ${run}: ${String(Object.keys(minutes).length)} parts.`);
  for (const part of laneParts(root)) console.log(`${part}: ${minutesOfPart(root, part).toFixed(0)} minutes.`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv[2], process.argv[3], resolve(process.argv[4] ?? "."));

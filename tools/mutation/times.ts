// The measured time of the parts of the lane (LANE.TIMES). A plan of a dry run gives the cost of a line, and it does not
// give the clock of a part: on 2026-12-19, three parts with an estimate of 80 minutes reached the stop of 140 minutes. So
// the file times.json keeps the minutes of each part in the last full runs, and the cut of the lane reads them. This
// module changes the planned cost of each line into minutes. The script time-map.ts writes the file.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clockMinutes, STOP_MINUTES } from "./lane-cost.ts";

/** The file of the measured times, in tools/mutation. */
export const TIMES_FILE = "times.json";

/** The full runs that the file keeps. The cut reads the slowest one of them for each part. */
export const KEPT_RUNS = 5;

/**
 * The time of a part that reached its stop, as a multiple of the stop. Such a part has no measured time, only a low bound.
 * The slowest runner of a part took 1.86 times the time of the fastest one (`core.base.4` in the runs of 2026-12-13 and
 * 2026-12-19), so the value is a guess between 1 and that ratio. The next full run replaces it with a measure.
 */
export const STOPPED_FACTOR = 1.5;

/**
 * The parts of a cut in one file: the name of each part, and the key of the last segment that it holds. The parts follow
 * the order of the lines. A key outlives a change of other segments, and a range of lines does not.
 */
export type FileCut = readonly (readonly [part: string, lastSegment: string])[];

/** The full runs on one cut: the parts of each file, by its path of the lane, and the minutes of each part in each run. */
export interface CutTimes {
  readonly files: Readonly<Record<string, FileCut>>;
  readonly runs: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** A file of a group: its path of the lane, its segments, and the planned cost of each line in milliseconds. */
export interface CostedFile {
  readonly path: string;
  readonly segments: readonly { readonly key: string; readonly start: number; readonly end: number }[];
  readonly weights: readonly number[];
}

/** This function gives the measured times of the repository, the newest cut first, or none with no file. */
export function laneTimes(root: string): readonly CutTimes[] {
  const path = join(root, "tools", "mutation", TIMES_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as readonly CutTimes[]) : [];
}

/** This function gives the minutes that the cut reads for a part. A part at its stop took more than its stop. */
export const readMinutes = (minutes: number): number => (minutes >= STOP_MINUTES ? minutes * STOPPED_FACTOR : minutes);

/**
 * This function gives the part of each line of a file under a cut. A segment that the cut does not name goes to the part
 * of the next segment that the cut names. The lines after the last such segment go to the last part of the file.
 */
function partOfLines(file: CostedFile, cut: FileCut): string[] {
  const ends = cut.flatMap(([part, key]) => {
    const end = file.segments.find((s) => s.key === key)?.end;
    return end === undefined ? [] : [{ part, end }];
  });
  const last = cut.at(-1)?.[0] ?? "";
  return file.weights.map((_unused, at) => ends.find(({ end }) => at < end)?.part ?? last);
}

/**
 * This function changes the planned cost of each line of the files of a group into minutes of the clock. For each run, the
 * factor of a part is its measured minutes divided by its planned cost at this time. A line takes the largest value of the
 * runs, so the cut holds for the slowest runner of these runs. A file that a cut does not name takes the mean factor of
 * its group. With no measure of the group, the minutes are the estimate of the plan (`clockMinutes`).
 */
export function minutesOfLines(files: readonly CostedFile[], times: readonly CutTimes[]): number[][] {
  const slowest = files.map((file) => file.weights.map(() => 0));
  let measured = false;
  for (const { files: cuts, runs } of times) {
    const parts = files.map((file) => (cuts[file.path] === undefined ? undefined : partOfLines(file, cuts[file.path] ?? [])));
    const planned = new Map<string, number>();
    files.forEach((file, f) => parts[f]?.forEach((part, at) => planned.set(part, (planned.get(part) ?? 0) + (file.weights[at] ?? 0))));
    for (const run of Object.values(runs)) {
      const known = [...planned].filter(([part, cost]) => cost > 0 && run[part] !== undefined);
      const cost = known.reduce((sum, [, ms]) => sum + ms, 0);
      if (cost === 0) continue;
      measured = true;
      const factors = new Map(known.map(([part, ms]) => [part, readMinutes(run[part] ?? 0) / ms]));
      const mean = known.reduce((sum, [part]) => sum + readMinutes(run[part] ?? 0), 0) / cost;
      files.forEach((file, f) => {
        const row = slowest[f] ?? [];
        file.weights.forEach((ms, at) => {
          row[at] = Math.max(row[at] ?? 0, ms * (factors.get(parts[f]?.[at] ?? "") ?? mean));
        });
      });
    }
  }
  return measured ? slowest : files.map((file) => file.weights.map(clockMinutes));
}

/**
 * This function gives the smallest count of parts of a run of lines, so that no part is over `limit` minutes. A part ends
 * only on a line where `isEnd` is true. A piece between two such lines that is over the limit alone is one part.
 */
export function partCount(minutes: readonly number[], isEnd: (at: number) => boolean, limit: number): number {
  let count = 1;
  let part = 0;
  let piece = 0;
  minutes.forEach((value, at) => {
    piece += value;
    if (!isEnd(at) && at < minutes.length - 1) return;
    if (part > 0 && part + piece > limit) {
      count += 1;
      part = 0;
    }
    part += piece;
    piece = 0;
  });
  return count;
}

/** This function adds a full run to the times. The runs of one cut stay together, and the oldest runs over `KEPT_RUNS` go. */
export function withRun(times: readonly CutTimes[], files: Readonly<Record<string, FileCut>>, run: string, minutes: Readonly<Record<string, number>>): CutTimes[] {
  const same = (cut: CutTimes): boolean => JSON.stringify(cut.files) === JSON.stringify(files);
  const others = times.map((cut) => ({ ...cut, runs: Object.fromEntries(Object.entries(cut.runs).filter(([id]) => id !== run)) }));
  const newest: CutTimes = { files, runs: { ...others.find(same)?.runs, [run]: minutes } };
  let room = KEPT_RUNS;
  return [newest, ...others.filter((cut) => !same(cut))].flatMap((cut) => {
    // The id of a run grows with its time.
    const kept = Object.entries(cut.runs).toSorted(([a], [b]) => Number(b) - Number(a)).slice(0, room);
    room -= kept.length;
    return kept.length === 0 ? [] : [{ files: cut.files, runs: Object.fromEntries(kept.toReversed()) }];
  });
}

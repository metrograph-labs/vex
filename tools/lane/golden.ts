// The golden files of the lane (LANE.GOLDEN). A golden file holds the expected text of a test, so its copy must have the
// bytes of the repository. Stryker prints each file that it mutates again, and that changes the text. On 2026-12-28 it
// printed `module-record.d.ts` of the compiler again, and the first test run of the part failed with a snapshot that did
// not match. A missing golden file gives the same line. So this check names each file, and it says which fault it has.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { findFiles } from "@mark1russell7/files";
import { copiesOf } from "./entries.ts";

/** This function tells if a path names a golden file: a file in a folder `__golden__`, which holds the expected text of a test. */
export const isGolden = (path: string): boolean => /(?:^|\/)__golden__\//u.test(path);

/** This function gives each golden file of the lane, as its path in the lane, with its file of the repository. */
export function goldenFiles(root: string): ReadonlyMap<string, string> {
  return new Map(
    copiesOf(root).flatMap((c) =>
      findFiles({ root: join(root, c.from), include: ["**/__golden__/**"] }).map((file) => [`${c.to}/${relative(join(root, c.from), file).replaceAll("\\", "/")}`, file] as const),
    ),
  );
}

/**
 * This function gives each golden file that is missing or changed in the folder `lane`, as `<file>: missing` or
 * `<file>: changed`. The folder is the folder of the lane, or its copy in the sandbox of Stryker.
 */
export function goldenFaults(root: string, lane: string): string[] {
  return [...goldenFiles(root)].flatMap(([file, source]) => {
    const path = join(lane, file);
    if (!existsSync(path)) return [`${file}: missing`];
    return readFileSync(path).equals(readFileSync(source)) ? [] : [`${file}: changed`];
  });
}

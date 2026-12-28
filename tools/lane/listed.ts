/**
 * The check that each test file of the lane has a test (LANE.LISTED). `vitest list` gives no fault for a file that registers
 * no test, for example under a condition that is false in the copy. The mutants that only this file kills then live.
 *
 * Start it in `tools/lane` with the output of `vitest list --no-static-parse`: `node listed.ts <file>`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { laneTests } from "./entries.ts";

/** This function gives the test files with no line in the output of `vitest list`. A line starts with the path of its file. */
export function emptyTests(files: readonly string[], listing: string): string[] {
  const listed = new Set(listing.split("\n").map((line) => line.split(" > ")[0]));
  return files.filter((file) => !listed.has(file));
}

if (import.meta.main) {
  const listing = process.argv[2];
  if (listing === undefined) {
    process.stderr.write("Give the output of vitest list: node listed.ts <file>\n");
    process.exitCode = 2;
  } else {
    const files = laneTests(fileURLToPath(new URL(".", import.meta.url)));
    const empty = emptyTests(files, readFileSync(listing, "utf8"));
    process.stdout.write(empty.length === 0 ? `listed: each of ${String(files.length)} test files has a test\n` : `${empty.map((file) => `${file}: the file has no test in the lane`).join("\n")}\n`);
    if (files.length === 0 || empty.length > 0) process.exitCode = 1;
  }
}

// The golden files of the lane (LANE.GOLDEN). A golden file holds the expected text of a test, so its copy must have the
// bytes of the repository. Stryker prints each file that it mutates again, and that changes the text. On 2026-12-28 it
// printed `module-record.d.ts` of the compiler again, and the first test run of the part failed with a snapshot that did
// not match. A missing golden file gives the same line. So this check names each file, and it says which fault it has.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "@mark1russell7/rigor-generators";
import { COPIES, isGolden } from "./layout.ts";

/** The file of the hashes of the golden files. prepare.mjs writes it, and `vitest.config.ts` reads it. */
export const GOLDEN_FILE = "work/golden.json";

/** This function gives the SHA-256 of each golden file of the repository that the lane copies, by its path in the copy. */
export function goldenHashes(root: string): Record<string, string> {
  return Object.fromEntries(
    COPIES.flatMap((c) =>
      readdirSync(join(root, c.from), { recursive: true, encoding: "utf8" })
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => isGolden(file) && statSync(join(root, c.from, file)).isFile())
        .map((file) => [`${c.to}/${file}`, sha256Hex(readFileSync(join(root, c.from, file)))] as const),
    ).toSorted(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** This function gives each golden file that is missing or changed in the folder `lane`, as `<file>: missing` or `<file>: changed`. */
export function goldenFaults(lane: string, hashes: Readonly<Record<string, string>>): string[] {
  return Object.entries(hashes).flatMap(([file, hash]) => {
    const path = join(lane, file);
    if (!existsSync(path)) return [`${file}: missing`];
    return sha256Hex(readFileSync(path)) === hash ? [] : [`${file}: changed`];
  });
}

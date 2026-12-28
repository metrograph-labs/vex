// This script copies the sources and the tests of the four published packages to work/, and the other folders of
// COPIES (layout.ts). Stryker reads only the files under its working folder, and its Vitest runner loads the Vitest
// of that folder. Stryker does not mutate the copies outside work/.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GOLDEN_FILE, goldenHashes } from "./golden.ts";
import { COPIES, ENTRIES_FILE, laneEntries, textInCopy, unresolvedImports } from "./layout.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
for (const top of new Set(COPIES.map((c) => c.to.split("/")[0]))) rmSync(`${here}${top}`, { recursive: true, force: true });
for (const c of COPIES) cpSync(`${root}${c.from}`, `${here}${c.to}`, { recursive: true, filter: (f) => c.tests || !f.endsWith(".test.ts") });
for (const c of COPIES.filter((copy) => copy.imports !== undefined)) {
  for (const f of readdirSync(`${here}${c.to}`, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"))) {
    writeFileSync(`${here}${c.to}/${f}`, textInCopy(c, readFileSync(`${here}${c.to}/${f}`, "utf8")));
  }
}
// The plugin of vitest.config.ts gives each entry of the export maps from this file (V-102).
writeFileSync(`${here}${ENTRIES_FILE}`, `${JSON.stringify(laneEntries(root), null, 2)}\n`);
// vitest.config.ts compares each golden file of its folder with these hashes of the repository (LANE.GOLDEN).
writeFileSync(`${here}${GOLDEN_FILE}`, `${JSON.stringify(goldenHashes(root), null, 2)}\n`);
// A test file whose import finds no file does not load, and its mutants survive with no error (V-072). A test that reads a
// file outside the copy fails at the dry run of each part (V-103).
const unresolved = unresolvedImports(root);
if (unresolved.length > 0) {
  throw new Error(`These imports and reads find no file in the copy of the lane. Add their folder to COPIES of layout.ts, or move the read to a test that NOT_READ names:\n${unresolved.join("\n")}`);
}

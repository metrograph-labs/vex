/**
 * This script writes the time of a run of each property on each CPU model to `spec/weekly-probes.json`, from the records
 * of the weekly long run. Download the records first, one folder for each run:
 * `gh run download <id> -p "weekly-runs-*" -D runs/<id>`. Then start `pnpm exec tsx scripts/weekly-probes.ts runs/*`.
 * Each file `runs-rep<k>.jsonl` of a folder is a part of the set `<folder>-rep<k>`. The script replaces the file, so give it
 * each run that you want to keep.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { probeFileOf } from "../packages/compiler/bench/weekly-reach.ts";
import { parseRecords, type RunRecord } from "../packages/testkit/src/fc-budget.ts";

/** This function gives the paths of the record files under a folder. */
function recordFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? recordFiles(join(dir, e.name)) : /^runs-rep\d+\.jsonl$/.test(e.name) ? [join(dir, e.name)] : []));
}

const sets: Record<string, RunRecord[]> = {};
for (const dir of process.argv.slice(2)) {
  for (const file of recordFiles(dir)) {
    const set = `${basename(dir)}-${basename(file, ".jsonl").replace("runs-", "")}`;
    sets[set] = [...(sets[set] ?? []), ...parseRecords(readFileSync(file, "utf8"))];
  }
}
if (Object.keys(sets).length === 0) throw new RangeError("weekly-probes: no file runs-rep<k>.jsonl is under the folders. The file of the times does not change.");
const probes = probeFileOf(sets);
writeFileSync("spec/weekly-probes.json", `${JSON.stringify(probes, null, 2)}\n`);
const models = new Set(Object.values(probes.times).flatMap((byModel) => Object.keys(byModel)));
console.info(`weekly-probes: ${String(Object.keys(probes.times).length)} properties on ${String(models.size)} CPU models, from ${String(probes.sources.length)} sets`);

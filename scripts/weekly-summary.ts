/**
 * This script writes the counts of one job of the weekly long run. It also reads the time budget on the slowest CPU model,
 * from the committed times and the times of this job. It fails when the budget does not reach the needed runs of a property there.
 * Start it with the file of the records, the file of the needs and the file of the times. A job that stopped before its
 * first property has no file of records, and then the script writes a line that tells this.
 */
import { existsSync, readFileSync } from "node:fs";
import { probesOfFile, probesOfRecords, reachLines, readReach, type ProbeFile } from "../packages/compiler/bench/weekly-reach.ts";
import { parseRecords, recordOnlyOf, runSummary, type Needs } from "../packages/testkit/src/fc-budget.ts";
import { PROPERTY_BUDGET_MS } from "../packages/testkit/src/fc-timeout.ts";

const [recordFile, needFile, probeFile] = process.argv.slice(2) as [string, string, string];
if (existsSync(recordFile)) {
  const recordOnly = recordOnlyOf(process.env["FC_RECORD_ONLY"]);
  const needs = JSON.parse(readFileSync(needFile, "utf8")) as Needs;
  const records = parseRecords(readFileSync(recordFile, "utf8"));
  const budgetMs = Number(process.env["FC_TIME_LIMIT_MS"] ?? PROPERTY_BUDGET_MS);
  const probes = [...probesOfFile(JSON.parse(readFileSync(probeFile, "utf8")) as ProbeFile), ...probesOfRecords(records)];
  // The CPU model tells the reader which runner gave the counts of this job.
  const reaches = readReach(records.map((r) => r.key), needs, probes, budgetMs);
  console.info(`- The CPU model of this job: ${[...new Set(records.map((r) => r.cpu))].join(", ")}.`);
  for (const line of [...runSummary(records, needs, recordOnly), ...reachLines(reaches, needs, budgetMs)]) console.info(line);
  if (!recordOnly && reaches.some((r) => !r.reaches)) process.exitCode = 1;
} else console.info("- This job has no records of properties.");

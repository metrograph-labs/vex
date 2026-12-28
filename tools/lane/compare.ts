// The compare of a full run with the last scores of the old lane (LANE.COMPARE). Give it the folder of the reports of a run:
//
//   node tools/lane/compare.ts <folder with mutation-<part>/mutation.json>
//
// It writes one line for each package: better, equal, lower or no read. It exits with 1 when a package is lower or has no read.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { packageRuns, packageScore, parseLane, parseReport, scoreReport } from "@mark1russell7/rigor-mutation";
import { laneRoot } from "./entries.ts";

/** The mutants that a run found, of the mutants that count. */
export interface Found {
  readonly detected: number;
  readonly valid: number;
}

/** The last scores of the old lane, from the run 51950526009 of 2026-12-26. Four of its parts reached their stop (README.md). */
export const LAST_SCORES: Readonly<Record<string, Found>> = {
  core: { detected: 9689, valid: 10_599 },
  domains: { detected: 3003, valid: 3243 },
  testkit: { detected: 1271, valid: 1374 },
  compiler: { detected: 13_930, valid: 15_259 },
};

/** The result of the compare of one package. A `no read` has a part with no report, or with a report that gives no score. */
export interface Compared {
  readonly name: string;
  readonly result: "better" | "equal" | "lower" | "no read";
  readonly text: string;
}

/** This function gives a score as text: the percent, and the counts. */
const scoreText = ({ detected, valid }: Found): string => `${((100 * detected) / valid).toFixed(2)} % (${String(detected)} of ${String(valid)} mutants)`;

/** This function compares two scores with whole numbers, so no rounding makes a lower score equal. */
export function compareFound(now: Found, last: Found): "better" | "equal" | "lower" {
  const difference = now.detected * last.valid - last.detected * now.valid;
  if (difference === 0) return "equal";
  return difference > 0 ? "better" : "lower";
}

/** This function compares each package of a run with its last score. The scores come from `rigor-mutation`, as in the gate of the lane. */
export function compareRun(lane: ReturnType<typeof parseLane>, reports: string, last: Readonly<Record<string, Found>> = LAST_SCORES): Compared[] {
  return Object.entries(last).map(([name, before]) => {
    const files = packageRuns(lane, name).map((part) => [part, join(reports, `mutation-${part}`, "mutation.json")] as const);
    const parts = files.filter(([, file]) => existsSync(file)).map(([part, file]) => scoreReport(parseReport(JSON.parse(readFileSync(file, "utf8"))), { name: part, gate: undefined }));
    const score = packageScore(name, undefined, parts, files.filter(([, file]) => !existsSync(file)).map(([part]) => part));
    if (!score.pass) return { name, result: "no read", text: `${name}: no read, ${score.reason ?? ""}. The last score is ${scoreText(before)}.` };
    const result = compareFound(score, before);
    return { name, result, text: `${name}: ${result}, ${scoreText(score)} against ${scoreText(before)}. ${String(score.survived.length)} mutants live.` };
  });
}

if (import.meta.main) {
  const reports = process.argv[2];
  if (reports === undefined || !existsSync(reports)) {
    process.stderr.write("Give the folder of the reports of a run: node tools/lane/compare.ts <folder>\n");
    process.exitCode = 2;
  } else {
    const compared = compareRun(parseLane(JSON.parse(readFileSync(join(laneRoot(), "mutation.json"), "utf8"))), reports);
    process.stdout.write(`${compared.map((c) => c.text).join("\n")}\n`);
    if (compared.some((c) => c.result === "lower" || c.result === "no read")) process.exitCode = 1;
  }
}

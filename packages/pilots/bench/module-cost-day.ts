/**
 * The gate of the time of a print of each module of ireko against the main of the day (COMPILE.MODULE.COST.DAY).
 *
 *   node bench/module-cost-day.ts <the folder of a checkout of the main of the day> [--merges <the folder of a checkout of the tenth merge before it>] [--turn <n>] [--catch] [--record <file>]
 *
 * Each checkout has `module-cost-child.ts` of this branch in its bench folder. The harness is the one of `module-cost.ts`:
 * a fresh process for each print, with a turn of the arms and of the modules at each round. The rule is in
 * `module-cost-day-limits.ts`.
 *
 * A look adds rounds to all the modules. The gate stops after the first look when no module is over 1.03 and the A/A arm is
 * quiet. The arm of the tenth merge is only in the first look, because the sum of the losses of the last merges does not
 * block. An earlier merge made that loss, and not this branch. A sum over the limit is a warning of the check. A fault of that
 * arm is also a warning: the look then starts again with no such arm.
 *
 * The flag `--catch` tests the gate. The arm of the main of the day is then this branch, and the branch arm does the added
 * work of `DAY_ADD`. The gate must fail each module of that table.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { benchEnv, freshRun, repoCommit } from "@mark1russell7/rigor-bench/fresh";
import { placesRead } from "../../compiler/src/unshared.ts";
import { addCatchRows, saveGateRun } from "../../core/bench/gate-run.ts";
import { envLine } from "../../core/bench/measure.ts";
import { IREKO_MODULES, irekoExprs } from "../src/ireko-modules.ts";
import { changeOf, DAY_ADD, DAY_LOOKS, dayCatchFaults, dayFaults, dayNoReads, dayRecordCases, dayTimesOf, dayVerdict, isMergesFault, meanRatio, mergeSums, roundsOf, SUM_MERGES, sumWarnings, withLook, type DayTimes, type DayVerdict } from "./module-cost-day-limits.ts";
import { cpuFacts, recordLines, type ReadRow } from "./module-cost-limits.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { merges: { type: "string" }, turn: { type: "string", default: "0" }, catch: { type: "boolean", default: false }, record: { type: "string" } } });
const [dayFolder] = positionals;
if (dayFolder === undefined) throw new Error("module-cost-day: give the folder of a checkout of the main of the day.");
const testsTheGate = values.catch;
const step = testsTheGate ? "day-catch" : "day";
const machine = benchEnv();
const CPU_INFO = "/proc/cpuinfo";
const facts = cpuFacts(existsSync(CPU_INFO) ? readFileSync(CPU_INFO, "utf8") : "");
const ownChild = fileURLToPath(new URL("module-cost-child.ts", import.meta.url));

/** This function gives the command of the child of a checkout. */
const childOf = (folder: string): readonly string[] => [process.execPath, join(folder, "packages/pilots/bench/module-cost-child.ts")];
const baseCommand = testsTheGate ? [process.execPath, ownChild] : childOf(dayFolder);

/** This function shows a result that is no pass and no block as a warning of the check. */
function warn(title: string, text: string): void {
  console.info(`${step} ${title}: ${text}`);
  console.info(`::warning title=Module cost of the day: ${title}::${text}`);
}

const rows: readonly ReadRow[] = IREKO_MODULES.filter((module) => !testsTheGate || Object.hasOwn(DAY_ADD, module)).map((module) => ({ module, input: module, shares: placesRead(irekoExprs(module)).shares }));
const add = testsTheGate ? ["--add", Object.entries(DAY_ADD).map(([module, share]) => `${module}:${String(share)}`).join(",")] : [];
const merges = testsTheGate ? undefined : values.merges;
const [commit, dayCommit, mergesCommit] = await Promise.all([repoCommit("HEAD"), repoCommit("HEAD", testsTheGate ? {} : { repo: dayFolder }), merges === undefined ? undefined : repoCommit("HEAD", { repo: merges })]);

console.info(envLine("fresh"));
console.info(`${step} main of the day ${dayCommit}, tenth merge before it ${mergesCommit ?? "not read"}`);

/** The rounds and the times of one look. */
interface Look {
  readonly rounds: number;
  readonly times: readonly DayTimes[];
  readonly fresh: readonly string[];
}

/** This function takes the times of one look. The arm of the tenth merge is in it when `folder` gives its checkout. */
async function takeLook(look: number, folder: string | undefined): Promise<Look> {
  const older = folder === undefined ? [] : [{ id: "merges", command: childOf(folder) }];
  const rounds = roundsOf(3 + older.length);
  const run = await freshRun({
    base: { id: "base", command: baseCommand },
    candidates: [{ id: "branch", command: [process.execPath, ownChild, ...add] }, ...older],
    cases: rows.map((r) => r.input),
    rounds,
    order: "arms",
    // A module that a checkout does not have gives a skip line, and the other arms keep their times.
    skipScope: "child",
    firstCase: Number(values.turn) + look,
    args: (input) => ["--input", input, "--warmup", "0", "--skip-new"],
  });
  return { rounds, ...dayTimesOf(run, rows, rounds) };
}

/** This function takes the first look. A fault of the arm of the tenth merge must not block, so the look then starts again without it. */
async function firstLook(folder: string): Promise<Look> {
  try {
    return await takeLook(0, folder);
  } catch (fault) {
    const message = fault instanceof Error ? fault.message : String(fault);
    if (!isMergesFault(message)) throw fault;
    warn("no read", `the sum of the last ${String(SUM_MERGES)} merges has no read: ${message.replaceAll("\n", " ").slice(0, 300)}`);
    return takeLook(0, undefined);
  }
}

let times: readonly DayTimes[] = [];
let verdict: DayVerdict | undefined;
for (let look = 0; look < DAY_LOOKS && verdict?.settled !== true; look++) {
  // The looks run one at a time: two looks at one time change the times of each other.
  // oxlint-disable-next-line no-await-in-loop
  const read = await (look === 0 && merges !== undefined ? firstLook(merges) : takeLook(look, undefined));
  if (look === 0 && read.fresh.length > 0) warn("no read", `the main of the day does not have ${read.fresh.join(", ")}`);
  times = withLook(times, read.times);
  verdict = dayVerdict(times);
  if (values.record !== undefined) {
    appendFileSync(values.record, recordLines({ step, read: look, decided: verdict.settled || look === DAY_LOOKS - 1, cpu: machine.cpu, cpuFacts: facts, node: machine.node, commit, baseCommit: dayCommit, ...(mergesCommit === undefined ? {} : { mergesCommit }) }, read.times));
  }
  console.info(`${step} look ${String(look + 1)} of ${String(DAY_LOOKS)}: ${String(times[0]?.base.length ?? 0)} rounds, limit ${verdict.limit.toFixed(3)}`);
}
if (verdict === undefined) throw new Error("module-cost-day: the gate has no look.");

for (const row of verdict.rows) console.info(`${step} ${row.outcome} module ${row.module} ratio=${row.ratio.toFixed(3)} aa=${row.aa.toFixed(3)} limit=${verdict.limit.toFixed(3)}`);
console.info(`${step} mean of ${String(verdict.rows.length)} modules: ${changeOf(meanRatio(verdict.rows.map((row) => row.ratio)))}, A/A ${changeOf(meanRatio(verdict.rows.map((row) => row.aa)))}`);
const sums = mergeSums(times);
for (const sum of sums) console.info(`${step} sum of the last ${String(SUM_MERGES)} merges, module ${sum.module}: ${changeOf(sum.merges)}, with this branch ${changeOf(sum.withBranch)}`);
if (sums.length > 0) console.info(`${step} sum of the last ${String(SUM_MERGES)} merges, mean of ${String(sums.length)} modules: ${changeOf(meanRatio(sums.map((sum) => sum.merges)))}, with this branch ${changeOf(meanRatio(sums.map((sum) => sum.withBranch)))}`);
for (const text of dayNoReads(verdict)) warn("no read", text);
for (const text of sumWarnings(times)) warn("sum of losses", text);

const name = { gate: "module-cost-day", title: "The time of a print of each module against the main of the day" };
(testsTheGate ? addCatchRows : saveGateRun)(name, dayRecordCases(verdict, testsTheGate));
const faults = dayFaults(verdict);
const missed = testsTheGate ? dayCatchFaults(verdict) : faults;
if (testsTheGate) for (const fault of faults) console.info(`${step} fault ${fault}`);
for (const miss of missed) console.error(`FAIL ${step} ${miss}`);
if (missed.length > 0) process.exitCode = 1;
else if (testsTheGate) console.info(`${step} the gate fails ${Object.keys(DAY_ADD).join(" and ")} with the added cost`);

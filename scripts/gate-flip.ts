/**
 * The flip test of the speed gates (rule 8i). A gate of a measure holds a gain only if it can fail. This
 * script reads each gate two times in one job: on a clean copy, and with a known cost in the measured arm
 * (`packages/core/bench/fault.ts`). The clean read must pass. The read with the fault must fail on each of its cases, and
 * it must fail on the measure, so a crash does not count. The growth gate has two faults of its own: `GROWTH_FAULT` and `GROWTH_BYTES_FAULT`.
 *
 * The script starts the entry of each gate, the file that CI starts, so the flip reads the exit code that CI reads.
 * The gates of a rule read a file and not a time. So a flip of a rule gives the gate a clean file and a file with a fault.
 * Start: node scripts/gate-flip.ts
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { runsToCatch } from "../packages/testkit/src/fc-budget.ts";
import { caseCount, flipVerdict, type Read } from "./flip-read.ts";

/**
 * The cost of the fault: the measured arm has 4 calls in each call. Each limit of the speed gates is under 4 times its ratio.
 * In 16 CI jobs of 2026-12-29 to 2027-01-01, the case of the default path had the least room. Its smallest ratio times 4 was 1.17 times its limit.
 * A faster program can take a case under that line. Then its limit lets a loss of 4 times pass, and the cure is a lower limit, not a larger cost.
 */
const FAULT_TIMES = "4";

/**
 * The count of the processes of each case in the read with the fault. A case fails when more than half of the count is above its
 * limit, and the fault moves each ratio above it. So 3 processes decide. A process with the fault takes about 8 seconds, so the read of all cases takes about 5 minutes, not 15.
 * The clean read has the 11 processes of CI and takes about 6 minutes. Before the flip read each case, the two reads took 4.4 minutes
 * of a job of 12 to 17 minutes. So the job now takes about 19 to 24 minutes of its 30.
 */
const FAULT_PROCESSES = "3";

const root = fileURLToPath(new URL("..", import.meta.url));

/** This function starts a file of the repository with more settings, and gives its exit code and its text. */
function start(file: string, env: Readonly<Record<string, string>>, args: readonly string[] = [], cwd: string = root): Read {
  const run = spawnSync(process.execPath, [join(root, file), ...args], { cwd, encoding: "utf8", maxBuffer: 1 << 26, env: { ...process.env, ...env } });
  return { code: run.status, text: `${run.stdout}${run.stderr}` };
}

/** This function gives the record of one property of a name run. */
function nameRecord(key: string, runs: number, failed: boolean): string {
  return `${JSON.stringify({ key, runs, target: 100, failed })}\n`;
}

/** This function reads the record of a name run. The record with the fault has one short property and one failed property. */
function nameRunFlip(dir: string): FlipReads {
  const file = join(dir, "records.jsonl");
  writeFileSync(file, nameRecord("a", 100, false) + nameRecord("b", 100, false));
  const clean = start("scripts/name-run.ts", {}, [file, "1"]);
  writeFileSync(file, nameRecord("a", 99, false) + nameRecord("b", 100, true));
  return { clean, injected: start("scripts/name-run.ts", {}, [file, "1"]), mark: /2 short or failed$/mu };
}

/** This function reads the workflows of the repository, and then the same workflows with one more file that hides a failed test. */
function workflowFlip(dir: string): FlipReads {
  const folder = join(dir, ".github/workflows");
  cpSync(join(root, ".github/workflows"), folder, { recursive: true });
  const clean = start("scripts/workflow-gate.ts", {}, [], dir);
  writeFileSync(join(folder, "zz-fault.yml"), "on: pull_request\njobs:\n  fault:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm test || true\n");
  return { clean, injected: start("scripts/workflow-gate.ts", {}, [], dir), mark: /workflow-gate: zz-fault\.yml: .*\|\|/u };
}

/** The key of the property of the budget flip, as the setup of the property tests gives it. */
const FLIP_KEY = "flip > the property of the budget flip";
/** The stated fault of the flip: 1 of 1000 draws shows it, and the needed runs miss it 1 of 1000 times. */
const FLIP_NEEDS = { schema: "weekly-needs/1", miss: 0.001, fault: { fault: "the fault of the flip", oneIn: 1000 }, faults: {} } as const;

/** This function starts the property of the budget flip with more settings. */
function budgetFlip(dir: string, env: Readonly<Record<string, string>>): Read {
  const file = join(dir, "weekly-needs.json");
  writeFileSync(file, JSON.stringify(FLIP_NEEDS));
  const args = ["run", "--config", "test/budget-flip/flip.config.ts"];
  return start("packages/testkit/node_modules/vitest/vitest.mjs", { FC_SEED: "1", FC_NEEDS_FILE: file, npm_package_name: "flip", ...env }, args, join(root, "packages/testkit"));
}

/** This function reads the needed runs of the stated fault: a property with no fault, and the same property with the fault in 1 of 1000 draws. */
function neededRunsFlip(dir: string): FlipReads {
  const env = { FC_NUM_RUNS: String(runsToCatch(FLIP_NEEDS.fault.oneIn, FLIP_NEEDS.miss)), FC_TIME_LIMIT_MS: "20000" };
  return { clean: budgetFlip(dir, env), injected: budgetFlip(dir, { ...env, FLIP_FAULT_ONE_IN: String(FLIP_NEEDS.fault.oneIn) }), mark: /Property failed after \d+ tests/u };
}

/** This function reads a property past its time budget. The first read reaches the needed runs, and each draw of the second is too slow for them. */
function shortBudgetFlip(dir: string): FlipReads {
  const env = { FC_NUM_RUNS: "100000000", FC_TIME_LIMIT_MS: "3000" };
  return { clean: budgetFlip(dir, env), injected: budgetFlip(dir, { ...env, FLIP_WAIT_MS: "2" }), mark: /It needs 6905 runs to catch its stated fault/u };
}

/** This function reads the budget on the slowest CPU model. The runner of the record is fast, and only the file of the times has the slow model of the fault. */
function slowModelFlip(dir: string): FlipReads {
  const [records, needs, probes] = ["records.jsonl", "needs.json", "probes.json"].map((name) => join(dir, name)) as [string, string, string];
  writeFileSync(needs, JSON.stringify(FLIP_NEEDS));
  writeFileSync(records, `${JSON.stringify({ key: FLIP_KEY, runs: 60_000, target: 1_000_000, interrupted: true, failed: false, cpu: "fast", budgetMs: 600_000 })}\n`);
  const read = (ms: number): Read => {
    writeFileSync(probes, JSON.stringify({ schema: "weekly-probes/1", sources: [], times: { [FLIP_KEY]: { slow: ms } } }));
    return start("scripts/weekly-summary.ts", { FC_TIME_LIMIT_MS: "600000", FC_RECORD_ONLY: "" }, [records, needs, probes]);
  };
  return { clean: read(80), injected: read(100), mark: /6000 of 6905 runs on slow/u };
}

/**
 * This function reads the coverage run of the workspace, and then reads it again with a file of the testkit that no
 * test reads. The thresholds of each package must fail that file. The run is the run of CI, so the flip is slow.
 */
function coverageFlip(): FlipReads {
  const file = join(root, "packages/testkit/src/zz-coverage-fault.ts");
  const args = ["run", "--coverage"];
  const clean = start("node_modules/vitest/vitest.mjs", {}, args);
  try {
    // The file has 2,000 lines that no test reads, so the lines of the testkit go under their threshold.
    writeFileSync(file, ["export function fault(n: number): number {", "  let x = n;", ...Array.from({ length: 2000 }, () => "  x += 1;"), "  return x;", "}", ""].join("\n"));
    return { clean, injected: start("node_modules/vitest/vitest.mjs", {}, args), mark: /does not meet "packages\/testkit\/src\/\*\*" threshold/u };
  } finally {
    rmSync(file, { force: true });
  }
}

/** This function prints each committed module into a folder, reads the folder, and reads it again with one more space in one file. */
function moduleBytesFlip(dir: string): FlipReads {
  const script = "packages/pilots/scripts/module-bytes.ts";
  const first = /^(.+): \d+ bytes$/mu.exec(start(script, {}, [dir, "--write"]).text)?.[1];
  if (first === undefined) throw new Error("gate-flip: the print of the modules gave no file.");
  const clean = start(script, {}, [dir]);
  appendFileSync(join(dir, first), " ");
  return { clean, injected: start(script, {}, [dir]), mark: /1 of \d+ committed modules differ/u };
}

/** This function reads one gate of a rule in its own folder. The clean read must pass, and the read with the fault must fail on its mark. */
function ruleHolds(name: string, read: (dir: string) => FlipReads): boolean {
  const dir = mkdtempSync(join(tmpdir(), "gate-flip-"));
  try {
    const { clean, injected, mark } = read(dir);
    const held = clean.code === 0 && injected.code === 1 && mark.test(injected.text);
    console.info(`${held ? "ok" : "FAIL"} ${name}: clean exit ${String(clean.code)}, with the fault exit ${String(injected.code)}, the mark ${mark.test(injected.text) ? "is" : "is not"} in its text`);
    if (!held) console.error(`The reads of the gate:\n${clean.text}\n${injected.text}`);
    return held;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The two reads of a gate of a rule, and the words that show that the fault made the gate fail. */
interface FlipReads {
  readonly clean: Read;
  readonly injected: Read;
  readonly mark: RegExp;
}

/** A gate of the flip. `fault` gives the setting of its fault. `cases` is the count of the lines of a read with the fault that start with `FAIL `. */
interface FlipGate {
  readonly name: string;
  readonly file: string;
  readonly env: Readonly<Record<string, string>>;
  readonly args?: readonly string[];
  readonly fault: Readonly<Record<string, string>>;
  readonly cases: number;
}

const COST: Readonly<Record<string, string>> = { GATE_FAULT_TIMES: FAULT_TIMES };

const GATES: readonly FlipGate[] = [
  { name: "the speed gate of the core", file: "packages/core/bench/gate.ts", env: {}, fault: COST, cases: 2 },
  // An empty `GATE_CASE` starts each case. The gate gives the count, so a new case is in the flip with no change here.
  {
    name: "the speed gate of the compiler",
    file: "packages/compiler/bench/gate-processes.ts",
    env: { GATE_CASE: "" },
    fault: { ...COST, GATE_PROCESSES: FAULT_PROCESSES },
    cases: caseCount(start("packages/compiler/bench/gate.ts", { GATE_CASE: "count" }).text),
  },
  // The fault gives a quadratic time and quadratic bytes. The module fails a row, a time clause and a bytes clause.
  // The source fails a row, a clause of the time of `generate` and a bytes clause. The time of `load` is report only (V-089).
  // The shape has a held `generate` limit, so the flip reads that clause. `chain` has its small median under the floor.
  { name: "the growth gate of the compiler", file: "packages/compiler/bench/growth.ts", env: {}, args: ["wideloop"], fault: { GROWTH_FAULT: "1" }, cases: 6 },
  // The fault gives 5 % more bytes at the large size of the source, with no other change. The source fails a row and a bytes clause.
  { name: "the growth gate of the bytes of the source", file: "packages/compiler/bench/growth.ts", env: {}, args: ["chain"], fault: { GROWTH_BYTES_FAULT: "1.05" }, cases: 2 },
];

let held = true;
for (const gate of GATES) {
  const clean = start(gate.file, gate.env, gate.args);
  const injected = start(gate.file, { ...gate.env, ...gate.fault }, gate.args);
  const { green, red, failed, kept } = flipVerdict(clean, injected, gate.cases);
  console.info(`${red && green ? "ok" : "FAIL"} ${gate.name}: clean exit ${String(clean.code)}, with the fault exit ${String(injected.code)}, ${String(failed)} of ${String(gate.cases)} cases failed`);
  if (!green) console.error(`The clean read did not pass:\n${clean.text}`);
  if (!red) console.error(`The read with the fault did not fail on each case. A case that stays ok has a limit that lets the cost pass: make the limit lower. The cases that did not fail:\n${kept.join("\n")}\nThe read:\n${injected.text}`);
  held &&= red && green;
}
const RULES: readonly (readonly [string, (dir: string) => FlipReads])[] = [
  ["the gate of the name run", nameRunFlip],
  ["the gate of the workflows", workflowFlip],
  ["the gate of the module bytes", moduleBytesFlip],
  ["the needed runs of the Weekly", neededRunsFlip],
  ["the gate of a budget under the needed runs", shortBudgetFlip],
  ["the gate of the budget on the slowest CPU model", slowModelFlip],
  ["the gate of the coverage", coverageFlip],
];
for (const [name, read] of RULES) held = ruleHolds(name, read) && held;
process.exit(held ? 0 : 1);

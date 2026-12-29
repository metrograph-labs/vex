/**
 * The record of one run of a speed gate, as `gate-run/1` of `@mark1russell7/rigor-bench`. Each speed gate gives its rows
 * to `saveGateRun` at its end. The workflow uploads the folder of the records, so a reader outside the job gets the
 * outcome, the value and the limit of each case with no read of a log.
 *
 * A row of the kind `gate` measures the code. A row of the kind `catch` measures the code with a known cost in it, so its
 * good result is a block. A reader that compares two runs takes only the rows of `gateRows`.
 */
import { gateRecord, gateRecordFile, gateRecordOutcome, gateRunPlace, readGateRecord, writeGateRecord, writeGateVerdict, type GateRecord, type GateRecordCase, type GateVerdictWord } from "@mark1russell7/rigor-bench";
import { benchEnv, type BenchEnv } from "@mark1russell7/rigor-bench/fresh";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/** The settings that put a known cost in the measured code: `fault.ts` reads the first, and the growth gate of the compiler reads the others. */
const FAULTS = ["GATE_FAULT_TIMES", "GROWTH_FAULT", "GROWTH_BYTES_FAULT"] as const;

/** The variables of the environment that a record reads. */
export type RunVariables = Readonly<Record<string, string | undefined>>;

/** The name of a gate: the id does not change between runs, and the title is for a person. */
export interface GateName {
  readonly gate: string;
  readonly title: string;
}

/** This function gives the folder of the records, or `undefined` when the run keeps no record. */
function folderOf(env: RunVariables): string | undefined {
  return env["GATE_RECORD_DIR"] || undefined;
}

/** This function makes the record of the rows and writes it to the folder of the run. */
function write(name: GateName, cases: readonly GateRecordCase[], folder: string, env: RunVariables, machine: BenchEnv | undefined): GateRecord {
  const record = gateRecord({ ...name, enforced: true, at: new Date(), ...gateRunPlace(env), env: machine ?? benchEnv({ speed: true }), cases });
  writeGateRecord(record, folder);
  return record;
}

/**
 * This function writes the rows of a run of a gate to `GATE_RECORD_DIR`, and it gives the record. With no folder, it writes
 * nothing and gives `undefined`. With the fault of a flip test in the environment, each row is a row of the kind `catch`.
 */
export function saveGateRun(name: GateName, rows: readonly GateRecordCase[], env: RunVariables = process.env, machine?: BenchEnv): GateRecord | undefined {
  const folder = folderOf(env);
  if (folder === undefined) return undefined;
  const flip = FAULTS.some((setting) => env[setting] !== undefined);
  return write(name, rows.map((row) => ({ ...row, kind: flip ? ("catch" as const) : (row.kind ?? ("gate" as const)) })), folder, env, machine);
}

/**
 * This function writes the verdict of the rows of a gate to `GATE_VERDICT_FILE`: `pass`, `block` or `no-read`. A job that
 * sets this variable can start the gate one more time after a `no-read` only. No workflow of this repository sets it at this
 * time, and with no file the function writes nothing.
 * A run with a broken process calls it not: a job with no verdict is an error, and an error gets no second start.
 */
export function saveGateVerdict(rows: readonly GateRecordCase[], env: RunVariables = process.env): GateVerdictWord | undefined {
  return writeGateVerdict(gateRecordOutcome(rows), env["GATE_VERDICT_FILE"] ?? "");
}

/**
 * This function adds rows with a known cost to the record of an earlier step of the same job. Each added row gets the kind
 * `catch`, so it cannot read as a row of the gate. With no earlier record, the run has only these rows, and it is a no read.
 */
export function addCatchRows(name: GateName, rows: readonly GateRecordCase[], env: RunVariables = process.env, machine?: BenchEnv): GateRecord | undefined {
  const folder = folderOf(env);
  if (folder === undefined) return undefined;
  const path = join(folder, gateRecordFile(name.gate));
  const earlier = existsSync(path) ? readGateRecord(JSON.parse(readFileSync(path, "utf8"))) : undefined;
  return write(name, [...(earlier?.cases ?? []), ...rows.map((row) => ({ ...row, kind: "catch" as const }))], folder, env, machine ?? earlier?.env);
}

// The tests of the record of a speed gate. The format has its tests in rigor-bench (gate-record.test.ts).
import { gateRecordMargin, gateRows, readGateRecord, type GateRecordCase } from "@mark1russell7/rigor-bench";
import type { BenchEnv } from "@mark1russell7/rigor-bench/fresh";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addCatchRows, saveGateRun, saveGateVerdict } from "./gate-run.ts";

const NAME = { gate: "a-gate", title: "A gate" };
const MACHINE: BenchEnv = { cpu: "a model", cores: 4, os: "linux", arch: "x64", node: "v26.0.0" };
const row = (outcome: string, value: number): GateRecordCase => ({ case: "life", outcome, value, limit: 2, unit: "ratio" });

/** This function gives the text that `saveGateVerdict` writes to the verdict file of a job. */
const verdictOf = (rows: readonly GateRecordCase[]): string => {
  const folder = mkdtempSync(join(tmpdir(), "vex-gate-verdict-"));
  try {
    const file = join(folder, "verdicts.txt");
    saveGateVerdict(rows, { GATE_VERDICT_FILE: file });
    return readFileSync(file, "utf8");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

describe("saveGateVerdict", () => {
  it("writes one word for the gate: a slower case blocks also next to a case with no read", () => {
    expect(verdictOf([row("within", 1)])).toBe("pass\n");
    expect(verdictOf([row("within", 1), row("cannot decide", 1)])).toBe("no-read\n");
    expect(verdictOf([row("cannot decide", 1), row("beyond", 3)])).toBe("block\n");
    // A gate with no row measured nothing.
    expect(verdictOf([])).toBe("no-read\n");
  });

  it("writes nothing with no file", () => {
    expect(saveGateVerdict([row("within", 1)], {})).toBeUndefined();
    expect(existsSync("undefined")).toBe(false);
  });
});

describe("saveGateRun and addCatchRows", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "vex-gate-run-"));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const saved = (): ReturnType<typeof readGateRecord> => readGateRecord(JSON.parse(readFileSync(join(folder, "a-gate.json"), "utf8")));

  it("writes one record with the rows, the machine and the run of the job", () => {
    const env = { GATE_RECORD_DIR: folder, GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc", GITHUB_RUN_ID: "7" };
    const record = saveGateRun(NAME, [row("within", 1)], env, MACHINE);
    expect(saved()).toEqual(record);
    expect(record).toMatchObject({ gate: "a-gate", title: "A gate", outcome: "pass", enforced: true, repo: "o/r", commit: "abc", run: "https://github.com/o/r/actions/runs/7", env: MACHINE, cases: [{ ...row("within", 1), kind: "gate" }] });
  });

  it("writes nothing with no folder", () => {
    for (const env of [{}, { GATE_RECORD_DIR: "" }]) {
      expect(saveGateRun(NAME, [row("within", 1)], env, MACHINE)).toBeUndefined();
      expect(addCatchRows(NAME, [row("beyond", 3)], env, MACHINE)).toBeUndefined();
    }
    expect(readdirSync(folder)).toEqual([]);
  });

  it("keeps an added cost out of the rows of the gate, so it moves no value and no margin", () => {
    const env = { GATE_RECORD_DIR: folder };
    const clean = saveGateRun(NAME, [row("within", 1)], env, MACHINE);
    const both = addCatchRows(NAME, [{ ...row("beyond", 3), kind: "gate" }], env, MACHINE);
    expect(saved()).toEqual(both);
    expect(both?.outcome).toBe("pass");
    expect(both?.cases.map((c) => c.kind)).toEqual(["gate", "catch"]);
    expect(gateRows(both ?? { cases: [] })).toEqual(clean?.cases);
    expect(gateRecordMargin(both ?? { cases: [] })).toBe(0.5);
  });

  it("gives a no read when the gate passes the added cost, and when the job has no row of the gate", () => {
    const env = { GATE_RECORD_DIR: folder };
    expect(addCatchRows(NAME, [row("beyond", 3)], env, MACHINE)?.outcome).toBe("no read");
    saveGateRun(NAME, [row("within", 1)], env, MACHINE);
    expect(addCatchRows(NAME, [row("within", 1)], env, MACHINE)?.outcome).toBe("no read");
  });

  it.each(["GATE_FAULT_TIMES", "GROWTH_FAULT", "GROWTH_BYTES_FAULT"])("marks each row of a flip test with %s as a row with a known cost", (fault) => {
    const record = saveGateRun(NAME, [{ ...row("beyond", 8), kind: "gate" }], { GATE_RECORD_DIR: folder, [fault]: "4" }, MACHINE);
    expect(record?.cases.map((c) => c.kind)).toEqual(["catch"]);
    expect(record?.outcome).toBe("no read");
  });
});

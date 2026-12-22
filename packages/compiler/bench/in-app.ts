/**
 * The nightly record of the gate cases in one process. The gate starts a fresh process for each case, so no other case
 * changes its heap. An app does not do that: its programs share one process. In that condition, some processes had an arm
 * that was slow for their whole life (GATENOISE). This script measures how often that occurs.
 *
 * Each process runs all cases of `gate.ts` in the gate order. The record gives, for each case, the count of processes with
 * a ratio above the slow line of the gate, and the count of processes with a slow case. A read is noisy when its A/A band
 * does not hold 1.0. A noisy read counts in `noisy`, and not as a slow process.
 *
 * This is a record, not a gate. The script fails only when it has no full record: a process that did not end, or a
 * process that did not give each case.
 * Start: node packages/compiler/bench/in-app.ts [the count of processes]
 * With `BENCH_OUT=<path>`, the script also writes the record as JSON.
 */
import { isValidRead } from "@mark1russell7/rigor-bench";
import { benchEnv, startProcess } from "@mark1russell7/rigor-bench/fresh";
import { median } from "@mark1russell7/rigor-statistics";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { envLine } from "../../core/bench/measure.ts";
import { parseReads, type GateRead, type ParsedReads } from "./gate-reads.ts";

/** The record of one case over the processes. */
export interface InAppCase {
  readonly case: string;
  /** The slow line of the gate for this CPU model. */
  readonly slowLine: number;
  readonly median: number;
  /** The count of processes with a ratio above the slow line. */
  readonly slow: number;
  /** The count of processes whose A/A band does not hold 1.0. */
  readonly noisy: number;
  readonly ratios: readonly number[];
}

/** The record of one night. */
export interface InAppRecord {
  readonly processes: number;
  /** The count of processes with one slow case or more. */
  readonly slowProcesses: number;
  readonly cases: readonly InAppCase[];
}

/** This function gives the slow line of a read: the ratio above which its process is slow. */
const slowLine = (r: GateRead): number => r.limits.value.slow ?? r.limits.value.limit;
/** This function tells if a read is quiet: its A/A band holds 1.0, and it is not wider than the noise cap of the gate. */
const isQuietRead = (r: GateRead): boolean => isValidRead({ process: "", case: r.case, ratio: r.ratio, aa: r.aa }, r.limits.value.noiseCap);
/** This function tells if a read is slow. */
const isSlow = (r: GateRead): boolean => isQuietRead(r) && r.ratio > slowLine(r);

/**
 * This function gives the record from the read lines of each process. Each process must give the same cases in the same
 * order, because a missing case makes the count of slow processes too low.
 */
export function inAppRecord(processes: readonly ParsedReads[]): InAppRecord {
  const titles = processes[0]?.reads.map((r) => r.case) ?? [];
  if (titles.length === 0) throw new Error("in-app: the first process gave no read line.");
  for (const [i, p] of processes.entries()) {
    if (p.bad.length > 0) throw new Error(`in-app: process ${String(i + 1)} gave a read line that is not valid: ${p.bad.join(", ")}.`);
    if (JSON.stringify(p.reads.map((r) => r.case)) !== JSON.stringify(titles)) throw new Error(`in-app: process ${String(i + 1)} did not give the cases of process 1.`);
  }
  const cases = titles.map((title, c): InAppCase => {
    const reads = processes.flatMap((p) => p.reads[c] ?? []);
    const ratios = reads.map((r) => r.ratio);
    return {
      case: title,
      slowLine: Math.max(...reads.map(slowLine)),
      median: median(ratios),
      slow: reads.filter(isSlow).length,
      noisy: reads.filter((r) => !isQuietRead(r)).length,
      ratios,
    };
  });
  return { processes: processes.length, slowProcesses: processes.filter((p) => p.reads.some(isSlow)).length, cases };
}

/** This function gives the text lines of a record. */
export function inAppLines(record: InAppRecord): readonly string[] {
  const n = String(record.processes);
  return [
    `in-app ${String(record.slowProcesses)} of ${n} processes had a slow case`,
    ...record.cases.map((c) => `in-app ${c.case}: ${String(c.slow)} of ${n} slow (above ${String(c.slowLine)}), ${String(c.noisy)} noisy, median ${c.median.toFixed(3)}, ${Math.min(...c.ratios).toFixed(3)} to ${Math.max(...c.ratios).toFixed(3)}`),
  ];
}

if (import.meta.main) {
  const n = Number(process.argv[2] ?? "11");
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`in-app: the count of processes is "${String(process.argv[2])}", not a whole number of 1 or more.`);
  const gate = fileURLToPath(new URL("gate.ts", import.meta.url));
  console.info(envLine("fresh"));
  const outputs: ParsedReads[] = [];
  for (let i = 1; i <= n; i++) {
    // oxlint-disable-next-line no-await-in-loop -- the processes run one after the other, so no process slows another.
    const out = await startProcess([process.execPath, gate], { timeoutMs: 10 * 60_000, maxBuffer: 1 << 26 });
    // The gate exits 1 when a case is above its limit in this one process. That is a read here, not a failure.
    if ((out.code !== 0 && out.code !== 1) || out.timedOut === true || out.error !== undefined) {
      throw new Error(`in-app: process ${String(i)} did not end normally: ${out.error ?? (out.timedOut === true ? "the time limit" : `the code ${String(out.code)}`)}. ${out.stderr.trim().split("\n").slice(-3).join(" | ")}`);
    }
    outputs.push(parseReads(out.stdout));
  }
  const record = inAppRecord(outputs);
  for (const line of inAppLines(record)) console.info(line);
  const path = process.env["BENCH_OUT"];
  if (path !== undefined && path !== "") {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ...benchEnv(), ...record }, null, 2)}\n`);
  }
}

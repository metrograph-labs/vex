/**
 * The speed gate (docs/QUALITY-PLAN.md §8, phase C). For each program, the gate measures the time of Vex and the time
 * of the hand-written loops on the same machine, and checks the ratio against a limit. A ratio does not depend much on
 * the speed of the machine, so the gate works on a shared CI runner. The arms take turns in one process (paired.ts, on
 * `timeArmRounds` of rigor-bench).
 *
 * The limits and the noise caps of each CPU model are in `gate-limits.ts`. `derive-limits.ts` derives them from CI jobs.
 * A case checks the A/A rounds first, with the option `noiseCap` of `limitVerdict`. A noisy or biased read cannot
 * decide, so the gate reads the case again, up to 3 reads in all. The first quiet read decides, so a second read never
 * changes a decision. With no quiet read, the gate shows "no read" and fails.
 * After a PR makes a ratio better, derive the limits again from the jobs of main.
 *
 * Each case also prints one read line as JSON, at full precision. It holds the ratio, the A/A statistics of `aaStats`,
 * the bound of `limitVerdict` and the limits. The limits and the noise caps come from these lines.
 *
 * With GATE_RECORD_DIR, the gate also writes its run as a gate-run/1 record (gate-run.ts). Its rows hold the last read of each case.
 * With GATE_VERDICT_FILE, it writes its verdict: pass, block or no-read.
 * Start: node packages/core/bench/gate.ts
 */
import { aaStats, cpuEntry, limitVerdict, type GateRecordCase } from "@mark1russell7/rigor-bench";
import { benchEnv } from "@mark1russell7/rigor-bench/fresh";
import { withFault } from "./fault.ts";
import { BATCH_LIMIT, CORE_CASES, CORE_LIMITS, coreReadLine, coreRecordCase, decide, MOST_READS, noiseReason, type CoreCase, type CoreLimits } from "./gate-limits.ts";
import { saveGateRun, saveGateVerdict } from "./gate-run.ts";
import { envLine } from "./measure.ts";
import { batchMs, paired } from "./paired.ts";
import { LIFE, NEAREST } from "./programs.ts";

const PROGRAMS = { nearest: NEAREST, life: LIFE } as const satisfies Record<CoreCase, unknown>;
const { cpu } = benchEnv();
/** The row of the last read of each case. A read that the gate reads again gives its place to the next read. */
const rows = new Map<CoreCase, GateRecordCase>();

/** This function reads one case one time, prints its lines, and gives its decision: undefined when the read is not quiet. */
function readCase(name: CoreCase, last: boolean): boolean | undefined {
  const program = PROGRAMS[name];
  const limits = cpuEntry<CoreLimits>(CORE_LIMITS[name], cpu);
  const { limit, noiseCap } = limits.value;
  // The arms take turns in this process in the order of armOrder, and a copy of the loops gives the noise floor (paired.ts).
  const { ratio, a: v, b: h, noise, pairs, aa } = paired(withFault(program.vex), program.hand, { targetMs: batchMs(60, BATCH_LIMIT[name]) });
  const c = limitVerdict(pairs, aa, { limit, aaFrom: "rounds", ...(noiseCap === undefined ? {} : { noiseCap }) }).cases[0];
  const stat = aaStats(aa)[0];
  const reason = noiseReason(c, limits.value);
  const ok = reason === undefined ? ratio <= limit : undefined;
  // Only a decision line starts with `no read`. A noisy read that the gate reads again starts with `again`.
  const head = ok === undefined ? (last ? "no read" : "again") : ok ? "ok  " : "FAIL";
  const cap = noiseCap === undefined ? "no noise cap" : `noise cap ${String(noiseCap)}`;
  const record = `bound ${c?.bound.toFixed(2) ?? "none"}, A/A spread ${stat?.spread.toFixed(3) ?? "none"}`;
  const why = reason === undefined ? "" : `, cannot decide: ${reason}`;
  console.info(
    `${head} ${program.title}: vex ${v.toFixed(1)} µs, loops ${h.toFixed(1)} µs, Vex/hand time ${ratio.toFixed(1)} (lower is better, limit ${String(limit)}, ${cap}, for ${limits.model}), A/A noise ${noise.p10.toFixed(3)} to ${noise.p90.toFixed(3)}, a record: ${record}${why}`,
  );
  console.info(coreReadLine({ case: name, ratio, aa: stat ?? null, bound: c?.bound ?? null, limits }));
  rows.set(name, coreRecordCase(name, ratio, limit, ok));
  return ok;
}

console.info(envLine("process"));
const decisions = CORE_CASES.map((name) => decide(MOST_READS, (last) => readCase(name, last)));
saveGateRun({ gate: "core-speed", title: "Vex against hand-written loops" }, [...rows.values()]);
saveGateVerdict([...rows.values()]);
process.exit(decisions.every((ok) => ok === true) ? 0 : 1);

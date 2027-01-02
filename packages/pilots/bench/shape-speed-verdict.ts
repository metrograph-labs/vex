/**
 * The verdict of the shape gate of `shape-speed.ts`: the module of the shape of one node takes at most `LIMIT` times the
 * time of the code of ireko. This file has no clock and starts no process, so a test reads it with made records.
 *
 * The gate has three reads of one run:
 *
 * - The read `module` is the gate: the module against the code of ireko, which it replaces.
 * - The read `unfused` is the catch: the same module with fusion off. Each case must be beyond the limit. Else the gate
 *   cannot see the loss of the fusion in that case, and a pass of the read `module` tells nothing there.
 * - The read `gap` compares the module with the hand code for speed (`ireko-shapes-hand.ts`). Its limit is `GAP_LIMIT`, and it
 *   decides nothing: the line of the run tells the number.
 */
import { gateOf, limitRecordCases, limitVerdict, type GateOutcome, type GateRecordCase, type LimitVerdict, type PairedTime } from "@mark1russell7/rigor-bench";

/**
 * The largest time of the module, as a ratio against the code of ireko.
 *
 * `shape-speed-jobs.json` has eight CI jobs with this print, on five CPU models. Their medians are 0.44 to 0.74, and their
 * largest bound is 0.77. The print before it took 1.00 to 1.12 times the time of ireko for 200 children on one level, in
 * the bench of ireko. The limit is between the two, so a return of the whole loss fails the gate.
 * It does not catch each part alone: the print of today with the earlier sort took 0.80 in a local run.
 */
export const LIMIT = 0.9;

/** The limit of the read `gap`: the target of the module against the hand code for speed. */
export const GAP_LIMIT = 1.4;

/**
 * The largest A/A spread of a case that can decide, on a log scale. The largest spread of 20 case reads was 0.120. These
 * reads are the five nightly runs from 2026-12-24 to 2026-12-28, on four CPU models.
 */
export const NOISE_CAP = 0.15;

/** The records of the pairs of one run. The arm `a` of each pair is the code of ireko in the same round. */
export interface ShapePairs {
  readonly module: readonly PairedTime[];
  readonly unfused: readonly PairedTime[];
  readonly fast: readonly PairedTime[];
  readonly aa: readonly PairedTime[];
}

/** The three reads of a run, and the outcome of the gate with its reason. */
export interface ShapeRead {
  readonly module: LimitVerdict;
  readonly unfused: LimitVerdict;
  readonly gap: LimitVerdict;
  readonly outcome: GateOutcome;
  readonly reason: string;
}

/** This function gives the name of the round and the case of a record. */
const roundOf = (p: PairedTime): string => `${String(p.round)} ${p.case}`;

/**
 * This function gives the pairs of two candidates of one run: the arm `a` is the first candidate, and the arm `b` is the
 * second one. Each round has one time of each arm, so the two times of a pair come from one round.
 */
export function pairsOf(a: readonly PairedTime[], b: readonly PairedTime[]): readonly PairedTime[] {
  const times = new Map(a.map((p) => [roundOf(p), p.b]));
  return b.map((p) => {
    const time = times.get(roundOf(p));
    if (time === undefined) throw new Error(`shape-speed: the round ${String(p.round)} of "${p.case}" has no time of the other arm.`);
    return { ...p, a: time };
  });
}

/** This function gives the outcome of the gate from the read of the module and the read of the catch. */
function decide(module: LimitVerdict, unfused: LimitVerdict): Pick<ShapeRead, "outcome" | "reason"> {
  const gate = gateOf(module.cases);
  if (gate.outcome === "block") return gate;
  // A catch within the limit is a fault of the gate, not noise.
  const blind = unfused.cases.find((c) => c.outcome === "within");
  if (blind !== undefined) return { outcome: "block", reason: `The module with fusion off is within the limit ${String(LIMIT)} for ${blind.case}, so the gate cannot see the loss of the fusion there.` };
  if (gate.outcome === "no read") return gate;
  if (unfused.cases.some((c) => c.outcome === "cannot decide")) return { outcome: "no read", reason: "The noise is too high to see the module with fusion off beyond the limit." };
  return gate;
}

/** This function gives the reads of the records of one run. */
export function readShapes(pairs: ShapePairs): ShapeRead {
  const verdict = (candidate: readonly PairedTime[], limit = LIMIT): LimitVerdict => limitVerdict(candidate, pairs.aa, { limit, aaFrom: "rounds", noiseCap: NOISE_CAP });
  const [module, unfused, gap] = [verdict(pairs.module), verdict(pairs.unfused), verdict(pairsOf(pairs.fast, pairs.module), GAP_LIMIT)];
  return { module, unfused, gap, ...decide(module, unfused) };
}

/** This function gives the cases that a second read can decide: the read of the module or of the catch has no outcome. */
export function openCases(read: ShapeRead): readonly string[] {
  return [...new Set([...read.module.cases, ...read.unfused.cases].filter((c) => c.outcome === "cannot decide").map((c) => c.case))];
}

/** This function puts the records of a second read in the place of the first records of the same cases. */
export function mergePairs(first: ShapePairs, second: ShapePairs): ShapePairs {
  const again = new Set(second.module.map((p) => p.case));
  const merge = (a: readonly PairedTime[], b: readonly PairedTime[]): readonly PairedTime[] => [...a.filter((p) => !again.has(p.case)), ...b];
  return { module: merge(first.module, second.module), unfused: merge(first.unfused, second.unfused), fast: merge(first.fast, second.fast), aa: merge(first.aa, second.aa) };
}

/**
 * This function gives the rows of the record of the run. A row of the kind `catch` must be beyond the limit. In a flip,
 * `fused` is `false`: the rows of the module then have a known cost, so they are of the kind `catch` too.
 */
export function recordRows(read: ShapeRead, fused = true): readonly GateRecordCase[] {
  return [...limitRecordCases(read.module).map((c) => ({ ...c, kind: fused ? ("gate" as const) : ("catch" as const) })), ...limitRecordCases(read.unfused).map((c) => ({ ...c, case: `${c.case}, fusion off`, kind: "catch" as const }))];
}

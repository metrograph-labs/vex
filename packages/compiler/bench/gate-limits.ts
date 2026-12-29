/**
 * The limits of the speed gate of the compiler (`gate.ts`). This module has no side effects, so a test can read the limits.
 *
 * The limits come from the CI jobs of `gate-processes.ts` in `limit-jobs.json`: 40 jobs, all with a fresh process for each
 * case. `derive-limits.ts` gives the table from these jobs, and `gate-limits.test.ts` keeps the table and its jobs the same.
 *
 * - A CPU model with 5 jobs or more has its own limits: the AMD EPYC 7763, 9V45 and 9V74, and the Intel Xeon 6973P-C,
 *   6975P-C and 8573C.
 * - `other` serves each model with no row, for example the Intel Xeon 8370C. It comes from the 20 jobs of 2026-11-18. The 20
 *   later jobs have the mark `"only": "model"`, so they give their reads to the row of their model only.
 * - The noise cap is the cap of `processNoiseCap` when its decide rate is 0.95 or more. Else the entry has no cap. A model
 *   with marked jobs has at least the cap of `other`.
 * - (a) The limit is the worst job median plus the spread of the job medians, rounded up to 2 decimals. For `other`, the
 *   spread is the spread between the models together with the spread in one model. A held-out check of the rules chose it: it
 *   has the fewest false fails. The row catches less than the row of a model. `OTHER_RULES` in `derive-limits.ts` has the
 *   numbers.
 * - (b) `maxSlow` is the smallest count L with P(Binomial(11, p) > L) under 1 %. Here p is the upper Wilson end (95 %) of
 *   the rate of reads above the slow line.
 * - A row of `TWO_MODES` in `derive-limits.ts` has the field `modes`. Its reads have two groups, because the engine takes one
 *   of two paths in each process. `limit` is the limit of the upper group. The gain comes from this limit, because a slower
 *   engine moves the reads of both groups up. The lower limit is the cut and `maxUpper` is 10 of 11, so these two checks
 *   add almost nothing. Reads that only go from the lower group to the upper group pass, as they do with one limit.
 * - The noise cap of `shapes` on the 7763 is 0.6529, and it stays. Its reads show no two modes, but one wide law. The
 *   largest median of 14 jobs is 1.58 to 1.64 with each cap from 0.45 to 0.6529, and 1.60 with no cap.
 * - `walk` has the limit 1 and no jobs: the fix must not cost time. Its check (b) is a record only.
 * - `schema` has the limit 0.6 and no jobs. Its second arm is the interpreter, not hand-written loops. The module took
 *   0.17 to 0.46 of the time of the interpreter on a busy machine on 2026-12-22. A module that loses its gain fails.
 *
 * - `default` has the limit 0.25 and no jobs. Its second arm is tier 1 (`compileTier1`), and its first arm is `evaluate`
 *   on the default path of `installTier2`. A program that stays in tier 1 has a ratio near 1, so it fails.
 * - `shapesPlain` has the limit 1.4 and no jobs. It is the goal of the fusion, and not a derivation: the shapes module takes
 *   at most 1.4 times the time of the hand code when both give arrays of bands.
 *
 * With 5 to 8 jobs for each model, some values of `maxSlow` are 5 or more, so their check (b) adds nothing to check (a).
 * More jobs make the Wilson interval narrower. To add jobs, give their logs to `derive-limits.ts` and copy the table that it
 * prints. A PR that makes a ratio better adds its jobs in the same PR.
 */
import type { ProcessLimits } from "@mark1russell7/rigor-bench";

/** The limits of each case for each CPU model. The entry `other` serves each CPU model with no entry of its own. */
export const LIMITS = {
  nearest: {
    "7763": { limit: 1.67, slow: 1.67, maxSlow: 5 },
    "6973P-C": { limit: 1.44, slow: 1.44, maxSlow: 2, noiseCap: 0.0564 },
    "6975P-C": { limit: 1.39, slow: 1.39, maxSlow: 2, noiseCap: 0.0513 },
    "8573C": { limit: 1.52, slow: 1.52, maxSlow: 3, noiseCap: 0.0513 },
    "9V45": { limit: 1.52, slow: 1.52, maxSlow: 4, noiseCap: 0.0559 },
    "9V74": { limit: 1.64, slow: 1.64, maxSlow: 5, noiseCap: 0.0462 },
    other: { limit: 1.94, slow: 1.94, maxSlow: 2, noiseCap: 0.0513 },
  },
  life: {
    "7763": { limit: 1.25, slow: 1.25, maxSlow: 3 },
    "6973P-C": { limit: 1.26, slow: 1.26, maxSlow: 2, noiseCap: 0.0785 },
    "6975P-C": { limit: 1.19, slow: 1.19, maxSlow: 4, noiseCap: 0.0579 },
    "8573C": { limit: 1.56, slow: 1.56, maxSlow: 3, noiseCap: 0.0579 },
    "9V45": { limit: 1.29, slow: 1.29, maxSlow: 3, noiseCap: 0.061 },
    "9V74": { limit: 1.2, slow: 1.2, maxSlow: 4, noiseCap: 0.0508 },
    other: { limit: 1.4, slow: 1.4, maxSlow: 2, noiseCap: 0.0579 },
  },
  linked: {
    "7763": { limit: 1.75, slow: 1.75, maxSlow: 4, noiseCap: 0.0733 },
    "6973P-C": { limit: 1.94, slow: 1.94, maxSlow: 2, noiseCap: 0.0993 },
    "6975P-C": { limit: 1.95, slow: 1.95, maxSlow: 2, noiseCap: 0.0944 },
    "8573C": { limit: 1.98, slow: 1.98, maxSlow: 3, noiseCap: 0.0944 },
    "9V45": { limit: 1.73, slow: 1.73, maxSlow: 3, noiseCap: 0.0835 },
    "9V74": { limit: 1.89, slow: 1.89, maxSlow: 3, modes: { cut: 1.76, lower: 1.76, maxUpper: 10 } },
    other: { limit: 1.95, slow: 1.95, maxSlow: 2, noiseCap: 0.0944 },
  },
  nested: {
    "7763": { limit: 1.79, slow: 1.79, maxSlow: 7, noiseCap: 0.0929 },
    "6973P-C": { limit: 1.7, slow: 1.7, maxSlow: 3, noiseCap: 0.1197 },
    "6975P-C": { limit: 1.7, slow: 1.7, maxSlow: 3, noiseCap: 0.1061 },
    "8573C": { limit: 1.7, slow: 1.7, maxSlow: 5, noiseCap: 0.1186 },
    "9V45": { limit: 1.75, slow: 1.75, maxSlow: 4, noiseCap: 0.147 },
    "9V74": { limit: 1.85, slow: 1.85, maxSlow: 4, noiseCap: 0.1288 },
    other: { limit: 1.99, slow: 1.99, maxSlow: 2, noiseCap: 0.1061 },
  },
  tree: {
    "7763": { limit: 0.58, slow: 0.58, maxSlow: 4, noiseCap: 0.1166 },
    "6973P-C": { limit: 0.73, slow: 0.73, maxSlow: 2, noiseCap: 0.1169 },
    "6975P-C": { limit: 0.62, slow: 0.62, maxSlow: 2, noiseCap: 0.1054 },
    "8573C": { limit: 0.64, slow: 0.64, maxSlow: 3, noiseCap: 0.1378 },
    "9V45": { limit: 0.61, slow: 0.61, maxSlow: 3, noiseCap: 0.1138 },
    "9V74": { limit: 0.6, slow: 0.6, maxSlow: 3, noiseCap: 0.105 },
    other: { limit: 0.7, slow: 0.7, maxSlow: 2, noiseCap: 0.1054 },
  },
  shapes: {
    "7763": { limit: 1.67, slow: 1.67, maxSlow: 7, noiseCap: 0.6529 },
    "6973P-C": { limit: 1.99, slow: 1.99, maxSlow: 2, noiseCap: 0.5378 },
    "6975P-C": { limit: 1.84, slow: 1.84, maxSlow: 3, noiseCap: 0.5378 },
    "8573C": { limit: 2.02, slow: 2.02, maxSlow: 3, noiseCap: 0.5469 },
    "9V45": { limit: 1.68, slow: 1.68, maxSlow: 5, noiseCap: 0.2605 },
    "9V74": { limit: 1.92, slow: 1.92, maxSlow: 3 },
    other: { limit: 2.05, slow: 2.05, maxSlow: 2, noiseCap: 0.5378 },
  },
  share: {
    "7763": { limit: 2.02, slow: 2.02, maxSlow: 6 },
    "6973P-C": { limit: 2.02, slow: 2.02, maxSlow: 5, noiseCap: 0.0761 },
    "6975P-C": { limit: 2.02, slow: 2.02, maxSlow: 4, noiseCap: 0.0409 },
    "8573C": { limit: 2.03, slow: 2.03, maxSlow: 6, noiseCap: 0.0576 },
    "9V45": { limit: 2.03, slow: 2.03, maxSlow: 5, noiseCap: 0.1113 },
    "9V74": { limit: 2.01, slow: 2.01, maxSlow: 5, noiseCap: 0.0431 },
    other: { limit: 2.14, slow: 2.14, maxSlow: 2, noiseCap: 0.0409 },
  },
  walk: { other: { limit: 1, slow: 1 } },
  schema: { other: { limit: 0.6, slow: 0.6 } },
  default: { other: { limit: 0.25, slow: 0.25 } },
  shapesPlain: { other: { limit: 1.4, slow: 1.4 } },
} as const satisfies Readonly<Record<string, Readonly<Record<string, ProcessLimits>> & { readonly other: ProcessLimits }>>;

/** The name of a case of the limits. */
export type LimitCase = keyof typeof LIMITS;

/** The cases with no jobs. Their limits are a rule, not a derivation. */
export const RULE_CASES: readonly LimitCase[] = ["walk", "schema", "default", "shapesPlain"];

/**
 * The global fast-check settings of the test runs. The variable `FC_SEED` sets the seed, so a failure in CI can
 * run again with the same values. The variable `FC_NUM_RUNS` sets the number of runs (the nightly run uses
 * 10000). Without `FC_SEED`, each run gets a new seed, and the setup prints it.
 *
 * The variable `FC_TIME_LIMIT_MS` gives each property a time budget (the weekly run of one million runs). A property
 * that reaches the budget fails when it did fewer runs than its stated fault needs. The file of `FC_NEEDS_FILE` has the
 * faults (`fc-budget.ts`), and without it no need applies. With `FC_RECORD_ONLY` set to `1` or `true`, no need applies
 * too. `FC_RECORD_FILE` gets one record for each property, and
 * `scripts/weekly-summary.ts` counts these records for the job summary.
 * A counterexample is a failure, as without a budget.
 *
 * With the variable `FC_END_ON_FAILURE` set to `1`, a property stops at its first failure and searches no smaller
 * counterexample. The mutation lane sets it: a mutant dies at the first failure, so the search only costs time (LANE.FIRST).
 *
 * Before each run of each property, the setup clears the records of each spy (V-095). A spy keeps each argument and
 * each result of each call, and Vitest clears them only between tests. So one million runs filled the heap of a worker.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
import { createPrinter } from "@mark1russell7/text/print";
import * as fc from "fast-check";
import { expect, vi } from "vitest";
import { recordOnlyOf, verdict, type Needs, type RunRecord } from "./fc-budget.ts";

/** The lines of the setup for the person who reads the test log: the seed and the stops of the time budget. */
const printer = createPrinter({ out: process.stdout, err: process.stderr });

const seed = Number(process.env["FC_SEED"] ?? Math.floor(Math.random() * 2 ** 31));
const numRuns = Number(process.env["FC_NUM_RUNS"] ?? 200);
const limit = process.env["FC_TIME_LIMIT_MS"] === undefined ? undefined : Number(process.env["FC_TIME_LIMIT_MS"]);

/**
 * This function gives the reporter of a run with a time budget. The default reporter runs after it and throws for a
 * counterexample. A run with plugins of its own is no property of a test: `fc.sample` runs as a property with one such
 * plugin. So this run gets no record and no need. But a sample that the budget stops has too few values, so it fails.
 */
function budgetReporter(budget: number): (details: fc.RunDetails<unknown>) => void {
  const file = process.env["FC_NEEDS_FILE"];
  const needs = file === undefined ? undefined : (JSON.parse(readFileSync(file, "utf8")) as Needs);
  const recordOnly = recordOnlyOf(process.env["FC_RECORD_ONLY"]);
  const out = process.env["FC_RECORD_FILE"];
  const cpu = cpus()[0]?.model.trim() || "unknown";
  // A test can have more than one property, so the key has the place of the property in its test.
  const seen = new Map<string, number>();
  return (details) => {
    const test = `${process.env["npm_package_name"] ?? "?"} > ${expect.getState().currentTestName ?? "?"}`;
    if ((details.runConfiguration.plugins ?? []).length > 0) {
      if (details.interrupted) throw new Error(`The time budget of ${String(budget)} ms stopped a sample of "${test}" after ${String(details.numRuns)} values. Take fewer values, or give it more time.`);
      return;
    }
    const place = seen.get(test) ?? 0;
    seen.set(test, place + 1);
    // A property that stops before its first run fails in fast-check, so its record has a failure too.
    const record: RunRecord = { key: place === 0 ? test : `${test} #${String(place + 1)}`, runs: details.numRuns, target: numRuns, interrupted: details.interrupted, failed: details.failed || details.numRuns === 0, cpu, budgetMs: budget };
    if (out !== undefined) appendFileSync(out, `${JSON.stringify(record)}\n`);
    if (details.failed) return;
    if (details.interrupted) printer.line(`fast-check: the time budget of ${String(budget)} ms stopped "${record.key}" after ${String(details.numRuns)} of ${String(numRuns)} runs`);
    const message = needs === undefined ? undefined : verdict(record, needs, recordOnly);
    if (message !== undefined) throw new Error(message);
  };
}

fc.configureGlobal({
  seed,
  numRuns,
  endOnFailure: process.env["FC_END_ON_FAILURE"] === "1",
});
// A spy keeps each call. This hook clears the records before each run, so the heap of a run does not grow with the count of runs (V-095).
fc.installGlobalPlugin(
  fc.beforeEach(() => {
    vi.clearAllMocks();
  }),
);
if (limit !== undefined) {
  const report = budgetReporter(limit);
  fc.installGlobalPlugin(fc.interruptAfterTimeLimit(limit));
  fc.installGlobalPlugin(() => ({ onAllRunsComplete: report }));
}
printer.line(`fast-check seed ${seed}, ${numRuns} runs${limit === undefined ? "" : `, at most ${String(limit)} ms for each property`} (set FC_SEED to repeat)`);

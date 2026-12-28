/**
 * The tests of the time budget of `fc-setup.ts`. The setup adds global plugins, and fast-check cannot remove them, so
 * these tests have a file of their own. A run that has a time budget (the weekly) does not start them. Its own reporter
 * applies the needs of the weekly to each property. It also writes the planned failure of these tests in the weekly record.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RunRecord } from "./fc-budget.ts";

const folder = mkdtempSync(join(tmpdir(), "fc-budget-"));
const file = join(folder, "runs.jsonl");

const weekly = process.env["FC_TIME_LIMIT_MS"] !== undefined;

/** This function gives the records of the runs of one test. */
function recordsOf(test: string): readonly RunRecord[] {
  const lines = readFileSync(file, "utf8").trim().split("\n");
  return lines.map((line) => JSON.parse(line) as RunRecord).filter((r) => r.key.includes(test));
}

beforeAll(async () => {
  if (weekly) return;
  vi.stubEnv("FC_TIME_LIMIT_MS", "300");
  vi.stubEnv("FC_RECORD_FILE", file);
  vi.resetModules();
  await import("./fc-setup.ts");
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe.skipIf(weekly)("the time budget of a property", () => {
  it("budget stop: the budget stops a property that is too slow, and the record has the stop", async () => {
    let runs = 0;
    const slow = fc.property(fc.nat(), async () => {
      runs += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await fc.assert(slow, { numRuns: 100_000 });
    expect(runs).toBeLessThan(100_000);
    expect(recordsOf("budget stop")).toMatchObject([{ interrupted: true, failed: false, budgetMs: 300 }]);
  });

  it("budget fail: a counterexample is a failure with its report, and the record has the failure", async () => {
    await expect(fc.assert(fc.property(fc.nat(), () => false))).rejects.toThrow("Counterexample");
    expect(recordsOf("budget fail")).toMatchObject([{ interrupted: false, failed: true }]);
  });

  it("budget zero: a property that stops before the end of its first run fails, and the record has the failure", async () => {
    const stuck = fc.property(fc.nat(), async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    });
    await expect(fc.assert(stuck)).rejects.toThrow("interrupted");
    expect(recordsOf("budget zero")).toMatchObject([{ runs: 0, interrupted: true, failed: true }]);
  });

  it("budget short: a sample that the budget stops fails, because it has too few values", async () => {
    const slow = fc.property(fc.nat(), async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await expect(fc.sample(slow, { numRuns: 100_000 })).rejects.toThrow("stopped a sample");
  });

  it("budget sample: a sample is no property of a test, so only the property gets a record", async () => {
    expect(await fc.sample(fc.nat(), { numRuns: 3 })).toHaveLength(3);
    await fc.assert(fc.property(fc.nat(), () => true));
    expect(recordsOf("budget sample")).toHaveLength(1);
  });
});

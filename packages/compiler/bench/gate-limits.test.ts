import { cpuEntry, processVerdict, type ProcessLimits } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { MINIMUM } from "../../core/bench/limit-rows.ts";
import { compilerJob, deriveCase, DERIVED as derived, K, readJobs, readsOf, TWO_MODES, type LimitJob } from "./derive-limits.ts";
import { LIMITS, RULE_CASES } from "./gate-limits.ts";
import { readLine } from "./gate-reads.ts";

const jobs = readJobs();
/** The jobs of each CPU name. */
const byCpu = Map.groupBy(jobs, (j) => j.cpu);

/** This function gives a job with the same ratio in each process of the case `nearest`. */
const job = (n: number, cpu: string, ratio: number): LimitJob => ({
  job: String(n),
  run: "1",
  at: "2026-01-01T00:00:00Z",
  cpu,
  node: "v26.0.0",
  lines: "read",
  cases: { nearest: Array.from({ length: K }, (_, p) => [p + 1, ratio, 0.99, 1.01] as const) },
});

/** This function gives the outcome of the share case with the limits `limits` in each job of the Intel Xeon 6973P-C. */
const outcomes = (limits: ProcessLimits): readonly (string | undefined)[] =>
  jobs.filter((j) => j.cpu.includes("6973P-C")).map((j) => processVerdict(readsOf(j, "share").reads, { k: K, limits }).cases[0]?.outcome);

/** This function counts the linked jobs of the 9V74 that are beyond the limits `limits`, when each ratio is `change` times larger. */
const beyond = (limits: ProcessLimits, change: number): number =>
  jobs
    .filter((j) => j.cpu.includes("9V74"))
    .map((j) => readsOf(j, "linked").reads.map(({ process, case: name, ratio, aa }) => ({ process, case: name, ratio: ratio * change, ...(aa === undefined ? {} : { aa }) })))
    .filter((reads) => processVerdict(reads, { k: K, limits }).cases[0]?.outcome === "beyond").length;

describe("the limits of the compiler gate", () => {
  it("has the reads of each derived case in each job", () => {
    expect(jobs.length).toBeGreaterThanOrEqual(MINIMUM);
    for (const j of jobs) {
      expect({ job: j.job, cases: Object.keys(j.cases).toSorted() }).toEqual({ job: j.job, cases: derived.toSorted() });
      // The reads of each case: at least K of them.
      const short = derived.filter((c) => (j.cases[c] ?? []).length < K);
      expect({ job: j.job, short }).toEqual({ job: j.job, short: [] });
    }
  });

  it("has an entry for each CPU model with 5 jobs or more, and no entry for another model", () => {
    for (const c of derived) {
      const keys = new Set(Object.keys(LIMITS[c]).filter((k) => k !== "other"));
      const used = new Set<string>();
      for (const [cpu, group] of byCpu) {
        const { model } = cpuEntry<ProcessLimits>(LIMITS[c], cpu);
        // A model with too few jobs takes `other`. A model with enough jobs has its own entry.
        expect({ c, cpu, jobs: group.length, other: model === "other" }).toEqual({ c, cpu, jobs: group.length, other: group.length < MINIMUM });
        if (model !== "other") used.add(model);
      }
      expect({ c, models: [...used].toSorted() }).toEqual({ c, models: [...keys].toSorted() });
    }
  });

  it("gives each entry from its jobs: the noise cap, the limit, the slow line and the largest slow count", () => {
    for (const c of derived) expect({ c, table: LIMITS[c] }).toEqual({ c, table: deriveCase(jobs, c) });
  });

  it("keeps a job out of `other` only when its CPU model has its own entry", () => {
    const marked = jobs.filter((j) => j.only === "model");
    expect(marked.length).toBeGreaterThan(0);
    for (const j of marked) expect({ job: j.job, model: cpuEntry<ProcessLimits>(LIMITS.nearest, j.cpu).model }).not.toEqual({ job: j.job, model: "other" });
  });

  it("decides the share case in each job of the Intel Xeon 6973P-C, and the noise cap of `other` does not", () => {
    expect(outcomes(LIMITS.share["6973P-C"]).filter((o) => o !== "within")).toEqual([]);
    expect(outcomes(LIMITS.share.other).filter((o) => o !== "within")).toHaveLength(2);
  });

  it("has two modes only in the rows of `TWO_MODES`, and never in `other`", () => {
    const rows = derived.flatMap((c) => Object.entries<ProcessLimits>(LIMITS[c]).flatMap(([model, limits]) => (limits.modes === undefined ? [] : [`${c} ${model}`])));
    expect(rows).toEqual(Object.entries(TWO_MODES).flatMap(([c, models]) => models.map((m) => `${c} ${m}`)));
    expect(rows).toEqual(["linked 9V74"]);
  });

  it("fails a change of 5 % in each linked job of the 9V74, and one limit does not", () => {
    const { modes: _, ...one } = LIMITS.linked["9V74"];
    expect({ unchanged: beyond(LIMITS.linked["9V74"], 1), changed: beyond(LIMITS.linked["9V74"], 1.05) }).toEqual({ unchanged: 0, changed: 5 });
    expect(beyond(one, 1.05)).toBeLessThan(5);
  });

  it("does not let the difference between two models make the limit of `other` higher", () => {
    // One group of jobs is 1.5 times slower than the other. In each group, the medians are the same.
    const two = [1, 2, 3, 4, 5].flatMap((n) => [job(n, "AMD EPYC 7763 64-Core Processor", 1), job(n + 5, "AMD EPYC 9V45 96-Core Processor", 1.5)]);
    const table = deriveCase(two, "nearest");
    expect(Object.keys(table).toSorted()).toEqual(["7763", "9V45", "other"]);
    expect([table["7763"]?.limit, table["9V45"]?.limit, table["other"]?.limit]).toEqual([1, 1.5, 1.5]);
  });

  it("reads a job from the lines of its log, and refuses a log with too few reads", () => {
    const limits = { model: "other", value: { limit: 2 } };
    const read = (c: number, p: number): string => `  c${String(c)} p${String(p)} ${readLine({ case: derived[c] ?? "", ratio: 1.25, aa: [0.98, 1.02], tier: 2, fallbacks: 0, limits })}`;
    const lines = derived.flatMap((_, c) => Array.from({ length: K }, (__, p) => read(c, p + 1)));
    const facts = { job: "2", run: "1", at: "2026-01-01T00:00:00Z", cpu: "AMD EPYC 7763 64-Core Processor", node: "v26.0.0" };
    const made = compilerJob({ ...facts, lines: ["a line of another step", ...lines] });
    expect(made).toMatchObject(facts);
    expect(Object.keys(made?.cases ?? {})).toEqual([...derived]);
    expect(made?.cases["life"]?.[1]).toEqual([2, 1.25, 0.98, 1.02]);
    expect(compilerJob({ ...facts, lines: lines.slice(1) })).toBeUndefined();
  });

  it("COMPILE.MODULE.DISPATCH.SPEED COMPILE.DEFAULT.SPEED: keeps the rule of each case with no jobs, and its check (b) as a record only", () => {
    expect(RULE_CASES).toEqual(["walk", "schema", "default"]);
    expect(LIMITS.walk).toEqual({ other: { limit: 1, slow: 1 } });
    // The module of the schema roll-up takes at most 0.6 of the time of the interpreter.
    expect(LIMITS.schema).toEqual({ other: { limit: 0.6, slow: 0.6 } });
    // An evaluation on the default path takes at most 0.25 of the time of tier 1.
    expect(LIMITS.default).toEqual({ other: { limit: 0.25, slow: 0.25 } });
  });
});

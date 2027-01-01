import { cpuEntry, processLimits, processVerdict, type MixedRule, type ProcessLimits, type ProcessRead } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MINIMUM, modelKey } from "../../core/bench/limit-rows.ts";
import { caughtOf, caseOf, compilerJob, deriveCase, DERIVED as derived, groupCap, K, OTHER_RULES, otherCheck, otherChecks, OWN_JOBS, readJobs, readsOf, SHARED_JOBS, TWO_MODES, type LimitJob, type OtherRules, type Read } from "./derive-limits.ts";
import { LIMITS, RULE_CASES, type LimitCase } from "./gate-limits.ts";
import { readLine } from "./gate-reads.ts";

/** The file with the programs of two cases of `gate.ts`, from the folder of this test. */
const PROGRAMS = "../../core/bench/programs.ts";
const jobs = readJobs();
/** The jobs that give the limits of each case. Most cases have the jobs of `limit-jobs.json`. */
const jobsOf = new Map(derived.map((c) => [c, OWN_JOBS[c] === undefined ? jobs : readJobs(c)]));
/** This function gives the jobs that give the limits of the case `c`. */
const jobsFor = (c: LimitCase): readonly LimitJob[] => jobsOf.get(c) ?? [];
/** The title of each derived case, as `gate.ts` prints it. */
const TITLES: Readonly<Partial<Record<LimitCase, string>>> = {
  nearest: "the nearest other box, at each of 60 keys",
  life: "one step of the Game of Life on a 16 by 16 grid",
  linked: "the radial module of ireko, a full ring of 12 children, linked",
  nested: "the radial module of ireko, a full ring of 60 children, nested",
  tree: "a tree module, the team and the depth of each of 1000 nodes",
  shapes: "the shapes module of ireko, a tree of 1111 nodes",
  shapesPlain: "the shapes module of ireko with plain lists, a tree of 1111 nodes",
  share: "the share of each value in the total",
};
/** The titles of the cases of `gate.ts` with a rule, and of a variant. They are not derived cases. */
const OTHER_TITLES: readonly string[] = [
  "the schema roll-up of 20 documents of 30 fields, against the interpreter",
  "the nearest other box on the default path, against tier 1",
  "the radial module of ireko, a full ring of 60 children, nested, ablation hand sum",
];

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

/** This function counts the outcomes of the shapes case of some jobs with the limits of their CPU models, when each ratio is `change` times larger. */
function shapesOutcomes(of: readonly LimitJob[], change = 1): Readonly<Record<string, number>> {
  const all = of.map((j) => {
    const reads = readsOf(j, "shapes").reads.map((r) => ({ ...r, ratio: r.ratio * change }));
    return processVerdict(reads, { k: K, limits: cpuEntry<ProcessLimits>(LIMITS.shapes, j.cpu).value }).cases[0]?.outcome ?? "none";
  });
  return Object.fromEntries([...Map.groupBy(all, (o) => o)].map(([outcome, same]) => [outcome, same.length]));
}

/** The linked reads of the nightly jobs on the 9V74 that did not give the limits. */
const heldOut = (JSON.parse(readFileSync(new URL("held-out-jobs.json", import.meta.url), "utf8")) as { readonly jobs: readonly { readonly run: string; readonly reads: readonly Read[] }[] }).jobs;

/** This function gives the outcome of each held-out job with the limits `limits`, when each ratio is `change` times larger. */
const heldOutcomes = (limits: ProcessLimits, change: number): readonly (string | undefined)[] =>
  heldOut.map(({ reads }) => {
    const changed = reads.map(([p, ratio, low, high]): ProcessRead => ({ process: `p${String(p)}`, case: "linked", ratio: ratio * change, aa: [low, high] }));
    return processVerdict(changed, { k: K, limits }).cases[0]?.outcome;
  });

/** The jobs of `limit-jobs.json` with reads of `shapes`. They measured the module before its gain. */
const earlier = jobs.filter((j) => j.cases["shapes"] !== undefined);

/** The held-out check of `other` in each case, for any rules. This study reads `limit-jobs.json` and its caps in each case, also in `shapes`. */
const checksOf = derived.map((c) => otherChecks(earlier, c, groupCap));

/** This function gives the held-out check of `other` with some rules: the good jobs of each case that fail, and the median smallest regression caught in percent. */
const heldOutRow = (rules: OtherRules): { readonly fails: readonly number[]; readonly caught: string } => {
  const checks = checksOf.map((check) => check(rules));
  return { fails: checks.map((check) => check.falseFails), caught: (100 * median(checks.flatMap((check) => check.rows.flatMap((r) => r.caught ?? [])))).toFixed(1) };
};

/** This function gives the count of good held-out jobs that fail with some rules, over all the cases. */
const heldOutFails = (rules: OtherRules): number => heldOutRow(rules).fails.reduce((all, fails) => all + fails, 0);

describe("the limits of the compiler gate", () => {
  it("has the reads of each case of `limit-jobs.json` in each job", () => {
    expect(jobs.length).toBeGreaterThanOrEqual(MINIMUM);
    for (const j of jobs) {
      // A job with no reads of `shapes` is good: `shapes` has a file of its own.
      const cases = new Set([...Object.keys(j.cases), ...Object.keys(OWN_JOBS)]);
      expect({ job: j.job, cases: [...cases].toSorted() }).toEqual({ job: j.job, cases: derived.toSorted() });
      // The reads of each case: at least K of them.
      const short = SHARED_JOBS.filter((c) => (j.cases[c] ?? []).length < K);
      expect({ job: j.job, short }).toEqual({ job: j.job, short: [] });
    }
  });

  it("has an entry for each CPU model with 5 jobs or more, and no entry for another model", () => {
    for (const c of derived) {
      const keys = new Set(Object.keys(LIMITS[c]).filter((k) => k !== "other"));
      const used = new Set<string>();
      for (const [cpu, group] of Map.groupBy(jobsFor(c), (j) => modelKey(j.cpu))) {
        const { model } = cpuEntry<ProcessLimits>(LIMITS[c], group[0]?.cpu ?? cpu);
        // A model with too few jobs takes `other`. A model with enough jobs has its own entry.
        expect({ c, cpu, jobs: group.length, other: model === "other" }).toEqual({ c, cpu, jobs: group.length, other: group.length < MINIMUM });
        if (model !== "other") used.add(model);
      }
      expect({ c, models: [...used].toSorted() }).toEqual({ c, models: [...keys].toSorted() });
    }
  });

  it("gives each entry from its jobs: the noise cap, the limit, the slow line and the largest slow count", () => {
    for (const c of derived) expect({ c, table: LIMITS[c] }).toEqual({ c, table: deriveCase(jobsFor(c), c) });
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

  it("passes each held-out linked job of the 9V74, and fails 14 of 15 after a change of 5 %. One limit fails 5", () => {
    // A job that gave the limits is no proof of them.
    expect(heldOut.filter((h) => jobs.some((j) => j.run === h.run))).toEqual([]);
    const two = LIMITS.linked["9V74"];
    const one: ProcessLimits = { limit: 1.88, slow: 1.88, maxSlow: 3 };
    const count = (limits: ProcessLimits, change: number): number => heldOutcomes(limits, change).filter((o) => o === "beyond").length;
    expect(heldOutcomes(two, 1)).toEqual(heldOut.map(() => "within"));
    expect({ jobs: heldOut.length, two: count(two, 1.05), one: count(one, 1.05) }).toEqual({ jobs: 15, two: 14, one: 5 });
  });

  it("finds two modes in two groups of jobs only", () => {
    // A new group here needs a second set of jobs before it goes into `TWO_MODES`.
    const found = derived.flatMap((c) =>
      Object.entries<ProcessLimits>(LIMITS[c]).flatMap(([model, { noiseCap }]) => {
        const group = jobsFor(c).filter((j) => j.cpu.includes(model)).map((j) => readsOf(j, c));
        const fit = model === "other" ? undefined : processLimits(group, { k: K, minimum: MINIMUM, modes: true, ...(noiseCap === undefined ? {} : { noiseCap }) });
        return fit?.source === "jobs" && fit.limits.modes !== undefined ? [`${c} ${model}`] : [];
      }),
    );
    expect(found).toEqual(["linked 9V74", "tree 6975P-C"]);
  });

  it("puts the difference between two models into the limit of `other`, and not into the limit of a model", () => {
    // One group of jobs is 1.5 times slower than the other. In each group, the medians are the same.
    const two = [1, 2, 3, 4, 5].flatMap((n) => [job(n, "AMD EPYC 7763 64-Core Processor", 1), job(n + 5, "AMD EPYC 9V45 96-Core Processor", 1.5)]);
    const table = deriveCase(two, "nearest");
    expect(Object.keys(table).toSorted()).toEqual(["7763", "9V45", "other"]);
    // A third model can be as far from the slower model as the slower model is from the faster one.
    expect([table["7763"]?.limit, table["9V45"]?.limit, table["other"]?.limit]).toEqual([1, 1.5, 2]);
  });

  it("passes each job that gave the limits of `other`", () => {
    const failed = derived.flatMap((c) =>
      jobsFor(c)
        .filter((j) => j.only !== "model" && processVerdict(readsOf(j, c).reads, { k: K, limits: LIMITS[c].other }).cases[0]?.outcome === "beyond")
        .map((j) => `${c} ${j.job}`),
    );
    expect(failed).toEqual([]);
  });

  it("has the false fails and the smallest regression caught of the rules of `other`, with each CPU model held out", () => {
    expect(derived).toEqual(["nearest", "life", "linked", "nested", "tree", "shapes", "share"]);
    // Each number of `fails` is out of 20 good jobs. A smaller value of `caught` is better.
    expect(heldOutRow(OTHER_RULES)).toEqual({ fails: [0, 0, 0, 0, 0, 0, 1], caught: "15.4" });
    expect(heldOutRow({ limit: "range", slow: "range" })).toEqual({ fails: [0, 0, 1, 0, 0, 0, 1], caught: "14.2" });
    expect(heldOutRow({ limit: "between", slow: "between" })).toEqual({ fails: [0, 1, 1, 0, 0, 0, 1], caught: "13.0" });
    expect(heldOutRow({ limit: "within", slow: "range" })).toEqual({ fails: [1, 0, 2, 5, 0, 0, 1], caught: "10.1" });
    expect(heldOutRow({ limit: "within", slow: "within" })).toEqual({ fails: [1, 1, 4, 5, 0, 0, 1], caught: "8.3" });
  });

  it("takes rules for `other` that no pair of rules beats in the count of good held-out jobs that fail", () => {
    const mixed: readonly MixedRule[] = ["range", "between", "within", "between-and-within"];
    const pairs = mixed.flatMap((limit) => mixed.map((slow) => ({ limit, slow, fails: heldOutFails({ limit, slow }), caught: heldOutRow({ limit, slow }).caught })));
    const fewest = Math.min(...pairs.map((p) => p.fails));
    expect(heldOutFails(OTHER_RULES)).toBe(fewest);
    // Two pairs of different rules have the same count and catch a little more. Of the pairs with one rule, only the rule in use has it.
    expect(pairs.filter((p) => p.fails === fewest)).toEqual([
      { limit: "range", slow: "between-and-within", fails: 1, caught: "15.0" },
      { limit: "between", slow: "between-and-within", fails: 1, caught: "14.2" },
      { ...OTHER_RULES, fails: 1, caught: "15.4" },
    ]);
  });

  it("counts the jobs of a held-out model with no limits, when the other models have too few jobs", () => {
    const few = [1, 2, 3, 4, 5].map((n) => job(n, "AMD EPYC 7763 64-Core Processor", 1));
    const check = otherCheck([...few, job(6, "AMD EPYC 9V45 96-Core Processor", 1)], "nearest");
    // Without the 7763, one job is left. Without the 9V45, 5 jobs are left.
    expect({ none: check.none, jobs: check.jobs }).toEqual({ none: 5, jobs: 1 });
  });

  it("gives the smallest regression that a row catches: the change that fails half of its jobs", () => {
    // Each job has the median 1, so a limit of 1.2 fails each of them after a change of more than 20 %.
    const five = [1, 2, 3, 4, 5].map((n) => job(n, "AMD EPYC 7763 64-Core Processor", 1));
    const slower = [6, 7, 8, 9, 10].map((n) => job(n, "AMD EPYC 9V45 96-Core Processor", 1.5));
    expect(caughtOf([...five, ...slower], "nearest", "7763", { limit: 1.2, slow: 1.2 })).toBeCloseTo(0.2, 10);
    expect(caughtOf([...five, ...slower], "nearest", "9V45", { limit: 1.8, slow: 1.8 })).toBeCloseTo(0.2, 10);
    // The check of rigor-bench reads limits with one mode only.
    expect(caughtOf(jobs, "linked", "9V74", LIMITS.linked["9V74"])).toBeUndefined();
  });

  it("reads a job from the lines of its log, and refuses a log with too few reads", () => {
    const limits = { model: "other", value: { limit: 2 } };
    // In the log of a job, the case `share` comes after the cases with a rule.
    const titles = [...derived.filter((c) => c !== "share").map((c) => TITLES[c]), ...OTHER_TITLES, TITLES.share];
    const read = (c: number, p: number): string => `  c${String(c)} p${String(p)} ${readLine({ case: titles[c] ?? "", ratio: 1 + c / 8, aa: [0.98, 1.02], tier: 2, fallbacks: 0, limits })}`;
    const lines = titles.flatMap((_, c) => Array.from({ length: K }, (__, p) => read(c, p + 1)));
    const facts = { job: "2", run: "1", at: "2026-01-01T00:00:00Z", cpu: "AMD EPYC 7763 64-Core Processor", node: "v26.0.0" };
    const made = compilerJob({ ...facts, lines: ["a line of another step", ...lines] });
    expect(made).toMatchObject(facts);
    expect(Object.keys(made?.cases ?? {})).toEqual([...derived]);
    expect(made?.cases["life"]?.[1]).toEqual([2, 1.125, 0.98, 1.02]);
    expect(derived.map((c) => made?.cases[c]?.length)).toEqual(derived.map(() => K));
    expect(made?.cases["share"]?.[0]?.[1]).toBe(1 + (titles.length - 1) / 8);
    expect(compilerJob({ ...facts, lines: lines.slice(1) })).toBeUndefined();
    // A file of one case takes its reads only, also from a log that has no full reads of another case.
    expect(Object.keys(compilerJob({ ...facts, lines: lines.slice(1) }, ["shapes"])?.cases ?? {})).toEqual(["shapes"]);
  });

  it("finds the case of each title, and no case for the title of a rule or of a variant", () => {
    expect(Object.values(TITLES).map((title) => caseOf(title))).toEqual(Object.keys(TITLES));
    expect(OTHER_TITLES.map((title) => caseOf(title))).toEqual(OTHER_TITLES.map(() => undefined));
  });

  it("knows the titles that the gate prints", () => {
    // The start of each title, up to its first comma or number, is in the source of the gate. The rest can come from a value.
    const source = ["gate.ts", PROGRAMS].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
    const starts = Object.values(TITLES).map((title) => /^[^,\d]+/u.exec(title)?.[0].replace(" with plain lists", "") ?? "");
    expect(starts.filter((start) => start === "" || !source.includes(start.trimEnd()))).toEqual([]);
    expect(source).toContain('" with plain lists"');
  });

  it("COMPILE.MODULE.SHEET.SPEED: holds the shapes module at 1.4 times the hand code or less on each CPU model, and fails the module of 2026-12-20", () => {
    for (const [model, { limit, slow }] of Object.entries<ProcessLimits>(LIMITS.shapes)) expect({ model, limit: limit <= 1.4, slow: (slow ?? limit) <= 1.4 }).toEqual({ model, limit: true, slow: true });
    const own = jobsFor("shapes");
    expect(new Set(own.map((j) => modelKey(j.cpu))).size).toBe(6);
    // No read of these jobs is out because of its noise, so 11 processes decide each job.
    expect(shapesOutcomes(own)).toEqual({ within: 13 });
    // The reads of `limit-jobs.json` end on 2026-12-20. With the earlier limits, each of these jobs passed.
    expect(shapesOutcomes(earlier)).toEqual({ beyond: 40 });
    expect(shapesOutcomes(own, 1.4)).toEqual({ beyond: 13 });
    // The record of the module with plain lists, next to the goal of 1.4.
    const plain = own.map((j) => processVerdict(readsOf(j, "shapesPlain").reads, { k: K, limits: LIMITS.shapesPlain.other }).cases[0]?.outcome);
    expect(plain).toEqual(own.map(() => "within"));
  });

  it("fails no good job of `shapes` when its CPU model gives no reads to `other`", () => {
    const check = otherCheck(jobsFor("shapes"), "shapes");
    expect({ fails: check.falseFails, jobs: check.jobs, none: check.none }).toEqual({ fails: 0, jobs: 13, none: 0 });
  });

  it("COMPILE.MODULE.DISPATCH.SPEED COMPILE.DEFAULT.SPEED COMPILE.MODULE.SHEET.SPEED: keeps the rule of each case with no jobs, and its check (b) as a record only", () => {
    expect(RULE_CASES).toEqual(["walk", "schema", "default", "shapesPlain"]);
    expect(LIMITS.walk).toEqual({ other: { limit: 1, slow: 1 } });
    // The module of the schema roll-up takes at most 0.6 of the time of the interpreter.
    expect(LIMITS.schema).toEqual({ other: { limit: 0.6, slow: 0.6 } });
    // An evaluation on the default path takes at most 0.25 of the time of tier 1.
    expect(LIMITS.default).toEqual({ other: { limit: 0.25, slow: 0.25 } });
    // The shapes module takes at most 1.4 times the time of the hand code when both give arrays of bands.
    expect(LIMITS.shapesPlain).toEqual({ other: { limit: 1.4, slow: 1.4 } });
  });
});

import { app, ref, space } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { corpusCases, readCorpora, type Corpus } from "./corpus.ts";
import { measureShare, type ShareCase } from "./fallback-share.ts";
import { defaultRuns, publicRows, readRecord, RECORD_SCALE, RECORD_SEED } from "./share-record.ts";

const UPDATE = "start `pnpm --filter @vex/pilots run share-record` to write the record again";

describe("the record of the share of tier 2 (CORPUSGATE)", async () => {
  const record = readRecord();
  const rows = await publicRows();

  it("keeps the inputs of the public rows", () => {
    expect([record.seed, record.scale]).toStrictEqual([RECORD_SEED, RECORD_SCALE]);
  });

  it("gives no share that is lower than its record", () => {
    for (const row of rows) {
      const old = record.rows.find((r) => r.source === row.source);
      expect(old, `the record has no row "${row.source}": ${UPDATE}`).toBeDefined();
      expect(old?.ci, `the row "${row.source}" is public`).toBeUndefined();
      // A higher share passes. Write the record again, so that the record keeps the gain.
      expect(row.programShare, `the program share of "${row.source}" is lower than its record`).toBeGreaterThanOrEqual(old?.programShare ?? 1);
      expect(row.defaultShare, `the share of "${row.source}" on the default path is lower than its record`).toBeGreaterThanOrEqual(old?.defaultShare ?? 1);
      // Each new site of a fallback needs a new record, so a reviewer sees the reason.
      const sites = new Set(old?.fallbackSites?.map((s) => s.reason));
      expect(row.fallbackSites?.filter((s) => !sites.has(s.reason)), `a new site of a fallback in "${row.source}": ${UPDATE}`).toEqual([]);
      expect(row.valueShare, `the value share of "${row.source}" is lower than its record`).toBeGreaterThanOrEqual(old?.valueShare ?? 1);
    }
  });

  it("computes each public row of the record again", () => {
    const sources = new Set(rows.map((r) => r.source));
    const local = record.rows.filter((r) => r.ci === false);
    for (const old of record.rows.filter((r) => r.ci !== false)) expect(sources.has(old.source), `no source "${old.source}": ${UPDATE}`).toBe(true);
    for (const old of local) expect(old.note, `the row "${old.source}" tells where it was measured`).toBeTypeOf("string");
  });
});

describe("COMPILE.DEFAULT: the runs of tier 2 on the default path", () => {
  const cases: ShareCase[] = [
    {
      name: "add",
      run: (meter) => {
        const rows = space.array([{ n: 1 }, { n: 2 }]);
        const e = app("add", ref("n"), ref("n"));
        const options = { domains: [NumDomain] };
        for (let i = 0; i < 5; i++) for (const origin of rows.keys) meter.program("add", e, options).run({ space: rows, origin });
        // Another object of options makes a new program, as in `evaluate`.
        meter.program("add", e, { domains: [NumDomain] }).run({ space: rows, origin: "0" });
      },
    },
  ];

  it("counts a run in tier 1 before the load, and one program for each expression and its options", async () => {
    expect(await defaultRuns(cases, 3)).toEqual({ runs: 11, tier2: 7 });
    expect(await defaultRuns(cases, 0)).toEqual({ runs: 11, tier2: 11 });
    expect(await defaultRuns(cases)).toEqual({ runs: 11, tier2: 0 });
    expect(await defaultRuns([])).toEqual({ runs: 0, tier2: 0 });
  });
});

describe("the cases of a corpus", () => {
  const corpus: Corpus = {
    source: "test",
    programs: [
      {
        name: "subtree-sum",
        why: "It adds the weight of each node to the weights of its descendants.",
        program: { tag: "app", op: "add", args: [{ tag: "ref", path: ["w"] }, { tag: "app", op: "sum", args: [{ tag: "each", axis: { t: "descendants" }, body: { tag: "ref", path: ["w"] } }] }] },
        space: { kind: "tree", records: { r: { w: 1 }, a: { w: 2 }, b: { w: 3 } }, parents: { r: null, a: "r", b: "r" } },
      },
      {
        name: "add-k",
        why: "It adds the variable k to the field n, at one origin.",
        program: '{"tag":"app","op":"add","args":[{"tag":"ref","path":["n"]},{"tag":"var","name":"k"}]}',
        space: { kind: "array", records: [{ n: 1 }, { n: 2 }] },
        vars: { k: 3 },
        origins: ["1"],
      },
      { name: "tier-only", why: "It has no space, so only its tier counts.", program: { tag: "lit", value: 1 } },
    ],
  };

  it("runs each program at each origin, as the tool vex_evaluate does", async () => {
    const report = await measureShare(corpusCases(corpus));
    expect(report.skipped).toStrictEqual([]);
    expect(report.programs.map((p) => [p.name, p.tier, p.runs, p.values])).toStrictEqual([
      ["subtree-sum", 2, 3, 3],
      ["add-k", 2, 1, 1],
      ["tier-only", 2, 0, 0],
    ]);
    expect(report.totals.valueShare).toBe(1);
  });

  it("puts a program that does not parse in the skipped programs", async () => {
    const report = await measureShare(corpusCases({ source: "bad", programs: [{ name: "bad", why: "It does not parse.", program: { tag: "nope" } }] }));
    expect(report.skipped.map((s) => s.name)).toStrictEqual(["bad"]);
  });

  it("reads no corpus from a missing folder", () => {
    expect(readCorpora(new URL("./no-such-folder/", import.meta.url))).toStrictEqual([]);
  });
});

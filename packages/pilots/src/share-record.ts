/// <reference types="node" />
/**
 * The record of the share of tier 2 for each source of programs (roadmap item CORPUSGATE). The file `share-record.json`
 * of this package keeps the record. A test computes the public rows again, and it fails when a share is lower than its
 * record. The script `bench/share-record.ts` writes the public rows again.
 */
import type { Expr, Program } from "@mark1russell7/vex";
import { DEFAULT_AFTER, tiered, type GenerateOptions } from "@mark1russell7/vex-compiler";
import { readFileSync } from "node:fs";
import { corpusCases, readCorpora, type Corpus } from "./corpus.ts";
import { pilotCases, sheetCases } from "./fallback-cases.ts";
import { measureShare, type ReasonCount, type ShareCase } from "./fallback-share.ts";

/** The seed of the random inputs of the pilots in the record. */
export const RECORD_SEED = 1;
/** The factor for the number of random inputs of the pilots in the record. The value 1 gives the runs of their tests, in less than 1 second. */
export const RECORD_SCALE = 1;

/** One row of the record: the counts of one source of programs. */
export interface ShareRow {
  readonly source: string;
  readonly programs: number;
  readonly tier2: number;
  readonly programShare: number;
  readonly runs: number;
  readonly valueRuns: number;
  readonly tier2ValueRuns: number;
  readonly valueShare: number;
  readonly tier1Reasons: readonly ReasonCount[];
  /** The site of each run where tier 1 gave the value of a program of tier 2, by count. A row with `ci: false` can have none. */
  readonly fallbackSites?: readonly ReasonCount[];
  /** The runs that tier 2 finished on the default path (COMPILE.DEFAULT), where a program first has `DEFAULT_AFTER` runs in tier 1. */
  readonly defaultTier2Runs?: number;
  /** The runs of tier 2 on the default path divided by the runs. */
  readonly defaultShare?: number;
  /** The value `false` marks a row that CI does not compute: a private source, measured on a local computer. */
  readonly ci?: false;
  /** A note on the row. */
  readonly note?: string;
}

/** The record: the inputs of the public rows, and the rows. */
export interface ShareRecord {
  readonly seed: number;
  readonly scale: number;
  readonly rows: readonly ShareRow[];
}

/** The file of the record. */
export const RECORD_FILE: URL = new URL("../share-record.json", import.meta.url);

/** This function reads the record. */
export function readRecord(file: URL = RECORD_FILE): ShareRecord {
  return JSON.parse(readFileSync(file, "utf8")) as ShareRecord;
}

/**
 * This function counts the runs of the cases on the default path, and the runs that tier 2 finished. A program compiles
 * one time for each expression and its options, as the cache of `evaluate` does.
 */
export async function defaultRuns(cases: readonly ShareCase[], after: number = DEFAULT_AFTER): Promise<{ readonly runs: number; readonly tier2: number }> {
  const counts = { runs: 0, tier2: 0 };
  const made = new Map<Expr, { readonly options: GenerateOptions; readonly program: Program }>();
  const compile = (source: Expr, options: GenerateOptions): Program => {
    const hit = made.get(source);
    if (hit !== undefined && (["domains", "fns", "extensions", "maxStep"] as const).every((k) => hit.options[k] === options[k])) return hit.program;
    const p = tiered(source, { ...options, after });
    const program: Program = {
      expr: p.expr,
      run(r) {
        const before = p.stats.fallbacks;
        const result = p.run(r);
        counts.runs++;
        if (p.tier === 2 && p.stats.fallbacks === before) counts.tier2++;
        return result;
      },
      explain: (r) => p.explain(r),
    };
    made.set(source, { options, program });
    return program;
  };
  for (const c of cases) await c.run({ program: (_name, source, options = {}) => compile(source, options), compiler: () => compile });
  return counts;
}

/** This function measures the cases of one source, and it gives its row. A case that throws makes an error. */
export async function shareRow(source: string, cases: readonly ShareCase[]): Promise<ShareRow> {
  const report = await measureShare(cases, { sites: true });
  if (report.skipped.length > 0) throw new Error(`${source}: a case threw: ${report.skipped.map((s) => `${s.name}: ${s.reason}`).join("; ")}`);
  const t = report.totals;
  const onDefault = await defaultRuns(cases);
  return {
    source,
    programs: t.programs,
    tier2: t.tier2,
    programShare: t.programShare,
    runs: t.runs,
    valueRuns: t.valueRuns,
    tier2ValueRuns: t.tier2ValueRuns,
    valueShare: t.valueShare,
    tier1Reasons: t.tier1Reasons,
    fallbackSites: (t.valueSites ?? []).map(({ reason, count }) => ({ reason, count })),
    defaultTier2Runs: onDefault.tier2,
    defaultShare: onDefault.runs === 0 ? 0 : onDefault.tier2 / onDefault.runs,
  };
}

/** This function computes the public rows: the pilots, the example sheets, and each corpus file. */
export async function publicRows(corpora: readonly Corpus[] = readCorpora()): Promise<ShareRow[]> {
  return [
    await shareRow("pilots", pilotCases({ seed: RECORD_SEED, scale: RECORD_SCALE })),
    await shareRow("example sheets", sheetCases()),
    ...(await Promise.all(corpora.map((c) => shareRow(c.source, corpusCases(c))))),
  ];
}

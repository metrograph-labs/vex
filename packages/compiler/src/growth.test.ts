/**
 * The rule of the gate of the growth of a compile (COMPILE.GROWTH). The gate `bench/growth.ts` runs in the speed gate, and
 * this file tests its rule and the sizes of its shapes.
 */
import { MAX_NESTING, nestingOf } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import { gateRecordOutcome, gateRows } from "@mark1russell7/rigor-bench";
import { describe, expect, it, vi } from "vitest";
import { BYTES_LIMIT, bytesFlipReadsRed, bytesUnread, exponent, exponentsOf, GROWTH_READS, GROWTH_SHAPES, loadExponentOf, READ_MARGIN, shapeRecordCases, shapeVerdict, SOURCE_TIME_LIMIT, sourceRecordCases, sourceVerdict, TIME_LIMIT, timeRead, timeText, worstRead, type GrowthRow, type GrowthShape } from "../test/growth.ts";
import type * as Module from "./module.ts";
import { emitModule } from "./module.ts";
import { MAX_PLACES, placesOf } from "./unshared.ts";

const OPTIONS = { domains: [NumDomain, BoolDomain, TextDomain], schema: { fields: { n: "number" } } } as const;
const SHAPE: GrowthShape = { name: "s", make: () => ({ tag: "lit", value: 0 }), small: 1, large: 2, source: { bytes: 1.04 } };
const row = (places: number, ms: number | undefined, bytes: number | undefined): GrowthRow => ({ shape: "s", levels: places, places, ms, bytes });
/** A row of the source: `ms` is the time of `generate`, and `loadMs` is the time of `load`. */
const sourceRow = (places: number, ms: number, loadMs: number, bytes: number): GrowthRow => ({ ...row(places, ms, bytes), loadMs });
const HELD: GrowthShape = { ...SHAPE, source: { bytes: 1.04, generate: 1.1, why: "a reason" } };
const LOAD_HELD: GrowthShape = { ...SHAPE, source: { bytes: 1.04, load: 1.1, why: "a reason" } };

/** This function gives the count of the repeats of `generate` in the flip of the gate: one for each 8 levels. */
const repeats = (levels: number): number => Math.max(1, Math.floor(levels / 8));

describe("COMPILE.GROWTH", () => {
  it.each(GROWTH_SHAPES.map((s) => [s.name, s] as const))("COMPILE.GROWTH: the sizes of %s are legal, and they print", async (_name, shape) => {
    const large = JSON.parse(JSON.stringify(shape.make(shape.large))) as ReturnType<GrowthShape["make"]>;
    const small = shape.make(shape.small);
    expect(nestingOf(large)).toBeLessThanOrEqual(MAX_NESTING);
    expect(placesOf([large])).toBeLessThanOrEqual(MAX_PLACES);
    // The gates of the test setup read the small size. The bench reads the names of the large size, and the gate of the keys does not read it.
    const printer = await vi.importActual<typeof Module>("./module.ts");
    expect(printer.emitModule(large, OPTIONS).ok).toBe(true);
    expect(emitModule(small, OPTIONS).ok).toBe(true);
    expect(placesOf([small])).toBeLessThan(placesOf([large]));
  });

  it("COMPILE.GROWTH: a shape with a limit of its own states the reason", () => {
    expect(GROWTH_SHAPES.filter((s) => (s.time !== undefined || s.bytes !== undefined) && s.why === undefined)).toStrictEqual([]);
  });

  it("COMPILE.GROWTH: the exponent is 1 for a linear growth and 2 for a quadratic growth", () => {
    expect(exponent(10, 40, 100, 400)).toBeCloseTo(1);
    expect(exponent(10, 160, 100, 400)).toBeCloseTo(2);
  });

  it("COMPILE.GROWTH: a linear shape has no fault, and a quadratic shape fails on its time and on its bytes", () => {
    expect(shapeVerdict(SHAPE, row(100, 10, 1000), row(400, 40, 4000))).toStrictEqual({ faults: [], unread: [], time: timeRead([10], [40], 100, 400, TIME_LIMIT) });
    expect(shapeVerdict(SHAPE, row(100, 10, 1000), row(400, 160, 4000)).faults).toStrictEqual([`s has a time exponent of 2.00 (2.00 to 2.00 in 1 pair), and the limit is ${String(TIME_LIMIT)}`]);
    expect(shapeVerdict(SHAPE, row(100, 10, 1000), row(400, 40, 16_000)).faults).toStrictEqual([`s has a bytes exponent of 2.00, and the limit is ${String(BYTES_LIMIT)}`]);
  });

  it("COMPILE.GROWTH: a limit of a shape replaces the limit of the gate", () => {
    const own: GrowthShape = { ...SHAPE, time: 2, bytes: 2, why: "a reason" };
    expect(shapeVerdict(own, row(100, 10, 1000), row(400, 150, 16_000)).faults).toStrictEqual([]);
    expect(shapeVerdict(own, row(100, 10, 1000), row(400, 170, 16_000)).faults).toStrictEqual(["s has a time exponent of 2.04 (2.04 to 2.04 in 1 pair), and the limit is 2"]);
  });

  it("COMPILE.GROWTH: a size with no result is a fault", () => {
    expect(shapeVerdict(SHAPE, row(100, undefined, 1000), row(400, 40, 4000)).faults).toStrictEqual(["s has a size with no result"]);
    expect(shapeVerdict(SHAPE, row(100, 10, 1000), row(400, 40, undefined)).faults).toStrictEqual(["s has a size with no result"]);
    expect(exponentsOf(row(100, 10, undefined), row(400, 40, 4000))).toBeUndefined();
  });
});

/** This function gives the outcome that a record must have for the faults and the no reads of a verdict. */
const expected = (v: { readonly faults: readonly string[]; readonly unread: readonly string[] }, unread = false): string => (v.faults.length > 0 ? "block" : v.unread.length > 0 || unread ? "no read" : "pass");

describe("COMPILE.GROWTH: the rows of the record", () => {
  const times = [undefined, 10, 40, 160];
  const sizes = [undefined, 1000, 4000, 4080, 4400, 16_000];

  it("COMPILE.GROWTH: the record of a shape has the outcome of its verdict, for each mix of times and bytes", () => {
    const seen = new Set<string>();
    for (const ms of times) {
      for (const bytes of sizes) {
        const [small, large] = [row(100, 10, 1000), row(400, ms, bytes)];
        const outcome = gateRecordOutcome(shapeRecordCases(SHAPE, small, large, 0));
        expect(outcome, `${String(ms)} ms, ${String(bytes)} bytes`).toBe(expected(shapeVerdict(SHAPE, small, large)));
        seen.add(outcome);
      }
    }
    expect(seen).toEqual(new Set(["block", "pass"]));
    expect(shapeRecordCases(SHAPE, row(100, 10, 1000), row(400, 40, 4000), 0).map((c) => [c.case, c.outcome])).toEqual([["s time", "within"], ["s bytes", "within"], ["s names", "within"]]);
  });

  it("COMPILE.GROWTH: an interval that holds the limit is a no read, and a fault of a name is a block", () => {
    const [small, large] = [sampled(NOISY.placesSmall, NOISY.small, NOISY.placesSmall), sampled(NOISY.placesLarge, NOISY.large, NOISY.placesLarge)];
    expect(shapeVerdict(SHAPE, small, large).unread).toHaveLength(1);
    expect(gateRecordOutcome(shapeRecordCases(SHAPE, small, large, 0))).toBe("no read");
    for (const names of [1, -1]) expect(gateRecordOutcome(shapeRecordCases(SHAPE, row(100, 10, 1000), row(400, 40, 4000), names))).toBe("block");
  });

  it("COMPILE.SOURCE.SIZE: the record of a source has the outcome of its verdict, and a time that is report only has no row", () => {
    for (const shape of [SHAPE, HELD, LOAD_HELD]) {
      for (const [ms, loadMs] of [[40, 40], [160, 40], [40, 160]] as const) {
        for (const bytes of [4000, 4400, 16_000]) {
          const [small, large] = [sourceRow(100, 10, 10, 1000), sourceRow(400, ms, loadMs, bytes)];
          // A limit that does not find 5 % more bytes fails the gate. In the record, a catch that finds nothing is a no read.
          expect(gateRecordOutcome(sourceRecordCases(shape, small, large))).toBe(expected(sourceVerdict(shape, small, large), !bytesFlipReadsRed(shape, small, large)));
          const unsure = { ...large, sameBytes: false };
          expect(gateRecordOutcome(sourceRecordCases(shape, small, unsure))).toBe(expected(sourceVerdict(shape, small, unsure), true));
        }
      }
    }
    expect(gateRecordOutcome(sourceRecordCases(LOAD_HELD, row(100, 10, 1000), row(400, 40, 4000)))).toBe("block");
    expect(gateRecordOutcome(sourceRecordCases(SHAPE, row(100, 10, 1000), row(400, 40, undefined)))).toBe("block");
    expect(sourceRecordCases(SHAPE, sourceRow(100, 10, 10, 1000), sourceRow(400, 160, 160, 4000)).map((c) => c.case)).toEqual(["s source bytes", "s source with 5 % more bytes"]);
  });

  it("COMPILE.SOURCE.SIZE: the row with more bytes is no row of the gate, and a limit that does not find it gives a no read", () => {
    const [small, large] = [sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 40, 4000)];
    expect(bytesFlipReadsRed(SHAPE, small, large)).toBe(false);
    expect(gateRecordOutcome(sourceRecordCases(SHAPE, small, large))).toBe("no read");
    const tight: GrowthShape = { ...SHAPE, source: { bytes: 1.01 } };
    expect(bytesFlipReadsRed(tight, small, large)).toBe(true);
    expect(gateRecordOutcome(sourceRecordCases(tight, small, large))).toBe("pass");
    expect(gateRows({ cases: sourceRecordCases(tight, small, large) }).map((c) => c.case)).toEqual(["s source bytes"]);
  });
});

/** The times of `wideorigin` in job 3 of CI run 43632190156, on the AMD EPYC 9V45. The other 4 jobs of that run read 0.96 to 0.98. */
const NOISY = { small: [64.7, 64.0, 65.9, 79.4, 71.9], large: [289.1, 305.7, 330.4, 307.6, 308.4], placesSmall: 8081, placesLarge: 32_321 } as const;
/** This function gives the median of a list with an odd count. */
const middle = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
/** This function gives a row with the times of its processes. Bytes equal to the places give a bytes exponent of exactly 1. */
const sampled = (places: number, samples: readonly number[], bytes: number): GrowthRow => ({ ...row(places, middle(samples), bytes), samples });

describe("COMPILE.GROWTH.NOISE", () => {
  it("COMPILE.GROWTH.NOISE: the noisy read of wideorigin in run 43632190156 has no read, where the exponent of the medians failed it", () => {
    const read = timeRead(NOISY.small, NOISY.large, NOISY.placesSmall, NOISY.placesLarge, TIME_LIMIT);
    expect(read?.outcome).toBe("cannot decide");
    expect(read?.low).toBeLessThan(TIME_LIMIT);
    expect(read?.high).toBeGreaterThan(TIME_LIMIT);
    // The rule before this one compared the exponent of the two medians with the limit, so this read failed the gate.
    expect(exponent(middle(NOISY.small), middle(NOISY.large), NOISY.placesSmall, NOISY.placesLarge)).toBeGreaterThan(TIME_LIMIT);
    const verdict = shapeVerdict(SHAPE, sampled(NOISY.placesSmall, NOISY.small, NOISY.placesSmall), sampled(NOISY.placesLarge, NOISY.large, NOISY.placesLarge));
    expect(verdict.faults).toStrictEqual([]);
    expect(verdict.time).toStrictEqual(read);
    expect(verdict.unread).toStrictEqual([`s has a time exponent of ${read === undefined ? "none" : timeText(read)}, and the limit is ${String(TIME_LIMIT)}, so the time has no read`]);
  });

  it("COMPILE.GROWTH.NOISE: pairs that all grow under the limit pass, and pairs that all grow over the limit fail", () => {
    const small = [10, 11, 10.5, 9.8, 10.2];
    expect(timeRead(small, small.map((x, i) => x * 4 * (1 + i / 100)), 100, 400, TIME_LIMIT)?.outcome).toBe("within");
    const over = small.map((x, i) => x * 4 ** (1.25 + i / 100));
    expect(timeRead(small, over, 100, 400, TIME_LIMIT)?.outcome).toBe("beyond");
    expect(shapeVerdict(SHAPE, sampled(100, small, 1000), sampled(400, over, 4000))).toMatchObject({ faults: [expect.stringMatching(/^s has a time exponent of 1\.2\d \(1\.25 to 1\.29 in 5 pairs\), and the limit is 1\.1$/)], unread: [] });
  });

  it("COMPILE.GROWTH.NOISE: a pair is process i of each size, so the order of the processes counts", () => {
    // A runner that slows down over the read: each pair grows by 4, so each pair reads linear.
    const small = [10, 20, 30, 40, 50];
    const large = small.map((x) => x * 4);
    expect(timeRead(small, large, 100, 400, TIME_LIMIT)?.outcome).toBe("within");
    // The same times with the large size in the reverse order have the same medians, and their pairs cannot decide.
    expect(timeRead(small, large.toReversed(), 100, 400, TIME_LIMIT)?.outcome).toBe("cannot decide");
  });

  it("COMPILE.GROWTH.NOISE: ten pairs decide a read that five pairs with one slow pair cannot decide", () => {
    const five = { small: [10, 10, 10, 10, 10], large: [40, 41, 39, 40, 60] };
    expect(timeRead(five.small, five.large, 100, 400, TIME_LIMIT)?.outcome).toBe("cannot decide");
    const ten = { small: [...five.small, 10, 10, 10, 10, 10], large: [...five.large, 40, 41, 39, 40, 42] };
    expect(timeRead(ten.small, ten.large, 100, 400, TIME_LIMIT)).toMatchObject({ outcome: "within", pairs: 10 });
  });

  it("COMPILE.GROWTH.NOISE: no pair or a time of 0 gives no read of the times, and a shape with no read of the times is a fault", () => {
    expect(timeRead([], [40], 100, 400, TIME_LIMIT)).toBeUndefined();
    expect(timeRead([0], [40], 100, 400, TIME_LIMIT)).toBeUndefined();
    expect(shapeVerdict(SHAPE, sampled(100, [0], 1000), sampled(400, [40], 4000)).faults).toStrictEqual([`s has a time exponent of none, and the limit is ${String(TIME_LIMIT)}`]);
  });

  it("COMPILE.GROWTH.NOISE: a held time of the source with an interval on its limit has no read, and it does not fail the gate", () => {
    const small = { ...sampled(NOISY.placesSmall, NOISY.small, NOISY.placesSmall), loadMs: middle(NOISY.small), loadSamples: NOISY.small };
    const large = { ...sampled(NOISY.placesLarge, NOISY.large, NOISY.placesLarge), loadMs: middle(NOISY.large), loadSamples: NOISY.large };
    const generate = sourceVerdict(HELD, small, large);
    expect(generate.faults).toStrictEqual([]);
    expect(generate.unread).toStrictEqual([expect.stringMatching(/^source of s has a generate time exponent of .+ in 5 pairs\), and the limit is 1\.1, so the time has no read$/)]);
    const load = sourceVerdict(LOAD_HELD, small, large);
    expect(load.faults).toStrictEqual([]);
    expect(load.unread).toStrictEqual([expect.stringMatching(/^source of s has a load time exponent of .+ in 5 pairs\), and the limit is 1\.1, so the time has no read$/)]);
  });
});

describe("COMPILE.SOURCE.SIZE", () => {
  it("COMPILE.SOURCE.SIZE: a limit of the module does not apply to the source", () => {
    const own: GrowthShape = { ...SHAPE, time: 2, bytes: 2, why: "a reason" };
    expect(sourceVerdict(own, row(100, 10, 1000), row(400, 40, 16_000)).faults).toStrictEqual(["source of s has a bytes exponent of 2.000, and the limit is 1.04"]);
  });

  it("COMPILE.SOURCE.SIZE: a time of generate over the generate limit of a shape fails the gate, and a time under the limit passes", () => {
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 10 * 4 ** 1.05, 40, 4000))).toStrictEqual({ faults: [], notes: [], unread: [] });
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 10 * 4 ** 1.2, 40, 4000))).toStrictEqual({ faults: ["source of s has a generate time exponent of 1.20 (1.20 to 1.20 in 1 pair), and the limit is 1.1"], notes: [], unread: [] });
  });

  it("COMPILE.SOURCE.SIZE: a time of load over the load limit of a shape fails the gate, and a time under the limit passes", () => {
    expect(sourceVerdict(LOAD_HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 10 * 4 ** 1.05, 4000))).toStrictEqual({ faults: [], notes: [], unread: [] });
    expect(sourceVerdict(LOAD_HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 10 * 4 ** 1.2, 4000))).toStrictEqual({ faults: ["source of s has a load time exponent of 1.20 (1.20 to 1.20 in 1 pair), and the limit is 1.1"], notes: [], unread: [] });
    expect(sourceVerdict(LOAD_HELD, sourceRow(100, 10, 10, 1000), row(400, 40, 4000))).toStrictEqual({ faults: ["source of s has a load time exponent of none, and the limit is 1.1"], notes: [], unread: [] });
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 10 * 4 ** 1.2, 4000))).toStrictEqual({ faults: [], notes: [], unread: [] });
  });

  it("COMPILE.SOURCE.SIZE: a time of load over its limit is report only, it names V-089, and it does not fail the gate", () => {
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 160, 4000))).toStrictEqual({ faults: [], notes: [`source of s has a load time exponent of 2.00, and the limit is ${String(SOURCE_TIME_LIMIT)} (V-089)`], unread: [] });
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 10 * 4 ** SOURCE_TIME_LIMIT, 4000)).notes).toStrictEqual([]);
    expect(loadExponentOf(sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 160, 4000))).toBeCloseTo(2);
    expect(loadExponentOf(row(100, 10, 1000), sourceRow(400, 40, 160, 4000))).toBeUndefined();
    expect(sourceVerdict(HELD, row(100, 10, 1000), row(400, 40, 4000))).toStrictEqual({ faults: [], notes: [], unread: [] });
  });

  it("COMPILE.SOURCE.SIZE: a shape with no generate limit has no read, so its time of generate is report only", () => {
    expect(sourceVerdict(SHAPE, sourceRow(100, 10, 10, 1000), sourceRow(400, 10 * 4 ** 1.3, 40, 4000))).toStrictEqual({
      faults: [],
      notes: [`source of s has a generate time exponent of 1.30, and the limit is ${String(SOURCE_TIME_LIMIT)}, and the shape has no read of its own`],
      unread: [],
    });
    expect(sourceVerdict(SHAPE, sourceRow(100, 10, 10, 1000), sourceRow(400, 40, 40, 4000))).toStrictEqual({ faults: [], notes: [], unread: [] });
  });

  it("COMPILE.SOURCE.SIZE: a time of generate over its limit fails the gate when the bytes are report only", () => {
    const differs: GrowthRow = { ...sourceRow(400, 160, 40, 4000), sameBytes: false };
    expect(sourceVerdict(HELD, sourceRow(100, 10, 10, 1000), differs)).toStrictEqual({
      faults: ["source of s has a generate time exponent of 2.00 (2.00 to 2.00 in 1 pair), and the limit is 1.1"],
      notes: ["source of s has different bytes in its processes, so its bytes are report only"],
      unread: [],
    });
  });

  it.each(GROWTH_SHAPES.flatMap((s) => (["generate", "load"] as const).map((part) => [part, s.name, s] as const)))("COMPILE.SOURCE.SIZE: the time limit of %s of %s passes the worst recorded read under the general limit, and it fails a rise of 0.1", (part, name, shape) => {
    const worst = Math.min(worstRead(part, name) ?? Number.NaN, SOURCE_TIME_LIMIT - READ_MARGIN);
    const small = sourceRow(100, 100, 100, 1000);
    const large = (rise: number): GrowthRow => {
      const time = 100 * 4 ** (worst + rise);
      return sourceRow(400, part === "generate" ? time : 100, part === "load" ? time : 100, 1000);
    };
    expect(sourceVerdict(shape, small, large(0))).toStrictEqual({ faults: [], notes: [], unread: [] });
    expect(sourceVerdict(shape, small, large(0.1)).faults).toStrictEqual([expect.stringContaining(`source of ${name} has a ${part} time exponent of`)]);
  });

  it.each(GROWTH_SHAPES.map((s) => [s.name, s] as const))("COMPILE.SOURCE.SIZE: the flip of the gate reads red on the time of generate of %s", (name, shape) => {
    // The clean row has the worst recorded read under the general limit. The rows give the levels as the places, and the bytes stay.
    // The fault of the flip repeats `generate` once for each 8 levels, so the time of the large size grows by the ratio of the repeats.
    const small = sourceRow(shape.small, 100, 100, 1000);
    const clean = sourceRow(shape.large, 100 * (shape.large / shape.small) ** Math.min(worstRead("generate", name) ?? Number.NaN, SOURCE_TIME_LIMIT - READ_MARGIN), 100, 1000);
    const faulted = { ...clean, ms: ((clean.ms ?? 0) * repeats(shape.large)) / repeats(shape.small) };
    expect(sourceVerdict(shape, small, clean).faults).toStrictEqual([]);
    // The doubling shapes have 14 levels at most, so the repeats of the flip do not change them.
    expect(sourceVerdict(shape, small, faulted).faults).toHaveLength(shape.large < 16 ? 0 : 1);
  });

  it("COMPILE.SOURCE.SIZE: the load limits find the growth of the parse of nested blocks", () => {
    // Before the depth of the blocks was constant, CI run 42464464092 gave a load exponent of 1.51 to 1.53 for these shapes.
    const limits = GROWTH_SHAPES.filter((s) => ["wide", "constlet", "chain", "letchain", "letloop"].includes(s.name)).map((s) => s.source.load ?? Number.NaN);
    expect(limits).toHaveLength(5);
    expect(Math.max(...limits)).toBeLessThan(1.2);
  });

  it("COMPILE.SOURCE.DEPTH: no shape has a time limit over the general limit, so the reads of the source with nested blocks are faults", () => {
    expect(GROWTH_SHAPES.filter((s) => Math.max(s.source.generate ?? Number.NaN, s.source.load ?? Number.NaN) > SOURCE_TIME_LIMIT)).toStrictEqual([]);
    const faults = GROWTH_SHAPES.filter((s) => {
      const read = worstRead("load", s.name) ?? Number.NaN;
      return sourceVerdict(s, sourceRow(100, 100, 100, 1000), sourceRow(400, 100, 100 * 4 ** read, 1000)).faults.length > 0;
    });
    expect(faults.map((s) => s.name)).toStrictEqual(["wideloop", "origin", "wideorigin"]);
  });

  it("COMPILE.SOURCE.SIZE: a size with no source is a fault", () => {
    expect(sourceVerdict(SHAPE, row(100, 10, 1000), row(400, 40, undefined))).toStrictEqual({ faults: ["source of s has a size with no result"], notes: [], unread: [] });
  });

  it("COMPILE.SOURCE.SIZE: a row with different bytes in its processes is report only on its bytes, and it names the shape", () => {
    const differs: GrowthRow = { ...row(400, 40, 16_000), sameBytes: false };
    expect(sourceVerdict(SHAPE, row(100, 10, 1000), differs)).toStrictEqual({ faults: [], notes: ["source of s has different bytes in its processes, so its bytes are report only"], unread: [] });
    expect(sourceVerdict(SHAPE, { ...row(100, 10, 1000), sameBytes: false }, row(400, 40, 16_000)).faults).toStrictEqual([]);
    expect(sourceVerdict(SHAPE, { ...row(100, 10, 1000), sameBytes: true }, { ...row(400, 40, 16_000), sameBytes: true }).faults).toHaveLength(1);
  });

  it("COMPILE.SOURCE.SIZE: different bytes at either size are a no read of the bytes, and the same bytes are a read", () => {
    expect(bytesUnread(row(100, 10, 1000), { ...row(400, 40, 16_000), sameBytes: false })).toBe(true);
    expect(bytesUnread({ ...row(100, 10, 1000), sameBytes: false }, row(400, 40, 16_000))).toBe(true);
    expect(bytesUnread({ ...row(100, 10, 1000), sameBytes: true }, { ...row(400, 40, 16_000), sameBytes: true })).toBe(false);
    expect(bytesUnread(row(100, 10, 1000), row(400, 40, 16_000))).toBe(false);
  });

  it("COMPILE.SOURCE.SIZE: the flip of a row reads red only if the limit finds 5 % more bytes", () => {
    const tight: GrowthShape = { ...SHAPE, source: { bytes: 1.01 } };
    const loose: GrowthShape = { ...SHAPE, source: { bytes: 1.1 } };
    expect(bytesFlipReadsRed(tight, row(100, 10, 1000), row(400, 40, 4000))).toBe(true);
    expect(bytesFlipReadsRed(loose, row(100, 10, 1000), row(400, 40, 4000))).toBe(false);
    expect(bytesFlipReadsRed(loose, row(100, 10, 1000), row(400, 40, undefined))).toBe(true);
    expect(bytesFlipReadsRed(loose, row(100, 10, 1000), { ...row(400, 40, 4000), sameBytes: false })).toBe(true);
  });

  it("COMPILE.SOURCE.SIZE: each job of growth-reads.json has a read of each part for each shape", () => {
    expect(GROWTH_READS.shapes).toStrictEqual(GROWTH_SHAPES.map((s) => s.name));
    expect(GROWTH_READS.jobs.length).toBeGreaterThanOrEqual(97);
    expect(new Set(GROWTH_READS.jobs.map((x) => x.job)).size).toBe(GROWTH_READS.jobs.length);
    expect(GROWTH_READS.jobs.filter((x) => [x.generate, x.load].some((reads) => reads.length !== GROWTH_SHAPES.length || !reads.every((e) => e > 0.5 && e < 3)))).toStrictEqual([]);
    expect(worstRead("load", "no shape")).toBeUndefined();
  });

  it.each(GROWTH_SHAPES.map((s) => [s.name, s] as const))("COMPILE.SOURCE.SIZE: the time limits of %s are the worst read and the margin, rounded up, or the general limit", (name, shape) => {
    for (const part of ["generate", "load"] as const) {
      const read = (worstRead(part, name) ?? Number.NaN) + READ_MARGIN;
      const over = (shape.source[part] ?? Number.NaN) - Math.min(read, SOURCE_TIME_LIMIT);
      expect(over).toBeGreaterThan(-1e-9);
      expect(over).toBeLessThan(0.01);
    }
  });
});

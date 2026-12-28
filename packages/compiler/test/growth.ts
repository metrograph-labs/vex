/**
 * The shapes of the gate of the growth of a compile (COMPILE.GROWTH), and the rule of the gate. The tests and the gate
 * `bench/growth.ts` read this file. A shape gives a program for some levels. The two sizes of each shape are legal
 * programs, under the limit of the nesting and under the limit of the places. The larger size is near those limits.
 */
import { readFileSync } from "node:fs";
import { growthVerdict, type GateRecordCase, type GrowthOutcome } from "@mark1russell7/rigor-bench";
import { app, axes, each, let_, ref, v, type Expr } from "@mark1russell7/vex";
import { doubling } from "@mark1russell7/vex-testkit";

const n = ref("n");
const SUM = app("sum", each(axes.all, n));
const ORIGIN = ref("n", [{ t: "origin" }]);

/**
 * The most exponent of the time of a shape. CI run 41912930573 gave 5 reads of each shape. The worst read is 0.98 (wideorigin), and
 * the largest spread of a shape is 0.12 (constlet). The sum is this limit.
 */
export const TIME_LIMIT = 1.1;
/** The most exponent of the bytes of a shape with no limit of its own. The text of a module has one size, so this limit has no spread. */
export const BYTES_LIMIT = 1;
/**
 * The general limit of the time exponent of a part of the source of tier 2 (COMPILE.SOURCE.SIZE). The parts are `generate` and `load`.
 * No held limit of a shape is over it (V-089). For a new shape with no reads, a row over it prints a note, and the note is report only.
 */
export const SOURCE_TIME_LIMIT = 1.25;
/** One CI job of `growth-reads.json`. Each list has the exponent of the medians for each shape, in the order of `shapes`. */
interface GrowthJob {
  readonly job: string;
  readonly at: string;
  readonly generate: readonly number[];
  readonly load: readonly number[];
}
/** The recorded exponents of the times of tier 2: one record for each CI job of the speed gate (COMPILE.SOURCE.SIZE). */
export const GROWTH_READS = JSON.parse(readFileSync(new URL("growth-reads.json", import.meta.url), "utf8")) as { readonly shapes: readonly string[]; readonly jobs: readonly GrowthJob[] };
/**
 * The distance of a held time limit from the worst recorded read of its shape. A replay of the 97 jobs with this distance gives 2,522 reads with
 * no fault, and 31 of them have no read. With a rise of 0.2 in each exponent, 1,991 reads are faults, and 494 have no read. The distance 0.03 gives 86
 * reads with no read and no rise, and the distance 0.12 gives only 997 faults at the rise of 0.2.
 */
export const READ_MARGIN = 0.05;

/** This function gives the worst recorded exponent of a part of tier 2 for a shape, or `undefined` for a shape with no reads. */
export function worstRead(part: "generate" | "load", shape: string): number | undefined {
  const at = GROWTH_READS.shapes.indexOf(shape);
  const reads = GROWTH_READS.jobs.map((job) => job[part][at]).filter((x) => x !== undefined);
  return at === -1 || reads.length === 0 ? undefined : Math.max(...reads);
}

/**
 * This function gives the held time limit of a part of tier 2 for a shape: the worst recorded read and `READ_MARGIN`, rounded up to 0.01.
 * The limit is at most `SOURCE_TIME_LIMIT`. The reads of `origin`, `wideloop` and `wideorigin` over it come from the source with nested blocks,
 * before the nodes in a loop had functions of their own (COMPILE.SOURCE.DEPTH). So that source fails the gate.
 */
function heldLimit(part: "generate" | "load", shape: string): number {
  const worst = worstRead(part, shape);
  if (worst === undefined) throw new Error(`growth-reads.json has no reads of ${part} for ${shape}`);
  // The exponents have three decimals, so the sum in thousandths is exact.
  return Math.min(SOURCE_TIME_LIMIT, Math.ceil(Math.round((worst + READ_MARGIN) * 1000) / 10) / 100);
}

/** The rise of the bytes at the large size that the bytes limit of each shape must find (rule 8i). */
export const BYTES_FLIP = 1.05;

/** This function gives the result of `up`, applied `levels` times to `leaf`. */
function repeat(leaf: Expr, levels: number, up: (e: Expr, level: number) => Expr): Expr {
  let e = leaf;
  for (let i = 0; i < levels; i++) e = up(e, i);
  return e;
}

/** This function gives a balanced sum of `width` leaves. */
function tree(width: number, leaf: Expr): Expr {
  if (width <= 1) return leaf;
  const half = Math.floor(width / 2);
  return app("add", tree(half, leaf), tree(width - half, leaf));
}

/** This function gives a name for a level. */
const name = (level: number): string => `x${String(level)}`;

/** This function gives a chain of lets. Each value reads the last name and the first name. */
function readChain(levels: number): Expr {
  let e: Expr = app("add", v(name(levels)), v(name(1)));
  for (let i = levels; i >= 2; i--) e = let_({ [name(i)]: app("add", v(name(i - 1)), v(name(1))) }, e);
  return let_({ [name(1)]: SUM }, e);
}

/**
 * The limits of the source of tier 2 of a shape (COMPILE.SOURCE.SIZE). `bytes` holds: it is the exponent of one CI read (run 42021404905),
 * with 2.5 % more bytes at the large size, rounded up. So 5 % more bytes at the large size fails.
 * `generate` holds the time exponent of `generate`: the lowering, the checks and the print. `load` holds the time exponent of `load`, the parse of
 * the source by `new Function`. Both come from `growth-reads.json` (`heldLimit`). A shape with no limit for a part reads that time as report only.
 */
export interface SourceLimits {
  readonly bytes: number;
  readonly generate?: number;
  readonly load?: number;
  readonly why?: string;
}

/** A shape of the gate. `time` and `bytes` are the limits of a shape with a limit of its own, with the reason in `why`. */
export interface GrowthShape {
  readonly name: string;
  readonly make: (levels: number) => Expr;
  readonly small: number;
  readonly large: number;
  readonly time?: number;
  readonly bytes?: number;
  readonly why?: string;
  readonly source: SourceLimits;
}

/** The shapes with their limits of bytes. */
const SHAPES: readonly GrowthShape[] = [
  {
    name: "plain",
    make: (levels) => doubling(n, levels),
    small: 11,
    large: 14,
    source: { bytes: 0.911 },
  },
  { name: "constant", make: (levels) => doubling(SUM, levels), small: 10, large: 13, source: { bytes: 1.039 } },
  { name: "loop", make: (levels) => repeat(n, levels, (e) => app("sum", each(axes.all, app("add", e, e)))), small: 10, large: 13, source: { bytes: 1.037 } },
  {
    name: "chain",
    make: (levels) => repeat(n, levels, (e) => app("add", e, n)),
    small: 62,
    large: 499,
    source: { bytes: 1.034 },
  },
  { name: "wide", make: (levels) => repeat(n, levels, (e) => app("add", e, tree(32, n))), small: 60, large: 480, source: { bytes: 0.934, why: "The text is linear (bytes exponent 0.92), and the largest text is 32.5 MB." } },
  { name: "loopchain", make: (levels) => repeat(n, levels, (e) => app("sum", each(axes.all, app("add", e, n)))), small: 41, large: 165, source: { bytes: 1.038 } },
  { name: "wideloop", make: (levels) => repeat(n, levels, (e) => app("sum", each(axes.all, app("add", e, tree(32, n))))), small: 40, large: 160, source: { bytes: 1.021 } },
  {
    name: "letchain",
    make: (levels) => repeat(n, levels, (e, i) => let_({ [name(i)]: n }, app("add", e, v(name(i))))),
    small: 60,
    large: 240,
    source: { bytes: 1.038 },
  },
  { name: "letloop", make: (levels) => repeat(SUM, levels, (e, i) => let_({ [name(i)]: SUM }, app("add", e, v(name(i))))), small: 60, large: 240, source: { bytes: 1.035 } },
  { name: "constlet", make: (levels) => repeat(SUM, levels, (e, i) => let_({ [name(i)]: tree(32, SUM) }, app("add", e, v(name(i))))), small: 60, large: 240, source: { bytes: 1.049, why: "V-089 took the text from 266 MB to 26.9 MB at 240 levels, and the text is linear (bytes exponent 1.03)." } },
  { name: "readchain", make: readChain, small: 120, large: 480, source: { bytes: 1.041 } },
  {
    name: "origin",
    make: (levels) => repeat(n, levels, (e) => app("sum", each(axes.all, app("add", e, ORIGIN)))),
    small: 41,
    large: 166,
    time: 1.25,
    bytes: 1.72,
    why: "Each node of the memo prints a key list with one entry for each level around it. So the text is quadratic in the levels: 22,850 bytes at 41 levels, 248,611 at 166, the largest legal size. The time follows the text: the worst of 5 reads is 1.13, and the largest spread of a shape is 0.12. The cost at the largest size is a module of 248,611 bytes from 665 places, printed in 124 to 203 ms.",
    source: { bytes: 1.048 },
  },
  {
    name: "wideorigin",
    make: (levels) => repeat(n, levels, (e) => app("sum", each(axes.all, app("add", e, tree(100, ORIGIN))))),
    small: 40,
    large: 160,
    bytes: 1.18,
    why: "This shape has the key lists of the shape origin, and its wide levels add a linear text. So the text is 128,762 bytes at 40 levels and 658,879 at 160, the largest legal size.",
    source: { bytes: 1.03 },
  },
];

/**
 * The shapes. Each shape that made a compile quadratic or worse is here, with the shape of the doubling programs.
 * Each shape has the time limits of tier 2 from `growth-reads.json`.
 */
export const GROWTH_SHAPES: readonly GrowthShape[] = SHAPES.map((shape) => ({ ...shape, source: { ...shape.source, generate: heldLimit("generate", shape.name), load: heldLimit("load", shape.name) } }));

/** One size of a shape: the medians of its processes. A row with no result has `undefined`. In a row of the source, `ms` is the time of `generate`. */
export interface GrowthRow {
  readonly shape: string;
  readonly levels: number;
  readonly places: number;
  readonly ms: number | undefined;
  /** This value is the median time of `load` in a row of the source. */
  readonly loadMs?: number | undefined;
  readonly bytes: number | undefined;
  /** This value is false when the processes of the row gave different bytes. */
  readonly sameBytes?: boolean;
  /** These values are the times of the processes, in the order of their pairs. In a row of the source, they are the times of `generate`. */
  readonly samples?: readonly number[];
  /** These values are the times of `load` of the processes of a row of the source, in the order of their pairs. */
  readonly loadSamples?: readonly number[];
}

/** The read of a time exponent against its limit (COMPILE.GROWTH.NOISE). */
export interface TimeRead {
  /** This value is `within` if the interval is under the limit, `beyond` if it is over the limit, and `cannot decide` if it holds the limit. */
  readonly outcome: GrowthOutcome;
  /** This value is the exponent of the median growth of the pairs. */
  readonly exponent: number;
  /** This value is the exponent at the low end of the interval of the median growth. */
  readonly low: number;
  /** This value is the exponent at the high end of the interval of the median growth. */
  readonly high: number;
  /** This value is the count of the pairs. */
  readonly pairs: number;
}

/**
 * This function gives the read of a time exponent against `limit`, with `growthVerdict` of `@mark1russell7/rigor-bench` (COMPILE.GROWTH.NOISE).
 * Process `i` of the small size and process `i` of the large size are one pair. The bench starts them one after the other, so they have one state of the runner.
 * The growth of the claim is the growth at the limit for the step of the places. The interval of the median growth of the pairs decides.
 * With no pair, or with a time that is not more than 0, the function gives `undefined`.
 */
export function timeRead(small: readonly number[], large: readonly number[], placesSmall: number, placesLarge: number, limit: number): TimeRead | undefined {
  const count = Math.min(small.length, large.length);
  const pairs = small.slice(0, count).map((time, i) => [time, large[i] ?? Number.NaN] as const);
  if (count === 0 || pairs.some(([a, b]) => !(Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0))) return undefined;
  const per = placesLarge / placesSmall;
  const rounds = pairs.flatMap(([a, b], i) => [
    { job: `pair ${String(i)}`, size: placesSmall, value: a },
    { job: `pair ${String(i)}`, size: placesLarge, value: b },
  ]);
  const verdict = growthVerdict(rounds, { maxGrowth: per ** limit, per });
  const step = verdict.steps[0];
  if (step === undefined) return undefined;
  const of = (growth: number): number => Math.log(growth) / Math.log(per);
  return { outcome: verdict.outcome, exponent: step.exponent, low: of(step.low), high: of(step.high), pairs: count };
}

/** This function gives the text of a time read: the exponent, its interval and the count of the pairs. */
export const timeText = (read: TimeRead): string =>
  `${read.exponent.toFixed(2)} (${read.low.toFixed(2)} to ${read.high.toFixed(2)} in ${String(read.pairs)} ${read.pairs === 1 ? "pair" : "pairs"})`;

/** This function gives the times of the processes of a row. A row with no samples gives its median as one time. */
const timesOf = (row: GrowthRow): readonly number[] => row.samples ?? (row.ms === undefined ? [] : [row.ms]);
/** This function gives the times of `load` of the processes of a row. A row with no samples of `load` gives its median as one time. */
const loadsOf = (row: GrowthRow): readonly number[] => row.loadSamples ?? (row.loadMs === undefined ? [] : [row.loadMs]);

/** The faults and the no reads of a held time. */
interface HeldTime {
  readonly faults: readonly string[];
  readonly unread: readonly string[];
}

/** This function gives the fault or the no read of a held time. No read of the times and a time over the limit are faults. An interval that holds the limit is a no read. */
function heldTime(text: (exponent: string) => string, read: TimeRead | undefined): HeldTime {
  if (read === undefined) return { faults: [text("none")], unread: [] };
  if (read.outcome === "beyond") return { faults: [text(timeText(read))], unread: [] };
  if (read.outcome === "cannot decide") return { faults: [], unread: [`${text(timeText(read))}, so the time has no read`] };
  return { faults: [], unread: [] };
}

/** This function gives the exponent of the growth of a value against the places: 1 is linear, and 2 is quadratic. */
export const exponent = (small: number, large: number, placesSmall: number, placesLarge: number): number => Math.log(large / small) / Math.log(placesLarge / placesSmall);

/** The exponents of a shape. */
export interface GrowthExponents {
  readonly time: number;
  readonly bytes: number;
}

/** This function gives the exponents of a shape from its two rows. */
export const exponentsOf = (small: GrowthRow, large: GrowthRow): GrowthExponents | undefined =>
  small.ms === undefined || large.ms === undefined || small.bytes === undefined || large.bytes === undefined
    ? undefined
    : { time: exponent(small.ms, large.ms, small.places, large.places), bytes: exponent(small.bytes, large.bytes, small.places, large.places) };

/** The verdict of a shape. A fault fails the gate. A no read shows a warning: it does not fail the gate, and it is not a pass (COMPILE.GROWTH.NOISE). */
export interface ShapeVerdict {
  readonly faults: readonly string[];
  readonly unread: readonly string[];
  /** This value is the read of the time, or `undefined` if a row has no result. */
  readonly time: TimeRead | undefined;
}

/**
 * This function gives the verdict of a shape. A row with no result is a fault, and a bytes exponent over its limit is a fault.
 * A time exponent with an interval over its limit is a fault. A time exponent with an interval that holds its limit is a no read.
 */
export function shapeVerdict(shape: GrowthShape, small: GrowthRow, large: GrowthRow): ShapeVerdict {
  const found = exponentsOf(small, large);
  if (found === undefined) return { faults: [`${shape.name} has a size with no result`], unread: [], time: undefined };
  const limit = shape.time ?? TIME_LIMIT;
  const bytes = shape.bytes ?? BYTES_LIMIT;
  const time = timeRead(timesOf(small), timesOf(large), small.places, large.places, limit);
  const held = heldTime((read) => `${shape.name} has a time exponent of ${read}, and the limit is ${String(limit)}`, time);
  return {
    faults: [...held.faults, ...(found.bytes > bytes ? [`${shape.name} has a bytes exponent of ${found.bytes.toFixed(2)}, and the limit is ${String(bytes)}`] : [])],
    unread: held.unread,
    time,
  };
}

/** The read of the source of tier 2 of a shape. A fault fails the gate, and a note is report only. A no read shows a warning, and it does not fail the gate. */
export interface SourceVerdict {
  readonly faults: readonly string[];
  readonly notes: readonly string[];
  readonly unread: readonly string[];
}

/** This function tells if the bytes of a shape read nothing: the processes of a size gave different bytes. The gate shows such a shape as a no read. */
export function bytesUnread(small: GrowthRow, large: GrowthRow): boolean {
  return small.sameBytes === false || large.sameBytes === false;
}

/** This function gives the time exponent of `load` of a shape, or `undefined` if a row has no time of `load`. */
export const loadExponentOf = (small: GrowthRow, large: GrowthRow): number | undefined =>
  small.loadMs === undefined || large.loadMs === undefined ? undefined : exponent(small.loadMs, large.loadMs, small.places, large.places);

/**
 * This function gives the read of the source of tier 2 of a shape (COMPILE.SOURCE.SIZE). A size with no source is a fault.
 * A bytes exponent over its limit is a fault, and a time exponent of `generate` over the `generate` limit of the shape is a fault.
 * A time exponent of `load` over the `load` limit of the shape is a fault. A shape with no `load` limit has no read, so its time of `load` is a note (V-089).
 * A shape with no `generate` limit has no read, so its time of `generate` is a note.
 * A row with different bytes in its processes has no reading of a text, so its bytes are a note.
 * A held time reads the pairs of its processes, so an interval that holds its limit is a no read (COMPILE.GROWTH.NOISE). A note reads the medians.
 */
export function sourceVerdict(shape: GrowthShape, small: GrowthRow, large: GrowthRow): SourceVerdict {
  const label = `source of ${shape.name}`;
  const found = exponentsOf(small, large);
  if (found === undefined) return { faults: [`${label} has a size with no result`], notes: [], unread: [] };
  const none: HeldTime = { faults: [], unread: [] };
  const held = shape.source.generate;
  const generateLimit = held ?? SOURCE_TIME_LIMIT;
  const generateText = (read: string): string => `${label} has a generate time exponent of ${read}, and the limit is ${String(generateLimit)}`;
  const generate = held === undefined ? none : heldTime(generateText, timeRead(timesOf(small), timesOf(large), small.places, large.places, held));
  const load = loadExponentOf(small, large);
  const loadHeld = shape.source.load;
  const loadLimit = loadHeld ?? SOURCE_TIME_LIMIT;
  const loadText = (read: string): string => `${label} has a load time exponent of ${read}, and the limit is ${String(loadLimit)}`;
  // A held load limit with no time of load holds nothing, so it is a fault.
  const loaded = loadHeld === undefined ? none : heldTime(loadText, load === undefined ? undefined : timeRead(loadsOf(small), loadsOf(large), small.places, large.places, loadHeld));
  const timeFaults = [...generate.faults, ...loaded.faults];
  const unread = [...generate.unread, ...loaded.unread];
  const timeNotes = [
    ...(held === undefined && found.time > generateLimit ? [`${generateText(found.time.toFixed(2))}, and the shape has no read of its own`] : []),
    ...(loadHeld === undefined && load !== undefined && load > loadLimit ? [`${loadText(load.toFixed(2))} (V-089)`] : []),
  ];
  if (bytesUnread(small, large)) return { faults: timeFaults, notes: [...timeNotes, `${label} has different bytes in its processes, so its bytes are report only`], unread };
  return { faults: [...timeFaults, ...(found.bytes > shape.source.bytes ? [`${label} has a bytes exponent of ${found.bytes.toFixed(3)}, and the limit is ${String(shape.source.bytes)}`] : [])], notes: timeNotes, unread };
}

/** This function gives the row of a time exponent for the record of the run. A size with no time is over each limit, as in the verdict. */
function timeRow(label: string, read: TimeRead | undefined, limit: number): GateRecordCase {
  if (read === undefined) return { case: label, outcome: "beyond", limit, unit: "exponent" };
  return { case: label, outcome: read.outcome, value: read.exponent, low: read.low, high: read.high, limit, unit: "exponent" };
}

/** This function gives the row of a value with no interval: the value decides. A value that does not exist is over each limit, as in the verdict. */
function valueRow(label: string, value: number | undefined, limit: number, unit: string): GateRecordCase {
  return { case: label, outcome: value !== undefined && value <= limit ? "within" : "beyond", ...(value === undefined ? {} : { value }), limit, unit };
}

/**
 * This function gives the rows of a shape for the record of the run (`gate-run/1`), from its rows of the print. `names` is the
 * count of the faults of the names, and a count under 0 is a gate of names with no result. The rows agree with `shapeVerdict`:
 * a fault is a block, and a no read is a no read.
 */
export function shapeRecordCases(shape: GrowthShape, small: GrowthRow, large: GrowthRow, names: number): readonly GateRecordCase[] {
  const found = exponentsOf(small, large);
  const time = found === undefined ? undefined : timeRead(timesOf(small), timesOf(large), small.places, large.places, shape.time ?? TIME_LIMIT);
  return [
    timeRow(`${shape.name} time`, time, shape.time ?? TIME_LIMIT),
    valueRow(`${shape.name} bytes`, found?.bytes, shape.bytes ?? BYTES_LIMIT, "exponent"),
    valueRow(`${shape.name} names`, names < 0 ? undefined : names, 0, "faults"),
  ];
}

/**
 * This function gives the rows of the source of tier 2 of a shape for the record of the run, in agreement with `sourceVerdict`.
 * A time with no limit of its own is report only, so it has no row. Different bytes in the processes of a size are a no read.
 * The row with `BYTES_FLIP` times the bytes has the kind `catch`: its good result is a block.
 */
export function sourceRecordCases(shape: GrowthShape, small: GrowthRow, large: GrowthRow): readonly GateRecordCase[] {
  const found = exponentsOf(small, large);
  const label = `${shape.name} source`;
  const { bytes, generate, load } = shape.source;
  const read = (a: readonly number[], b: readonly number[], limit: number): TimeRead | undefined => (found === undefined ? undefined : timeRead(a, b, small.places, large.places, limit));
  const loaded = loadExponentOf(small, large) !== undefined;
  const flipped = found === undefined ? undefined : exponentsOf(small, { ...large, bytes: (large.bytes ?? Number.NaN) * BYTES_FLIP });
  const unread = found !== undefined && bytesUnread(small, large);
  return [
    ...(generate === undefined ? [] : [timeRow(`${label} generate`, read(timesOf(small), timesOf(large), generate), generate)]),
    ...(load === undefined ? [] : [timeRow(`${label} load`, loaded ? read(loadsOf(small), loadsOf(large), load) : undefined, load)]),
    unread ? { case: `${label} bytes`, outcome: "cannot decide", limit: bytes, unit: "exponent" } : valueRow(`${label} bytes`, found?.bytes, bytes, "exponent"),
    ...(flipped === undefined || unread ? [] : [{ ...valueRow(`${label} with 5 % more bytes`, flipped.bytes, bytes, "exponent"), kind: "catch" as const }]),
  ];
}

/** This function tells if the bytes limit of a shape finds `BYTES_FLIP` times the bytes at the large size. A row with no bytes or with different bytes reads true, because its bytes do not hold. */
export function bytesFlipReadsRed(shape: GrowthShape, small: GrowthRow, large: GrowthRow): boolean {
  if (large.bytes === undefined || bytesUnread(small, large)) return true;
  return sourceVerdict(shape, small, { ...large, bytes: large.bytes * BYTES_FLIP }).faults.length > 0;
}

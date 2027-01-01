/**
 * The speed gate of the compiler (docs/COMPILER.md §10). For each program of the speed lane of the core, the gate
 * measures the generated code (tier 2) and the hand-written loops on the same machine, and checks the ratio against a
 * limit. The gate also checks that tier 2 gave each result, with no fallback.
 *
 * The arms take turns in one process (core/bench/paired.ts, on `timeArmRounds` of rigor-bench). `gate-processes.ts` starts each case in 11 fresh processes
 * of its own and decides each case on them with `processVerdict` of rigor-bench. Each process prints one read line (gate-reads.ts):
 *
 * - (a) The median ratio of the processes is at most the limit.
 * - (b) The count of processes above the slow line is at most the largest count.
 *
 * The limits of each CPU model are in `gate-limits.ts`. `derive-limits.ts` gives them from the reads of CI jobs.
 * The limits before vex#416 came from 53 jobs of the harness before vex#409 (`limit-runs.json` in the history of git).
 *
 * In one process with all cases, the hand loops of the nested radial case were 35 % slower, and its ratio was 2.7, not
 * 3.85 (run 41420168361). Measured cases before a case change its heap and its JIT state (GATENOISE, run 41418095435).
 * A PR that makes a ratio better adds its jobs to the file of the case in the same PR, so its limit goes lower.
 * With `GATE_GC=1`, each case also prints the garbage collections of each arm in its timed runs (gc.ts, GATEGC).
 * With `GATE_ALLOC`, the process gives the allocations of one arm and no time (alloc.ts, TREEALLOC).
 * With `GATE_LIMIT_WALK=1`, the walk of a data limit gives two more cases (limit-walk.ts, LIMITCOST). Their second arm is
 * the module with a count at each key, not hand-written loops. Their limit is 1: the fix must not cost time. Check (b)
 * is a record only. No pull request starts these cases.
 * Three cases before the growth case have a rule as their limit. The schema module against the interpreter
 * (COMPILE.MODULE.DISPATCH.SPEED) and the default path against tier 1 (COMPILE.DEFAULT.SPEED) have no hand-written loops.
 * The last one is the shapes module with plain lists against the hand code (COMPILE.MODULE.SHEET.SPEED).
 * Start: node packages/compiler/bench/gate.ts
 */
import { compileTier1, evaluate, type Space } from "@mark1russell7/vex";
import { LIFE, NEAREST } from "../../core/bench/programs.ts";
import { PtDomain } from "../../core/src/test-support.ts";
import { radialArrange, radialRun } from "../../pilots/src/ireko-radial.ts";
import { handBoth, handPairs, handSum, loadRadial, ringOf } from "./ablation.ts";
import { countAtEachKey, loadWalk, walkRecords } from "./limit-walk.ts";
import { MAX_BANDS, SHAPE_COLUMNS, SHAPE_DOMAINS, SHAPE_KINDS, SHAPE_SCHEMA, shapesTree, type ShapeRecord } from "../../pilots/src/ireko-shapes.ts";
import { app, axes, each, rec, ref, space } from "@mark1russell7/vex";
import { NumDomain, SCHEMA_DOMAINS, SCHEMA_PROGRAM, schemaOf } from "@mark1russell7/vex-domains";
import { DEFAULT_AFTER, installTier2, tiered, type TieredProgram } from "../src/index.ts";
import { emitModule, emitSheetModule } from "../src/module.ts";
import { cpuEntry, type CpuEntry, type ProcessLimits } from "@mark1russell7/rigor-bench";
import { benchEnv } from "@mark1russell7/rigor-bench/fresh";
import { withFault } from "../../core/bench/fault.ts";
import { envLine } from "../../core/bench/measure.ts";
import { batchMs, paired } from "../../core/bench/paired.ts";
import { LIMITS } from "./gate-limits.ts";
import { limitsText, readLine } from "./gate-reads.ts";
import type { AllocArm, AllocRegime } from "./alloc.ts";
import { GC_ON, gcRecorder } from "./gc.ts";

const CPU = benchEnv().cpu;
/** This function gives the limits of a case for the CPU model of this runner: the entry of the model that the name contains, or `other`. */
const limitsOf = (c: keyof typeof LIMITS): CpuEntry<ProcessLimits> => cpuEntry<ProcessLimits>(LIMITS[c], CPU);
const SHARE = limitsOf("share");

/** This function gives a function that makes its value at the first call only, so a process makes only what its case needs. */
const once = <T>(make: () => T): (() => T) => {
  let made: { readonly value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};

/** This function gives a run of a program at each key of a space, in tier 2. */
function atEachKey(program: { readonly program: Parameters<typeof tiered>[0] }, s: Space, domains: Parameters<typeof tiered>[1] = { domains: [PtDomain] }): { readonly run: () => void; readonly tier: 1 | 2; readonly fallbacks: () => number } {
  const p = tiered(program.program, domains);
  return {
    run: (): void => {
      for (const origin of s.keys) p.run({ space: s, origin });
    },
    tier: p.tier,
    fallbacks: () => p.stats.fallbacks,
  };
}

// The share of each value in the total (§7.2). The interpreter computes the total at each key, so its cost is O(n²).
// Tier 2 computes the total once for each space, so the run at each of 1000 keys costs twice the run at each of 500.
const share = (n: number): ReturnType<typeof atEachKey> =>
  atEachKey({ program: app("divide", ref("x"), app("sum", each(axes.all, ref("x")))) }, space.array(Array.from({ length: n }, (_, i) => ({ x: (i % 7) + 1 }))), { domains: [NumDomain] });
const shares = once(() => [share(500), share(1000)] as const);

// The strategy radial of ireko as a standalone module (§13.3), against the copy of the code of ireko in the pilot. A full
// ring of children of mixed sizes needs the search of the radius, with the test of all pairs at each step. V-054 made
// this module two times slower in the engine benchmark of ireko. The limits in the header catch such a loss.
const radialModule = once(() => loadRadial((source) => source));
const radialCase = (n: number, mode: "nested" | "linked"): { readonly title: string; readonly compiled: { readonly run: () => void; readonly tier: 2; readonly fallbacks: () => number }; readonly hand: () => void; readonly limits: CpuEntry<ProcessLimits> } => {
  const input = ringOf(n, mode);
  const { space: s, vars } = radialRun(input);
  const radial = radialModule();
  return { title: `the radial module of ireko, a full ring of ${String(n)} children, ${mode}`, compiled: { run: () => radial(s.records, vars), tier: 2, fallbacks: () => 0 }, hand: () => radialArrange(input), limits: limitsOf(mode) };
};

// A tree space as a standalone module (COMPILE.MODULE.TREE), against hand-written loops. At each node, the program gives
// the cost of its team, the sum over its descendants (EXAMPLE.TREE), and its depth, the count of its ancestors.
const TEAM = rec({ team: app("add", ref("w"), app("sum", each(axes.descendants, ref("w")))), depth: app("count", each(axes.ancestors, ref("w"))) });
type TreeRun = (records: unknown, vars: unknown, parents: unknown) => unknown;
const teamModule = once((): TreeRun => {
  const m = emitModule(TEAM, { domains: [NumDomain], schema: { fields: { w: "number" } }, space: "tree", name: "team" });
  if (!m.ok) throw new Error(m.reason);
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  const load = new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn team;`) as () => TreeRun;
  return load();
});

/** This function gives the cost of the team and the depth of each node, with loops: a walk with a stack, and a walk up. */
function teamHand(records: readonly { readonly w: number }[], parents: readonly number[]): readonly { readonly team: number; readonly depth: number }[] {
  const children: number[][] = records.map(() => []);
  parents.forEach((p, i) => children[p]?.push(i));
  return records.map((r, i) => {
    // The descendants depth first, as the axis gives them, so the sum has the bits of the module.
    let sum = 0;
    const none: readonly number[] = [];
    const stack: number[] = [];
    const push = (keys: readonly number[]): void => {
      for (let q = keys.length - 1; q >= 0; q--) stack.push(keys[q] ?? 0);
    };
    push(children[i] ?? none);
    for (let k: number | undefined = stack.pop(); k !== undefined; k = stack.pop()) {
      sum += records[k]?.w ?? 0;
      push(children[k] ?? none);
    }
    let depth = 0;
    for (let p = parents[i] ?? -1; p >= 0; p = parents[p] ?? -1) depth++;
    return { team: r.w + sum, depth };
  });
}

/** This function gives a run of the program of the tree case at each key, in tier 2. */
function teamTier2(records: readonly { readonly w: number }[], parents: readonly number[]): () => void {
  const tree = space.tree(Object.fromEntries(records.map((r, i) => [String(i), r])), Object.fromEntries(parents.map((p, i) => [String(i), p < 0 ? null : String(p)])));
  const p = atEachKey({ program: TEAM }, tree, { domains: [NumDomain] });
  if (p.tier !== 2) throw new Error("gate: the program of the tree case is not in tier 2.");
  return p.run;
}

const treeCase = (n: number): Case => {
  // Each node has at most three children, so the depth is near log3(n).
  const records = Array.from({ length: n }, (_, i) => ({ w: (i * 37) % 11 }));
  const parents = records.map((_r, i) => (i === 0 ? -1 : Math.floor((i - 1) / 3)));
  const team = teamModule();
  return { title: `a tree module, the team and the depth of each of ${String(n)} nodes`, compiled: { run: () => team(records, {}, parents), tier: 2, fallbacks: () => 0 }, hand: () => teamHand(records, parents), limits: limitsOf("tree"), nodes: n, tier2: () => teamTier2(records, parents) };
};

// The shapes pass of ireko as a module of a sheet, against the hand code of the pilot (COMPILE-FUSE, COMPILER.md §7.6).
// The module has the option fuse, so each step of the fusion shows its gain in this case.
const shapesModule = (lists: "envelope" | "plain"): TreeRun => {
  const m = emitSheetModule(SHAPE_COLUMNS, { domains: SHAPE_DOMAINS, schema: SHAPE_SCHEMA, kinds: SHAPE_KINDS, space: "tree", name: "shapesOf", fuse: true, lists });
  if (!m.ok) throw new Error(m.reason);
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitSheetModule, as in the build of ireko.
  const load = new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn shapesOf;`) as () => TreeRun;
  return load();
};

// With `lists` at "envelope", the module makes a list envelope with a key and a result for each band, in three columns.
// The hand code gives arrays of bands and makes no envelope. With "plain", the module gives arrays too, so both arms do
// the same work (COMPILE.MODULE.SHEET.SPEED).
const shapesCase = (branch: number, depth: number, lists: "envelope" | "plain"): Case => {
  // A root and `depth` levels of `branch` children. Each node wants its shape, and each mode is linked.
  const n = Array.from({ length: depth + 1 }, (_, d) => branch ** d).reduce((a, b) => a + b, 0);
  const records = Array.from({ length: n }, (_, i): ShapeRecord => {
    const w = 10 + ((i * 37) % 90);
    const h = 10 + ((i * 53) % 70);
    return { p: i === 0 ? -1 : Math.floor((i - 1) / branch), wants: true, linked: true, w, h, ox: (i % branch) * 12, oy: 20 + (i % 7), ex: 0, ey: 0, ew: w, eh: h };
  });
  const parents = records.map((r) => r.p);
  const vars = { limit: MAX_BANDS };
  const shapes = shapesModule(lists);
  return { title: `the shapes module of ireko${lists === "plain" ? " with plain lists" : ""}, a tree of ${String(n)} nodes`, compiled: { run: () => shapes(records, vars, parents), tier: 2, fallbacks: () => 0 }, hand: () => shapesTree(records, MAX_BANDS), limits: limitsOf(lists === "plain" ? "shapesPlain" : "shapes"), nodes: n };
};

// The ablation of RADIALGAP (step 3, predictions vex-radialgap-ablation-1102, -2 and -3): with GATE_ABLATE=1,
// variants of the nested radial module are more cases. `ablation.ts` makes them. A variant must give the result of the
// module on the case input, or the gate stops.
const ablationCase = (name: string, edit: (source: string) => string): ReturnType<typeof radialCase> => {
  const input = ringOf(60, "nested");
  const { space: s, vars } = radialRun(input);
  const variant = loadRadial(edit);
  if (JSON.stringify(variant(s.records, vars)) !== JSON.stringify(radialModule()(s.records, vars))) throw new Error(`gate: the ablation variant ${name} gives another result.`);
  return { title: `the radial module of ireko, a full ring of 60 children, nested, ablation ${name}`, compiled: { run: () => variant(s.records, vars), tier: 2, fallbacks: () => 0 }, hand: () => radialArrange(input), limits: limitsOf("nested") };
};

// The walk of a between program with a data limit (LIMITCOST). The tree has one edge for each node, so a count at each key
// costs the square of the nodes. The variant must give the result of the module on the case input, or the gate stops.
const walkCase = (branch: number, depth: number): Case => {
  const records = walkRecords(branch, depth);
  const after = loadWalk((source) => source);
  const before = loadWalk(countAtEachKey);
  if (JSON.stringify(before(records, {})) !== JSON.stringify(after(records, {}))) throw new Error("gate: the variant of the walk gives another result.");
  return { title: `the walk of a data limit, a tree of ${String(records.length)} nodes, against a count at each key`, compiled: { run: () => after(records, {}), tier: 2, fallbacks: () => 0 }, hand: () => before(records, {}), limits: limitsOf("walk") };
};

/** The documents of the schema case: 20 documents of 30 fields. The inputs of the pilots are outside the paths of the gate. */
const SCHEMA_DOCS: readonly unknown[] = Array.from({ length: 20 }, (_doc, d) =>
  Object.fromEntries(Array.from({ length: 30 }, (_field, i) => [`f${String(i)}`, [{ a: { b: [d, "x"] } }, d, [d, null]][i % 3]])),
);

// The schema roll-up as a module that finds the domain of each op in the run (COMPILE.MODULE.DISPATCH.SPEED). The second
// arm is the interpreter, because tier 2 has no list of records. The module must give the records of the interpreter.
const schemaCase = (): Case => {
  const m = emitModule(SCHEMA_PROGRAM, { domains: SCHEMA_DOMAINS, schema: { vars: { docs: "any" } }, dispatch: "run" });
  if (!m.ok) throw new Error(m.reason);
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  const run = (new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn run;`) as () => (records: unknown, vars: unknown) => readonly unknown[])();
  const docs = SCHEMA_DOCS;
  if (JSON.stringify(run([{}], { docs })) !== JSON.stringify([schemaOf(docs)])) throw new Error("gate: the schema module gives another result.");
  return { title: "the schema roll-up of 20 documents of 30 fields, against the interpreter", compiled: { run: () => run([{}], { docs }), tier: 2, fallbacks: () => 0 }, hand: () => schemaOf(docs), limits: limitsOf("schema") };
};

// The default path (COMPILE.DEFAULT.SPEED): `evaluate` of the core with tier 2 as its default compiler, against tier 1.
// The case first starts the program until it loads tier 2, so the ratio is the ratio of a program that a host uses often.
const defaultCase = (): Case => {
  const { program } = NEAREST.chain;
  const { space: s } = NEAREST.root;
  const domains = [PtDomain];
  const loaded: TieredProgram[] = [];
  installTier2({ onTier: (p) => loaded.push(p) });
  const run = (): void => {
    for (const origin of s.keys) evaluate(program, { space: s, origin, domains });
  };
  const slow = compileTier1(program, { domains });
  for (let i = 0; i <= DEFAULT_AFTER; i += s.keys.length) run();
  const [p] = loaded;
  if (p === undefined) throw new Error("gate: the program of the default path did not load tier 2.");
  const hand = (): void => {
    for (const origin of s.keys) slow.run({ space: s, origin });
  };
  return { title: "the nearest other box on the default path, against tier 1", compiled: { run, tier: p.tier, fallbacks: () => p.stats.fallbacks }, hand, limits: limitsOf("default") };
};

// Each case is a function that makes the case, so a process makes only its own case (MODELLIMITS). When each process made
// all cases, the three ablation variants ran in the process of the shapes case too. Its ratio on the 7763 went from 1.58
// to 1.66 (7 runs) to 1.67 to 1.77 (6 runs with GATE_ABLATE=1).
interface Case {
  readonly title: string;
  readonly compiled: { readonly run: () => void; readonly tier: 1 | 2; readonly fallbacks: () => number };
  readonly hand: () => void;
  readonly limits: CpuEntry<ProcessLimits>;
  /** This value is the count of nodes of a tree case, for the allocation measure (alloc.ts). */
  readonly nodes?: number;
  /** This function makes the run of the case in tier 2, for the allocation measure. The speed gate does not call it. */
  readonly tier2?: () => () => void;
}
const CASES_BASE: readonly (() => Case)[] = [
  () => ({ title: NEAREST.title, compiled: atEachKey(NEAREST.chain, NEAREST.root.space), hand: NEAREST.hand, limits: limitsOf("nearest") }),
  () => ({ title: LIFE.title, compiled: atEachKey(LIFE.chain, LIFE.root.space), hand: LIFE.hand, limits: limitsOf("life") }),
  () => radialCase(12, "linked"),
  () => radialCase(60, "nested"),
  () => treeCase(1000),
  () => shapesCase(10, 3, "envelope"),
];
const CASES_ABLATE: readonly (() => Case)[] = process.env["GATE_ABLATE"] === "1" ? [() => ablationCase("hand sum", handSum), () => ablationCase("hand pairs", handPairs), () => ablationCase("hand both", handBoth)] : [];
const CASES_WALK: readonly (() => Case)[] = process.env["GATE_LIMIT_WALK"] === "1" ? [() => walkCase(10, 3), () => walkCase(10, 4)] : [];
const CASES: readonly (() => Case)[] = [...CASES_BASE, ...CASES_ABLATE, ...CASES_WALK, schemaCase, defaultCase, () => shapesCase(10, 3, "plain")];

// With the case n as the first argument, or else GATE_CASE=n, the process measures only case n (from 0, and CASES.length
// is the growth case), so no other case changes its heap. gate-processes.ts gives the argument, and a person can give either. Measured cases before the tree case made V8 tenure an allocation site in 9 of 40 processes (run
// 41418095435), and that arm was slow for the whole process. With the case count, the process gives the count of cases.
const only = process.argv.at(2) ?? process.env["GATE_CASE"];
if (only === "count") {
  console.info(`cases ${String(CASES.length + 1)}`);
  process.exit(0);
}
const chosen = only === undefined ? undefined : Number(only);
if (chosen !== undefined && !(Number.isInteger(chosen) && chosen >= 0 && chosen <= CASES.length)) throw new RangeError(`gate: the case is "${String(only)}", not "count" or a case from 0 to ${String(CASES.length)}.`);
// With GATE_ALLOC, the process gives the allocation record of one arm of its case, and no time (alloc.ts).
const allocArm = process.env["GATE_ALLOC"] as AllocArm | undefined;
if (allocArm !== undefined) {
  const made = CASES[chosen ?? -1]?.();
  if (made === undefined) throw new RangeError(`gate: GATE_ALLOC needs a GATE_CASE of a program, not "${String(only)}".`);
  const run = { vex: made.compiled.run, hand: made.hand, tier2: made.tier2?.() }[allocArm];
  const { allocRecord } = await import("./alloc-arm.ts");
  console.info(run === undefined ? "alloc none" : `alloc ${JSON.stringify(await allocRecord(made.title, allocArm, process.env["GATE_ALLOC_REGIME"] as AllocRegime, made.nodes ?? 1, run))}`);
  process.exit(0);
}
console.info(envLine("process"));
let failed = false;
for (const make of CASES.filter((_, i) => chosen === undefined || chosen === i)) {
  const { title, compiled, hand, limits } = make();
  // The arms take turns in this process in the order of armOrder, and a copy of the base gives the noise floor (core/bench/paired.ts).
  // With GATE_GC=1, an observer counts the garbage collections in each timed batch (gc.ts).
  const gc = GC_ON ? gcRecorder() : undefined;
  const { ratio, a: v, b: h, noise, rounds } = paired(withFault(compiled.run), hand, { targetMs: batchMs(30, limits.value.limit) });
  const fallbacks = compiled.fallbacks();
  const ok = ratio <= limits.value.limit && compiled.tier === 2 && fallbacks === 0;
  failed ||= !ok;
  console.info(`${ok ? "ok  " : "FAIL"} ${title}: tier ${compiled.tier}, ${fallbacks} fallbacks, generated ${v.toFixed(1)} µs, loops ${h.toFixed(1)} µs, generated/loops time ${ratio.toFixed(2)} (lower is better, ${limitsText(limits)}), A/A noise ${noise.p10.toFixed(3)} to ${noise.p90.toFixed(3)}`);
  console.info(readLine({ case: title, ratio, aa: [noise.p10, noise.p90], tier: compiled.tier, fallbacks, limits }));
  // oxlint-disable-next-line no-await-in-loop -- the cases run one after the other, and the gc entries of a case come from the event loop.
  if (gc !== undefined) for (const line of await gc.done(rounds, { a: "vex", b: "hand", "b~aa": "hand~aa" })) console.info(line);
}
if (chosen === undefined || chosen === CASES.length) {
  // The growth of O(n) is 2, and the growth of O(n²) is 4. Its limit comes from the runs in the header.
  const [small, large] = shares();
  const gc = GC_ON ? gcRecorder() : undefined;
  const { ratio, a: v, b: h, noise, rounds } = paired(withFault(large.run), small.run, { targetMs: batchMs(30, SHARE.value.limit) });
  const fallbacks = large.fallbacks();
  const ok = ratio <= SHARE.value.limit && large.tier === 2 && fallbacks === 0;
  failed ||= !ok;
  const title = "the share of each value in the total";
  console.info(`${ok ? "ok  " : "FAIL"} ${title}: tier ${large.tier}, ${fallbacks} fallbacks, 1000 values ${v.toFixed(1)} µs, 500 values ${h.toFixed(1)} µs, growth ${ratio.toFixed(2)} (${limitsText(SHARE)}), A/A noise ${noise.p10.toFixed(3)} to ${noise.p90.toFixed(3)}`);
  console.info(readLine({ case: title, ratio, aa: [noise.p10, noise.p90], tier: large.tier, fallbacks, limits: SHARE }));
  if (gc !== undefined) for (const line of await gc.done(rounds, { a: "1000", b: "500", "b~aa": "500~aa" })) console.info(line);
}
process.exit(failed ? 1 : 0);

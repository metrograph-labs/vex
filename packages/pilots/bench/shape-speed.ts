/**
 * The gate of the time of the shape of one node of ireko: the module of `NODE_SHAPE` takes at most 1.4 times the time of
 * the hand code, for small and for wide nodes and for a tree of 1,111 nodes.
 * `shape-speed-verdict.ts` has the limit and the rule.
 *
 * - `ireko` is `joinShapes`, the code that the module replaces. It is the base, and the gate holds the limit against it.
 * - `module` is the standalone module of `NODE_SHAPE`, with the options of the build of ireko.
 * - `unfused` is the same module with fusion off. It is the catch: the gate must read it beyond the limit in each case.
 * - `fast` is `nodeShapeByHand`, a version by hand for speed only. The script prints the ratio against it, with its
 *   verdict on the same limit. That verdict does not decide the gate.
 * - `base` is the print of another version of the program or of the compiler. It is an arm only with `BASE=<file>`.
 *
 * Start it from the repo root with `node packages/pilots/bench/shape-speed.ts`. It needs Node 24 or later, for the type
 * stripping. Each arm runs each case in a fresh process, with `freshRun` of rigor-bench. The order turns each round, and
 * an A/A pair of ireko gives the noise floor. Thus the types that one arm or one case showed to the engine do not change
 * the time of another one. A ratio is the time of an arm divided by the time of ireko, so lower tells faster.
 *
 * `REPEATS` is the count of rounds of the first read (default 10). After a read with too much noise, each open case gets
 * one second read with two times the rounds. The exit code is 1 for a block and for a wrong shape. When the noise stays
 * too high, the script prints `no verdict` as a warning, and the exit code is 0. This is not a pass, and the record of the
 * run keeps the outcome `no read`.
 *
 * With `BENCH_OUT=<file>`, the script writes the rounds as JSON, with the processor model of each one. With
 * `GATE_RECORD_DIR`, it writes its gate-run/1 record. With `FUSE=off`, the arm `module` has fusion off too: this flip shows
 * that the gate can fail.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gateLine, readTwice, type LimitVerdict, writeGateLine, writeGateVerdict } from "@mark1russell7/rigor-bench";
import { type FreshArm, type FreshRun, freshRun } from "@mark1russell7/rigor-bench/fresh";
import { median } from "@mark1russell7/rigor-statistics";
import { saveGateRun } from "../../core/bench/gate-run.ts";
import { context, envLine } from "../../core/bench/measure.ts";
import { plainRecord, shapeRow, type ShapeChild } from "../src/inputs.ts";
import { irekoSource } from "../src/ireko-modules.ts";
import { nodeShapeByHand } from "../src/ireko-shapes-hand.ts";
import { boxShape, joinShapes, MAX_BANDS, moveShape, type Shape } from "../src/ireko-shapes.ts";
import { LIMIT, mergePairs, openCases, readShapes, recordRows, type ShapePairs, type ShapeRead } from "./shape-speed-verdict.ts";

/** The count of the children that a time is for, so each case has approximately the same time. */
const CHILDREN = 16_000;
/**
 * A batch of a slow case or of a slow arm makes a part of these calls, and its time is scaled to all the calls. A node on
 * different levels takes 4 times the time of a node on one level. A module with no fusion takes 4 to 7 times the time of ireko.
 */
const LESS_MIXED = 4;
const LESS_UNFUSED = 8;
/** The batches of a child process that warm the engine, and the batches that it times. */
const WARM = 8;
const TIMED = 9;
const VARS = { w: 100, h: 40, limit: MAX_BANDS };

type Arm = (kids: readonly ShapeChild[]) => Shape;

/** A case: the count of the children of all its nodes, the part of the calls of a batch, and the shape that an arm gives. */
interface Case {
  readonly name: string;
  readonly children: number;
  readonly less: number;
  readonly shape: (arm: Arm) => Shape;
}

/** This function gives the case of one node with `count` children. */
function nodeCase(count: number, mixed: boolean): Case {
  const kids = shapeRow(count, mixed);
  return { name: `${String(count)} children on ${mixed ? "different levels" : "one level"}`, children: count, less: mixed ? LESS_MIXED : 1, shape: (arm) => arm(kids) };
}

/** The boxes of the 1,000 leaves of the tree. An arm does not make them. */
const LEAVES = Array.from({ length: 1000 }, (_, i) => boxShape(40 + ((i * 37) % 80), 20 + ((i * 17) % 40)));

/**
 * This function gives the shape of the root of a tree of 1,111 nodes, with 10 children for each inner node. The arm makes
 * the shape of each of the 111 inner nodes from the shapes of its children, from the leaves to the root.
 */
function treeShape(arm: Arm): Shape {
  let level: readonly Shape[] = LEAVES;
  for (let step = 90; level.length > 1; step *= 10) {
    const kids = level;
    level = Array.from({ length: kids.length / 10 }, (_, node) => arm(kids.slice(node * 10, node * 10 + 10).map((shape, i) => ({ ox: i * step, oy: 60 + (i % 3) * 15, shape }))));
  }
  return level[0] ?? boxShape(0, 0);
}

const CASES: readonly Case[] = [nodeCase(3, false), nodeCase(12, false), nodeCase(200, false), nodeCase(200, true), { name: "a tree of 1,111 nodes", children: 1110, less: 1, shape: treeShape }];

/** The flip of the gate: with `FUSE=off`, the arm `module` has fusion off. */
const FUSED = process.env["FUSE"] !== "off";

/**
 * This function gives the code of an arm. The print of a module is made or read here, before the measured time. The
 * engine loads the print as an ES module, as an app does with the bundle of ireko.
 */
async function armOf(id: string, base: string): Promise<Arm> {
  if (id === "ireko") return (kids) => joinShapes([boxShape(VARS.w, VARS.h), ...kids.map((c) => moveShape(c.shape, c.ox, c.oy))], VARS.limit);
  if (id === "fast") return (kids) => nodeShapeByHand(kids, VARS.w, VARS.h, VARS.limit);
  const source = id === "base" ? readFileSync(base, "utf8") : irekoSource("shape", "throw", id === "module" && FUSED);
  const { nodeShape } = (await import(`data:text/javascript,${encodeURIComponent(source)}`)) as { readonly nodeShape: (records: unknown, vars: unknown) => readonly unknown[] };
  return (kids) => {
    const [rows, columns] = nodeShape(kids.map(plainRecord), VARS)[0] as [Shape["rows"], Shape["columns"]];
    return { rows, columns };
  };
}

/** This function is the child process: it prints the median time of a batch of one arm on one case as one line of JSON. */
async function child(id: string, name: string, base: string): Promise<void> {
  const found = CASES.find((c) => c.name === name);
  if (found === undefined) throw new Error(`shape-speed: no case "${name}".`);
  const arm = await armOf(id, base);
  const all = CHILDREN / found.children;
  const unfused = id === "unfused" || (id === "module" && !FUSED);
  const calls = Math.ceil(all / found.less / (unfused ? LESS_UNFUSED : 1));
  const times: number[] = [];
  let sum = 0;
  for (let batch = 0; batch < WARM + TIMED; batch++) {
    const start = performance.now();
    for (let i = 0; i < calls; i++) sum += found.shape(arm).rows.length;
    if (batch >= WARM) times.push(((performance.now() - start) * all) / calls);
  }
  console.log(JSON.stringify({ ms: median(times), hash: String(sum) }));
}

/** This function gives the arm of rigor-bench: the command of its child process. */
const armFor = (id: string): FreshArm => ({ id, command: [process.execPath, fileURLToPath(import.meta.url), "--arm", id] });

/** The times of one run: the pairs of each candidate, and the run of the shared harness of each read. */
interface Times {
  readonly pairs: ShapePairs;
  readonly runs: readonly FreshRun[];
}

/** This function times the arms on the cases, and it puts the records in the place of the records of an earlier read. */
async function timesOf(ids: readonly string[], cases: readonly string[], rounds: number, first: Times | undefined): Promise<Times> {
  const run = await freshRun({ base: armFor("ireko"), candidates: ids.map(armFor), cases, rounds, order: "arms" });
  const pair = (id: string): ShapePairs["module"] => run.pairs[id] ?? [];
  const pairs: ShapePairs = { module: pair("module"), unfused: pair("unfused"), fast: pair("fast"), aa: pair("ireko~aa") };
  return first === undefined ? { pairs, runs: [run] } : { pairs: mergePairs(first.pairs, pairs), runs: [...first.runs, run] };
}

/** This function prints one line for each case of a verdict: the ratio, the ends of its bound, the A/A spread and the outcome. */
function show(title: string, verdict: LimitVerdict): void {
  for (const c of verdict.cases) {
    const aa = c.noiseCheck?.spread;
    console.log(`${title}, ${c.case}: ${c.ratio.toFixed(3)} (${c.floor.toFixed(3)} to ${c.bound.toFixed(3)}), A/A spread ${aa === undefined ? "none" : aa.toFixed(3)}, limit ${String(LIMIT)}: ${c.outcome === "cannot decide" ? "no verdict" : c.outcome}`);
  }
}

/** This function prints the result of the gate and writes its annotation, its verdict word and its record. */
function report(read: ShapeRead, run: FreshRun | undefined): void {
  show("module/ireko", read.module);
  show("fusion off/ireko (catch)", read.unfused);
  show("module/fast (no gate)", read.gap);
  const word = read.outcome === "no read" ? "no verdict" : read.outcome === "block" ? "FAIL" : "ok";
  console.log(`${word}: the module of the shape against the code of ireko, limit ${String(LIMIT)}. ${read.reason}`);
  if (read.outcome !== "pass") {
    // The line reads the cases of the gate. A fault of the catch has no case there, so it gets a case of its own.
    const cases = read.module.cases.some((c) => c.outcome !== "within") ? read.module.cases : [{ case: "the module with fusion off", outcome: read.outcome === "block" ? ("beyond" as const) : ("cannot decide" as const) }];
    // A block is an error of the check. A run with too much noise is a warning, because it tells nothing about the code.
    const line = gateLine(cases, { title: read.outcome === "block" ? "shape speed" : "shape speed: no verdict", enforced: read.outcome === "block", reason: read.reason });
    if (line !== undefined) writeGateLine(line);
  }
  writeGateVerdict(read.outcome);
  saveGateRun({ gate: "vex-shape-speed", title: "The module of the shape against the code of ireko" }, recordRows(read, FUSED), process.env, run?.env);
  if (read.outcome === "block") process.exitCode = 1;
}

/** This function is the parent process: it compares the shapes of the arms, starts the children and gives the verdict. */
async function parent(base: string): Promise<void> {
  const ids = ["module", "unfused", "fast", ...(base === "" ? [] : ["base"])];
  const arms = await Promise.all(["ireko", ...ids].map((id) => armOf(id, base)));
  for (const c of CASES) {
    const [want, ...shapes] = arms.map((arm) => JSON.stringify(c.shape(arm)));
    for (const [i, id] of ids.entries()) if (shapes[i] !== want) throw new Error(`the arm ${id} does not give the shape of ireko for ${c.name}`);
  }
  console.log(envLine("fresh"));
  const { read } = await readTwice(
    async (rounds: number, first: { readonly times: Times; readonly read: ShapeRead } | undefined) => {
      if (first !== undefined) console.log(`again: ${first.read.reason} The second read has ${String(rounds)} rounds.`);
      const times = await timesOf(ids, first === undefined ? CASES.map((c) => c.name) : openCases(first.read), rounds, first?.times);
      return { times, read: readShapes(times.pairs) };
    },
    { rounds: Number(process.env["REPEATS"] ?? 10), outcomeOf: (r) => r.read.outcome },
  );
  for (const run of read.times.runs) {
    for (const [id, pairs] of Object.entries(run.pairs)) {
      for (const name of new Set(pairs.map((p) => p.case))) console.log(`shape, ${name}: ${id}/ireko ${median(pairs.filter((p) => p.case === name).map((p) => p.b / p.a)).toFixed(3)}`);
    }
  }
  report(read.read, read.times.runs[0]);
  const file = process.env["BENCH_OUT"];
  if (file !== undefined && file !== "") writeFileSync(file, JSON.stringify({ context: context(), limit: LIMIT, ...read.read, runs: read.times.runs }, null, 2));
}

const { values } = parseArgs({ options: { arm: { type: "string" }, case: { type: "string" } } });
const base = process.env["BASE"] ?? "";
if (values.arm === undefined) await parent(base);
else await child(values.arm, values.case ?? "", base);

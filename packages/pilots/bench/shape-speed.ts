/**
 * The time of the shape of one node of ireko against its module. The question is if the module of `NODE_SHAPE` can stay
 * in the place of the code of ireko, for small and for wide nodes.
 *
 * - `hand` is `joinShapes`, the code of ireko. It is the base.
 * - `module` is the standalone module of `NODE_SHAPE`, with the options of the build of ireko.
 * - `base` is the print of another version of the program or of the compiler. It is an arm only with `BASE=<file>`.
 *
 * Start it from the repo root with `node packages/pilots/bench/shape-speed.ts`. It needs Node 24 or later, for the type
 * stripping. Each arm runs each case in a fresh process, with `freshRun` of rigor-bench. The order turns each round, and
 * an A/A pair gives the noise floor. Thus the types that one arm or one case showed to the engine do not change the time
 * of another one. A ratio is the time of the arm divided by the time of `hand`, so lower tells faster.
 *
 * `REPEATS` is the count of rounds (default 6). With `BENCH_OUT=<file>`, the script writes the rounds as JSON. The time
 * does not make the script fail. It fails only when a module does not give the shape of ireko.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type FreshArm, freshRun } from "@mark1russell7/rigor-bench/fresh";
import { median } from "@mark1russell7/rigor-statistics";
import { context, envLine } from "../../core/bench/measure.ts";
import { plainRecord, shapeRow, type ShapeChild } from "../src/inputs.ts";
import { irekoSource } from "../src/ireko-modules.ts";
import { boxShape, joinShapes, MAX_BANDS, moveShape, type Shape } from "../src/ireko-shapes.ts";

/** The count of the children of all the calls of one batch, so each case takes approximately the same time. */
const CHILDREN = 24_000;
/** The batches of a child process that warm the engine, and the batches that it times. */
const WARM = 8;
const TIMED = 9;
const VARS = { w: 100, h: 40, limit: MAX_BANDS };
const CASES = [[3, false], [12, false], [200, false], [200, true]] as const;

type Arm = (kids: readonly ShapeChild[]) => Shape;
const nameOf = ([count, mixed]: (typeof CASES)[number]): string => `${String(count)} children on ${mixed ? "different levels" : "one level"}`;

/**
 * This function gives the code of an arm. The print of a module is made or read here, before the measured time. The
 * engine loads the print as an ES module, as an app does with the bundle of ireko.
 */
async function armOf(id: string, base: string): Promise<Arm> {
  if (id === "hand") return (kids) => joinShapes([boxShape(VARS.w, VARS.h), ...kids.map((c) => moveShape(c.shape, c.ox, c.oy))], VARS.limit);
  const source = id === "module" ? irekoSource("shape", "throw") : readFileSync(base, "utf8");
  const { nodeShape } = (await import(`data:text/javascript,${encodeURIComponent(source)}`)) as { readonly nodeShape: (records: unknown, vars: unknown) => readonly unknown[] };
  return (kids) => {
    const [rows, columns] = nodeShape(kids.map(plainRecord), VARS)[0] as [Shape["rows"], Shape["columns"]];
    return { rows, columns };
  };
}

/** This function is the child process: it prints the median time of a batch of one arm on one case as one line of JSON. */
async function child(id: string, name: string, base: string): Promise<void> {
  const found = CASES.find((c) => nameOf(c) === name);
  if (found === undefined) throw new Error(`shape-speed: no case "${name}".`);
  const [count, mixed] = found;
  const kids = shapeRow(count, mixed);
  const arm = await armOf(id, base);
  const calls = Math.ceil(CHILDREN / count);
  const times: number[] = [];
  let sum = 0;
  for (let batch = 0; batch < WARM + TIMED; batch++) {
    const start = performance.now();
    for (let i = 0; i < calls; i++) sum += arm(kids).rows.length;
    if (batch >= WARM) times.push(performance.now() - start);
  }
  console.log(JSON.stringify({ ms: median(times), hash: String(sum) }));
}

/** This function gives the arm of rigor-bench: the command of its child process. */
const armFor = (id: string): FreshArm => ({ id, command: [process.execPath, fileURLToPath(import.meta.url), "--arm", id] });

/** This function is the parent process: it compares the shapes of the arms, starts the children and prints the ratios. */
async function parent(base: string): Promise<void> {
  const ids = base === "" ? ["module"] : ["module", "base"];
  const arms = await Promise.all(["hand", ...ids].map((id) => armOf(id, base)));
  for (const c of CASES) {
    const kids = shapeRow(c[0], c[1]);
    const want = JSON.stringify(arms[0]?.(kids));
    for (const [i, id] of ids.entries()) if (JSON.stringify(arms[i + 1]?.(kids)) !== want) throw new Error(`the arm ${id} does not give the shape of ireko for ${nameOf(c)}`);
  }
  console.log(envLine("process"));
  const run = await freshRun({ base: armFor("hand"), candidates: ids.map(armFor), cases: CASES.map(nameOf), rounds: Number(process.env["REPEATS"] ?? 6), order: "arms" });
  const cases = CASES.map((c) => {
    const name = nameOf(c);
    const ratios = Object.fromEntries(Object.entries(run.pairs).map(([id, pairs]) => [id, median(pairs.filter((p) => p.case === name).map((p) => p.b / p.a))]));
    console.log(`shape, ${name}: ${Object.entries(ratios).map(([id, r]) => `${id}/hand ${r.toFixed(3)}`).join("  ")}`);
    return { name, ratios };
  });
  const file = process.env["BENCH_OUT"];
  if (file !== undefined && file !== "") writeFileSync(file, JSON.stringify({ context: context(), cases, ...run }, null, 2));
}

const { values } = parseArgs({ options: { arm: { type: "string" }, case: { type: "string" } } });
const base = process.env["BASE"] ?? "";
if (values.arm === undefined) await parent(base);
else await child(values.arm, values.case ?? "", base);

/**
 * The time of the router `avoid` of ireko against three forms of the same search. The question is if the program of the
 * router can move to the kernel op `aStar` (docs/COMPILER.md §13.3).
 *
 * - `hand` is the router of the npm package `ireko`. It is the base.
 * - `module` is the standalone module of `AVOID_PROGRAM`, with the options of the build of ireko.
 * - `star` makes a graph in plain TypeScript, then calls `aStar` (`../src/ireko-star.ts`).
 * - `search` is only the call of `aStar`, over graphs that are ready. A program that calls the op cannot be faster than
 *   this arm, so its ratio is the prediction of the best case.
 *
 * Start it from the repo root with `node packages/pilots/bench/avoid-speed.ts`. It needs Node 24 or later, for the type
 * stripping. All forms run in one process with `timeArmRounds` of rigor-bench. The order turns each round, and an A/A
 * pair gives the noise floor. A ratio is the time of the arm divided by the time of `hand`, so lower tells faster.
 *
 * `REPEATS` is the count of rounds (default 12), and `EDGES` is the count of edges (default 4000). With
 * `BENCH_OUT=<file>`, the script writes the rounds as JSON. The time does not make the script fail. It fails only when
 * the module does not give the route of ireko.
 */
import { writeFileSync } from "node:fs";
import { timeArmRounds } from "@mark1russell7/rigor-bench";
import { benchEnv } from "@mark1russell7/rigor-bench/fresh";
import { median } from "@mark1russell7/rigor-statistics";
import * as fc from "fast-check";
import { avoid, type RouteInput } from "ireko";
import { context, envLine } from "../../core/bench/measure.ts";
import { irekoRun } from "../src/ireko-modules.ts";
import { avoidRecords, avoidRun, type RouterEdge } from "../src/ireko-route.ts";
import { starArcs, starRoute, starSearch } from "../src/ireko-star.ts";
import { routerEdge } from "../src/inputs.ts";

const REPEATS = Number(process.env["REPEATS"] ?? 12);
const EDGES = Number(process.env["EDGES"] ?? 4000);
const SEED = 20261222;
/** The largest ratio against the code of ireko that lets a module replace it. */
const TARGET = 1.1;

type ModuleRun = (records: unknown, vars: unknown) => readonly unknown[];
const hand = (input: RouteInput): readonly unknown[] => avoid.route(input);
const run = irekoRun("avoid") as ModuleRun;
/** The module gives the same value at each box of an edge, so one item is the route. */
const moduleRoute = (edge: RouterEdge): readonly unknown[] => run(avoidRecords(edge), avoidRun(edge).vars)[0] as readonly unknown[];

const edges = await fc.sample(routerEdge(34), { numRuns: EDGES, seed: SEED });
const inputs = edges.map((edge): RouteInput => ({ id: "e", kind: "extra", obstacles: [], ...edge }));
const searches = edges.map((edge) => starSearch(edge)).filter((star) => star !== undefined);

// The deterministic part: the module gives each route of ireko, and the op gives some routes that differ.
let found = 0;
let other = 0;
for (const [i, edge] of edges.entries()) {
  const want = JSON.stringify(hand({ id: "e", kind: "extra", obstacles: [], ...edge }));
  if (JSON.stringify(moduleRoute(edge)) !== want) throw new Error(`the module does not give the route of ireko for the edge ${String(i)}`);
  const route = starRoute(edge);
  if (route === undefined) continue;
  found++;
  if (JSON.stringify(route) !== want) other++;
}

const points = <T>(list: readonly T[], route: (item: T) => readonly unknown[] | undefined): number => list.reduce((sum, item) => sum + (route(item)?.length ?? 0), 0);
const rounds = timeArmRounds({
  case: `${String(EDGES)} edges`,
  base: { id: "hand", run: () => points(inputs, hand) },
  candidates: [
    { id: "module", run: () => points(edges, moduleRoute) },
    { id: "star", run: () => points(edges, starRoute) },
    { id: "search", run: () => points(searches, starArcs) },
  ],
  rounds: REPEATS,
  warmBatches: 1,
});

const ratios = Object.fromEntries(Object.entries(rounds.pairs).map(([id, pairs]) => [id, median(pairs.map((p) => p.b / p.a))]));
const show = (id: string): string => (ratios[id] ?? Number.NaN).toFixed(3);
const summary = { edges: EDGES, seed: SEED, target: TARGET, found, otherRoute: other, ratios, predictionPerTarget: (ratios["search"] ?? Number.NaN) / TARGET };

console.log(envLine("process"));
console.log(`avoid, ${String(EDGES)} edges: module/hand ${show("module")}  star/hand ${show("star")}  A/A ${show("hand~aa")}`);
console.log(`prediction of the best case with aStar: ${show("search")}, target ${String(TARGET)}, prediction/target ${summary.predictionPerTarget.toFixed(3)}`);
console.log(`routes of aStar that are not the route of ireko: ${String(other)} of ${String(found)}`);

const file = process.env["BENCH_OUT"];
if (file !== undefined && file !== "") writeFileSync(file, JSON.stringify({ env: benchEnv(), context: context(), summary, count: rounds.count, orders: rounds.orders, pairs: rounds.pairs }, null, 2));

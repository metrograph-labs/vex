/**
 * The domain `DigraphDomain` in each tier. Each test compares tier 2 and a module with the interpreter (P17), also for a
 * graph that gives an error.
 */
import { app, axes, each, evaluate, let_, lit, ref, space, v, vexList, type AnyDomain, type Expr } from "@mark1russell7/vex";
import { DigraphDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import { fromCore } from "@mark1russell7/vex-testkit";
import { describe, expect, it } from "vitest";
import { emitModule } from "./module.ts";
import { tiered } from "./tiers.ts";

const DOMAINS: readonly AnyDomain[] = [NumDomain, TextDomain, DigraphDomain];
/** This function makes a list of estimates. */
const list = (xs: readonly number[]): unknown => vexList(xs.map((value, i) => ({ key: String(i), result: { ok: true, value } })));
const RECORDS = [
  { g: { nodes: 4, froms: [0, 1, 2, 0], tos: [1, 2, 0, 3], costs: [1, 2, 0, 5] }, to: 2, e: list([0, 0, 0, 0]) },
  { g: { nodes: 3, froms: [0, 0, 1], tos: [2, 1, 2] }, to: 2, e: list([1, 1, 0]) },
  // No path, a node outside the graph, and an arc outside the graph.
  { g: { nodes: 2, froms: [], tos: [] }, to: 1, e: list([0, 0]) },
  { g: { nodes: 2, froms: [0], tos: [1] }, to: 7, e: list([0, 0]) },
  { g: { nodes: 1, froms: [0], tos: [3] }, to: 0, e: list([0]) },
];
const SCHEMA = { fields: { g: "domain:Digraph", to: "number", e: { list: "number" } } } as const;
const PATH = app("aStar", ref("g"), lit(0), ref("to"), ref("e"));
const PROGRAMS: Readonly<Record<string, Expr>> = {
  "a depth-first search": app("depthFirst", ref("g"), lit("order")),
  "the number of back arcs": app("count", app("depthFirst", ref("g"), lit("back"))),
  "a part that does not exist": app("ifError", app("count", app("depthFirst", ref("g"), lit("x"))), lit(-1)),
  "an A* search": PATH,
  "the cost of a path": let_({ g: ref("g") }, app("sum", each(axes.list(PATH), app("cost", v("g"), v("arc")), undefined, ["arc"]))),
  "a caught error of an A* search": app("ifError", app("count", PATH), lit(-1)),
};

/** This function makes the module of a source with `new Function`, as a build loads it. */
function make(source: string): { readonly run: (records: unknown, vars: unknown) => unknown; readonly VEX_ERROR: unknown } {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as ReturnType<typeof make>;
}

describe("DigraphDomain in tier 2 and in a module (P17)", () => {
  for (const [name, e] of Object.entries(PROGRAMS)) {
    it(`P17 DIGRAPH.DFS DIGRAPH.ASTAR: ${name}`, () => {
      const rows = space.array(RECORDS);
      const results = rows.keys.map((origin) => evaluate(e, { space: rows, origin, domains: DOMAINS }));
      expect(results.slice(0, 2).every((r) => r.ok)).toBe(true);
      const program = tiered(e, { domains: DOMAINS });
      expect(rows.keys.map((origin) => fromCore(program.run({ space: rows, origin })))).toStrictEqual(results.map((r) => fromCore(r)));
      const m = emitModule(e, { domains: DOMAINS, schema: SCHEMA });
      if (!m.ok) throw new Error(m.reason);
      const loaded = make(m.source);
      expect(loaded.run(structuredClone(RECORDS), {})).toStrictEqual(results.map((r) => (r.ok ? r.value : loaded.VEX_ERROR)));
    });
  }
});

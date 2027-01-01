import { app, axes, each, evaluate, explain, let_, lit, ref, rec, space, v, vexList, type AnyDomain, type Expr, type VexList } from "@mark1russell7/vex";
import { shortestPath } from "@mark1russell7/collections/graph";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { DigraphDomain, type DepthFirstPart, type Digraph } from "./digraph.ts";
import { JsonDomain } from "./json.ts";
import { BoolDomain, NumDomain } from "./scalars.ts";
import { TextDomain } from "./text.ts";

const { depthFirst, aStar, from, to, cost: costOf } = DigraphDomain.ops;
/** This function gives the values of a list. */
const valuesOf = (list: VexList<number>): unknown[] => list.items.map((item) => (item.result.ok ? item.result.value : item.result.error));
/** This function gives each part of a depth-first search. */
const search = (g: Digraph): Readonly<Record<DepthFirstPart, unknown[]>> => {
  const part = (name: DepthFirstPart): unknown[] => valuesOf(depthFirst.fn(g, name));
  return { order: part("order"), finished: part("finished"), parents: part("parents"), back: part("back") };
};
/** This function gives the arcs of a path. */
const path = (g: Digraph, start: number, goal: number, estimates: unknown): unknown[] => valuesOf(aStar.fn(g, start, goal, estimates));
const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, DigraphDomain, JsonDomain];
/** This function makes a graph from its arcs. */
const graph = (nodes: number, arcs: readonly (readonly [from: number, to: number, cost?: number])[]): Digraph => {
  const g = { nodes, froms: arcs.map((a) => a[0]), tos: arcs.map((a) => a[1]) };
  return arcs.some((a) => a[2] !== undefined) ? { ...g, costs: arcs.map((a) => a[2] ?? 1) } : g;
};
const zeros = (n: number): number[] => Array.from({ length: n }, () => 0);
/** A grid of w by h points with an arc in the two directions between neighbors, and the distance to the last point. */
const gridOf = (w: number, h: number): { readonly g: Digraph; readonly far: readonly number[] } => {
  const arcs: [number, number][] = [];
  for (let n = 0; n < w * h; n++) {
    if (n % w < w - 1) arcs.push([n, n + 1], [n + 1, n]);
    if (n + w < w * h) arcs.push([n, n + w], [n + w, n]);
  }
  return { g: graph(w * h, arcs), far: Array.from({ length: w * h }, (_, n) => w - 1 - (n % w) + h - 1 - Math.floor(n / w)) };
};

describe("the domain of directed graphs (DigraphDomain)", () => {
  it("DIGRAPH.VALUE: accepts a plain object with exactly the fields of a graph, and nothing else", () => {
    const g = { nodes: 2, froms: [0], tos: [1] };
    const bare: unknown = Object.assign(Object.create(null) as object, g);
    expect([g, { ...g, costs: [2] }, bare, { nodes: 0, froms: [], tos: [] }].map((u) => DigraphDomain.is(u))).toEqual([true, true, true, true]);
    class Held {
      readonly nodes = 0;
      readonly froms = [];
      readonly tos = [];
    }
    const no = [null, undefined, 2, [], {}, new Held(), { ...g, nodes: -1 }, { ...g, nodes: 1.5 }, { ...g, nodes: "2" }, { ...g, froms: 0 }, { ...g, tos: "a" }, { ...g, tos: [1, 1] }, { ...g, costs: [] }, { ...g, costs: 1 }, { ...g, cost: [1] }, { ...g, costs: [1], x: 1 }, { nodes: 2, froms: [0] }];
    expect(no.map((u) => DigraphDomain.is(u))).toEqual(no.map(() => false));
  });

  it("DIGRAPH.DFS: takes the roots in the order of the nodes and the arcs in the order of their positions", () => {
    // The arcs of the node 0 are not in one block, and the arc to 3 comes before the arc to 1.
    const g = graph(6, [[0, 3], [1, 2], [0, 1], [3, 4], [2, 0], [3, 1], [5, 0]]);
    expect(search(g)).toEqual({ order: [0, 3, 4, 1, 2, 5], finished: [4, 2, 1, 3, 0, 5], parents: [-1, 3, 1, 0, 3, -1], back: [4] });
    expect(search(graph(0, []))).toEqual({ order: [], finished: [], parents: [], back: [] });
    expect(search(graph(3, []))).toEqual({ order: [0, 1, 2], finished: [0, 1, 2], parents: [-1, -1, -1], back: [] });
  });

  it("DIGRAPH.DFS: an arc to itself is a back arc, and each of two equal arcs is an arc", () => {
    expect(search(graph(2, [[1, 1], [0, 1], [0, 1], [1, 0], [1, 0]])).back).toEqual([0, 3, 4]);
    // The search finds the back arc 1 before the back arc 0, and the result has them in rising order.
    expect(search(graph(3, [[1, 0], [2, 0], [0, 2], [0, 1]])).back).toEqual([0, 1]);
  });

  it("DIGRAPH.DFS: a chain of 200000 nodes needs no recursion", () => {
    const n = 200_000;
    const g = { nodes: n, froms: Array.from({ length: n - 1 }, (_, i) => i), tos: Array.from({ length: n - 1 }, (_, i) => i + 1) };
    const { finished, back } = search(g);
    expect([finished.length, finished[0], finished.at(-1), back.length]).toEqual([n, n - 1, 0, 0]);
  });

  it("DIGRAPH.ASTAR: gives the arcs of the cheapest path, in the order of the path", () => {
    const g = graph(5, [[0, 1, 1], [1, 4, 9], [0, 2, 2], [2, 3, 2], [3, 4, 3], [4, 0, 0]]);
    expect(path(g, 0, 4, zeros(5))).toEqual([2, 3, 4]);
    // Exact estimates give the same path.
    expect(path(g, 0, 4, [7, 8, 5, 3, 0])).toEqual([2, 3, 4]);
    expect(path(g, 3, 3, zeros(5))).toEqual([]);
    // Without costs, each arc has the cost 1.
    expect(path(graph(4, [[0, 1], [1, 2], [2, 3], [0, 2]]), 0, 3, zeros(4))).toEqual([3, 2]);
  });

  it("DIGRAPH.ASTAR.TIES: takes the lower node of two equal sums, and an equal cost keeps the arc that the search found first", () => {
    // The nodes 1 and 2 have the same sum. The search expands 1 first, so the goal has the arc of 1 also when 2 has the first arc.
    expect(path(graph(4, [[0, 2], [0, 1], [2, 3], [1, 3]]), 0, 3, zeros(4))).toEqual([1, 3]);
    // The first of two equal arcs.
    expect(path(graph(2, [[0, 1, 2], [0, 1, 1], [0, 1, 1]]), 0, 1, zeros(2))).toEqual([1]);
    // A lower estimate comes before a lower node.
    expect(path(graph(4, [[0, 1], [0, 2], [1, 3], [2, 3]]), 0, 3, [2, 1, 0.5, 0])).toEqual([1, 3]);
    const { g, far } = gridOf(4, 3);
    // The path in a free grid follows the lower nodes: along the row, then down.
    expect(path(g, 0, 11, far).map((arc) => g.tos[Number(arc)])).toEqual([1, 2, 3, 7, 11]);
  });

  it("DIGRAPH.ASTAR.ESTIMATES: expands a node again when a cheaper path comes later, so estimates that are not consistent give the cheapest path", () => {
    // The estimate of the node 2 is the true cost, and the estimate of 1 falls by more than the cost of its arc.
    const g = graph(4, [[0, 1, 1], [0, 2, 3], [1, 2, 1], [2, 3, 10]]);
    expect(path(g, 0, 3, [0, 11, 0, 0])).toEqual([0, 2, 3]);
    // An estimate over the true cost can miss the cheapest path.
    expect(path(graph(3, [[0, 1, 1], [1, 2, 1], [0, 2, 3]]), 0, 2, [0, 9, 0])).toEqual([2]);
  });

  it("V-123 DIGRAPH.ASTAR.ESTIMATES: a search that reads arcs again more often than its limit throws", () => {
    // In this chain of diamonds, the search takes the longer side first and the short side of the last diamond next. Thus the
    // work doubles for each diamond.
    const arcs: [number, number, number][] = [];
    const count = 20;
    const estimates = zeros(2 * count + 2);
    for (let i = 0; i < count; i++) {
      const at = 2 * i;
      const step = 2 ** (count - i);
      arcs.push([at, at + 2, step], [at, at + 1, 0], [at + 1, at + 2, 0]);
      estimates[at + 1] = 2 ** (count + 1) * (count - i);
    }
    arcs.push([2 * count, 2 * count + 1, 2 ** (2 * count)]);
    expect(() => aStar.fn(graph(2 * count + 2, arcs), 0, 2 * count + 1, estimates)).toThrow('"aStar" read arcs again more than 100000 times');
  });

  it("DIGRAPH.ERRORS: a graph with a wrong arc, a wrong node or a wrong estimate throws, and the message names it", () => {
    const g = graph(2, [[0, 1]]);
    for (const bad of [2, -1, 0.5, Number.NaN, "1" as unknown as number]) {
      expect(() => depthFirst.fn(graph(2, [[0, 1], [0, bad]]), "back")).toThrow("the arc 1 has an end that is not a node of the graph");
      expect(() => depthFirst.fn(graph(2, [[bad, 1]]), "back")).toThrow("the arc 0 has an end that is not a node of the graph");
      expect(() => aStar.fn(graph(2, [[0, 1], [bad, 1]]), 0, 1, [0, 0])).toThrow("the arc 1 has an end that is not a node of the graph");
      expect(() => aStar.fn(graph(2, [[0, bad]]), 0, 1, [0, 0])).toThrow("the arc 0 has an end that is not a node of the graph");
      expect(() => aStar.fn(g, bad, 1, [0, 0])).toThrow("is not a node of the graph");
      expect(() => aStar.fn(g, 0, bad, [0, 0])).toThrow("is not a node of the graph");
    }
    const hole: number[] = [];
    hole.length = 1;
    expect(() => depthFirst.fn({ nodes: 1, froms: hole, tos: [0] }, "back")).toThrow("the arc 0 has an end");
    for (const cost of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => aStar.fn(graph(2, [[0, 1, cost]]), 0, 1, [0, 0])).toThrow("the cost of the arc 0 is not a finite number from 0");
    expect(() => aStar.fn(g, 0, 1, [0])).toThrow('"aStar" needs one estimate for each node: 2, not 1');
    expect(() => aStar.fn(g, 0, 1, [0, Number.NaN])).toThrow("the estimate of the node 1 is not a finite number");
    for (const bad of [0, null, undefined, {}, { kind: "vex.list" }, { kind: "list", items: [0, 0] }]) expect(() => aStar.fn(g, 0, 1, bad)).toThrow('"aStar" needs a list of estimates, with one for each node');
    const failed = vexList([{ key: "0", result: { ok: true, value: 0 } }, { key: "1", result: { ok: false, error: { code: "#N/A", kind: "threw", message: "no", path: [] } } }]);
    expect(() => aStar.fn(g, 0, 1, failed)).toThrow("the estimate of the node 1 is not a finite number");
    expect(() => depthFirst.fn(g, "layers")).toThrow('"depthFirst" gives the part "order", "finished", "parents" or "back", not "layers"');
    for (const op of [from, to, costOf]) for (const bad of [1, -1, 0.5]) expect(() => op.fn(g, bad)).toThrow(`the graph has no arc ${bad}`);
    expect(() => costOf.fn(graph(2, [[0, 1, 4]]), 1)).toThrow("the graph has no arc 1");
    expect(() => aStar.fn(g, 1, 0, [0, 0])).toThrow("the graph has no path from the node 1 to the node 0");
    expect(() => depthFirst.fn(graph(1_000_001, []), "back")).toThrow('"depthFirst" takes a graph with at most 1000000 nodes, not 1000001');
    expect(() => aStar.fn(graph(1_000_001, []), 0, 0, [])).toThrow('"aStar" takes a graph with at most 1000000 nodes, not 1000001');
  });

  it("DIGRAPH.ARC: from, to and cost read one arc, and the cost is 1 without costs", () => {
    const g = graph(3, [[0, 1, 4], [2, 1, 0.5]]);
    expect([0, 1].map((arc) => [from.fn(g, arc), to.fn(g, arc), costOf.fn(g, arc)])).toEqual([[0, 1, 4], [2, 1, 0.5]]);
    expect(costOf.fn(graph(2, [[0, 1]]), 0)).toBe(1);
  });

  it("V-124 DIGRAPH.ARC: an arc with a wrong end or a wrong cost gives an error that names the arc", () => {
    for (const bad of [2, -1, 0.5, Number.NaN, "1", null, undefined]) {
      const g = { nodes: 2, froms: [0, bad], tos: [1, bad] } as unknown as Digraph;
      for (const op of [from, to]) expect(() => op.fn(g, 1), `the end ${String(bad)}`).toThrow("the arc 1 has an end that is not a node of the graph");
      expect([from.fn(g, 0), to.fn(g, 0)]).toEqual([0, 1]);
    }
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, "1", null, undefined]) {
      expect(() => costOf.fn({ nodes: 2, froms: [0], tos: [1], costs: [bad] } as unknown as Digraph, 0), `the cost ${String(bad)}`).toThrow("the cost of the arc 0 is not a finite number from 0");
    }
    expect(costOf.fn(graph(2, [[0, 1, 0]]), 0)).toBe(0);
  });

  it("DIGRAPH.ASTAR: the cost of a path is the cost of the shortest path of the package collections, for each goal of random graphs", () => {
    let paths = 0;
    const apart: (() => unknown)[] = [];
    for (let seed = 0; seed < 60; seed++) {
      const r = random(`digraph ${String(seed)}`);
      const nodes = r.int(1, 24);
      const arcs = Array.from({ length: r.int(0, 4 * nodes) }, () => [r.below(nodes), r.below(nodes), r.int(0, 9)] as const);
      const edges = arcs.map(([a, b, weight]) => ({ from: a, to: b, weight }));
      const g = graph(nodes, arcs);
      for (let goal = 0; goal < nodes; goal++) {
        // A true cost times a random part is never over the true cost, and it is not consistent.
        const estimates = Array.from({ length: nodes }, (_, n) => {
          const rest = shortestPath(edges, n, goal);
          return rest.kind === "path" ? rest.cost * r.next() : 5;
        });
        const want = shortestPath(edges, 0, goal);
        if (want.kind === "none") {
          apart.push(() => path(g, 0, goal, estimates));
          continue;
        }
        paths++;
        for (const e of [zeros(nodes), estimates]) {
          const found = path(g, 0, goal, e) as number[];
          expect([seed, goal, found.reduce((sum, arc) => sum + (arcs[arc]?.[2] ?? 0), 0)]).toEqual([seed, goal, want.cost]);
          // The arcs are a path from the start to the goal.
          expect(found.reduce((at, arc) => (arcs[arc]?.[0] === at ? (arcs[arc]?.[1] ?? -1) : -1), 0)).toBe(goal);
        }
      }
    }
    expect(paths).toBeGreaterThan(200);
    expect(apart.length).toBeGreaterThan(200);
    for (const none of apart) expect(none).toThrow("the graph has no path");
  });

  it("V-125 DIGRAPH.ERRORS: a path with a cost that is too large for a number has its own error", () => {
    const g = graph(3, [[0, 1, 1.7e308], [1, 2, 1.7e308]]);
    expect(() => path(g, 0, 2, zeros(3))).toThrow("each path from the node 0 to the node 2 has a cost that is too large for a number, or there is no path");
    expect(path(graph(3, [[0, 1, 1.7e308], [1, 2, 1.7e308], [0, 2, 3]]), 0, 2, zeros(3))).toEqual([2]);
  });

  it("DIGRAPH.PURE: a result is frozen, and an op does not change its graph", () => {
    const g = graph(3, [[0, 1, 1], [1, 0, 1], [1, 2, 1]]);
    const copy = structuredClone(g);
    for (const list of [depthFirst.fn(g, "order"), aStar.fn(g, 0, 2, Object.freeze(zeros(3)))]) expect([list, list.items].map((x) => Object.isFrozen(x))).toEqual([true, true]);
    expect(g).toEqual(copy);
  });
});

/** This function gives the values of a field of each record as an array. */
const column = (name: string): Expr => app("values", each(axes.all, ref(name)));

describe("a program with a search", () => {
  // Each record is an arc. The program makes the graph from the records.
  const arcs = space.array([{ a: 0, b: 1, c: 1 }, { a: 1, b: 2, c: 1 }, { a: 0, b: 2, c: 5 }, { a: 2, b: 0, c: 1 }]);
  const g = rec({ nodes: lit(3), froms: column("a"), tos: column("b"), costs: column("c") });
  const run = (e: Expr): unknown => {
    const r = evaluate(e, { space: arcs, origin: "0", domains: DOMAINS });
    return r.ok ? r.value : `${r.error.code} ${r.error.kind}`;
  };

  const cheapest = app("aStar", g, lit(0), lit(2), app("fill", lit(3), lit(0)));

  it("DIGRAPH.DFS DIGRAPH.ASTAR DIGRAPH.ARC: reads the graph from the records, and the list ops read a result", () => {
    expect(run(app("values", app("depthFirst", g, lit("back"))))).toEqual([3]);
    expect(run(app("values", cheapest))).toEqual([0, 1]);
    // The estimates can be an array too.
    expect(run(app("count", app("aStar", g, lit(0), lit(2), lit([0, 0, 0]))))).toBe(2);
    expect(run(let_({ g }, app("sum", each(axes.list(cheapest), app("cost", v("g"), v("arc")), undefined, ["arc"]))))).toBe(2);
  });

  it("DIGRAPH.ERRORS: an exception is #CALC!, and ifError catches it", () => {
    const none = app("aStar", rec({ nodes: lit(2), froms: lit([]), tos: lit([]) }), lit(0), lit(1), lit([0, 0]));
    expect(run(none)).toBe("#CALC! threw");
    expect(run(app("ifError", app("count", none), lit(-1)))).toBe(-1);
  });

  it("DIGRAPH.TRACE: a search is one event of a trace, and its result is the list of the op", () => {
    const { events } = explain(cheapest, { space: arcs, origin: "0", domains: DOMAINS });
    const found = events.filter((e) => e.label === "aStar");
    expect(found).toHaveLength(1);
    expect(found[0]?.result).toEqual({ ok: true, value: aStar.fn({ nodes: 3, froms: [0, 1, 0, 2], tos: [1, 2, 2, 0], costs: [1, 1, 5, 1] }, 0, 2, zeros(3)) });
  });
});

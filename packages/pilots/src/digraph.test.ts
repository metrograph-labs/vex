/**
 * The searches of `DigraphDomain` against hand code: the depth-first search against the layers of ireko, and the A* search
 * against the relaxation of each arc. The graphs come from a fixed seed.
 */
import type { VexList } from "@mark1russell7/vex";
import { DigraphDomain, type Digraph } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layersOf } from "./ireko-layers.ts";

const { depthFirst, aStar } = DigraphDomain.ops;
/** This function gives the numbers of a list. */
const numbers = (list: VexList<number>): number[] => list.items.map((item) => (item.result.ok ? item.result.value : Number.NaN));

/** A graph of 1 to 9 nodes. Its arcs can be equal, and an arc can go to its own node. */
const GRAPH: fc.Arbitrary<Required<Digraph>> = fc.integer({ min: 1, max: 9 }).chain((nodes) => {
  const node = fc.integer({ min: 0, max: nodes - 1 });
  return fc.array(fc.tuple(node, node, fc.integer({ min: 0, max: 6 })), { maxLength: 24 }).map((arcs) => ({ nodes, froms: arcs.map((a) => a[0]), tos: arcs.map((a) => a[1]), costs: arcs.map((a) => a[2]) }));
});
const RUNS = { numRuns: 500, seed: 20261222 };

/** This function gives the cost of the cheapest path from each node to the goal. It relaxes each arc for each node. */
function costsTo(g: Required<Digraph>, goal: number): number[] {
  const best = Array.from({ length: g.nodes }, (_, n) => (n === goal ? 0 : Number.POSITIVE_INFINITY));
  for (let round = 0; round < g.nodes; round++) for (const [i, a] of g.froms.entries()) best[a] = Math.min(best[a] ?? 0, (g.costs[i] ?? 0) + (best[g.tos[i] ?? 0] ?? 0));
  return best;
}

/** This function gives the longest path to each node of a graph with no cycle, from the arcs of `depthFirst`. */
function layersFrom(g: Digraph): number[] {
  const turned = new Set(numbers(depthFirst.fn(g, "back")));
  const layer = Array.from({ length: g.nodes }, () => 0);
  for (let round = 0; round < g.nodes; round++) {
    for (const [i, a] of g.froms.entries()) {
      const b = g.tos[i] ?? 0;
      if (a === b) continue;
      const [from, to] = turned.has(i) ? [b, a] : [a, b];
      layer[to] = Math.max(layer[to] ?? 0, (layer[from] ?? 0) + 1);
    }
  }
  return layer;
}

describe("the searches of DigraphDomain against hand code", () => {
  it("DIGRAPH.DFS: the back arcs give the same layers as the depth-first search of ireko", async () => {
    await fc.assert(
      fc.property(GRAPH, (g) => {
        expect(layersFrom(g)).toEqual(layersOf(g.nodes, g.froms.map((from, i) => ({ from, to: g.tos[i] ?? 0 }))));
      }),
      RUNS,
    );
  });

  it("DIGRAPH.DFS: the order and the parents agree, and an arc goes to a node that finishes earlier if it is not a back arc", async () => {
    await fc.assert(
      fc.property(GRAPH, (g) => {
        const [order, finished, parents, back] = ["order", "finished", "parents", "back"].map((part) => numbers(depthFirst.fn(g, part))) as [number[], number[], number[], number[]];
        const nodes = Array.from({ length: g.nodes }, (_, n) => n);
        expect(order.toSorted((a, b) => a - b)).toEqual(nodes);
        expect(finished.toSorted((a, b) => a - b)).toEqual(nodes);
        // A root has no parent, and indexOf gives -1 for it too.
        for (const [n, p] of parents.entries()) expect(order.indexOf(p)).toBeLessThan(order.indexOf(n));
        for (const [i, a] of g.froms.entries()) expect(finished.indexOf(g.tos[i] ?? 0) >= finished.indexOf(a)).toBe(back.includes(i));
      }),
      RUNS,
    );
  });

  it("DIGRAPH.ASTAR DIGRAPH.ASTAR.ESTIMATES: gives the cheapest path for each estimate that is not over the true cost", async () => {
    await fc.assert(
      fc.property(GRAPH, fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 9, maxLength: 9 }), (g, shares) => {
        const goal = g.nodes - 1;
        const costs = costsTo(g, goal);
        // A share of the true cost is an estimate that is not consistent. A node with no path to the goal gets a random one.
        const estimates = costs.map((c, n) => Math.floor((shares[n] ?? 0) * (Number.isFinite(c) ? c : 9)));
        const best = costs[0] ?? 0;
        fc.pre(Number.isFinite(best));
        const arcs = numbers(aStar.fn(g, 0, goal, estimates));
        expect(arcs.reduce((sum, i) => sum + (g.costs[i] ?? 0), 0)).toBe(best);
        // The path starts at the node 0, each arc starts at the end of the arc before it, and the last one ends at the goal.
        expect([...arcs.map((i) => g.froms[i]), goal]).toEqual([0, ...arcs.map((i) => g.tos[i])]);
      }),
      RUNS,
    );
  });

  it("DIGRAPH.ERRORS: a goal with no path from the start throws, and each other goal has a path", async () => {
    await fc.assert(
      fc.property(GRAPH, (g) => {
        const goal = g.nodes - 1;
        const reached = Number.isFinite(costsTo(g, goal)[0]);
        const found = (): boolean => aStar.fn(g, 0, goal, g.froms.length === 0 ? Array.from({ length: g.nodes }, () => 0) : { kind: "vex.list", items: Array.from({ length: g.nodes }, (_, n) => ({ key: String(n), result: { ok: true, value: 0 } })) }).kind === "vex.list";
        const outcome = ((): unknown => {
          try {
            return found();
          } catch (error) {
            return (error as Error).message;
          }
        })();
        expect(outcome).toBe(reached ? true : `the graph has no path from the node 0 to the node ${goal}`);
      }),
      RUNS,
    );
  });
});

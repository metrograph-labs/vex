/**
 * The hand code of the pilots against the published package `ireko`. The pilots hold copies of functions of ireko, for
 * the tests of the programs and for the benchmarks. These tests give the same inputs to the copies and to ireko, so a
 * copy that is different from ireko fails here.
 *
 * ireko does not export the functions of its shapes. Thus the tests of the shapes make a layout with strategies of their
 * own, and the engine gives the shape of each child to them.
 */
import * as fc from "fast-check";
import { contains, createEngine, defineStrategy, gridStrategy, layersStrategy, radialStrategy, type MeasuredChild, type NodeSpec, type Point, type Shape } from "ireko";
import { describe, expect, it } from "vitest";
import { auditTree, gridInput, layersInput, radialLarge, radialRing, shapeCoord } from "./inputs.ts";
import { escapes, TOLERANCE } from "./ireko-audit.ts";
import { gridArrange } from "./ireko-grid.ts";
import { layersArrange } from "./ireko-layers.ts";
import { radialArrange } from "./ireko-radial.ts";
import { MAX_BANDS, shapesTree, type ShapeRecord } from "./ireko-shapes.ts";

/** A node of a random tree: its parent, its mode, its box, its offset and the wish for the shapes of its children. */
interface Planned {
  readonly p: number;
  readonly linked: boolean;
  readonly wants: boolean;
  readonly w: number;
  readonly h: number;
  readonly ox: number;
  readonly oy: number;
}

const size = fc.integer({ min: 1, max: 60 });

/** A random tree of at most `most` nodes. Each parent comes before its children. */
const plannedTree = (most: number): fc.Arbitrary<readonly Planned[]> =>
  fc
    .array(fc.record({ pick: fc.nat(), linked: fc.boolean(), wants: fc.boolean(), w: size, h: size, ox: shapeCoord, oy: shapeCoord }), { minLength: 2, maxLength: most })
    .map((nodes) => nodes.map(({ pick, ...n }, i) => ({ ...n, p: i === 0 ? -1 : pick % i })));

/** What a layout of ireko gives for a planned tree: the records of the shapes pass, and the shape of each child that has one. */
interface Measured {
  readonly records: readonly ShapeRecord[];
  readonly shapes: ReadonlyMap<number, Shape>;
}

/** This function makes a layout of a planned tree with ireko, and it keeps what the engine gives to the strategies. */
function measure(nodes: readonly Planned[]): Measured {
  const children = new Map<number, MeasuredChild>();
  const shapes = new Map<number, Shape>();
  const place = (type: string, wants: boolean): ReturnType<typeof defineStrategy> =>
    defineStrategy({
      type,
      description: "This strategy puts each child at its planned offset.",
      options: {},
      shapes: wants,
      arrange: (input) => ({
        offsets: input.children.map((child): Point => {
          const i = Number(child.id);
          children.set(i, child);
          if (child.shape !== undefined) shapes.set(i, child.shape);
          return { x: nodes[i]?.ox ?? 0, y: nodes[i]?.oy ?? 0 };
        }),
      }),
    });
  const spec = (i: number): NodeSpec => {
    const n = nodes[i];
    if (n === undefined) throw new RangeError(`No node at the index ${String(i)}.`);
    const below = nodes.flatMap((k, j) => (k.p === i ? [spec(j)] : []));
    return { id: String(i), size: { width: n.w, height: n.h }, mode: n.linked ? "linked" : "nested", layout: n.wants ? "wants" : "plain", ...(below.length > 0 ? { children: below } : {}) };
  };
  createEngine({ strategies: [place("wants", true), place("plain", false)] }).layout({ root: spec(0) }, { audit: false });
  const records = nodes.map((n, i): ShapeRecord => {
    const child = children.get(i);
    const box = child?.box ?? { width: n.w, height: n.h };
    const extent = child?.extent ?? { x: 0, y: 0, width: n.w, height: n.h };
    return { p: n.p, wants: n.wants, linked: n.linked, w: box.width, h: box.height, ox: n.ox, oy: n.oy, ex: extent.x, ey: extent.y, ew: extent.width, eh: extent.height };
  });
  return { records, shapes };
}

/** This function compares the shapes of the hand code with the shapes that ireko gives to the strategies. */
function compareShapes(nodes: readonly Planned[]): readonly (Shape | undefined)[] {
  const { records, shapes } = measure(nodes);
  const own = shapesTree(records);
  const asked = nodes.flatMap((n, i) => (n.p >= 0 && nodes[n.p]?.wants ? [i] : []));
  expect([...shapes.keys()].toSorted((a, b) => a - b)).toStrictEqual(asked);
  expect(asked.map((i) => own[i])).toStrictEqual(asked.map((i) => shapes.get(i)));
  return own;
}

/** The measured child of an extent. The strategies `grid` and `layers` read only the extent. */
const childOf = (extent: MeasuredChild["extent"], i: number): MeasuredChild => ({ id: String(i), box: { width: extent.width, height: extent.height }, extent, mode: "linked" });

describe("the hand code of the pilots gives the results of the published ireko", () => {
  it("the shapes of random trees: the box, the move, the join and the merge of the bands", async () => {
    await fc.assert(
      fc.property(plannedTree(14), (nodes) => {
        expect(compareShapes(nodes)).toHaveLength(nodes.length);
      }),
    );
  });

  it("the shapes of a node with more bands than the limit", () => {
    // The children of the node 1 are steps of a stair, so each of them has its own band on the two axes.
    const steps = Array.from({ length: 2 * MAX_BANDS + 5 }, (_, k): Planned => ({ p: 1, linked: true, wants: false, w: 1 + (k % 3), h: 2, ox: 3 * k, oy: 10 + 4 * k }));
    const own = compareShapes([{ p: -1, linked: true, wants: true, w: 5, h: 5, ox: 0, oy: 0 }, { p: 0, linked: true, wants: false, w: 5, h: 5, ox: 7, oy: 9 }, ...steps]);
    expect(own[1]?.rows.length).toBeLessThanOrEqual(MAX_BANDS);
    expect(own[1]?.rows.length).toBeGreaterThan(MAX_BANDS / 4);
  });

  it("the test of a box in its container, with the tolerance of the audit", async () => {
    await fc.assert(
      fc.property(auditTree, (nodes) => {
        const expected = nodes.map((node) => {
          const holder = nodes[node.container];
          return holder !== undefined && !holder.clip && !contains(holder, node, TOLERANCE);
        });
        expect(escapes(nodes)).toStrictEqual(expected);
      }),
    );
  });

  it("the strategy layers: the layer of each child and the depth of each layer", async () => {
    await fc.assert(
      fc.property(layersInput(12), ({ extents, ...input }) => {
        const real = layersStrategy.arrange({ ...input, id: "a", depth: 0, children: extents.map(childOf) });
        const main = input.options.side === "bottom" || input.options.side === "top" ? "y" : "x";
        expect(layersArrange({ ...input, extents }).offsets.map((o) => o[main])).toStrictEqual(real.offsets.map((o) => o[main]));
      }),
    );
  });

  it("the strategy layers with no edges: the two offsets of each child", async () => {
    await fc.assert(
      fc.property(layersInput(12), ({ extents, ...input }) => {
        const real = layersStrategy.arrange({ ...input, edges: [], id: "a", depth: 0, children: extents.map(childOf) });
        expect(layersArrange({ ...input, edges: [], extents }).offsets).toStrictEqual(real.offsets);
      }),
    );
  });

  it("the strategy layers: the order in a layer is that of an earlier ireko, and this case shows the difference", () => {
    // ireko 0.2.11 keeps the order with the fewest crossings, and it changes no order without a gain. When this test
    // fails, the two orders agree again: then the test above compares the two offsets for each graph.
    const input = { mode: "nested", self: { width: 0, height: 0 }, gap: 0, options: { side: "bottom", distance: 10, align: "start" }, edges: [{ from: 3, to: 0 }] } as const;
    const extents = Array.from({ length: 6 }, () => ({ x: 0, y: 0, width: 10, height: 10 }));
    const real = layersStrategy.arrange({ ...input, id: "a", depth: 0, children: extents.map(childOf) });
    expect(real.offsets.map((o) => o.x)).toStrictEqual([0, 0, 10, 20, 30, 40]);
    expect(layersArrange({ ...input, extents }).offsets.map((o) => o.x)).toStrictEqual([0, 0, 20, 10, 30, 40]);
  });

  it("the strategy grid", async () => {
    await fc.assert(
      fc.property(gridInput, ({ extents, ...input }) => {
        const real = gridStrategy.arrange({ ...input, id: "a", depth: 0, children: extents.map(childOf) });
        expect(gridArrange({ ...input, extents }).offsets).toStrictEqual(real.offsets);
      }),
    );
  });

  it("the strategy radial, with the pairs of a small ring and the neighbors of a large ring", async () => {
    await fc.assert(
      fc.property(fc.oneof({ arbitrary: radialRing(9), weight: 9 }, { arbitrary: radialLarge, weight: 1 }), ({ children, ...input }) => {
        const real = radialStrategy.arrange({ ...input, id: "a", depth: 0, children: children.map((c, i) => ({ ...childOf(c.extent, i), box: c.box })) });
        expect(radialArrange({ ...input, children }).offsets).toStrictEqual(real.offsets);
      }),
    );
  });
});

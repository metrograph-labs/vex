import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Band } from "./ireko-band.ts";
import { bandLimit, NODE_FIXED_KIDS, NODE_INFINITE, plainRecord, shapeChild, type ShapeChild, shapeExtent, shapeRow, treeShape } from "./inputs.ts";
import { irekoSource, loadModule } from "./ireko-modules.ts";
import { nodeShapeByHand } from "./ireko-shapes-hand.ts";
import { boxShape, joinShapes, MAX_BANDS, moveShape, type Shape } from "./ireko-shapes.ts";

type Run = (records: readonly unknown[], vars: { readonly w: number; readonly h: number; readonly limit: number }) => readonly (readonly [readonly Band[], readonly Band[]])[];

/** This function gives the shape of a node from the module that `irekoSource` prints, as the bench reads it. */
function shapeOf(fuse: boolean): (kids: readonly ShapeChild[], w: number, h: number, limit: number) => Shape {
  const run = loadModule(irekoSource("shape", "throw", fuse), "nodeShape") as Run;
  return (kids, w, h, limit) => {
    const [value] = run(kids.map(plainRecord), { w, h, limit });
    if (value === undefined) throw new Error("The module gives no shape.");
    return { rows: value[0], columns: value[1] };
  };
}

/** The code of ireko for the shape of one node. */
const ireko = (kids: readonly ShapeChild[], w: number, h: number, limit: number): Shape => joinShapes([boxShape(w, h), ...kids.map((c) => moveShape(c.shape, c.ox, c.oy))], limit);

/** This function gives a band from `from` to 9, with `min` 0. */
const at = (from: number, max: number): Band => ({ from, to: 9, min: 0, max });

describe("the shape of a node by hand, the base of the bench of the module", () => {
  const fused = shapeOf(true);
  const plain = shapeOf(false);
  const all = (kids: readonly ShapeChild[], w: number, h: number, limit: number): readonly Shape[] => [nodeShapeByHand, fused, plain].map((shape) => shape(kids, w, h, limit));
  const same = (kids: readonly ShapeChild[], w: number, h: number, limit: number): Shape => {
    const expected = ireko(kids, w, h, limit);
    expect(all(kids, w, h, limit)).toStrictEqual([expected, expected, expected]);
    return expected;
  };

  it("COMPILE.MODULE.SHAPE.SPEED: the hand code, the code of ireko and the module with and without fusion give the same bits", async () => {
    await fc.assert(
      fc.property(fc.array(shapeChild, { minLength: 1, maxLength: 6 }), shapeExtent, shapeExtent, bandLimit(4), (kids, w, h, limit) => {
        const expected = ireko(kids, w, h, limit);
        expect(all(kids, w, h, limit)).toStrictEqual([expected, expected, expected]);
      }),
      { numRuns: 200 },
    );
  });

  it("COMPILE.MODULE.SHAPE.SPEED: a wide node takes the other sort of the hand code, and it gives the same bits", async () => {
    await fc.assert(
      fc.property(fc.array(shapeChild, { minLength: 24, maxLength: 40 }), shapeExtent, shapeExtent, bandLimit(4), (kids, w, h, limit) => {
        const expected = ireko(kids, w, h, limit);
        expect(all(kids, w, h, limit)).toStrictEqual([expected, expected, expected]);
      }),
      { numRuns: 40 },
    );
  });

  it("gives the shapes of the cases of the bench, and each one has bands", () => {
    for (const [count, mixed] of [[3, false], [12, false], [200, false], [200, true]] as const) {
      const kids = shapeRow(count, mixed);
      const before = JSON.stringify(kids);
      expect(same(kids, 100, 40, MAX_BANDS).rows.length).toBeGreaterThan(5);
      // The hand code sorts its own list, and it changes no input.
      expect(JSON.stringify(kids)).toBe(before);
    }
  });

  it("gives the shape of the tree of 1,111 nodes of the bench", () => {
    const [expected, ...shapes] = [ireko, nodeShapeByHand, fused, plain].map((shape) => treeShape((kids) => shape(kids, 100, 40, MAX_BANDS)));
    expect(expected?.rows.length).toBeGreaterThan(5);
    expect(shapes).toStrictEqual([expected, expected, expected]);
  });

  it("gives the shapes of the fixed nodes, of infinite ends, of no band and of a cut at -0", () => {
    same(NODE_FIXED_KIDS, 100, 20, 2);
    for (const [kids, w, h] of NODE_INFINITE) same(kids, w, h, MAX_BANDS);
    const none = { ox: 0, oy: 0, shape: { rows: [], columns: [] } };
    expect(same([none], 0, 0, MAX_BANDS)).toStrictEqual({ rows: [], columns: [] });
    const zero = same([{ ox: -0, oy: -0, shape: { rows: [at(-3, 5), { from: -3, to: -0, min: 0, max: 7 }], columns: [at(-0, 2), at(0, 30)] } }], 10, 4, MAX_BANDS);
    for (const b of [...zero.rows, ...zero.columns]) expect([b.from, b.to].some((x) => Object.is(x, -0))).toBe(false);
  });
});

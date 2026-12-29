/**
 * This script prints the heap bytes of one call for the shape of one node of ireko, after the engine compiled the code.
 * The test `shape-alloc.test.ts` starts it with `SHAPE_ALLOC_FLAGS`. The first argument is `ireko` or the file of a print
 * of `NODE_SHAPE`. The arm `ireko` is `joinShapes`, the code that the module replaces. The second argument is the file of
 * the children as JSON.
 *
 * A record that a step of a fold makes costs time on each processor, but the part of the time is not the same on each
 * one. The bytes do not change with the processor, so they show such a record with no clock.
 *
 * The process of a module imports no code of vex. V8 has one hidden class for all the objects with the fields of a band.
 * Thus an object of another program can change the bytes of each band, and an app with a module does not have that program.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { ShapeChild } from "../src/inputs.ts";

/** The count of the children in the calls before the count of the bytes. The engine then has compiled each function. */
const WARM_CHILDREN = 400_000;
/** The count of the children in the calls of the count. The new space of `SHAPE_ALLOC_FLAGS` holds their objects. */
const COUNTED_CHILDREN = 1600;
/** The size of the node, and the limit of ireko for its bands (`MAX_BANDS`). */
const VARS = { w: 100, h: 40, limit: 64 };

/** This function gives the code of an arm. Only the arm `ireko` imports the code of the pilots. */
async function armOf(id: string): Promise<(kids: readonly ShapeChild[]) => unknown> {
  if (id === "ireko") {
    const { boxShape, joinShapes, moveShape } = await import("../src/ireko-shapes.ts");
    return (kids) => joinShapes([boxShape(VARS.w, VARS.h), ...kids.map((c) => moveShape(c.shape, c.ox, c.oy))], VARS.limit);
  }
  const { nodeShape } = (await import(pathToFileURL(id).href)) as { readonly nodeShape: (records: unknown, vars: unknown) => unknown };
  return (kids) => nodeShape(kids.map((c) => ({ ox: c.ox, oy: c.oy, rows: c.shape.rows, cols: c.shape.columns })), VARS);
}

const [id = "", file = ""] = process.argv.slice(2);
const { gc } = globalThis as { readonly gc?: () => void };
if (gc === undefined) throw new Error("shape-alloc: this process needs --expose-gc.");
const kids = JSON.parse(readFileSync(file, "utf8")) as readonly ShapeChild[];
const arm = await armOf(id);
for (let k = 0; k < WARM_CHILDREN; k += kids.length) arm(kids);
gc();
const calls = Math.max(1, Math.round(COUNTED_CHILDREN / kids.length));
const before = process.memoryUsage().heapUsed;
for (let k = 0; k < calls; k++) arm(kids);
console.info(Math.round((process.memoryUsage().heapUsed - before) / calls));

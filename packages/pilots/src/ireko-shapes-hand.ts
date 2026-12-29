/**
 * The shape of one node of ireko, written by hand for speed. It is the arm `fast` of `bench/shape-speed.ts`. That bench
 * tells how far the module of `NODE_SHAPE` is from the code that a person writes for a hot path.
 *
 * `joinShapes` of `ireko-shapes.ts` is the code of ireko, and it is easy to read. It makes a new list in each step,
 * for example the moved bands, the valid bands and the open bands of each segment. The code here gives the same bits with
 * three lists for each axis: the bands, their ends and the open bands.
 * It keeps no state between two calls. `ireko-shapes-hand.test.ts` compares it with the code of ireko and with the module.
 */
import type { Band } from "./ireko-band.ts";
import type { ShapeChild } from "./inputs.ts";
import { MAX_BANDS, type Shape } from "./ireko-shapes.ts";

/** The largest count of items that `sortedBands` and `sortedEnds` sort with insertion. The sort of the engine takes a longer list. */
const FEW = 24;

/** This function adds the band to the list when it has a size, as the filter of `mergeBands` of ireko. */
function add(bands: Band[], from: number, to: number, min: number, max: number): void {
  if (to > from && max >= min) bands.push({ from, to, min, max });
}

/** This function sorts the bands in place in the order of `from`. Bands with an equal start keep their order. */
function sortedBands(bands: Band[]): void {
  if (bands.length > FEW) {
    // oxlint-disable-next-line unicorn/no-array-sort -- the list belongs to this file, and a copy costs time.
    bands.sort((a, b) => a.from - b.from);
    return;
  }
  for (let i = 1; i < bands.length; i++) {
    const band = bands[i] as Band;
    let k = i - 1;
    for (; k >= 0 && (bands[k] as Band).from > band.from; k--) bands[k + 1] = bands[k] as Band;
    bands[k + 1] = band;
  }
}

/** This function gives the ends of the bands from the lowest to the highest. */
function sortedEnds(bands: readonly Band[]): Float64Array {
  const ends = new Float64Array(bands.length);
  if (bands.length > FEW) {
    for (let i = 0; i < bands.length; i++) ends[i] = (bands[i] as Band).to;
    // oxlint-disable-next-line unicorn/no-array-sort -- the array is new.
    return ends.sort();
  }
  for (let i = 0; i < bands.length; i++) {
    const end = (bands[i] as Band).to;
    let k = i - 1;
    for (; k >= 0 && (ends[k] as number) > end; k--) ends[k + 1] = ends[k] as number;
    ends[k + 1] = end;
  }
  return ends;
}

/** This function joins pairs of neighbor bands in place until at most `limit` bands remain, as `coarsen` of ireko. */
function coarsen(bands: Band[], limit: number): Band[] {
  while (bands.length > limit) {
    let kept = 0;
    for (let i = 0; i < bands.length; i += 2) {
      const a = bands[i] as Band;
      const b = bands[i + 1];
      bands[kept++] = b === undefined ? a : { from: a.from, to: b.to, min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) };
    }
    bands.length = kept;
  }
  return bands;
}

/**
 * This function merges the bands with one sweep over their starts and their ends. It takes the list: it sorts it in place.
 *
 * At each cut `x`, one loop over the open bands drops the bands that end there. The same loop reads the lowest `min` and
 * the highest `max` of the others. The bands that start at `x` come after them, so equal values keep the order of ireko.
 */
function sweep(bands: Band[], limit: number): Band[] {
  const out: Band[] = [];
  const n = bands.length;
  if (n === 0) return out;
  sortedBands(bands);
  const ends = sortedEnds(bands);
  const open: Band[] = [];
  let count = 0;
  let start = 0;
  let end = 0;
  let [from, to, low, high] = [0, Number.NaN, 0, 0];
  // The set of the cuts of ireko turns -0 into 0, and so does the sum with 0.
  let x = (bands[0] as Band).from + 0;
  for (;;) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let kept = 0;
    for (let i = 0; i < count; i++) {
      const band = open[i] as Band;
      if (band.to <= x) continue;
      open[kept++] = band;
      if (band.min < min) min = band.min;
      if (band.max > max) max = band.max;
    }
    for (; start < n && (bands[start] as Band).from <= x; start++) {
      const band = bands[start] as Band;
      open[kept++] = band;
      if (band.min < min) min = band.min;
      if (band.max > max) max = band.max;
    }
    count = kept;
    while (end < n && (ends[end] as number) <= x) end++;
    if (end === n) break;
    const next = Math.min(ends[end] as number, start < n ? (bands[start] as Band).from : Number.POSITIVE_INFINITY) + 0;
    if (count > 0) {
      if (to === x && low === min && high === max) {
        to = next;
      } else {
        // `to` is `NaN` before the first band.
        if (to === to) out.push({ from, to, min: low, max: high });
        [from, to, low, high] = [x, next, min, max];
      }
    }
    x = next;
  }
  out.push({ from, to, min: low, max: high });
  return coarsen(out, limit);
}

/**
 * This function gives the shape of a node with the box `w` by `h` from its children. The shape is the join of the box with
 * the moved shapes of the children. Each axis has at most `limit` bands.
 */
export function nodeShapeByHand(kids: readonly ShapeChild[], w: number, h: number, limit: number = MAX_BANDS): Shape {
  const rows: Band[] = [];
  const columns: Band[] = [];
  add(rows, 0, h, 0, w);
  add(columns, 0, w, 0, h);
  for (let i = 0; i < kids.length; i++) {
    const { ox, oy, shape } = kids[i] as ShapeChild;
    for (let k = 0; k < shape.rows.length; k++) {
      const b = shape.rows[k] as Band;
      add(rows, b.from + oy, b.to + oy, b.min + ox, b.max + ox);
    }
    for (let k = 0; k < shape.columns.length; k++) {
      const b = shape.columns[k] as Band;
      add(columns, b.from + ox, b.to + ox, b.min + oy, b.max + oy);
    }
  }
  return { rows: sweep(rows, limit), columns: sweep(columns, limit) };
}

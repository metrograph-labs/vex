/**
 * The search of the router `avoid` of ireko with the kernel op `aStar` of `DigraphDomain` (DIGRAPH.ASTAR). The bench
 * `../bench/avoid-speed.ts` times it against ireko and against the module of `AVOID_PROGRAM`.
 *
 * The op has one start and one goal, and the router has up to four of each. Thus the graph has two more nodes. The arcs
 * from the node `start` hold the cost of a side that faces away. The arcs to the node `goal` hold the cost of the last
 * bend. The other nodes are the states of ireko: a grid point and the axis of the last step.
 *
 * The route has the cost of the route of ireko, but not always its points. ireko breaks a tie by the order of its heap.
 * The op breaks a tie by the lower node (DIGRAPH.ASTAR.TIES).
 *
 * The grid and the graph are plain TypeScript, not a program. This gives the op its best case: a program that makes the
 * same graph cannot be faster than this code.
 */
import { DigraphDomain, type Digraph } from "@mark1russell7/vex-domains";
import { ROUTE_BEND, ROUTE_EPSILON, ROUTE_MARGIN, type RoutePoint, type RouteRect, type RouterEdge } from "./ireko-route.ts";

/** The sides of a box in the order of ireko: bottom, right, top, left. Each side is its direction out of the box. */
const OUT: readonly RoutePoint[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];
const FROM = { down: 0, right: 1, up: 2, left: 3 } as const;

/** The input of the op `aStar` for one edge, with the point of each grid index. */
export interface StarSearch {
  readonly graph: Digraph;
  readonly start: number;
  readonly goal: number;
  readonly estimates: readonly number[];
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  /** The point on the box for each grid index of a start, and for each grid index of a goal. */
  readonly ports: { readonly source: ReadonlyMap<number, RoutePoint>; readonly target: ReadonlyMap<number, RoutePoint> };
}

const centerOf = (b: RouteRect): RoutePoint => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

const contains = (a: RouteRect, b: RouteRect): boolean => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;

/** The side `side` of a box: the point at its middle, and the point outside it at the distance of the margin. */
function endOf(b: RouteRect, side: number): { readonly side: number; readonly port: RoutePoint; readonly stub: RoutePoint } {
  const c = centerOf(b);
  const out = OUT[side] as RoutePoint;
  const port = { x: c.x + (out.x * b.width) / 2, y: c.y + (out.y * b.height) / 2 };
  return { side, port, stub: { x: port.x + out.x * ROUTE_MARGIN, y: port.y + out.y * ROUTE_MARGIN } };
}

/** The grid lines of one axis: the sorted values, with no value within the tolerance of the value before it. */
const axisOf = (values: readonly number[]): number[] => values.toSorted((a, b) => a - b).filter((value, i, sorted) => i === 0 || value - (sorted[i - 1] ?? 0) > ROUTE_EPSILON);

/** The grid lines of one axis: a frame around all boxes and stubs, then each side and each stub. */
const linesOf = (low: readonly number[], high: readonly number[], stubs: readonly number[]): number[] =>
  axisOf([Math.min(...low, ...stubs) - ROUTE_MARGIN, Math.max(...high, ...stubs) + ROUTE_MARGIN, ...low, ...high, ...stubs]);

const lineOf = (lines: readonly number[], value: number): number => lines.findIndex((line) => Math.abs(line - value) <= ROUTE_EPSILON);

/** The first grid line that is not below the value, as `find` of ireko. */
function firstLine(lines: readonly number[], value: number): number {
  const i = lines.findIndex((line) => line >= value - ROUTE_EPSILON);
  return i < 0 ? lines.length - 1 : i;
}

/** This function gives the graph of the search of an edge. It gives `undefined` for nested boxes, and for an edge with no free goal. */
export function starSearch({ source, target, direction, obstacles = [] }: RouterEdge): StarSearch | undefined {
  if (contains(source, target) || contains(target, source)) return undefined;
  const boxes = [...obstacles, source, target].map((b) => ({ x0: b.x - ROUTE_MARGIN, y0: b.y - ROUTE_MARGIN, x1: b.x - ROUTE_MARGIN + (b.width + 2 * ROUTE_MARGIN), y1: b.y - ROUTE_MARGIN + (b.height + 2 * ROUTE_MARGIN) }));
  const sides = direction === undefined ? [0, 1, 2, 3] : [FROM[direction]];
  const starts = sides.map((side) => endOf(source, side));
  const ends = sides.map((side) => endOf(target, direction === undefined ? side : (side + 2) % 4));
  const stubs = [...starts, ...ends].map((e) => e.stub);
  const xs = linesOf(
    boxes.map((b) => b.x0),
    boxes.map((b) => b.x1),
    stubs.map((p) => p.x),
  );
  const ys = linesOf(
    boxes.map((b) => b.y0),
    boxes.map((b) => b.y1),
    stubs.map((p) => p.y),
  );
  const w = xs.length;
  const h = ys.length;
  // A closed point is inside a box. A closed step to the right or down crosses the inside of a box.
  const closed = new Uint8Array(w * h);
  const closedX = new Uint8Array(w * h);
  const closedY = new Uint8Array(w * h);
  for (const b of boxes) {
    const [x0, x1, y0, y1] = [firstLine(xs, b.x0), firstLine(xs, b.x1), firstLine(ys, b.y0), firstLine(ys, b.y1)];
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const inX = i > x0 && i < x1;
        const inY = j > y0 && j < y1;
        if (inX && inY) closed[j * w + i] = 1;
        if (i < x1 && inY) closedX[j * w + i] = 1;
        if (j < y1 && inX) closedY[j * w + i] = 1;
      }
    }
  }
  const freeAt = (p: RoutePoint): number => {
    const i = lineOf(xs, p.x);
    const j = lineOf(ys, p.y);
    return i < 0 || j < 0 || closed[j * w + i] === 1 ? -1 : j * w + i;
  };
  // Two goals at one point: the last side counts, as in the map of ireko.
  const goals = new Map(ends.map((e) => [freeAt(e.stub), e] as const).filter(([g]) => g >= 0));
  if (goals.size === 0) return undefined;

  const start = 2 * w * h;
  const goal = start + 1;
  const froms: number[] = [];
  const tos: number[] = [];
  const costs: number[] = [];
  const arc = (from: number, to: number, cost: number): void => {
    froms.push(from);
    tos.push(to);
    costs.push(cost);
  };
  const [a, b] = [centerOf(source), centerOf(target)];
  const first = new Map<number, RoutePoint>();
  for (const { side, port, stub } of starts) {
    const g = freeAt(stub);
    const out = OUT[side] as RoutePoint;
    if (g < 0) continue;
    if (!first.has(g)) first.set(g, port);
    arc(start, 2 * g + 1 - (side % 2), out.x * (b.x - a.x) + out.y * (b.y - a.y) < 0 ? ROUTE_BEND : 0);
  }
  // Each open step between two grid points is four arcs: two directions, and from each of the two axes.
  const step = (g: number, to: number, axis: number, length: number): void => {
    for (const [p, q] of [
      [g, to],
      [to, g],
    ] as const) {
      arc(2 * p + axis, 2 * q + axis, length);
      arc(2 * p + 1 - axis, 2 * q + axis, length + ROUTE_BEND);
    }
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const g = j * w + i;
      if (closed[g] === 1) continue;
      if (i + 1 < w && closed[g + 1] === 0 && closedX[g] === 0) step(g, g + 1, 0, (xs[i + 1] ?? 0) - (xs[i] ?? 0));
      if (j + 1 < h && closed[g + w] === 0 && closedY[g] === 0) step(g, g + w, 1, (ys[j + 1] ?? 0) - (ys[j] ?? 0));
    }
  }
  const ideal: RoutePoint[] = [];
  for (const [g, { side }] of goals) {
    const axis = 1 - (side % 2);
    arc(2 * g + axis, goal, 0);
    arc(2 * g + 1 - axis, goal, ROUTE_BEND);
    ideal.push({ x: xs[g % w] ?? 0, y: ys[Math.floor(g / w)] ?? 0 });
  }
  const estimates: number[] = [];
  for (const y of ys) {
    for (const x of xs) {
      const least = Math.min(...ideal.map((p) => Math.abs(p.x - x) + Math.abs(p.y - y)));
      estimates.push(least, least);
    }
  }
  estimates.push(0, 0);
  return { graph: { nodes: goal + 1, froms, tos, costs }, start, goal, estimates, xs, ys, ports: { source: first, target: new Map([...goals].map(([g, { port }]) => [g, port])) } };
}

/** The arcs of the cheapest path, or `undefined` when no path goes to a goal. The op gives an error for that graph. */
export function starArcs({ graph, start, goal, estimates }: StarSearch): readonly number[] | undefined {
  try {
    return DigraphDomain.ops.aStar.fn(graph, start, goal, estimates).items.map((item) => (item.result.ok ? item.result.value : -1));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("the graph has no path")) return undefined;
    throw error;
  }
}

/** The cost of a path, as the search of ireko counts it. */
export const starCost = ({ graph }: StarSearch, arcs: readonly number[]): number => arcs.reduce((sum, arc) => sum + (graph.costs?.[arc] ?? 0), 0);

const near = (a: number, b: number): boolean => Math.abs(a - b) <= ROUTE_EPSILON;

/** The points of the route of a path: the port of the source, the corners, and the port of the target. */
export function starPoints({ graph, xs, ys, ports }: StarSearch, arcs: readonly number[]): RoutePoint[] {
  const grid = arcs.slice(0, -1).map((arc) => Math.floor((graph.tos[arc] ?? 0) / 2));
  const path = grid.map((g) => ({ x: xs[g % xs.length] ?? 0, y: ys[Math.floor(g / xs.length)] ?? 0 }));
  const out: RoutePoint[] = [];
  for (const p of [ports.source.get(grid[0] ?? -1), ...path, ports.target.get(grid.at(-1) ?? -1)]) {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (p === undefined || (b !== undefined && near(b.x, p.x) && near(b.y, p.y))) continue;
    if (a !== undefined && b !== undefined && ((near(a.x, b.x) && near(b.x, p.x)) || (near(a.y, b.y) && near(b.y, p.y)))) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

/** The route of an edge with the kernel op, or `undefined` for an edge that has no path in the grid. */
export function starRoute(edge: RouterEdge): RoutePoint[] | undefined {
  const star = starSearch(edge);
  const arcs = star === undefined ? undefined : starArcs(star);
  return star === undefined || arcs === undefined ? undefined : starPoints(star, arcs);
}

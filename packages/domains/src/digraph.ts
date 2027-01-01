import { defineDomain, type Domain, type FnOp, type VexList } from "@mark1russell7/vex";

/**
 * A directed graph as plain data (DIGRAPH.VALUE). `nodes` is the number of nodes, and a node is a number from 0. The arc at the
 * position `i` goes from the node `froms[i]` to the node `tos[i]`. `costs[i]` is its cost, and without `costs` each arc
 * has the cost 1.
 */
export interface Digraph {
  readonly nodes: number;
  readonly froms: readonly number[];
  readonly tos: readonly number[];
  readonly costs?: readonly number[];
}

/**
 * The part of a depth-first search that `depthFirst` gives (DIGRAPH.DFS).
 *
 * - `order`: the nodes in the order in which the search finds them.
 * - `finished`: the nodes in the order in which the search leaves them.
 * - `parents`: for each node, the node before it in its search tree, and -1 for a root.
 * - `back`: the positions of the arcs that close a cycle, in rising order. The graph without them has no cycle.
 */
export type DepthFirstPart = "order" | "finished" | "parents" | "back";

/** The ops of `DigraphDomain`. */
export type DigraphOps = {
  readonly from: FnOp<Digraph, (g: Digraph, arc: number) => number>;
  readonly to: FnOp<Digraph, (g: Digraph, arc: number) => number>;
  readonly cost: FnOp<Digraph, (g: Digraph, arc: number) => number>;
  readonly depthFirst: FnOp<Digraph, (g: Digraph, part: string) => VexList<number>>;
  readonly aStar: FnOp<Digraph, (g: Digraph, start: number, goal: number, estimates: unknown) => VexList<number>>;
};

/** The most nodes of a graph of a search. A larger graph gives an error. */
const MAX_NODES = 1_000_000;

/**
 * The size of a search (WORK.OP). The result has at most one item for each node or for each arc. The search also makes
 * lists over the nodes and over the arcs, so the size counts the two. A graph above the limit of the nodes starts no search.
 */
const searchSize = (g: Digraph): { readonly items: number } => ({ items: g.nodes > MAX_NODES ? 0 : g.nodes + g.froms.length });

/**
 * The domain of directed graphs. Its ops run the searches that are long as a loop of a program: a depth-first search and
 * the A* search. Each op is a function of plain data, so a standalone module can copy the domain. Put `DigraphDomain`
 * before `JsonDomain`, which accepts the same objects.
 */
export const DigraphDomain: Domain<"Digraph", Digraph, DigraphOps> = defineDomain<"Digraph", Digraph, DigraphOps>({
  name: "Digraph",
  // The test reads no item of a list, so its time does not grow with the graph. Each op checks the items that it reads.
  is: (u: unknown): u is Digraph => {
    if (typeof u !== "object" || u === null || ![Object.prototype, null].includes(Object.getPrototypeOf(u) as object | null)) return false;
    const g = u as Readonly<Record<string, unknown>>;
    if (!Number.isSafeInteger(g["nodes"]) || (g["nodes"] as number) < 0 || !Array.isArray(g["froms"]) || !Array.isArray(g["tos"]) || g["froms"].length !== g["tos"].length) return false;
    const costs = Object.hasOwn(g, "costs");
    return Object.keys(g).length === (costs ? 4 : 3) && (!costs || (Array.isArray(g["costs"]) && g["costs"].length === g["froms"].length));
  },
  samples: (): readonly Digraph[] => [
    { nodes: 4, froms: [0, 1, 2, 0], tos: [1, 2, 0, 3], costs: [1, 2, 0, 5] },
    { nodes: 2, froms: [0], tos: [1] },
    { nodes: 0, froms: [], tos: [] },
  ],
  ops: {
    // Each op reads no name outside itself, so a module can copy its text.
    from: {
      fn: (g: Digraph, arc: number): number => {
        const node = g.froms[arc];
        if (node === undefined) throw new Error(`the graph has no arc ${arc}`);
        return node;
      },
      params: ["number"],
      returns: "number",
    },
    to: {
      fn: (g: Digraph, arc: number): number => {
        const node = g.tos[arc];
        if (node === undefined) throw new Error(`the graph has no arc ${arc}`);
        return node;
      },
      params: ["number"],
      returns: "number",
    },
    cost: {
      fn: (g: Digraph, arc: number): number => {
        const cost = g.froms[arc] === undefined ? undefined : g.costs === undefined ? 1 : g.costs[arc];
        if (cost === undefined) throw new Error(`the graph has no arc ${arc}`);
        return cost;
      },
      params: ["number"],
      returns: "number",
    },
    depthFirst: {
      fn: (g: Digraph, part: string): VexList<number> => {
        const { nodes, froms, tos } = g;
        if (!["order", "finished", "parents", "back"].includes(part)) throw new Error(`"depthFirst" gives the part "order", "finished", "parents" or "back", not ${JSON.stringify(part)}`);
        if (nodes > 1_000_000) throw new Error(`"depthFirst" takes a graph with at most 1000000 nodes, not ${nodes}`);
        // The arcs of the node n are at the places first[n] to first[n + 1] of `arcs`, in the order of their positions.
        const first = new Int32Array(nodes + 1);
        for (let i = 0; i < froms.length; i++) {
          const a = froms[i];
          const b = tos[i];
          if (a === undefined || b === undefined || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= nodes || b >= nodes) throw new Error(`the arc ${i} has an end that is not a node of the graph`);
          first[a + 1] = (first[a + 1] ?? 0) + 1;
        }
        for (let n = 0; n < nodes; n++) first[n + 1] = (first[n + 1] ?? 0) + (first[n] ?? 0);
        const next = first.slice();
        const arcs = new Int32Array(froms.length);
        for (const [i, a] of froms.entries()) {
          const place = next[a] ?? 0;
          arcs[place] = i;
          next[a] = place + 1;
        }
        next.set(first);
        // The state of a node: 0 before the search finds it, 1 while the search is in it, and 2 after the search leaves it.
        const state = new Uint8Array(nodes);
        const order: number[] = [];
        const finished: number[] = [];
        const parents = Array.from({ length: nodes }, () => -1);
        const back: number[] = [];
        for (let root = 0; root < nodes; root++) {
          if (state[root] !== 0) continue;
          state[root] = 1;
          order.push(root);
          const stack = [root];
          for (let node = stack.at(-1); node !== undefined; node = stack.at(-1)) {
            const place = next[node] ?? 0;
            if (place === first[node + 1]) {
              state[node] = 2;
              finished.push(node);
              stack.pop();
              continue;
            }
            next[node] = place + 1;
            const arc = arcs[place] ?? 0;
            const to = tos[arc] ?? 0;
            if (state[to] === 1) back.push(arc);
            if (state[to] !== 0) continue;
            state[to] = 1;
            order.push(to);
            parents[to] = node;
            stack.push(to);
          }
        }
        back.sort((a, b) => a - b);
        const items = part === "order" ? order : part === "finished" ? finished : part === "parents" ? parents : back;
        return Object.freeze({ kind: "vex.list", items: Object.freeze(items.map((value, i) => ({ key: String(i), result: { ok: true as const, value } }))) });
      },
      params: ["string"],
      returns: "list:number",
      // The number `nodes` sets the length of the lists, so the size of the graph gives no bound.
      size: { size: ["unbounded", 0] },
      makes: searchSize,
    },
    aStar: {
      fn: (g: Digraph, start: number, goal: number, estimates: unknown): VexList<number> => {
        const { nodes, froms, tos, costs } = g;
        if (nodes > 1_000_000) throw new Error(`"aStar" takes a graph with at most 1000000 nodes, not ${nodes}`);
        if (!Number.isInteger(start) || start < 0 || start >= nodes) throw new Error(`the start ${start} is not a node of the graph`);
        if (!Number.isInteger(goal) || goal < 0 || goal >= nodes) throw new Error(`the goal ${goal} is not a node of the graph`);
        // The estimates are an array, or a list of Vex. An error item of a list has no value, so it is not a finite number.
        const list = estimates as VexList | null | undefined;
        if (!Array.isArray(estimates) && (list?.kind !== "vex.list" || !Array.isArray(list.items))) throw new Error('"aStar" needs a list of estimates, with one for each node');
        const guess: readonly unknown[] = Array.isArray(estimates) ? (estimates as readonly unknown[]) : (list as VexList).items.map((it) => (it.result.ok ? it.result.value : undefined));
        if (guess.length !== nodes) throw new Error(`"aStar" needs one estimate for each node: ${nodes}, not ${guess.length}`);
        for (let n = 0; n < nodes; n++) if (!Number.isFinite(guess[n])) throw new Error(`the estimate of the node ${n} is not a finite number`);
        const first = new Int32Array(nodes + 1);
        for (let i = 0; i < froms.length; i++) {
          const a = froms[i];
          const b = tos[i];
          if (a === undefined || b === undefined || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= nodes || b >= nodes) throw new Error(`the arc ${i} has an end that is not a node of the graph`);
          const cost = costs === undefined ? 1 : costs[i];
          if (cost === undefined || !Number.isFinite(cost) || cost < 0) throw new Error(`the cost of the arc ${i} is not a finite number from 0`);
          first[a + 1] = (first[a + 1] ?? 0) + 1;
        }
        for (let n = 0; n < nodes; n++) first[n + 1] = (first[n + 1] ?? 0) + (first[n] ?? 0);
        const next = first.slice();
        const arcs = new Int32Array(froms.length);
        for (const [i, a] of froms.entries()) {
          const place = next[a] ?? 0;
          arcs[place] = i;
          next[a] = place + 1;
        }
        // The cost of the best path to each node, the arc that ends it, and a mark for a node that the search expanded.
        const best = new Float64Array(nodes).fill(Number.POSITIVE_INFINITY);
        const via = new Int32Array(nodes).fill(-1);
        const expanded = new Uint8Array(nodes);
        // A binary heap of [cost + estimate, node, cost]. A path that got a cheaper copy stays in the heap, and the search skips it.
        const heap: (readonly [total: number, node: number, cost: number])[] = [];
        // oxlint-disable-next-line unicorn/consistent-function-scoping -- a module copies the text of the op, so the op holds each function that it calls.
        const before = (a: readonly [number, number, number], b: readonly [number, number, number]): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
        const push = (x: readonly [number, number, number]): void => {
          let i = heap.length;
          for (;;) {
            const up = (i - 1) >> 1;
            const above = i === 0 ? undefined : heap[up];
            if (above === undefined || !before(x, above)) break;
            heap[i] = above;
            i = up;
          }
          heap[i] = x;
        };
        const pop = (): readonly [number, number, number] | undefined => {
          const top = heap[0];
          const x = heap.pop();
          if (x === undefined || heap.length === 0) return top;
          let i = 0;
          for (;;) {
            const left = heap[2 * i + 1];
            const right = heap[2 * i + 2];
            const down = right !== undefined && left !== undefined && before(right, left) ? right : left;
            if (down === undefined || !before(down, x)) break;
            heap[i] = down;
            i = down === right ? 2 * i + 2 : 2 * i + 1;
          }
          heap[i] = x;
          return top;
        };
        best[start] = 0;
        push([guess[start] as number, start, 0]);
        let again = 0;
        for (let top = pop(); top !== undefined; top = pop()) {
          const [, node, cost] = top;
          if (cost !== best[node]) continue;
          if (node === goal) {
            const path: number[] = [];
            for (let at = goal; at !== start; at = froms[path.at(-1) ?? 0] ?? start) path.push(via[at] ?? 0);
            path.reverse();
            return Object.freeze({ kind: "vex.list", items: Object.freeze(path.map((value, i) => ({ key: String(i), result: { ok: true as const, value } }))) });
          }
          if (expanded[node] === 1 && ++again > 100_000) throw new Error(`"aStar" expanded nodes again more than 100000 times. The estimates fall too fast along an arc`);
          expanded[node] = 1;
          for (let place = first[node] ?? 0; place < (first[node + 1] ?? 0); place++) {
            const arc = arcs[place] ?? 0;
            const to = tos[arc] ?? 0;
            const sum = cost + (costs === undefined ? 1 : (costs[arc] ?? 0));
            if (sum >= (best[to] ?? 0)) continue;
            best[to] = sum;
            via[to] = arc;
            push([sum + (guess[to] as number), to, sum]);
          }
        }
        throw new Error(`the graph has no path from the node ${start} to the node ${goal}`);
      },
      params: ["number", "number", "any"],
      returns: "list:number",
      // A path has each arc at most one time.
      size: { size: [1, 0, 0, 0], inner: [0], item: [0], keys: "position" },
      makes: searchSize,
    },
  },
});

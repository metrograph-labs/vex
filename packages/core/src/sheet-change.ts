/**
 * The cells of a sheet that a change of records reaches (SHEET.CHANGE.REACH). The search reads the formulas, not the
 * evaluations. Thus a run pays nothing for it before a change, and it is the same for each tier.
 *
 * A read of a formula is a path of steps from its cell: moves and axes. The search goes back along each path. The keys
 * that read the parent of a changed key are the children of that key, for example. Each step back gives each key that
 * can read a changed key, and possibly more keys. Thus a cell that the search does not find keeps its result.
 */
import { CELL_KIND, isCellRef } from "./cell-ref.ts";
import { addrExprs, axisExprs, children, isFixedAddr, listOf, shapeError, splitLimit, type Addr, type Axis, type Expr, type FixedMove } from "./ir.ts";
import { applyMove, axisTargets, type Space } from "./space.ts";

/** The axis of a loop without its tests and its reverse order. They do not add a target. */
type BaseAxis = Exclude<Axis, { readonly t: "where" | "reverse" | "list" }>;

/** A step of a read. `any` goes to a key that only an evaluation knows, in the same space. */
type Step = FixedMove | BaseAxis | { readonly t: "any" };

/** The steps from a cell to a read, the last step first. A formula reads its own key with no step. */
interface Path {
  readonly step: Step;
  readonly up: Path | undefined;
}

/** The steps of a read in the body of a function. Each call has its own position, also in another table (FN.CALL). */
const ANYWHERE = "anywhere";

type From = Path | undefined | typeof ANYWHERE;

/** A read of a formula: the first field of a path in a record, the whole record, or a cell of a column. */
interface Read {
  readonly from: From;
  readonly field?: string;
  readonly column?: string;
}

/** The reads of a formula. A formula with an extension of the host is open: it can read each record. */
interface Reads {
  readonly reads: readonly Read[];
  readonly open: boolean;
}

const ANY: Step = { t: "any" };

const then = (from: From, step: Step): From => (from === ANYWHERE ? from : { step, up: from });

/** This function gives the path after an address. A computed move goes to a key that only an evaluation knows. */
function along(from: From, at: Addr | undefined): From {
  if (at === undefined || from === ANYWHERE) return from;
  if (!isFixedAddr(at)) return then(from, ANY);
  let out: From = from;
  for (const m of at) {
    if (m.t !== "origin") out = then(out, m);
    // The origin is the key of the cell, or the target of the innermost axis table (AXIS.TABLE).
    else while (out !== undefined && out !== ANYWHERE && out.step.t !== "table") out = out.up;
  }
  return out;
}

/** This function gives the path to the targets of an axis. */
function into(from: From, axis: Axis): From {
  let base = axis;
  while (base.t === "where" || base.t === "reverse") base = base.axis;
  return then(from, base.t === "list" ? ANY : base);
}

const READS = new WeakMap<Expr, Reads>();

/** This function gives the reads of a formula, one time for each formula. It walks the formula with a stack. */
function readsIn(formula: Expr): Reads {
  const known = READS.get(formula);
  if (known !== undefined) return known;
  const reads: Read[] = [];
  let open = false;
  // An expression that is not valid reads nothing: its result is one error at each key (EVAL.SHAPE).
  const todo: [Expr, From][] = shapeError(formula) === undefined ? [[formula, undefined]] : [];
  const visit = (es: Iterable<Expr>, from: From): void => {
    for (const e of es) todo.push([e, from]);
  };
  for (let item = todo.pop(); item !== undefined; item = todo.pop()) {
    const [e, from] = item;
    const split = e.tag === "iterate" ? splitLimit(e) : undefined;
    if (split !== undefined) visit(split, from);
    else if (e.tag === "ref") {
      const [field] = e.path;
      reads.push({ from: along(from, e.at), ...(field === undefined ? {} : { field }) });
      visit(addrExprs(e.at), from);
    } else if (e.tag === "each" || e.tag === "fold") {
      const start = along(from, e.at);
      const list = listOf(e.axis);
      visit([...(e.tag === "each" ? [e.body] : Object.values(e.step)), ...axisExprs(e.axis).filter((x) => x !== list)], into(start, e.axis));
      // The list of the axis list evaluates at the key of the address (AXIS.LIST).
      if (list !== undefined) visit([list], start);
      visit([...(e.tag === "fold" ? [...Object.values(e.init), e.result] : []), ...addrExprs(e.at)], from);
    } else if (e.tag === "fix") visit(children(e), then(from, ANY));
    else if (e.tag === "fn") visit(children(e), ANYWHERE);
    else if (e.tag !== "ext") visit(children(e), from);
    else if (e.kind !== CELL_KIND) open = true;
    else if (isCellRef(e.data)) reads.push({ from: along(from, e.data.at), column: e.data.column });
  }
  const out: Reads = { reads, open };
  READS.set(formula, out);
  return out;
}

/** This function adds the keys at the ends of an axis from each key of a set. An error has no target. */
function targetsOf(s: Space, to: ReadonlySet<string>, axis: Exclude<Axis, { readonly t: "where" }>): ReadonlySet<string> {
  const out = new Set<string>();
  for (const k of to) {
    const r = axisTargets(s, { origin: k, focus: k }, axis);
    if (r.ok) for (const x of r.value) out.add(x);
  }
  return out;
}

/** This function adds the key at the end of a move from each key of a set. An error has no key. */
function movesOf(s: Space, to: ReadonlySet<string>, move: FixedMove): ReadonlySet<string> {
  const out = new Set<string>();
  for (const k of to) {
    const r = applyMove(s, { origin: k, focus: k }, move);
    if (r.ok) out.add(r.value);
  }
  return out;
}

/** This function gives each key with a path of edges to another key of a set. */
function reaching(s: Space, to: ReadonlySet<string>): ReadonlySet<string> {
  const out = new Set<string>();
  const queue = [...to];
  // The loop also reads the keys that it adds to the queue.
  for (const k of queue) {
    for (const p of s.predecessorsOf?.(k) ?? []) {
      if (out.has(p)) continue;
      out.add(p);
      queue.push(p);
    }
  }
  // The key itself is not a target of the axis, also on a cycle.
  if (to.size === 1) for (const k of to) out.delete(k);
  return out;
}

/** This function gives the keys whose step `step` can go to a key of `to`. The set `to` is not empty. */
function back(s: Space, step: Exclude<Step, { readonly t: "table" | "origin" }>, to: ReadonlySet<string>): Iterable<string> {
  const allIf = (reads: boolean): readonly string[] => (reads ? s.keys : []);
  switch (step.t) {
    case "any":
    case "all":
      return s.keys;
    case "key":
      return allIf(to.has(step.key));
    case "index":
      return allIf(to.has(s.keys[step.i] ?? ""));
    case "offset":
      return movesOf(s, to, { t: "offset", d: step.d.map((x) => -x) });
    case "window":
      return targetsOf(s, to, { t: "window", from: -step.to, to: -step.from });
    case "parent":
      return targetsOf(s, to, { t: "children" });
    case "children":
      return movesOf(s, to, { t: "parent" });
    case "ancestors":
      return targetsOf(s, to, { t: "descendants" });
    case "descendants":
      return targetsOf(s, to, { t: "ancestors" });
    case "successors":
      return targetsOf(s, to, { t: "predecessors" });
    case "predecessors":
      return targetsOf(s, to, { t: "successors" });
    case "reachable":
      return reaching(s, to);
    case "others":
      // Two changed keys are the others of each key.
      return to.size > 1 ? s.keys : s.keys.filter((k) => !to.has(k));
    case "other":
    case "neighbors":
    case "siblings":
      return targetsOf(s, to, step);
  }
}

/** The parts of a table of a run that the search reads. */
interface SheetPart {
  readonly space: Space;
  readonly columns: ReadonlyMap<string, Expr>;
  readonly cells: ReadonlyMap<string, ReadonlyMap<string, Expr>>;
}

/** The tables of a run. `tableOf` gives the table that a cell reference reads in a space (SHEET.TABLES). */
export interface SheetParts<T extends SheetPart> {
  readonly tables: readonly T[];
  tableNamed(name: string): T | undefined;
  tableOf(s: Space): T | undefined;
}

/** The cells with one formula: a column without its own formulas of cells, or one cell. */
interface Reader<T> {
  readonly table: T;
  readonly column: string;
  readonly keys: ReadonlySet<string>;
  /** The number of the keys that the change did not reach. At 0, the search reads this formula no more. */
  left: number;
}

/** A read of the formula of a reader, with the space at the start of each step, the first step first. */
interface Trail<T> {
  readonly reader: Reader<T>;
  /** The steps, or `undefined` for a read in a function, which can read from each key. */
  readonly steps: readonly (readonly [Step, Space])[] | undefined;
}

/** This function gives the readers of the tables, with the reads of their formulas. */
function readersOf<T extends SheetPart>(tables: readonly T[]): readonly { readonly reader: Reader<T>; readonly reads: Reads }[] {
  const out: { readonly reader: Reader<T>; readonly reads: Reads }[] = [];
  const add = (table: T, column: string, formula: Expr, keys: ReadonlySet<string>): void => {
    // V-056: a formula that is not an object gives one error at each key.
    if (typeof formula === "object" && formula !== null) out.push({ reader: { table, column, keys, left: keys.size }, reads: readsIn(formula) });
  };
  for (const table of tables) {
    const every = new Set(table.space.keys);
    for (const [column, formula] of table.columns) {
      const own = table.cells.get(column);
      add(table, column, formula, own === undefined ? every : new Set(table.space.keys.filter((k) => !own.has(k))));
    }
    for (const [column, own] of table.cells) {
      for (const [k, formula] of own) if (every.has(k)) add(table, column, formula, new Set([k]));
    }
  }
  return out;
}

/** This function gives the value of the first field of a record, as a reference reads it, or a new symbol for no value. */
function guardField(record: unknown, field: string): unknown {
  if ((typeof record !== "object" && typeof record !== "function") || record === null) return Symbol(field);
  try {
    return Reflect.get(record, field);
  } catch {
    return Symbol(field);
  }
}

const sameKeys = (x: readonly unknown[] | undefined, y: readonly unknown[] | undefined): boolean => x?.length === y?.length && (x ?? []).every((k, i) => k === y?.[i]);

/**
 * This function tells if two spaces have the same kind, keys, positions and edges. The records of the spaces can be
 * different.
 */
export function sameShape(a: Space, b: Space): boolean {
  return (
    a.kind === b.kind &&
    sameKeys(a.keys, b.keys) &&
    a.keys.every((k) => sameKeys(a.coords(k), b.coords(k)) && a.parentOf?.(k) === b.parentOf?.(k) && sameKeys(a.childrenOf?.(k), b.childrenOf?.(k)) && sameKeys(a.successorsOf?.(k), b.successorsOf?.(k)))
  );
}

/**
 * This function gives the cells that a change of records reaches: for each table and column, the keys. The space
 * `after` has the shape of the space `before`. A cell that is not in the result has the same result after the change.
 */
export function reachedCells<T extends SheetPart>(run: SheetParts<T>, before: Space, after: Space): ReadonlyMap<T, ReadonlyMap<string, ReadonlySet<string>>> {
  const reached = new Map<T, Map<string, Set<string>>>();
  const queue: { readonly table: T; readonly column: string; readonly keys: ReadonlySet<string> }[] = [];
  const reach = (reader: Reader<T>, keys: Iterable<string>): void => {
    const { table, column } = reader;
    const columns = reached.get(table) ?? new Map<string, Set<string>>();
    const cells = columns.get(column) ?? new Set<string>();
    const fresh = new Set<string>();
    for (const k of keys) if (reader.keys.has(k) && !cells.has(k)) fresh.add(k);
    if (fresh.size === 0) return;
    for (const k of fresh) cells.add(k);
    reader.left -= fresh.size;
    reached.set(table, columns.set(column, cells));
    queue.push({ table, column, keys: fresh });
  };
  /** This function goes back from the keys `to` of a read to the cells of its formula. */
  const follow = ({ reader, steps }: Trail<T>, to: ReadonlySet<string>): void => {
    if (reader.left === 0) return;
    let keys: Iterable<string> = steps === undefined ? reader.keys : to;
    for (const [step, s] of (steps ?? []).toReversed()) {
      const at = new Set(keys);
      if (at.size === 0) return;
      // Each key of a table reads each key of the axis table. A path has no move to the origin.
      keys = step.t === "table" || step.t === "origin" ? s.keys : back(s, step, at);
    }
    reach(reader, keys);
  };

  const changedRecords = before.keys.filter((k) => !Object.is(before.get(k), after.get(k)));
  if (changedRecords.length === 0) return reached;
  const everyChange: ReadonlySet<string> = new Set(changedRecords);
  const byField = new Map<string, ReadonlySet<string>>();
  const changedAt = (field: string | undefined): ReadonlySet<string> => {
    if (field === undefined) return everyChange;
    let keys = byField.get(field);
    if (keys === undefined) {
      keys = new Set(changedRecords.filter((k) => !Object.is(guardField(before.get(k), field), guardField(after.get(k), field))));
      byField.set(field, keys);
    }
    return keys;
  };

  // The reads of each column of each table, for the cells that the search finds.
  const byColumn = new Map<T, Map<string, Trail<T>[]>>();
  const readers = readersOf(run.tables);
  const starts: (() => void)[] = [];
  for (const { reader, reads } of readers) {
    // An extension of the host can read each record and each cell of the run.
    if (reads.open) starts.push(() => reach(reader, reader.keys));
    for (const { from, field, column } of reads.reads) {
      const trail = trailOf(run, reader, from);
      if (trail === undefined) continue;
      const { end, ...t } = trail;
      if (column === undefined) {
        const keys = changedAt(field);
        if ((end === undefined || end === before) && keys.size > 0) starts.push(() => follow(t, keys));
        continue;
      }
      for (const table of end === undefined ? run.tables : [run.tableOf(end)]) {
        if (table === undefined) continue;
        const columns = byColumn.get(table) ?? new Map<string, Trail<T>[]>();
        const trails = columns.get(column) ?? [];
        trails.push(t);
        byColumn.set(table, columns.set(column, trails));
      }
    }
  }
  for (const start of starts) start();
  // The loop also reads the cells that it adds to the queue.
  for (const { table, column, keys } of queue) for (const t of byColumn.get(table)?.get(column) ?? []) follow(t, keys);
  return reached;
}

/**
 * This function gives the steps of a read with their spaces, and the space at the end of the read. A read in a function
 * has no steps and no end. A read in an unknown table has no effect, so it gives `undefined`.
 */
function trailOf<T extends SheetPart>(run: SheetParts<T>, reader: Reader<T>, from: From): (Trail<T> & { readonly end: Space | undefined }) | undefined {
  if (from === ANYWHERE) return { reader, steps: undefined, end: undefined };
  const path: Step[] = [];
  for (let p = from; p !== undefined; p = p.up) path.push(p.step);
  let end = reader.table.space;
  const steps: [Step, Space][] = [];
  for (const step of path.toReversed()) {
    steps.push([step, end]);
    if (step.t !== "table") continue;
    const table = run.tableNamed(step.name);
    if (table === undefined) return undefined;
    end = table.space;
  }
  return { reader, steps, end };
}

import { describe, expect, it } from "vitest";
import { defineDomain } from "./domain.ts";
import { app, axes, call, each, ext, fix, fn, fold, index, iterate, key, let_, lit, offset, origin, other, parent, rec, ref, v, type Addr, type Axis, type Expr } from "./ir.ts";
import { ok, type Result } from "./result.ts";
import { sameShape } from "./sheet-change.ts";
import { cell, SheetRun, type SheetOptions } from "./sheet.ts";
import { space, type Space } from "./space.ts";

const Num = defineDomain({
  name: "Num",
  size: "fixed",
  is: (u: unknown): u is number => typeof u === "number",
  ops: { plus: { fn: (a: number, b: number): number => a + b, params: ["number"] } },
});
const plus = (a: Expr, b: Expr): Expr => app("plus", a, b);
const w = ref("w");

interface Item {
  readonly w: number;
  readonly name?: string;
}
type Records = Readonly<Record<string, Item>>;

/** A space of each kind, as a function of its records, so a test can change a record and keep the shape. */
const rowsOf = (r: Records): Space => space.array(Object.values(r));
const gridOf = (r: Records): Space => {
  const x = Object.values(r);
  return space.grid([x.slice(0, 3), x.slice(3, 6), x.slice(6, 9)]);
};
const treeOf = (r: Records): Space => space.tree(r, { b: "a", c: "a", d: "b", e: "b", f: "c", h: "g" });
const graphOf = (r: Records): Space => space.graph(r, { a: ["b", "c"], b: ["d"], c: ["d"], d: ["a"], e: ["e"], f: ["a"], g: ["h"] });
/** A graph with a cycle of three keys, and a key with an edge to itself. */
const ringOf = (r: Records): Space => space.graph(r, { a: ["b"], b: ["c"], c: ["a"], d: ["d", "a"] });
const items = (keys: string): Records => Object.fromEntries(keys.split("").map((k, i) => [k, { w: 10 + i }]));
const changed = (r: Records, k: string, by: Partial<Item> = { w: 1000 }): Records => ({ ...r, [k]: { ...r[k], w: r[k]?.w ?? 0, ...by } });

/** This function makes a run and evaluates each cell of each table, so a change can keep each result. */
function run(columns: Readonly<Record<string, Expr>>, sp: Space, opts: Partial<SheetOptions> = {}): SheetRun {
  const out = new SheetRun(new Map(Object.entries(columns)), { space: sp, domains: [Num], ...opts });
  for (const table of [undefined, ...(opts.tables?.keys() ?? [])]) out.fill(table);
  return out;
}

type Read = readonly [column: string, key: string, table?: string];
const readsOf = (sp: Space, columns: readonly string[], table?: string): readonly Read[] => columns.flatMap((c) => sp.keys.map((k): Read => (table === undefined ? [c, k] : [c, k, table])));

/**
 * This function changes a run and compares it with a new run, for each read. It gives the reads that the changed run
 * evaluated again: a kept result is the same object.
 */
function expectSame(before: SheetRun, after: SheetRun, fresh: SheetRun, reads: readonly Read[]): readonly string[] {
  const old = reads.map(([c, k, t]) => before.cell(c, k, t));
  const got = reads.map(([c, k, t]) => after.cell(c, k, t));
  expect(got).toEqual(reads.map(([c, k, t]) => fresh.cell(c, k, t)));
  return reads.filter((_r, i) => got[i] !== old[i]).map((r) => r.join(" "));
}

const resultText = (r: Result<unknown>): string => JSON.stringify(r);

/** This function gives the reads whose result has another value or another error in a new run. */
const different = (a: SheetRun, b: SheetRun, reads: readonly Read[]): readonly string[] =>
  reads.filter(([c, k, t]) => resultText(a.cell(c, k, t)) !== resultText(b.cell(c, k, t))).map((r) => r.join(" "));

const AXES: Readonly<Record<string, Axis>> = {
  all: axes.all,
  others: axes.others,
  other: axes.other,
  "neighbors 4": axes.neighbors(4),
  "neighbors 8": axes.neighbors(8),
  children: axes.children,
  ancestors: axes.ancestors,
  descendants: axes.descendants,
  siblings: axes.siblings,
  window: axes.window(-2, 1),
  successors: axes.successors,
  predecessors: axes.predecessors,
  reachable: axes.reachable,
  "reverse children": axes.reverse(axes.children),
};
const MOVES: Readonly<Record<string, Addr>> = {
  focus: [],
  key: [key("a")],
  "key of an array": [key("1")],
  index: [index(2)],
  "index outside": [index(99)],
  other: [other],
  "offset 1": [offset(1)],
  "offset -2": [offset(-2)],
  "offset in a grid": [offset(-1, 1)],
  parent: [parent],
  "parent of the parent": [parent, parent],
  "key, then offset": [index(1), offset(1)],
  "index, then the origin": [index(0), origin],
};
const SPACES: Readonly<Record<string, readonly [(r: Records) => Space, Records]>> = {
  record: [(r) => space.record(r), items("abc")],
  pair: [(r) => space.record(r), items("ab")],
  array: [rowsOf, items("abcdef")],
  grid: [gridOf, items("abcdefghi")],
  tree: [treeOf, items("abcdefgh")],
  graph: [graphOf, items("abcdefgh")],
};

const each3 = (c: string): readonly string[] => ["a", "b", "c"].map((k) => `${c} ${k}`);

describe("a sheet run after a change of records (SHEET.CHANGE)", () => {
  describe.each(Object.entries(SPACES))("in a space of the kind %s", (_name, [make, records]) => {
    it("SHEET.CHANGE SHEET.CHANGE.REACH: exactly the cells whose axis or address has the changed key evaluate again", () => {
      const columns: Record<string, Expr> = { a: w };
      for (const [name, axis] of Object.entries(AXES)) {
        columns[`each ${name}`] = each(axis, w);
        columns[`cells ${name}`] = each(axis, cell("a"));
        columns[`fold ${name}`] = fold(axis, { n: lit(0) }, { n: plus(v("n"), w) }, v("n"));
      }
      for (const [name, at] of Object.entries(MOVES)) {
        columns[`ref ${name}`] = ref("w", at);
        columns[`cell ${name}`] = cell("a", at);
        columns[`from ${name}`] = each(axes.others, w, at);
        columns[`to ${name}`] = each(axes.others, ref("w", at));
      }
      const before = run(columns, make(records));
      const reads = readsOf(make(records), Object.keys(columns));
      for (const k of Object.keys(records)) {
        const next = make(changed(records, k));
        const fresh = run(columns, next);
        expect(expectSame(before, before.change(next), fresh, reads)).toEqual(different(before, fresh, reads));
      }
    });
  });

  it("SHEET.CHANGE.REACH: a change goes through the cells that read a changed cell, also in a chain and over a cycle", () => {
    const records = items("abcdef");
    const total = plus(app("ifError", cell("total", [offset(-1)]), lit(0)), w);
    const columns = { total, last: cell("total", [index(5)]), twice: plus(cell("total"), cell("total")), loop: app("ifError", cell("back"), w), back: cell("loop"), one: lit(1) };
    const before = run(columns, rowsOf(records));
    const next = rowsOf(changed(records, "d"));
    const again = expectSame(before, before.change(next), run(columns, next), readsOf(next, Object.keys(columns)));
    // The search reads each branch of the cycle at 3, but the result of a cell on a cycle stays an error.
    expect(again).toEqual(["total 3", "total 4", "total 5", "last 0", "last 1", "last 2", "last 3", "last 4", "last 5", "twice 3", "twice 4", "twice 5", "loop 3", "back 3"]);
  });

  it("SHEET.CHANGE: a change on a cycle of a graph gives the results of a new run", () => {
    const records = items("abcd");
    const columns = { all: each(axes.reachable, w), back: each(axes.predecessors, ref("w", [parent, origin])) };
    const before = run(columns, ringOf(records));
    for (const k of Object.keys(records)) {
      const next = ringOf(changed(records, k));
      expectSame(before, before.change(next), run(columns, next), readsOf(next, Object.keys(columns)));
    }
  });

  it("SHEET.CHANGE.REACH: a change of a field that a formula does not read keeps its cells", () => {
    const records = items("abc");
    const columns = { w, whole: each(axes.all, ref([])), name: app("ifError", ref("name"), lit("none")), deep: ref("w.x") };
    const before = run(columns, space.record(records));
    const reads = readsOf(space.record(records), Object.keys(columns));
    const renamed = space.record(changed(records, "b", { name: "new" }));
    expect(expectSame(before, before.change(renamed), run(columns, renamed), reads)).toEqual(["whole a", "whole b", "whole c", "name b"]);
    // A new record with the same fields changes only the whole record.
    const copied = space.record(changed(records, "b", {}));
    expect(expectSame(before, before.change(copied), run(columns, copied), reads)).toEqual(["whole a", "whole b", "whole c"]);
    // The same records in a new space change nothing.
    expect(expectSame(before, before.change(space.record({ ...records })), before, reads)).toEqual([]);
  });

  it("SHEET.CHANGE: a record that is not an object, that is missing, or that throws gives the results of a new run", () => {
    const bad = {
      get w(): number {
        throw new Error("no");
      },
    };
    const columns = { w, or: app("ifError", w, lit(0)), whole: app("ifError", ref([]), lit(0)) };
    const records: readonly unknown[] = [undefined, null, 1, "text", bad, { w: 1 }, { w: Number.NaN }, { w: 0 }, { w: -0 }, () => 1];
    for (const x of records) {
      for (const y of records) {
        const other5 = { w: 5 };
        const next = space.array([y, other5]);
        const before = run(columns, space.array([x, other5]));
        const again = expectSame(before, before.change(next), run(columns, next), readsOf(next, Object.keys(columns)));
        expect(again.filter((r) => r.endsWith("1"))).toEqual([]);
      }
    }
  });

  it("SHEET.CHANGE.REACH: each form of a formula gives the results of a new run, and a form that reads no record keeps its cells", () => {
    const records = items("abcdef");
    const place = app("plus", w, lit(-10));
    const forms: Readonly<Record<string, Expr>> = {
      none: lit(1),
      let: let_({ x: w }, plus(v("x"), lit(1))),
      function: let_({ f: fn(["x"], plus(v("x"), ref("w", [index(1)]))) }, each(axes.window(0, 1), call("f", lit(1)))),
      "function of a cell": let_({ f: fn([], cell("none")) }, call("f")),
      "function with a loop": let_({ f: fn([], each(axes.others, w, [offset(1)])) }, call("f")),
      record: rec({ x: w, y: cell("let") }),
      where: each(axes.where(axes.window(-1, 0), app("=", w, lit(13))), lit(1)),
      list: each(axes.list(each(axes.window(0, 1), w)), w),
      "list of cells": each(axes.list(lit([1, 2])), v("item"), [], ["item"]),
      "computed position": ref("w", [index(plus(place, lit(0)))]),
      "computed loop": each(axes.others, lit(1), [index(place)]),
      fix: fix("m", "max", w, plus(app("ifError", ref("w", [offset(-1)]), lit(0)), lit(0))),
      iterate: iterate(3, { n: w }, { n: plus(v("n"), ref("w", [offset(1)])) }, v("n"), app(">", v("n"), lit(1000))),
      "iterate over an axis": iterate({ axis: axes.where(axes.all, app("=", w, lit(1000))) }, { n: lit(0) }, { n: plus(v("n"), lit(1)) }, v("n")),
      origin: each(axes.window(-1, 1), plus(w, ref("w", [origin]))),
    };
    const before = run(forms, rowsOf(records));
    const reads = readsOf(rowsOf(records), Object.keys(forms));
    for (const k of Object.keys(records)) {
      const next = rowsOf(changed(records, k));
      const fresh = run(forms, next);
      const again = expectSame(before, before.change(next), fresh, reads);
      for (const c of ["none", "function of a cell", "list of cells"]) expect(again.filter((r) => r.startsWith(`${c} `))).toEqual([]);
      // Each cell with a new value is a cell that the search found, because the results are the results of a new run.
      expect(again).toEqual(expect.arrayContaining([...different(before, fresh, reads)]));
    }
  });

  it("SHEET.CHANGE.REACH SHEET.CELL.FORMULA: the formula of a cell replaces the reads of its column", () => {
    const records = items("abc");
    const cells = new Map<string, Map<string, Expr>>([["c", new Map<string, Expr>([["1", lit(7)], ["2", ref("w", [index(0)])], ["9", w]])], ["only", new Map<string, Expr>([["0", w]])]]);
    const columns = { c: w };
    const before = run(columns, rowsOf(records), { cells });
    const reads = readsOf(rowsOf(records), ["c", "only", "nothing"]);
    const at = (k: string): readonly string[] => {
      const next = rowsOf(changed(records, k));
      return expectSame(before, before.change(next), run(columns, next, { cells }), reads).filter((r) => !/only [12]|nothing/.test(r));
    };
    expect([at("a"), at("b"), at("c")]).toEqual([["c 0", "c 2", "only 0"], [], []]);
  });

  it("SHEET.CHANGE.REACH SHEET.TABLES: a change of one table reaches the cells of another table that read it", () => {
    const main = items("abc");
    const extra = items("abcd");
    const columns = { a: w, sum: each(axes.table("extra"), cell("a")), far: each(axes.table("extra"), ref("w", [origin])), none: each(axes.table("nope"), w), call: let_({ f: fn([], cell("a")) }, each(axes.table("extra"), call("f"))) };
    const inner = new Map<string, Expr>([["a", w], ["b", each(axes.window(0, 1), w)], ["back", each(axes.table("main"), cell("a"))]]);
    const opts = (e: Records): Partial<SheetOptions> => ({ name: "main", tables: new Map([["extra", { space: rowsOf(e), columns: inner }]]) });
    const before = run(columns, space.record(main), opts(extra));
    const reads = [...readsOf(space.record(main), Object.keys(columns)), ...readsOf(rowsOf(extra), ["a", "b", "back"], "extra")];
    const nextExtra = changed(extra, "b");
    const after = before.change(rowsOf(nextExtra), "extra");
    expect(expectSame(before, after, run(columns, space.record(main), opts(nextExtra)), reads)).toEqual([...each3("sum"), ...each3("far"), ...each3("call"), "a 1 extra", "b 0 extra", "b 1 extra"]);
    const nextMain = changed(main, "c");
    const both = after.change(space.record(nextMain), "main");
    // The read of a cell in a function can be in each table, so the search takes each cell of the column.
    expect(expectSame(after, both, run(columns, space.record(nextMain), opts(nextExtra)), reads)).toEqual(["a c", ...each3("call"), ...["0", "1", "2", "3"].map((k) => `back ${k} extra`)]);
    expect(() => before.change(rowsOf(extra), "nope")).toThrow(new TypeError('the run has no table "nope"'));
  });

  it("SHEET.CHANGE SHEET.TABLES: the tables with one space change together, and the space of another table keeps no result", () => {
    const shared = rowsOf(items("ab"));
    const third = rowsOf(items("cd"));
    const tables = (s: Space): NonNullable<SheetOptions["tables"]> => new Map([["alias", { space: s, columns: new Map<string, Expr>([["a", plus(w, cell("a"))]]) }], ["third", { space: third, columns: new Map<string, Expr>([["a", lit(3)]]) }]]);
    const columns = { a: w };
    const before = run(columns, shared, { tables: tables(shared) });
    const reads = [...readsOf(shared, ["a"]), ...readsOf(shared, ["a"], "alias"), ...readsOf(third, ["a"], "third")];
    const next = rowsOf(changed(items("ab"), "b"));
    const fresh = run(columns, next, { tables: tables(next) });
    for (const table of [undefined, "alias"]) expect(expectSame(before, before.change(next, table), fresh, reads)).toEqual(["a 1", "a 1 alias"]);
    expect(expectSame(before, before.change(third), run(columns, third, { tables: tables(third) }), reads)).toHaveLength(reads.length);
  });

  it("SHEET.CHANGE.REACH: an extension of the host can read each record, so each change evaluates its cells again", () => {
    const records = items("abc");
    const extensions = { peek: (_d: unknown, ctx: { readonly space: Space }) => ok((ctx.space.get("2") as Item).w) };
    const columns = { peek: ext("peek", null), next: plus(cell("peek"), lit(1)), bad: ext("vex.cell", { column: 1 }), w };
    const before = run(columns, rowsOf(records), { extensions });
    const next = rowsOf(changed(records, "c"));
    const again = expectSame(before, before.change(next), run(columns, next, { extensions }), readsOf(next, Object.keys(columns)));
    expect(again).toEqual(["peek 0", "peek 1", "peek 2", "next 0", "next 1", "next 2", "w 2"]);
    const same = rowsOf({ ...records });
    expect(expectSame(before, before.change(same), run(columns, same, { extensions }), readsOf(next, Object.keys(columns)))).toEqual([]);
  });

  it("SHEET.CHANGE: a formula that is not valid gives its error after a change", () => {
    const records = items("ab");
    const columns = { shape: { tag: "app", op: "plus" } as unknown as Expr, text: "w" as unknown as Expr, nothing: null as unknown as Expr, w };
    const before = run(columns, rowsOf(records));
    const next = rowsOf(changed(records, "a"));
    expect(expectSame(before, before.change(next), run(columns, next), readsOf(next, Object.keys(columns)))).toEqual(["w 0"]);
  });

  it("SHEET.CHANGE.SHAPE: a space with other keys, positions or edges keeps no result", () => {
    const records = items("abc");
    const treeA = space.tree(records, { b: "a", c: "a" });
    const treeB = space.tree(records, { b: "a", c: "b" });
    const graphA = space.graph(records, { a: ["b", "c"] });
    const graphB = space.graph(records, { a: ["c", "b"] });
    const pairs: readonly (readonly [Space, Space, boolean])[] = [
      [treeA, treeB, false],
      [treeA, space.tree(records, { b: "a", c: "a" }), true],
      [graphA, graphB, false],
      [graphA, space.graph(records, { a: ["b", "c"] }), true],
      [space.record(records), treeA, false],
      [space.record(records), space.record({ a: records["a"], c: records["c"], b: records["b"] }), false],
      [rowsOf(items("abc")), rowsOf(items("ab")), false],
      [space.grid([[1, 2], [3]]), space.grid([[1, 2], [4]]), true],
      [space.grid([[1, 2], [3]]), space.grid([[1], [2, 3]]), false],
      [{ ...treeA, kind: "tree", has: treeA.has.bind(treeA), get: treeA.get.bind(treeA), coords: () => [1], keyAt: () => undefined }, { ...treeA, has: treeA.has.bind(treeA), get: treeA.get.bind(treeA), coords: () => [2], keyAt: () => undefined }, false],
    ];
    expect(pairs.map(([a, b]) => sameShape(a, b))).toEqual(pairs.map(([, , same]) => same));
    const columns = { n: each(axes.children, w), one: lit(1) };
    const before = run(columns, treeA);
    expect(expectSame(before, before.change(treeB), run(columns, treeB), readsOf(treeA, ["n", "one"]))).toHaveLength(6);
  });

  it("SHEET.CHANGE: the old run does not change, the same space gives the run itself, and a cell that no one read evaluates later", () => {
    const records = items("abcdef");
    let count = 0;
    const domain = defineDomain({ name: "Count", is: (u: unknown): u is number => typeof u === "number", ops: { plus: { fn: (a: number, b: number): number => (count++, a + b), params: ["number"] } } });
    const columns = new Map<string, Expr>([["total", plus(app("ifError", cell("total", [offset(-1)]), lit(0)), w)], ["double", plus(w, w)]]);
    const sp = rowsOf(records);
    const before = new SheetRun(columns, { space: sp, domains: [domain] }, 1);
    expect(before.change(sp)).toBe(before);
    before.fill();
    const old = readsOf(sp, ["total", "double"]).map(([c, k]) => before.cell(c, k));
    count = 0;
    const after = before.change(rowsOf(changed(records, "e")));
    expect(count).toBe(0);
    after.fill();
    // The total at the positions 4 and 5, and the double at the position 4.
    expect(count).toBe(3);
    expect(readsOf(sp, ["total", "double"]).map(([c, k]) => before.cell(c, k))).toEqual(old);
    expect(count).toBe(3);
    // A run with no finished cell keeps nothing, and it evaluates only the cells of the read.
    count = 0;
    expect(new SheetRun(columns, { space: sp, domains: [domain] }).change(rowsOf(changed(records, "a"))).cell("double", "1")).toEqual(ok(22));
    expect(count).toBe(2);
  });
});

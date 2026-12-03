/**
 * Lists as values (LIST.VALUE, AXIS.LIST, LIST.SORT, LIST.TAKE, LIST.NTH): a `let` binds a list, the axis `list` has
 * the items of a list as targets, and the ops `sortBy`, `take` and `nth` work on the order of a list.
 */
import { describe, expect, it } from "vitest";
import { deps } from "./deps.ts";
import { fromDocument, toDocument } from "./document.ts";
import { defineDomain, type AnyDomain } from "./domain.ts";
import { evaluate } from "./evaluate.ts";
import { vexError } from "./errors.ts";
import { app, axes, axisExprs, call, children, dataLimit, each, fn, fold, isExpr, iterate, let_, lit, rec, ref, v, type Expr } from "./ir.ts";
import { isVexList, vexList, type ListItem, type VexList } from "./list.ts";
import { parse, serialize } from "./json.ts";
import { ok } from "./result.ts";
import { axisTargets, space } from "./space.ts";
import { error, Pt, PtDomain, value } from "./test-support.ts";

const Num = defineDomain({
  name: "Num",
  is: (u: unknown): u is number => typeof u === "number",
  size: "fixed",
  ops: {
    add: { fn: (a: number, b: number): number => a + b, params: ["number"] },
    gt: { fn: (a: number, b: number): boolean => a > b, params: ["number"] },
    divide: { fn: (a: number, b: number): number => a / b, params: ["number"] },
  },
});

const boxes = space.array([
  { x: 30, w: 1, s: "c" },
  { x: 10, w: 2, s: "a" },
  { x: 20, w: 3, s: "b" },
  { x: 10, w: 4, s: "B" },
]);
const run = (e: Expr, origin = "0"): ReturnType<typeof evaluate> => evaluate(e, { space: boxes, origin, domains: [Num] });
const runWith = (e: Expr, vars: Readonly<Record<string, unknown>>): ReturnType<typeof evaluate> => evaluate(e, { space: boxes, origin: "0", domains: [Num], vars });
const keysOf = (r: ReturnType<typeof evaluate>): readonly string[] => {
  const list = value(r);
  return isVexList(list) ? list.items.map((item) => item.key) : [];
};
const xs = each(axes.all, ref("x"));
const sorted = app("sortBy", xs);
/** This function makes a list literal with a value for each key. */
const listLit = (...pairs: readonly (readonly [string, unknown])[]): Expr => lit(vexList(pairs.map(([key, x]): ListItem => ({ key, result: ok(x) }))));

describe("lists as values", () => {
  it("LIST.VALUE: a let binds a list, and a list op applies to its name", () => {
    expect(value(run(let_({ xs }, app("sum", v("xs")))))).toBe(70);
    expect(value(run(let_({ xs }, app("count", v("xs")))))).toBe(4);
  });

  it("AXIS.LIST: the targets are the keys of the items, in the order of the list, and the body reads the fields of each target", () => {
    expect(keysOf(run(each(axes.list(sorted), ref("w"))))).toEqual(["1", "3", "2", "0"]);
    expect(value(run(app("values", each(axes.list(sorted), ref("w")))))).toEqual([2, 4, 3, 1]);
    // The reverse order and a test of where.
    expect(value(run(app("values", each(axes.reverse(axes.list(sorted)), ref("w")))))).toEqual([1, 3, 4, 2]);
    expect(value(run(app("values", each(axes.where(axes.list(sorted), app("gt", ref("w"), lit(2))), ref("s")))))).toEqual(["B", "b"]);
    // A fold over the list goes in its order: here, the last w.
    expect(value(run(fold(axes.list(sorted), { last: lit(0) }, { last: ref("w") }, v("last"))))).toBe(1);
  });

  it("AXIS.LIST: the list evaluates at the node, an error item gives an error item, and a value that is not a list gives #VALUE!", () => {
    // Each item has an error: the key 9 is not in the space.
    const withError = each(axes.all, app("add", ref("x"), ref("nope", [{ t: "key", key: "9" }])));
    const r = run(each(axes.list(withError), ref("w")));
    expect(isVexList(value(r))).toBe(true);
    const items = (value(r) as { items: readonly { result: { ok: boolean } }[] }).items;
    expect(items.map((item) => item.result.ok)).toEqual([false, false, false, false]);
    expect(error(run(fold(axes.list(withError), { n: lit(0) }, { n: ref("w") }, v("n")))).code).toBe("#REF!");
    expect(error(run(each(axes.list(lit(5)), ref("w"))))).toMatchObject({ code: "#VALUE!", message: 'the axis "list" needs a list, not a number' });
    expect(error(run(each(axes.list(ref("nope")), ref("w")))).code).toBe("#N/A");
    // A key that is not in the space has no record, so a read of a field there gives #N/A.
    const keys = { kind: "vex.list", items: [{ key: "7", result: { ok: true, value: 1 } }] };
    expect(error(evaluate(app("first", each(axes.list(v("k")), ref("w")), lit({ strict: true })), { space: boxes, origin: "0", domains: [Num], vars: { k: keys } }))).toMatchObject({ code: "#N/A", focus: "7" });
    // A space alone cannot give the targets of the axis list.
    expect(axisTargets(boxes, { origin: "0", focus: "0" }, { t: "list", list: xs })).toMatchObject({ ok: false, error: { code: "#VALUE!", message: 'the axis "list" needs the evaluator, which gives the value of its list' } });
    // An error of the list has the path of the list, and an error of a test has the path of the test.
    expect(error(run(each(axes.list(ref("nope")), ref("w")))).path).toEqual([1]);
    const tested = value(run(each(axes.where(axes.list(xs), ref("nope")), ref("w")))) as { items: readonly { result: { ok: boolean; error?: { path: readonly number[] } } }[] };
    expect(tested.items[0]?.result.error?.path).toEqual([2]);
  });

  it("LIST.SORT: sortBy orders the items by their values, from the smallest, and keeps the order of equal values", () => {
    expect(keysOf(run(sorted))).toEqual(["1", "3", "2", "0"]);
    // Texts compare by their code units, so "B" comes before "a".
    expect(keysOf(run(app("sortBy", each(axes.all, ref("s")))))).toEqual(["3", "1", "2", "0"]);
    expect(keysOf(run(app("sortBy", each(axes.where(axes.all, app("gt", ref("x"), lit(100))), ref("x")))))).toEqual([]);
    // LIST.LENIENT: an error item is not in the sorted list, and strict gives the first error.
    const partial = each(axes.all, app("divide", lit(1), app("add", ref("x"), lit(-20))));
    expect(keysOf(run(app("sortBy", each(axes.all, ref("x", [{ t: "offset", d: [1] }])))))).toEqual(["0", "2", "1"]);
    expect(error(run(app("sortBy", each(axes.all, ref("x", [{ t: "offset", d: [1] }])), lit({ strict: true })))).code).toBe("#REF!");
    // 1 / 0 is not a finite number, so the item of the key 2 is an error.
    expect(keysOf(run(app("sortBy", partial)))).toEqual(["1", "3", "0"]);
  });

  it("LIST.SORT: a long list with equal values gets the order of the values, and equal values keep their order", () => {
    // A long list goes through the merges of the sort of the engine, so each part of the comparison counts.
    const many = space.array(Array.from({ length: 300 }, (_x, i) => ({ v: (i * 7919) % 101 })));
    const r = evaluate(app("keys", app("sortBy", each(axes.all, ref("v")))), { space: many, origin: "0" });
    const expected = many.keys.toSorted((a, b) => ((Number(a) * 7919) % 101) - ((Number(b) * 7919) % 101) || Number(a) - Number(b));
    expect(value(r)).toEqual(expected);
  });

  it("LIST.SORT: values of two kinds, NaN and other values give #VALUE!", () => {
    const mixed = space.array([{ v: 1 }, { v: "a" }]);
    const sortV = app("sortBy", each(axes.all, ref("v")));
    expect(error(evaluate(sortV, { space: mixed, origin: "0" }))).toMatchObject({ code: "#VALUE!", message: '"sortBy" needs numbers without NaN or texts, all of one kind, but an item is a string' });
    expect(error(evaluate(sortV, { space: space.array([{ v: 2 }, { v: Number.NaN }]), origin: "0" })).message).toBe('"sortBy" needs numbers without NaN or texts, all of one kind, but an item is NaN');
    expect(error(evaluate(sortV, { space: space.array([{ v: true }]), origin: "0" })).message).toBe('"sortBy" needs numbers without NaN or texts, all of one kind, but an item is a boolean');
    expect(error(evaluate(app("sortBy", each(axes.all, lit(null))), { space: mixed, origin: "0" }))).toMatchObject({ op: "sortBy", message: '"sortBy" needs numbers without NaN or texts, all of one kind, but an item is a null' });
  });

  describe("LIST.SORT.BY: sortBy with the option by", () => {
    /** A band with a start, an end and a name, as the bands of the shapes of ireko. */
    class Band {
      readonly from: number;
      readonly to: number;
      readonly name: string;
      constructor(
        from: number,
        to: number,
        name: string,
      ) {
        this.from = from;
        this.to = to;
        this.name = name;
      }
    }
    let calls = 0;
    const BandD = defineDomain({
      name: "Band",
      is: (u: unknown): u is Band => u instanceof Band,
      ops: {
        from: {
          fn: (b: Band): number => {
            calls++;
            return b.from;
          },
        },
        name: { fn: (b: Band): string => b.name },
        wide: { fn: (b: Band): boolean => b.to - b.from > 5 },
        mixed: { fn: (b: Band): number | string => (b.from > 2 ? b.from : b.name) },
        nan: { fn: (): number => Number.NaN },
        boom: {
          fn: (): number => {
            throw new Error("boom");
          },
        },
      },
    });
    /** A domain that accepts each value and has no op of the bands. */
    const Any = defineDomain({ name: "Any", is: (_u: unknown): _u is unknown => true, ops: { other: { fn: (): number => 0 } } });
    const bands = space.array([{ b: new Band(3, 4, "c") }, { b: new Band(1, 9, "b") }, { b: new Band(3, 5, "a") }, { b: new Band(0, 2, "d") }, { n: 1 }]);
    const bs = each(axes.all, ref("b"));
    const sortB = (opts: unknown, list: Expr = bs, domains: readonly AnyDomain[] = [Num, BandD]): ReturnType<typeof evaluate> => evaluate(app("sortBy", list, lit(opts)), { space: bands, origin: "0", domains });
    const sortKeys = (opts: unknown, list?: Expr): readonly string[] => keysOf(sortB(opts, list));

    it("LIST.SORT.BY: the sort values come from the op, the sort is stable, and the items keep their keys and values", () => {
      calls = 0;
      // The record 4 has no field b, so its item is an error, and LIST.LENIENT skips it.
      expect(sortKeys({ by: "from" })).toEqual(["3", "1", "0", "2"]);
      expect(calls).toBe(4);
      const list = value(sortB({ by: "from" })) as VexList;
      expect(list.items.map((item) => (item.result.ok ? (item.result.value as Band).name : "?"))).toEqual(["d", "b", "c", "a"]);
      expect(sortKeys({ by: "name" })).toEqual(["2", "1", "0", "3"]);
      // Without by, and with by undefined, the sort values are the values. Bands are not numbers or texts.
      expect(error(sortB({})).code).toBe("#VALUE!");
      expect(error(sortB({ by: undefined })).message).toBe('"sortBy" needs numbers without NaN or texts, all of one kind, but an item is a Band');
    });

    it("LIST.SORT.BY: the op of the first domain that accepts the value and has the op gives the sort value", () => {
      expect(keysOf(sortB({ by: "from" }, bs, [Any, BandD, Num]))).toEqual(["3", "1", "0", "2"]);
      expect(keysOf(sortB({ by: "from" }, bs, [BandD, Num]))).toEqual(["3", "1", "0", "2"]);
    });

    it("LIST.SORT.BY: with strict, the first error item is the result, before an op applies", () => {
      calls = 0;
      expect(error(sortB({ by: "from", strict: true }))).toMatchObject({ code: "#N/A" });
      expect(calls).toBe(0);
      expect(error(sortB({ by: "boom", strict: true })).code).toBe("#N/A");
    });

    it("LIST.SORT.BY: an empty list gives an empty list, and no op applies", () => {
      const none = each(axes.where(axes.all, lit(false)), ref("b"));
      expect(sortKeys({ by: "boom" }, none)).toEqual([]);
      expect(sortKeys({ by: "nope" }, none)).toEqual([]);
    });

    it("LIST.SORT.BY: a name that is not a text gives #VALUE!, also for an empty list", () => {
      const none = each(axes.where(axes.all, lit(false)), ref("b"));
      expect(error(sortB({ by: 1 }))).toMatchObject({ code: "#VALUE!", op: "sortBy", message: 'the option "by" of "sortBy" needs an op name, but got a number' });
      expect(error(sortB({ by: null }, none)).message).toBe('the option "by" of "sortBy" needs an op name, but got a null');
    });

    it("LIST.SORT.BY: a value without the op in its domains gives #NAME?", () => {
      expect(error(sortB({ by: "nope" }))).toMatchObject({ code: "#NAME?", op: "nope", message: 'no domain gives "nope" for a Band' });
      expect(error(sortB({ by: "other" }))).toMatchObject({ code: "#NAME?", message: 'no domain gives "other" for a Band' });
      const ns = each(axes.all, lit(2));
      expect(error(sortB({ by: "from" }, ns))).toMatchObject({ code: "#NAME?", message: 'no domain gives "from" for a number' });
    });

    it("LIST.SORT.BY: the first error of an op, in the order of the list, is the result", () => {
      expect(error(sortB({ by: "boom" }))).toMatchObject({ code: "#CALC!", op: "boom", message: '"boom" threw an exception' });
      expect(error(sortB({ by: "nan" }))).toMatchObject({ code: "#NUM!", message: '"nan" gave NaN' });
      // The number comes first, so its missing op is the error, before the exception of the band.
      const first = let_({ l: app("append", each(axes.all, lit(2)), bs) }, app("sortBy", v("l"), lit({ by: "boom" })));
      expect(error(evaluate(first, { space: bands, origin: "0", domains: [Num, BandD] })).code).toBe("#NAME?");
      const second = let_({ l: app("append", bs, each(axes.all, lit(2))) }, app("sortBy", v("l"), lit({ by: "boom" })));
      expect(error(evaluate(second, { space: bands, origin: "0", domains: [Num, BandD] })).code).toBe("#CALC!");
    });

    it("LIST.SORT.BY: sort values that are not numbers without NaN or texts of one kind give #VALUE!", () => {
      expect(error(sortB({ by: "wide" }))).toMatchObject({ code: "#VALUE!", op: "sortBy", message: '"sortBy" needs numbers without NaN or texts, all of one kind, but "wide" of an item is a boolean' });
      expect(error(sortB({ by: "mixed" })).message).toBe('"sortBy" needs numbers without NaN or texts, all of one kind, but "mixed" of an item is a string');
    });
  });

  it("LIST.TAKE LIST.NTH: the first items of a list, and the value at a position", () => {
    expect(keysOf(run(app("take", sorted, lit(2))))).toEqual(["1", "3"]);
    expect(keysOf(run(app("take", sorted, lit(0))))).toEqual([]);
    expect(keysOf(run(app("take", sorted, lit(9))))).toEqual(["1", "3", "2", "0"]);
    expect(value(run(app("nth", sorted, lit(2))))).toBe(20);
    expect(value(run(app("nth", sorted, lit(0))))).toBe(10);
    expect(error(run(app("nth", sorted, lit(4))))).toMatchObject({ code: "#N/A", op: "nth", message: '"nth" has no item at the position 4, and the list has 4 items' });
    for (const bad of [lit(-1), lit(1.5), lit("1"), lit(Number.MAX_SAFE_INTEGER + 1)]) {
      expect(error(run(app("take", sorted, bad))).code).toBe("#VALUE!");
      expect(error(run(app("nth", sorted, bad))).code).toBe("#VALUE!");
    }
    expect(error(run(app("nth", sorted)))).toMatchObject({ op: "nth", message: '"nth" needs a whole number from 0, not undefined' });
    // The options come after the number. Strict gives the first error item.
    const gaps = each(axes.all, ref("x", [{ t: "offset", d: [1] }]));
    expect(value(run(app("nth", gaps, lit(2))))).toBe(10);
    expect(error(run(app("nth", gaps, lit(0), lit({ strict: true })))).code).toBe("#REF!");
    expect(error(run(app("take", gaps, lit(1), lit({ strict: true })))).code).toBe("#REF!");
  });

  it("AXIS.LIST: the list is a child before the tests of where, it evaluates outside the axis, and JSON keeps it", () => {
    const test = app("gt", ref("w"), lit(1));
    const e = each(axes.where(axes.reverse(axes.list(v("xs"))), test), ref("w"));
    expect(axisExprs(e.axis)).toEqual([v("xs"), test]);
    expect(children(e)).toEqual([ref("w"), v("xs"), test]);
    expect(isExpr(e)).toBe(true);
    expect(isExpr({ tag: "each", axis: { t: "list" }, body: lit(1) })).toBe(false);
    expect(value(parse(value(serialize(let_({ xs }, e))), []))).toEqual(let_({ xs }, e));
    // JSON encodes a value of a domain in the list of an axis, also inside reverse, and in a function and a call.
    const pt = lit(new Pt(1, 2));
    const encoded = rec({
      list: each(axes.list(each(axes.all, pt)), lit(1)),
      reverse: each(axes.reverse(axes.list(each(axes.all, pt))), lit(1)),
      fn: let_({ f: fn(["x"], app("add", v("x"), pt)) }, call("f", pt)),
    });
    expect(value(parse(value(serialize(encoded, [PtDomain])), [PtDomain]))).toStrictEqual(encoded);
    expect(error(parse('{"tag":"each","axis":null,"body":{"tag":"lit","value":1}}', [])).code).toBe("#VALUE!");
    // The read of the list is outside the axis, and the reads of the body and the test are inside it.
    expect(deps(each(axes.where(axes.list(xs), test), ref("w")))).toEqual([
      { at: [], path: ["w"], axes: ["where"], axisAt: [[]] },
      { at: [], path: ["x"], axes: ["all"], axisAt: [[]] },
      { at: [], path: ["w"], axes: ["where"], axisAt: [[]] },
    ]);
    expect(deps(fold(axes.list(xs), { n: ref("s") }, { n: ref("w") }, v("n")))).toEqual([
      { at: [], path: ["s"], axes: [], axisAt: [] },
      { at: [], path: ["w"], axes: ["list"], axisAt: [[]] },
      { at: [], path: ["x"], axes: ["all"], axisAt: [[]] },
    ]);
  });
});

describe("list ops that build lists (LIST.BUILD)", () => {
  // The widths in key order: 1, 2, 3 and 4.
  const ws = each(axes.all, ref("w"));
  // The x of the next box: the key 3 has no next box, so its item is #REF!.
  const gaps = each(axes.all, ref("x", [{ t: "offset", d: [1] }]));
  // Each item is #N/A.
  const missing = each(axes.all, ref("nope"));
  const strict = lit({ strict: true });
  // A list with an item of #DEPTH!: a full call stack of the engine.
  const deep: VexList = vexList([{ key: "0", result: { ok: false, error: vexError("depth", "the call stack is full") } }]);

  it("LIST.DROP: the items after the first n items, and a larger n gives an empty list", () => {
    expect(keysOf(run(app("drop", sorted, lit(1))))).toEqual(["3", "2", "0"]);
    expect(keysOf(run(app("drop", sorted, lit(0))))).toEqual(["1", "3", "2", "0"]);
    expect(keysOf(run(app("drop", sorted, lit(4))))).toEqual([]);
    expect(keysOf(run(app("drop", sorted, lit(9))))).toEqual([]);
    expect(value(run(app("values", app("drop", ws, lit(2)))))).toEqual([3, 4]);
    for (const bad of [lit(-1), lit(1.5), lit("1"), lit(Number.MAX_SAFE_INTEGER + 1)]) expect(error(run(app("drop", sorted, bad)))).toMatchObject({ code: "#VALUE!", op: "drop" });
    expect(error(run(app("drop", sorted)))).toMatchObject({ code: "#VALUE!", message: '"drop" needs a whole number from 0, not undefined' });
    // LIST.LENIENT: the error item of the key 3 is not in the list, and strict gives it. The options come after n.
    expect(keysOf(run(app("drop", gaps, lit(1))))).toEqual(["1", "2"]);
    expect(error(run(app("drop", gaps, lit(1), strict))).code).toBe("#REF!");
  });

  it("LIST.SETNTH: a new value at a position, the item keeps its key, and the other items do not change", () => {
    const set = (i: number, x: unknown): Expr => app("setNth", ws, lit(i), lit(x));
    expect(value(run(app("values", set(0, 9))))).toEqual([9, 2, 3, 4]);
    expect(value(run(app("values", set(3, 9))))).toEqual([1, 2, 3, 9]);
    expect(keysOf(run(app("setNth", sorted, lit(1), lit(9))))).toEqual(["1", "3", "2", "0"]);
    expect(value(run(app("get", app("setNth", sorted, lit(1), lit(9)), lit("3"))))).toBe(9);
    // The value can be any value, also a list, a text and null. The old list does not change.
    expect(keysOf(run(app("nth", app("setNth", ws, lit(1), sorted), lit(1))))).toEqual(["1", "3", "2", "0"]);
    expect(value(run(app("values", set(1, "a"))))).toEqual([1, "a", 3, 4]);
    expect(value(run(app("values", set(1, null))))).toEqual([1, null, 3, 4]);
    expect(value(run(let_({ a: ws }, rec({ old: app("values", v("a")), now: app("values", app("setNth", v("a"), lit(0), lit(9))) }))))).toEqual({ old: [1, 2, 3, 4], now: [9, 2, 3, 4] });
    // The position and the value are expressions.
    expect(value(run(app("values", app("setNth", ws, ref("w"), app("add", ref("w"), lit(5))))))).toEqual([1, 6, 3, 4]);
    // The value of a name of a loop: each step gives one item a new value.
    expect(value(run(app("values", iterate(3, { a: ws, i: lit(0) }, { a: app("setNth", v("a"), v("i"), app("add", app("nth", v("a"), v("i")), app("nth", v("a"), v("i")))), i: app("add", v("i"), lit(1)) }, v("a")))))).toEqual([2, 4, 6, 4]);
    expect(value(run(app("sum", each(axes.list(app("setNth", ws, lit(0), lit(9))), ref("w")))))).toBe(10);
    // LIST.ARRAY: an array is a list, and the keys are its positions.
    expect(value(runWith(app("values", app("setNth", v("a"), lit(1), lit(9))), { a: [1, 2] }))).toEqual([1, 9]);
    expect(keysOf(runWith(app("setNth", v("a"), lit(1), lit(9)), { a: [1, 2] }))).toEqual(["0", "1"]);
  });

  it("LIST.SETNTH: a bad position gives #VALUE!, a position past the last item gives #N/A, and the list does not grow", () => {
    for (const bad of [lit(-1), lit(1.5), lit("1"), lit(Number.MAX_SAFE_INTEGER + 1)]) expect(error(run(app("setNth", ws, bad, lit(9))))).toMatchObject({ code: "#VALUE!", kind: "kind-mismatch", op: "setNth" });
    expect(error(run(app("setNth", ws)))).toMatchObject({ code: "#VALUE!", message: '"setNth" needs a whole number from 0, not undefined' });
    expect(error(run(app("setNth", ws, lit(4), lit(9))))).toMatchObject({ code: "#N/A", kind: "empty", op: "setNth", message: '"setNth" has no item at the position 4, and the list has 4 items' });
    expect(error(run(app("setNth", lit(vexList([])), lit(0), lit(9)))).code).toBe("#N/A");
    // A missing value is an error of the program. The position comes first, as for each list op.
    expect(error(run(app("setNth", ws, lit(0))))).toMatchObject({ code: "#VALUE!", kind: "bad-expression", message: '"setNth" needs argument 3' });
    expect(error(run(app("setNth", ws, lit(9)))).code).toBe("#N/A");
    // An error of a value is the error of the op, as for each op.
    expect(error(run(app("setNth", ws, lit(0), ref("nope")))).code).toBe("#N/A");
    expect(error(run(app("setNth", ws, ref("nope"), lit(9)))).code).toBe("#N/A");
    expect(error(run(app("setNth", ref("nope"), lit(0), lit(9)))).code).toBe("#N/A");
  });

  it("LIST.SETNTH LIST.LENIENT: the position counts the items with values, an error item goes away, and strict gives the error", () => {
    // The gaps are 2, 3, 4 and an error item of the key 3, in the order of the keys of the boxes.
    const count = (e: Expr): unknown => value(run(app("count", e)));
    expect(count(app("setNth", gaps, lit(0), lit(9)))).toBe(3);
    expect(count(app("setNth", app("append", gaps, ws), lit(4), lit(9)))).toBe(7);
    expect(error(run(app("setNth", gaps, lit(3), lit(9)))).code).toBe("#N/A");
    expect(error(run(app("setNth", gaps, lit(0), lit(9), strict))).code).toBe("#REF!");
    expect(error(run(app("setNth", missing, lit(0), lit(9)))).code).toBe("#N/A");
    expect(value(run(app("count", app("setNth", ws, lit(0), lit(9), strict))))).toBe(4);
    // #DEPTH! is the error of each list op, also without strict.
    expect(error(run(app("setNth", lit(deep), lit(0), lit(9)))).code).toBe("#DEPTH!");
  });

  it("LIST.SETNTH LOOP.LIST: a list of setNth gives the limit of a loop from the data", () => {
    expect(value(run(iterate(dataLimit(axes.list(app("setNth", ws, lit(0), lit(9)))), { n: lit(0) }, { n: app("add", v("n"), lit(1)) }, v("n"))))).toBe(4);
  });

  it("LIST.APPEND: the items of the list and then the items of the other list, also with the same keys", () => {
    const two = app("take", sorted, lit(2));
    expect(keysOf(run(app("append", two, ws)))).toEqual(["1", "3", "0", "1", "2", "3"]);
    expect(value(run(app("values", app("append", two, ws))))).toEqual([10, 10, 1, 2, 3, 4]);
    expect(value(run(app("sum", app("append", ws, ws))))).toBe(20);
    expect(keysOf(run(app("append", app("take", ws, lit(0)), two)))).toEqual(["1", "3"]);
    expect(keysOf(run(app("append", two, app("take", ws, lit(0)))))).toEqual(["1", "3"]);
    // The axis list goes over each item, also over two items with one key.
    expect(value(run(app("values", each(axes.list(app("append", two, two)), ref("s")))))).toEqual(["a", "B", "a", "B"]);
    expect(error(run(app("append", ws, lit(5))))).toMatchObject({ code: "#VALUE!", op: "append", message: '"append" needs a list as its second argument, not a number' });
    expect(error(run(app("append", ws))).code).toBe("#VALUE!");
  });

  it("LIST.WITHOUT: the items of the list whose key is not the key of an item of the other list", () => {
    expect(keysOf(run(app("without", sorted, app("take", ws, lit(2)))))).toEqual(["3", "2"]);
    expect(keysOf(run(app("without", ws, sorted)))).toEqual([]);
    expect(keysOf(run(app("without", ws, app("take", ws, lit(0)))))).toEqual(["0", "1", "2", "3"]);
    // Only the keys count, not the values, and each item with a removed key goes.
    expect(keysOf(run(app("without", ws, each(axes.all, lit(false)))))).toEqual([]);
    expect(keysOf(run(app("without", app("append", ws, ws), app("drop", ws, lit(2)))))).toEqual(["0", "1", "0", "1"]);
    expect(error(run(app("without", ws, lit("0"))))).toMatchObject({ code: "#VALUE!", op: "without", message: '"without" needs a list as its second argument, not a string' });
  });

  it("LIST.FLAT: the items of the lists of the items, in order, and a value that is not a list gives #VALUE!", () => {
    // At each target, the next two boxes: the window of the offsets 0 and 1 from the next box.
    const nexts = each(axes.all, each(axes.window(0, 1), ref("w"), [{ t: "offset", d: [1] }]));
    expect(keysOf(run(app("flat", nexts)))).toEqual(["1", "2", "2", "3", "3"]);
    expect(value(run(app("values", app("flat", nexts))))).toEqual([2, 3, 3, 4, 4]);
    expect(keysOf(run(app("flat", each(axes.where(axes.all, lit(false)), ws))))).toEqual([]);
    // The grandchildren in a tree: a list of the lists of the children of each child.
    const tree = space.tree({ r: { n: 1 }, a: { n: 2 }, b: { n: 3 }, c: { n: 4 }, d: { n: 5 } }, { a: "r", b: "r", c: "a", d: "b" });
    expect(value(evaluate(app("keys", app("flat", each(axes.children, each(axes.children, ref("n"))))), { space: tree, origin: "r" }))).toEqual(["c", "d"]);
    expect(error(run(app("flat", ws)))).toMatchObject({ code: "#VALUE!", op: "flat", message: '"flat" needs a list as the value of each item, but an item is a number' });
  });

  it("LIST.BUILD: an item keeps its key and its value, and LIST.LENIENT applies to each list that the op reads", () => {
    const items = (e: Expr): VexList["items"] => {
      const list = value(run(e));
      return isVexList(list) ? list.items : [];
    };
    expect(items(app("append", gaps, ws))).toEqual([...items(gaps).filter((item) => item.result.ok), ...items(ws)]);
    expect(items(app("drop", ws, lit(3)))).toEqual(items(ws).slice(3));
    // By default, an error item is not in the new list: the key 3 of gaps.
    expect(keysOf(run(app("append", gaps, gaps)))).toEqual(["0", "1", "2", "0", "1", "2"]);
    expect(keysOf(run(app("without", ws, gaps)))).toEqual(["3"]);
    const mixed = each(axes.all, app("if", app("gt", ref("w"), lit(3)), ref("nope"), gaps));
    expect(keysOf(run(app("flat", mixed)))).toEqual(["0", "1", "2", "0", "1", "2", "0", "1", "2"]);
    // With strict, the first error item of the list comes first, and then the first error item of the other lists.
    expect(error(run(app("append", gaps, missing, strict))).code).toBe("#REF!");
    expect(error(run(app("append", ws, missing, strict))).code).toBe("#N/A");
    expect(error(run(app("without", ws, gaps, strict))).code).toBe("#REF!");
    expect(error(run(app("flat", mixed, strict))).code).toBe("#N/A");
    expect(error(run(app("flat", each(axes.window(0, 0), gaps), strict))).code).toBe("#REF!");
    // EVAL.DEPTH: no list op skips #DEPTH!, also in the other lists.
    for (const e of [app("append", ws, v("d")), app("without", ws, v("d")), app("flat", each(axes.window(0, 0), v("d"))), app("drop", v("d"), lit(0))]) {
      expect(error(runWith(e, { d: deep })).code).toBe("#DEPTH!");
    }
    // The ops are app nodes, so JSON keeps them.
    const e = app("flat", each(axes.all, app("without", app("append", ws, gaps), app("drop", sorted, lit(1)), strict)));
    expect(isExpr(e)).toBe(true);
    expect(value(parse(value(serialize(e)), []))).toEqual(e);
  });

  it("LIST.APPEND LIST.DROP LIST.WITHOUT LIST.FLAT: an iteration keeps the stack of a depth-first search in a list", () => {
    // a goes to b and c, b and c go to d, and e goes to a. The search starts at each key, in key order.
    const g = space.graph({ a: {}, b: {}, c: {}, d: {}, e: {} }, { a: ["b", "c"], b: ["d"], c: ["d"], e: ["a"] });
    // The top of the stack, if the search did not see it: a list with one item, or an empty list.
    const fresh = app("without", app("take", v("stack"), lit(1)), v("seen"));
    const search = iterate(
      100,
      { stack: each(axes.all, lit(0)), seen: app("take", each(axes.all, lit(0)), lit(0)) },
      // The step removes the top, and it puts the successors of a new top on the stack, in their order.
      { stack: app("append", app("flat", each(axes.list(fresh), each(axes.successors, lit(0)))), app("drop", v("stack"), lit(1))), seen: app("append", v("seen"), fresh) },
      app("keys", v("seen")),
      app("gt", lit(1), app("count", v("stack"))),
    );
    expect(value(evaluate(search, { space: g, origin: "a", domains: [Num] }))).toEqual(["a", "b", "d", "c", "e"]);
  });
});

/** This function makes an item of any form, for the checks of LIST.SHAPE. */
const item = (result: unknown, key: unknown = "a"): unknown => ({ key, result });
/** This function makes a value of the kind vex.list with items of any form. */
const like = (...items: unknown[]): unknown => ({ kind: "vex.list", items });

describe("the shape of a list (LIST.SHAPE)", () => {
  const err = { code: "#REF!", kind: "missing-key", message: "m", path: [] };

  it("LIST.SHAPE: a value is a list only with the kind vex.list and items that each have a text key and a result", () => {
    for (const u of [like(), like(item({ ok: true, value: 0 })), like(item({ ok: true, value: null })), like(item({ ok: false, error: err })), vexList([{ key: "a", result: ok(1) }])]) expect(isVexList(u)).toBe(true);
    const bad: readonly unknown[] = [
      null,
      undefined,
      5,
      "vex.list",
      { kind: "vex.list" },
      { kind: "vex.list", items: {} },
      { kind: "record", items: [] },
      like(0),
      like(null),
      like(item({ ok: true, value: 1 }, 1)),
      like(item(null)),
      like(item(3)),
      like(item({ ok: true })),
      like(item({ ok: "yes", value: 1 })),
      like(item({ ok: false })),
      like(item({ ok: false, error: null })),
      like(item({ ok: false, error: 3 })),
      like(item({ ok: false, error: { ...err, code: 1 } })),
      like(item({ ok: false, error: { ...err, kind: 1 } })),
      like(item({ ok: false, error: { ...err, message: 1 } })),
      like(item({ ok: false, error: { ...err, path: "0" } })),
      like(item({ ok: true, value: 1 }), 0),
      // A hole of a sparse array is not an item.
      { kind: "vex.list", items: Array.from({ length: 1 }) },
    ];
    for (const u of bad) expect(isVexList(u)).toBe(false);
  });

  it("LIST.SHAPE: the check of a list that can change runs each time, so a list op does not read a changed item", () => {
    const items: unknown[] = [item({ ok: true, value: 1 })];
    const open = { kind: "vex.list", items };
    const half = Object.freeze({ kind: "vex.list", items });
    expect(isVexList(open)).toBe(true);
    expect(isVexList(half)).toBe(true);
    items.push(0);
    expect(isVexList(open)).toBe(false);
    expect(isVexList(half)).toBe(false);
    // A list of vexList is frozen, so it passes the check again.
    const made = vexList([{ key: "a", result: ok(1) }]);
    expect([isVexList(made), isVexList(made)]).toEqual([true, true]);
  });

  it("LIST.SHAPE LET.LAZY-ERROR: a literal of the kind vex.list with an item of another form is a record, and an unused binding of it has no effect", () => {
    // The class of the counterexample of P20 (seed 1540709637): such a literal made the list ops throw.
    const record = lit(like(0));
    expect(error(run(app("count", record)))).toMatchObject({ code: "#VALUE!", message: 'no domain accepts the receiver of "count" (object)' });
    expect(error(run(app("sortBy", record))).code).toBe("#VALUE!");
    expect(error(run(each(axes.list(record), ref("x")))).code).toBe("#VALUE!");
    expect(value(run(let_({ a: app("take", app("sortBy", record)) }, lit(0))))).toBe(0);
  });
});

describe("lists as the state of a loop (LOOP.LIST, LIST.GET, LIST.LITERAL)", () => {
  // The x of each box by key: 30, 10, 20 and 10.
  const strict = lit({ strict: true });
  // The x of the next box: the key 3 has no next box, so its item is #REF!.
  const gaps = each(axes.all, ref("x", [{ t: "offset", d: [1] }]));
  const deep: VexList = vexList([{ key: "0", result: { ok: false, error: vexError("depth", "the call stack is full") } }]);

  it("LIST.GET: the value of the first item with the key, #N/A for a key that no item has, and #VALUE! for a key that is not a text", () => {
    expect(value(run(app("get", xs, lit("1"))))).toBe(10);
    expect(value(run(app("get", sorted, lit("0"))))).toBe(30);
    // Two items with one key: the first item gives the value.
    expect(value(run(app("get", app("append", each(axes.all, ref("w")), xs), lit("2"))))).toBe(3);
    expect(value(run(app("get", app("append", app("drop", xs, lit(3)), xs), lit("3"))))).toBe(10);
    expect(error(run(app("get", xs, lit("9"))))).toMatchObject({ code: "#N/A", op: "get", message: 'the list has no item with the key "9"' });
    expect(error(run(app("get", app("take", xs, lit(0)), lit("0")))).code).toBe("#N/A");
    expect(error(run(app("get", xs, lit(1))))).toMatchObject({ code: "#VALUE!", op: "get", message: '"get" needs a text key, not a number' });
    expect(error(run(app("get", xs))).code).toBe("#VALUE!");
    // A key from a field: the pay of the boss of each person.
    const people = space.record({ ann: { boss: "bob", pay: 3 }, bob: { boss: "bob", pay: 5 }, cy: { boss: "dan", pay: 1 } });
    const pays = each(axes.all, ref("pay"));
    expect(value(evaluate(app("values", each(axes.all, app("get", pays, ref("boss")))), { space: people, origin: "ann" }))).toEqual([5, 5]);
    // A value that is not a list: the domain Num has no op get.
    expect(error(run(app("get", ref("x"), lit("0")))).code).toBe("#NAME?");
  });

  it("LIST.GET LIST.LENIENT: an error item is not an item of its key, strict gives the first error item, and #DEPTH! comes first", () => {
    // The key 3 of gaps has the error #REF!.
    expect(value(run(app("get", gaps, lit("0"))))).toBe(10);
    expect(error(run(app("get", gaps, lit("3"))))).toMatchObject({ code: "#N/A", op: "get" });
    expect(error(run(app("get", gaps, lit("0"), strict))).code).toBe("#REF!");
    expect(error(run(app("get", gaps, lit(1), strict))).code).toBe("#REF!");
    // One list, read without strict and then with strict: the second read gives the error item.
    const twice = let_({ g: gaps }, rec({ lenient: app("get", v("g"), lit("1")), strict: app("ifError", app("get", v("g"), lit("1"), strict), lit("error")), again: app("get", v("g"), lit("2")) }));
    expect(value(run(twice))).toEqual({ lenient: 20, strict: "error", again: 10 });
    expect(error(runWith(app("get", v("d"), lit("0")), { d: deep })).code).toBe("#DEPTH!");
    expect(error(runWith(app("get", app("append", v("d"), xs), lit("1")), { d: deep })).code).toBe("#DEPTH!");
    // Two error items: strict gives the first one.
    const two = vexList([
      { key: "0", result: { ok: false, error: vexError("unknown-key", "first") } },
      { key: "1", result: { ok: false, error: vexError("missing-field", "second") } },
      { key: "2", result: { ok: false, error: vexError("depth", "third") } },
      { key: "3", result: { ok: false, error: vexError("depth", "fourth") } },
    ]);
    expect(error(runWith(app("get", v("t"), lit("1"), strict), { t: vexList(two.items.slice(0, 2)) })).message).toBe("first");
    expect(error(runWith(app("get", v("t"), lit("1")), { t: vexList(two.items.slice(0, 2)) })).code).toBe("#N/A");
    // The first #DEPTH! comes before the first error item.
    expect(error(runWith(app("get", v("t"), lit("1"), strict), { t: two })).message).toBe("third");
  });

  it("LIST.LITERAL: a literal can be a list, the empty list or a list with one key, and its JSON form is the record of the list", () => {
    const none = listLit();
    const one = listLit(["2", 7]);
    expect(value(run(app("count", none)))).toBe(0);
    expect(keysOf(run(none))).toEqual([]);
    expect(keysOf(run(app("append", none, one)))).toEqual(["2"]);
    expect(value(run(app("get", one, lit("2"))))).toBe(7);
    // The axis list reads the record at each key, and a key that is not in the space has no record.
    expect(value(run(app("values", each(axes.list(one), ref("w")))))).toEqual([3]);
    expect(error(run(app("first", each(axes.list(listLit(["9", 0])), ref("w")), strict))).code).toBe("#N/A");
    // The JSON form and the document keep the literal.
    const e = app("count", app("append", none, one));
    expect(isExpr(e)).toBe(true);
    expect(value(parse(value(serialize(e)), []))).toEqual(e);
    const doc: unknown = JSON.parse(JSON.stringify(value(toDocument(e))));
    expect(doc).toEqual({ type: ["ops", "count"], value: [{ type: ["ops", "append"], value: [{ kind: "vex.list", items: [] }, { kind: "vex.list", items: [{ key: "2", result: { ok: true, value: 7 } }] }] }] });
    expect(value(fromDocument(doc))).toEqual(e);
    expect(value(run(value(fromDocument(doc))))).toBe(1);
  });

  it("LOOP.LIST LIST.LITERAL: an iteration starts a stack and a seen set with list literals, and searches from one key", () => {
    // a goes to b and c, b and c go to d, and e goes to a.
    const g = space.graph({ a: {}, b: {}, c: {}, d: {}, e: {} }, { a: ["b", "c"], b: ["d"], c: ["d"], e: ["a"] });
    const fresh = app("without", app("take", v("stack"), lit(1)), v("seen"));
    const search = (start: string): Expr =>
      iterate(
        100,
        { stack: listLit([start, 0]), seen: listLit() },
        { stack: app("append", app("flat", each(axes.list(fresh), each(axes.successors, lit(0)))), app("drop", v("stack"), lit(1))), seen: app("append", v("seen"), fresh) },
        app("keys", v("seen")),
        app("gt", lit(1), app("count", v("stack"))),
      );
    expect(value(evaluate(search("a"), { space: g, origin: "a", domains: [Num] }))).toEqual(["a", "b", "d", "c"]);
    expect(value(evaluate(search("e"), { space: g, origin: "a", domains: [Num] }))).toEqual(["e", "a", "b", "d", "c"]);
    expect(value(evaluate(search("d"), { space: g, origin: "a", domains: [Num] }))).toEqual(["d"]);
  });

  it("LOOP.LIST: a name of a fold holds a list, and each step gives a new list from the list before the step", () => {
    // Each step puts the target before the list, so the list ends in the reverse order of the axis.
    const reversed = fold(axes.all, { acc: listLit() }, { acc: app("append", each(axes.window(0, 0), ref("w")), v("acc")) }, v("acc"));
    expect(keysOf(run(reversed))).toEqual(["3", "2", "1", "0"]);
    expect(value(run(app("values", reversed)))).toEqual([4, 3, 2, 1]);
    // A step reads the old list and the old sum: the running total of the widths, by key.
    const totals = fold(
      axes.all,
      { acc: listLit(), sum: lit(0) },
      { acc: app("append", v("acc"), each(axes.window(0, 0), app("add", v("sum"), ref("w")))), sum: app("add", v("sum"), ref("w")) },
      app("values", v("acc")),
    );
    expect(value(run(totals))).toEqual([1, 3, 6, 10]);
    // A step can give a value that is not a list. Then the list op of the result applies to a number: #VALUE!.
    expect(error(run(iterate(2, { a: listLit() }, { a: lit("1") }, app("count", v("a"))))).code).toBe("#VALUE!");
  });

  it("LOOP.LIST LIST.GET: a force layout keeps the positions in a list, and each step reads the old position of each key", () => {
    // A line of three nodes, and springs on the edges a-b and b-c. Each node pushes the other nodes away.
    const Line = defineDomain({
      name: "Line",
      is: (u: unknown): u is number => typeof u === "number",
      size: "fixed",
      ops: {
        add: { fn: (a: number, b: number): number => a + b, params: ["number"] },
        subtract: { fn: (a: number, b: number): number => a - b, params: ["number"] },
        multiply: { fn: (a: number, b: number): number => a * b, params: ["number"] },
        divide: { fn: (a: number, b: number): number => a / b, params: ["number"] },
      },
    });
    const records = { a: { id: "a", x: 0 }, b: { id: "b", x: 1 }, c: { id: "c", x: 3 } };
    const edges = { a: ["b"], b: ["c"] } as const;
    const g = space.graph(records, edges);
    // The old position of the focus: the list of the loop, at the key in the field id.
    const old = app("get", v("pos"), ref("id"));
    // The push from another node: (me - other) / ((me - other)^2 + 1). The pull of a spring: (other - me) * 0.25.
    const gap = app("subtract", v("me"), old);
    const push = app("divide", gap, app("add", app("multiply", gap, gap), lit(1)));
    const pull = app("multiply", app("subtract", old, v("me")), lit(0.25));
    const next = let_({ me: old }, app("add", app("add", v("me"), app("sum", each(axes.others, push))), app("add", app("sum", each(axes.successors, pull)), app("sum", each(axes.predecessors, pull)))));
    const steps = 3;
    const layout = iterate(steps, { pos: each(axes.all, ref("x")) }, { pos: each(axes.all, next) }, old);
    // The same arithmetic in plain TypeScript, in the same order.
    const ids = Object.keys(records);
    const ends: Readonly<Record<string, readonly string[] | undefined>> = edges;
    const linked = (k: string, j: string): boolean => ends[k]?.includes(j) === true;
    let pos = new Map(Object.entries(records).map(([k, r]) => [k, r.x]));
    for (let i = 0; i < steps; i++) {
      const before = pos;
      const at = (k: string): number => before.get(k) ?? Number.NaN;
      pos = new Map(
        ids.map((k) => {
          const me = at(k);
          let pushes = 0;
          for (const j of ids) if (j !== k) pushes += (me - at(j)) / ((me - at(j)) * (me - at(j)) + 1);
          let out = 0;
          for (const j of ids) if (linked(k, j)) out += (at(j) - me) * 0.25;
          let into = 0;
          for (const j of ids) if (linked(j, k)) into += (at(j) - me) * 0.25;
          return [k, me + pushes + (out + into)];
        }),
      );
    }
    for (const k of ids) expect(value(evaluate(layout, { space: g, origin: k, domains: [Line] }))).toBe(pos.get(k));
    expect(pos.get("a")).not.toBe(0);
  });
});

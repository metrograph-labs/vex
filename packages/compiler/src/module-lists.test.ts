/**
 * Lists in standalone modules (docs/COMPILER.md §8.3, design E, block 3). A module has the list ops that build a list,
 * `get`, `indexOf`, list literals, lists through a let and lists as the state of a loop (COMPILE.MODULE.LIST).
 */
import { app, axes, call, defineDomain, each, evaluate, fn, fold, isVexList, iterate, let_, lit, rec, ref, space, v, vexList, type Expr, type ListItem, type VexList } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain, XYDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { emitModule, type ModuleOptions } from "./module.ts";
import { propertyTimeout } from "../../testkit/src/fc-timeout.ts";

type Run = (records: unknown, vars: unknown) => readonly unknown[];
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
}

const SCHEMA = { fields: { id: "string", n: "number", w: "number", b: "boolean" }, vars: { a: "number", k: "string" } } as const;
const OPTIONS: ModuleOptions = { domains: [NumDomain, BoolDomain, TextDomain], schema: SCHEMA };
/** This test domain has an op with a list argument, so a module gives a `vex.list` to a host function (COMPILE.MODULE.LIST.ARG). */
const WeighDomain = defineDomain({
  name: "Weigh",
  is: (u: unknown): u is number => typeof u === "number",
  primitive: "number",
  fromScalar: (x: number): number => x,
  ops: { weigh: { fn: (a: number, l: VexList): number => l.items.reduce((s, x) => s + (x.result.ok && typeof x.result.value === "number" ? x.result.value : -1), a), params: ["any"], returns: "number" } },
});
const LOOP_OPTIONS: ModuleOptions = { ...OPTIONS, domains: [NumDomain, BoolDomain, TextDomain, WeighDomain] };
/** The field `id` names the key of a record, as in the force pilot. The key "x" is not in the space. */
const RECORDS = [
  { id: "1", n: 3, w: 1, b: true },
  { id: "2", n: -1, w: 0, b: false },
  { id: "0", n: 2, w: 2.5, b: true },
  { id: "x", n: 0, w: -1, b: false },
];
const VARS = { a: 1, k: "1" };

/** This function makes the module of a source with `new Function`. */
function make(source: string): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as Loaded;
}

/** This function gives the source of a program, and fails the test for a program that cannot be a module. */
function sourceOf(e: Expr, options: ModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** The reason for a step of a loop that writes a number into a list of text. */
const NO_FIT = 'a step of a loop gives the name "p" a list that does not fit its first list';

/** This function gives the reason that a program cannot be a module, or "" for a module. */
function reasonOf(e: Expr, options: ModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  return m.ok ? "" : m.reason;
}

/** This function gives a value of the interpreter in the form of a module: an error item has the error `VEX_ERROR`. */
function asModule(value: unknown, error: unknown): unknown {
  if (isVexList(value)) return { kind: "vex.list", items: value.items.map((x) => ({ key: x.key, result: x.result.ok ? { ok: true, value: asModule(x.result.value, error) } : { ok: false, error } })) };
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, asModule(x, error)]));
}

/** This function compares the values of a module with the interpreter at each key. */
function expectSame(m: Loaded, e: Expr, records: readonly unknown[] = RECORDS, vars: Readonly<Record<string, unknown>> = VARS, options: ModuleOptions = OPTIONS): void {
  const got = m.run(structuredClone(records), vars);
  const s = space.array(records);
  const expected = s.keys.map((origin) => {
    const r = evaluate(e, { space: s, origin, vars, domains: options.domains ?? [] });
    return r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR;
  });
  expect(got).toStrictEqual(expected);
}

/** This function checks a golden file of a module and its values at each key. */
async function expectGolden(name: string, e: Expr): Promise<void> {
  const source = sourceOf(e, { ...OPTIONS, faults: "value" });
  await expect(source).toMatchFileSnapshot(`./__golden__/module-${name}.js`);
  // The module of fuse false keeps the text of the version before the clean form (COMPILE.MODULE.FUSE.OFF).
  const off = sourceOf(e, { ...OPTIONS, fuse: false, faults: "value" });
  // A module that fusion does not change has no file of its own for fuse false.
  await expect(off).toMatchFileSnapshot(`./__golden__/module-${name}${off === source ? ".js" : ".off.js.txt"}`);
  for (const m of [make(sourceOf(e)), make(sourceOf(e, { ...OPTIONS, fuse: false }))]) {
    expectSame(m, e);
    expectSame(m, e, RECORDS.slice(0, 2));
    expectSame(m, e, []);
  }
}

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const n = ref("n");
const w = ref("w");
const id = ref("id");
const strict = lit({ strict: true });
const guard = (e: Expr): Expr => op("ifError", e, lit(-1));
const item = (key: string, value: unknown): ListItem => ({ key, result: { ok: true, value } });
const errorItem = (key: string): ListItem => ({ key, result: { ok: false, error: { code: "#N/A", kind: "missing-field", message: "no value", path: [] } } });
/** The lists of the tests: the values of each record, with an error item where `w` is 0, and literals. */
const ns = each(axes.all, n);
const inv = each(axes.all, op("divide", lit(1), w));
const LIT = lit(vexList([item("a", 1), item("b", 2), item("a", 3)]));
const BAD = lit(vexList([item("a", 1), errorItem("b"), item("c", 4)]));
const EMPTY = lit(vexList([]));
/** A list of lists: the values of the window of each record. */
const nested = (axis = axes.window(0, 1)): Expr => each(axes.all, each(axis, n));
const undecided = (name: string): string => `the kinds of the values of "${name}" do not decide its op`;

describe("COMPILE.MODULE.LIST: the list ops of design E in a module", () => {
  it("COMPILE.MODULE.LIST LIST.GET LIST.DROP LIST.APPEND LIST.WITHOUT LIST.FLAT LIST.INDEXOF LIST.LITERAL: a module gives the values and the errors of the interpreter", async () => {
    const e = rec({
      // LIST.GET: the first item of a key, LIST.LENIENT, strict, a key that is not a text and a missing key.
      own: guard(op("get", ns, id)),
      first: op("get", LIT, lit("a")),
      missing: guard(op("get", LIT, lit("z"))),
      notText: guard(op("get", ns, lit(1))),
      lenient: op("get", BAD, lit("c")),
      strictGet: guard(op("get", BAD, lit("c"), strict)),
      errorKey: guard(op("get", BAD, lit("b"))),
      noKey: guard(op("get", ns)),
      byVar: guard(op("get", inv, v("k"))),
      // LIST.DROP
      dropped: op("sum", op("drop", ns, lit(1))),
      dropAll: op("count", op("drop", ns, lit(10))),
      dropBad: guard(op("count", op("drop", ns, lit(-1)))),
      dropNone: guard(op("count", op("drop", ns))),
      dropStrict: guard(op("count", op("drop", inv, lit(0), strict))),
      dropKey: guard(op("get", op("drop", ns, lit(1)), lit("0"))),
      // LIST.APPEND: the items of the first list come first, and two items can have one key.
      appended: op("sum", op("append", ns, LIT)),
      appendFirst: op("get", op("append", LIT, ns), lit("1")),
      appendStrict: guard(op("count", op("append", ns, inv, strict))),
      appendLenient: op("count", op("append", inv, BAD)),
      appendEmpty: op("count", op("append", EMPTY, op("append", ns, EMPTY))),
      // LIST.WITHOUT: the keys of the other list, as texts. An error item of the other list removes no key.
      without: op("sum", op("without", ns, op("take", ns, lit(2)))),
      withoutLit: op("count", op("without", op("append", LIT, ns), LIT)),
      withoutLenient: op("count", op("without", ns, inv)),
      withoutStrict: guard(op("count", op("without", ns, inv, strict))),
      // LIST.FLAT: the items of the lists of the items, in order, with their keys.
      flat: op("sum", op("flat", nested(axes.window(-1, 0)))),
      flatKey: guard(op("get", op("flat", nested()), lit("2"))),
      flatErrors: op("count", op("flat", each(axes.all, inv))),
      flatStrict: guard(op("count", op("flat", each(axes.all, inv)), strict)),
      flatEmpty: op("count", op("flat", EMPTY)),
      // LIST.INDEXOF: the position among the items with a value, from 0.
      index: guard(op("indexOf", ns, n)),
      indexLit: op("indexOf", LIT, lit(2)),
      indexMissing: guard(op("indexOf", ns, lit(99))),
      indexBad: guard(op("indexOf", ns, lit(null))),
      indexNone: guard(op("indexOf", ns)),
      indexStrict: guard(op("indexOf", inv, lit(1), strict)),
      indexLenient: guard(op("indexOf", inv, lit(1))),
      // A list of lists: first, nth and get give a list, which a let binds.
      nestedFirst: let_({ y: op("first", nested()) }, op("sum", v("y"))),
      nestedCount: op("count", nested()),
      nestedNth: let_({ y: op("nth", nested(), lit(1)) }, op("count", v("y"))),
      nestedGet: guard(let_({ y: op("get", each(axes.all, each(axes.window(-1, 0), w)), id) }, op("sum", v("y")))),
      // A literal with sortBy, and a list op over a let (LIST.VALUE). A builder sheet prints sum(let($0 = 0, each(…))).
      sortedLit: op("first", op("sortBy", LIT)),
      sheet: op("sum", let_({ $0: lit(0) }, each(axes.all, op("add", n, v("$0"))))),
      sheetStrict: guard(op("sum", let_({ z: lit(1) }, each(axes.all, op("divide", v("z"), w))), strict)),
      sheetNested: op("count", let_({ z: lit(1) }, let_({ y: lit(2) }, each(axes.where(axes.all, ref("b")), op("add", v("z"), v("y")))))),
      nthLet: op("nth", let_({ z: lit(1) }, op("sortBy", ns)), lit(0)),
      getLet: guard(op("get", let_({ z: lit(1) }, each(axes.all, op("add", n, v("z")))), id)),
    });
    await expectGolden("list-build", e);
  });

  it("COMPILE.MODULE.LIST LOOP.LIST: a name of iterate and of fold holds a list, and a step reads the old values with get", async () => {
    // The force pilot in one dimension: each step moves each record by the old values of the others, by their keys.
    const old = (x: Expr): Expr => op("get", v("p"), x);
    const step = each(axes.all, op("add", old(id), op("multiply", lit(0.5), op("sum", each(axes.others, op("subtract", old(id), n))))));
    const layout = iterate(3, { p: each(axes.all, w) }, { p: step }, v("p"));
    const e = rec({
      layout: guard(op("get", layout, id)),
      count: op("count", layout),
      // A stack: push the value of each target, and pop the top when b is false. The first list is empty.
      stack: fold(axes.all, { st: EMPTY }, { st: op("append", each(axes.window(0, 0), n), op("drop", v("st"), op("if", ref("b"), lit(0), lit(1)))) }, op("sum", v("st"))),
      // A step with a literal gives the name the keys of the literal. A fold gives its list to a list op.
      seen: op("count", fold(axes.all, { s: EMPTY }, { s: op("append", v("s"), LIT) }, v("s"))),
      // iterate with until, and a name of a list next to a name of a number.
      until: iterate(10, { s: ns, c: lit(0) }, { s: op("drop", v("s"), lit(1)), c: op("add", v("c"), lit(1)) }, v("c"), op("lt", op("count", v("s")), lit(2))),
      // A loop over the items of a loop list (AXIS.LIST), and a list of each key.
      overList: fold(axes.list(iterate(1, { p: ns }, { p: op("drop", v("p"), lit(1)) }, v("p"))), { d: lit(0) }, { d: op("add", v("d"), w) }, v("d")),
      perKey: iterate(2, { p: each(axes.window(-1, 1), n) }, { p: op("append", v("p"), each(axes.window(0, 0), w)) }, op("sum", v("p"))),
      // A list of lists as the state of a loop.
      lists: iterate(2, { q: nested() }, { q: op("drop", v("q"), lit(1)) }, op("count", op("flat", v("q")))),
      // An error of a step is the value of the loop.
      error: guard(iterate(2, { p: ns }, { p: each(axes.all, op("get", v("p"), lit("nope"))) }, op("sum", v("p")))),
    });
    await expectGolden("list-loops", e);
  });

  it("COMPILE.MODULE.LIST: a construct that a module does not have gives a precise reason", () => {
    const record = lit(vexList([item("a", { x: 1 })]));
    expect(reasonOf(op("count", record))).toBe("a literal is not a number, a text, a boolean or null");
    // A key of a literal is not the position of a record, so a read of a record at such a target gives a reason.
    expect(reasonOf(op("count", each(axes.list(LIT), n)))).toBe('the axis "list" reads a record at a key of a literal or of "fill"');
    expect(reasonOf(fold(axes.list(op("append", ns, LIT)), { d: lit(0) }, { d: n }, v("d")))).toBe('the axis "list" reads a record at a key of a literal or of "fill"');
    expect(reasonOf(op("count", op("flat", ns)))).toBe('"flat" over a list whose items are not lists');
    expect(reasonOf(op("count", op("append", nested(), ns)))).toBe('"append" of a list of lists and a list of values');
    expect(reasonOf(op("count", op("append", ns, nested())))).toBe('"append" of a list of lists and a list of values');
    expect(reasonOf(op("count", op("append", ns)))).toBe("a list op on a value that is not a list");
    expect(reasonOf(op("count", op("without", ns, lit(1))))).toBe("a list op on a value that is not a list");
    // A list is a value only at a place that takes a list. The value of the program is such a place
    // (COMPILE.MODULE.LIST.RESULT).
    expect(reasonOf(iterate(2, { p: ns }, { p: ns }, v("p")))).toBe("");
    expect(reasonOf(op("first", nested()))).toBe("");
    expect(reasonOf(LIT)).toBe("");
    expect(reasonOf(op("add", op("get", nested(), id), lit(1)))).toBe('a list as the receiver of the op "add"');
    expect(reasonOf(op("add", op("first", nested()), lit(1)))).toBe('a list as the receiver of the op "add"');
    // A step keeps the kind of the name and the kind of its items. A literal under another name gives keys of a literal.
    expect(reasonOf(iterate(2, { p: ns }, { p: each(axes.all, ref("b")) }, op("count", v("p"))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(iterate(2, { p: ns }, { p: op("append", v("p"), each(axes.all, id)) }, op("count", v("p"))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(let_({ l: LIT }, iterate(2, { p: ns }, { p: op("append", v("p"), v("l")) }, op("count", v("p")))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(iterate(2, { p: ns }, { p: nested() }, op("count", v("p"))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(iterate(2, { p: nested() }, { p: ns }, op("count", v("p"))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(iterate(2, { p: nested(), q: ns }, { p: each(axes.all, each(axes.all, ref("b"))) }, op("count", v("p"))))).toBe('a step of a loop gives the name "p" a list that does not fit its first list');
    expect(reasonOf(iterate(2, { p: ns }, { p: lit(1) }, lit(0)))).toBe('a step of a loop changes the kind of the name "p"');
    expect(reasonOf(iterate(2, { p: lit(1) }, { p: ns }, lit(0)))).toBe('a step of a loop changes the kind of the name "p"');
    // The empty literal has no kind, and this step decides none, so get gives a value of no kind (COMPILE.MODULE.LOOP.EMPTY).
    expect(reasonOf(iterate(2, { p: EMPTY }, { p: v("p") }, op("add", op("get", v("p"), lit("0")), lit(1))))).toBe(undecided("add"));
    // A domain op with the name of a list op on a value that is not a list is a domain op.
    expect(reasonOf(op("count", op("drop", n, lit(1))))).toBe(undecided("drop"));
    expect(reasonOf(op("get", n, lit(1)))).toBe(undecided("get"));
  });

  it("COMPILE.MODULE.LIST LIST.GET: a step that reads each key of a list builds the index of the list once", () => {
    // The index of the keys stays on the array, so the run reads each list once for each step, not once for each key.
    const e = op("sum", iterate(4, { p: ns }, { p: each(axes.all, op("add", op("get", v("p"), id), lit(1))) }, v("p")));
    const source = sourceOf(e);
    expect(source).toContain("function GT(l, k, s) {");
    expect(source.match(/GT\(/g)?.length).toBe(2);
    const many = Array.from({ length: 300 }, (_x, i) => ({ id: String(299 - i), n: i % 7, w: 1, b: true }));
    expectSame(make(source), e, many);
  });

  it("COMPILE.MODULE.NTH.INDEX LIST.NTH: a loop that reads each item of a list with nth filters the list once", () => {
    // The items with values stay on the array, so each nth after the first does not read the list again. The strict nth
    // and the lenient nth share them, and an error item still fails the strict nth.
    const lenient = op("ifError", op("nth", v("xs"), n), lit(-1));
    const strictNth = op("ifError", op("nth", v("xs"), n, strict), lit(-2));
    const e = let_({ xs: inv }, op("add", op("sum", each(axes.all, lenient)), op("sum", each(axes.list(v("xs")), strictNth))));
    const source = sourceOf(e);
    expect(source).toContain("l.vw = o;");
    // The interpreter costs O(n squared) here, so it compares 40 keys. The count of the calls of filter uses 300 keys.
    const many = Array.from({ length: 40 }, (_x, i) => ({ id: String(i), n: i % 7, w: i % 10 === 0 ? 0 : (i % 3) + 1, b: true }));
    const clean = Array.from({ length: 300 }, (_x, i) => ({ id: String(i), n: i % 7, w: 1, b: true }));
    const m = make(source);
    for (const records of [many, clean.slice(0, 40), RECORDS]) expectSame(m, e, records);
    // The run of 300 keys scans the one list once, not once for each key. The list has no error items, so the scan is
    // the some of VW, and no filter copies the list (COMPILE.MODULE.LIST.SHARE).
    const filter = vi.spyOn(Array.prototype, "filter");
    const some = vi.spyOn(Array.prototype, "some");
    try {
      m.run(clean, VARS);
      expect(some).toHaveBeenCalledTimes(1);
      expect(filter).toHaveBeenCalledTimes(0);
    } finally {
      filter.mockRestore();
      some.mockRestore();
    }
    // The list of the let is a key of a node of the memo. A list that changes at each key is a key of its function.
    const window = let_({ xs: each(axes.window(-1, 1), w) }, op("sum", each(axes.all, op("ifError", op("nth", v("xs"), n), lit(0)))));
    const twice = let_({ xs: inv, ys: ns }, op("add", op("sum", each(axes.all, op("ifError", op("nth", v("xs"), n), lit(0)))), op("sum", each(axes.all, op("nth", v("ys"), op("abs", n))))));
    for (const p of [window, twice]) for (const records of [many, RECORDS]) expectSame(make(sourceOf(p)), p, records);
  });

  it("COMPILE.MODULE.LIST.SHARE LIST.SORT LIST.APPEND LIST.FLAT: a list op reads a list without error items from its array", () => {
    // The list of the let is one array. sortBy before nth must not change it, and the append and flat of it give the
    // values of the interpreter. A list with an error item still gives the error of strict.
    const sorted = let_({ xs: ns }, op("add", op("nth", op("sortBy", v("xs")), lit(0)), op("multiply", lit(10), op("nth", v("xs"), lit(0)))));
    const appended = let_({ xs: ns }, op("add", op("count", op("append", v("xs"), v("xs"))), op("count", op("flat", nested()))));
    const strictBad = guard(op("count", op("append", BAD, LIT, strict)));
    for (const e of [sorted, appended, strictBad]) expectSame(make(sourceOf(e)), e);
    const clean = Array.from({ length: 300 }, (_x, i) => ({ id: String(i), n: i % 7, w: 1, b: true }));
    const m = make(sourceOf(appended));
    const filter = vi.spyOn(Array.prototype, "filter");
    try {
      m.run(clean, VARS);
      expect(filter).toHaveBeenCalledTimes(0);
    } finally {
      filter.mockRestore();
    }
  });
});

/** The options of the tests of the option by: the records have a point `p` of `XYDomain`. */
const XY_OPTIONS: ModuleOptions = { domains: [NumDomain, BoolDomain, TextDomain, XYDomain], schema: { fields: { id: "string", n: "number", w: "number", b: "boolean", p: "domain:XY" }, vars: { a: "number", k: "string" } } };
const POINTS = RECORDS.map((r, i) => ({ ...r, p: { x: [2, -1, 2, 0][i], y: [0, 5, -3, 1][i] } }));
const ps = each(axes.all, ref("p"));
/** This function gives the options of `sortBy` with the op `name` (LIST.SORT.BY). */
const by = (name: string, more: Readonly<Record<string, unknown>> = {}): Expr => lit({ by: name, ...more });
/** This function gives the reason that a program over points cannot be a module, or "" for a module. */
const reasonXY = (e: Expr): string => reasonOf(e, XY_OPTIONS);
/** This function gives the keys of the items of a list of a module. */
const keysOfList = (l: unknown): unknown => (l as { readonly items: readonly { readonly key: string }[] }).items.map((x) => x.key);

/** This function compares the module of a program over points with the interpreter at each key. */
const same = (e: Expr, records: readonly unknown[] = POINTS): void => {
  const m = make(sourceOf(e, XY_OPTIONS));
  const got = m.run(structuredClone(records), VARS);
  const sp = space.array(records);
  const expected = sp.keys.map((origin) => {
    const r = evaluate(e, { space: sp, origin, vars: VARS, domains: XY_OPTIONS.domains ?? [] });
    return r.ok ? r.value : m.VEX_ERROR;
  });
  expect(got).toStrictEqual(expected);
};

/** This function checks a module of each form of fusion against the interpreter, and it gives the number of forms. */
const both = (e: Expr, records: readonly unknown[] = RECORDS): number => {
  const forms = [true, false];
  for (const fuse of forms) expectSame(make(sourceOf(e, { ...OPTIONS, fuse })), e, records);
  return forms.length;
};
const steps = (list: Expr): Expr => iterate(3, { a: list, i: lit(0) }, { a: op("setNth", v("a"), v("i"), op("add", op("nth", v("a"), v("i")), lit(1))), i: op("add", v("i"), lit(1)) }, v("a"));

describe("COMPILE.MODULE.SETNTH: setNth in a module", () => {

  it("COMPILE.MODULE.SETNTH LIST.SETNTH: a module gives the values, the keys and the errors of the interpreter", () => {
    const e = rec({
      sum: op("sum", op("setNth", ns, lit(1), lit(9))),
      key: guard(op("get", op("setNth", LIT, lit(1), lit(9)), lit("b"))),
      keys: op("count", op("without", op("setNth", LIT, lit(1), lit(9)), op("take", LIT, lit(1)))),
      atField: guard(op("sum", op("setNth", ns, n, w))),
      past: guard(op("count", op("setNth", ns, lit(9), lit(1)))),
      negative: guard(op("count", op("setNth", ns, lit(-1), lit(1)))),
      half: guard(op("count", op("setNth", ns, lit(0.5), lit(1)))),
      lenient: guard(op("sum", op("setNth", BAD, lit(1), lit(5)))),
      skipped: guard(op("count", op("setNth", BAD, lit(2), lit(5)))),
      strictSet: guard(op("count", op("setNth", BAD, lit(0), lit(5), strict))),
      strictGood: guard(op("count", op("setNth", LIT, lit(0), lit(5), strict))),
      badValue: guard(op("count", op("setNth", ns, lit(0), op("divide", lit(1), op("subtract", n, n))))),
      empty: guard(op("count", op("setNth", EMPTY, lit(0), lit(1)))),
      text: op("count", op("setNth", ns, lit(0), lit("a"))),
      sorted: op("first", op("sortBy", op("setNth", ns, lit(0), lit(9)))),
      taken: op("sum", op("take", op("setNth", ns, lit(0), lit(9)), lit(1))),
      again: op("sum", op("setNth", op("setNth", ns, lit(0), lit(9)), lit(1), lit(9))),
      looped: guard(op("sum", steps(ns))),
    });
    expect(both(e)).toBe(2);
    expect(both(e, RECORDS.slice(0, 2))).toBe(2);
    expect(both(e, [])).toBe(2);
  });

  it("COMPILE.MODULE.SETNTH LOOP.LIST: setNth of a text on an empty list starts a list of text, so a step that writes a number gives a reason", () => {
    const start = op("setNth", EMPTY, lit(0), lit("a"));
    expect(reasonOf(iterate(0, { p: start }, { p: op("setNth", v("p"), lit(0), lit(0)) }, op("count", v("p"))))).toBe(NO_FIT);
    expect(reasonOf(iterate(0, { p: start }, { p: op("setNth", v("p"), lit(0), lit("b")) }, op("count", v("p"))))).toBe("");
  });

  it("COMPILE.MODULE.SETNTH: the old array does not change, and the first form of each name keeps its own items", () => {
    expect(both(let_({ a: ns }, rec({ old: op("sum", v("a")), now: op("sum", op("setNth", v("a"), lit(0), lit(9))), after: op("sum", v("a")) })))).toBe(2);
    expect(both(iterate(2, { a: LIT, b: LIT }, { a: op("setNth", v("a"), lit(0), lit(9)), b: v("a") }, rec({ a: op("sum", v("a")), b: op("sum", v("b")) })))).toBe(2);
    expect(both(fold(axes.all, { a: EMPTY }, { a: op("setNth", op("append", v("a"), op("fill", lit(1), n)), lit(0), n) }, op("sum", v("a"))))).toBe(2);
    expect(both(fold(axes.all, { a: EMPTY, b: EMPTY }, { a: op("append", v("a"), op("fill", lit(1), n)), b: op("setNth", op("append", v("a"), op("fill", lit(1), n)), lit(0), lit(5)) }, rec({ a: op("sum", v("a")), b: op("sum", v("b")) })))).toBe(2);
  });

  it("COMPILE.MODULE.SETNTH: the value can be a list, and a list of lists keeps its facts", () => {
    expect(both(op("sum", op("flat", op("setNth", nested(), lit(0), ns))))).toBe(2);
    expect(both(op("sum", op("flat", op("setNth", nested(), lit(1), EMPTY))))).toBe(2);
    expect(both(op("count", op("flat", op("setNth", nested(), lit(0), inv))))).toBe(2);
    expect(both(op("count", op("flat", op("setNth", nested(), lit(0), inv), strict)))).toBe(2);
  });

  it("COMPILE.MODULE.SETNTH: a module gives a reason for what the facts cannot hold", () => {
    expect(reasonOf(op("sum", op("setNth", ns)))).toBe('"setNth" without a position and a value');
    expect(reasonOf(op("sum", op("setNth", ns, lit(0))))).toBe('"setNth" without a position and a value');
    expect(reasonOf(op("sum", op("setNth", ns, lit(0), lit(1), strict, strict)))).toBe('"setNth" with more than one option');
    expect(reasonOf(op("sum", op("setNth", ns, lit(0), lit(1), lit({ by: "x" }))))).toBe('the options of "setNth" are not a literal with strict');
    expect(reasonOf(op("count", op("setNth", ns, lit(0), ns)))).toBe('"setNth" of a list of lists and a list of values');
    expect(reasonOf(op("count", op("setNth", nested(), lit(0), lit(1))))).toBe('"setNth" of a list of lists and a list of values');
  });

  it("COMPILE.MODULE.SETNTH COMPILE.MODULE.FUSE.CLEAN: a clean list prints the clean helper, and each other list prints SN", () => {
    expect(sourceOf(op("sum", op("setNth", ns, lit(0), lit(1))))).toContain("function SNC(");
    expect(sourceOf(op("sum", op("setNth", BAD, lit(0), lit(1))))).toContain("function SN(");
    expect(sourceOf(op("sum", op("setNth", ns, lit(0), lit(1))), { ...OPTIONS, fuse: false })).toContain("function SN(");
    // The list after setNth is clean, so the next op has the clean form too.
    expect(sourceOf(op("sum", op("setNth", op("setNth", BAD, lit(0), lit(1)), lit(0), lit(2))))).toContain("function SNC(");
  });
});

describe("COMPILE.MODULE.SORT.BY: sortBy with the option by in a module", () => {
  it("COMPILE.MODULE.SORT.BY LIST.SORT.BY: a module sorts by the op of the kind of the items, with the values of the interpreter", () => {
    const programs = {
      // The points by x and by y: the list itself, with its keys and its values.
      byX: op("sortBy", ps, by("x")),
      byY: op("first", op("sortBy", ps, by("y"))),
      // Numbers by an op of NumDomain, and texts by an op of TextDomain, with numbers and texts as sort values.
      byAbs: op("nth", op("sortBy", ns, by("abs")), lit(1)),
      byUpper: op("sortBy", each(axes.all, id), by("upper")),
      byLength: op("first", op("sortBy", each(axes.all, id), by("length"))),
      // LIST.LENIENT skips the error item of w = 0, and strict gives it.
      lenient: op("count", op("sortBy", inv, by("negate"))),
      strict: guard(op("count", op("sortBy", inv, by("negate", { strict: true })))),
      // An op that fails, and sort values that are booleans, give the error.
      fails: guard(op("count", op("sortBy", ns, by("sqrt")))),
      booleans: guard(op("count", op("sortBy", each(axes.all, ref("b")), by("not")))),
      // An empty list applies no op, also an op that no domain has.
      empty: op("count", op("sortBy", EMPTY, by("nope"))),
      none: op("count", op("sortBy", each(axes.where(axes.all, lit(false)), n), by("sqrt"))),
    };
    for (const e of Object.values(programs)) for (const records of [POINTS, POINTS.slice(0, 2), []]) same(e, records);
    // The values themselves, so the test does not only compare two wrong runs.
    const run = (e: Expr): readonly unknown[] => make(sourceOf(e, XY_OPTIONS)).run(structuredClone(POINTS), VARS);
    expect(keysOfList(run(programs.byX)[0])).toStrictEqual(["1", "3", "0", "2"]);
    expect(run(programs.byY)[0]).toStrictEqual({ x: 2, y: -3 });
    expect(run(programs.byAbs)[0]).toBe(-1);
    expect(keysOfList(run(programs.byUpper)[0])).toStrictEqual(["2", "0", "1", "3"]);
    expect(run(programs.byLength)[0]).toBe("1");
    expect(run(programs.lenient)[0]).toBe(3);
    expect(run(programs.strict)[0]).toBe(-1);
    expect(run(programs.fails)[0]).toBe(-1);
    expect(run(programs.booleans)[0]).toBe(-1);
    expect(run(programs.empty)[0]).toBe(0);
    // The loop of the points fills the buffer of the sort, so the module sorts it in place with SKN (COMPILE.MODULE.FUSE.PIPE).
    expect(sourceOf(programs.byX, XY_OPTIONS)).toContain("function SKN(l, f) {");
    // A second read keeps the clean list, so the module sorts a copy with SKC, the clean form of SK (COMPILE.MODULE.FUSE.CLEAN).
    const kept = let_({ l: op("append", ns, ns) }, op("add", op("count", op("sortBy", v("l"), by("abs"))), op("count", v("l"))));
    expect(sourceOf(kept, XY_OPTIONS)).toContain("function SKC(l, f) {");
    same(kept, POINTS);
    expect(sourceOf(programs.byX, { ...XY_OPTIONS, fuse: false })).toContain("function SK(l, s, f) {");
    expect(sourceOf(programs.empty, XY_OPTIONS)).not.toContain("function SK(");
  });

  it("COMPILE.MODULE.SORT.BY: a by that is not a literal text, or an op that the kinds do not decide, gives a reason", () => {
    expect(reasonXY(op("sortBy", ps, lit({ by: 1 })))).toBe('the option "by" of "sortBy" is not a literal text');
    expect(reasonXY(op("count", op("sortBy", EMPTY, lit({ by: null }))))).toBe('the option "by" of "sortBy" is not a literal text');
    expect(reasonXY(op("sortBy", ps, by("x", { domain: "XY" })))).toBe('the options of "sortBy" are not a literal with strict or by');
    expect(reasonXY(op("sortBy", ps, v("k")))).toBe('the options of "sortBy" are not a literal with strict or by');
    expect(reasonXY(op("take", ps, lit(1), by("x")))).toBe('the options of "take" are not a literal with strict');
    expect(reasonXY(op("count", op("sortBy", op("append", ns, each(axes.all, id)), by("abs"))))).toBe('the kinds of the items of "sortBy" do not decide the op "abs" of the option by');
    expect(reasonXY(op("sortBy", ps, by("nope")))).toBe(undecided("nope"));
  });
});

/** A record of the property: an id that names a key, or not. */
const record = fc.record({
  id: fc.constantFrom("0", "1", "2", "x"),
  n: fc.integer({ min: -3, max: 3 }),
  w: fc.constantFrom(0, 1, -1, 2.5),
  b: fc.boolean(),
});
const records = fc.array(record, { maxLength: 6 });

// In the nightly and the weekly runs, the time-out is the budget of a property plus a margin (`fc-timeout.ts`).
describe("COMPILE.MODULE.LIST P17: random programs with lists", { timeout: propertyTimeout(60_000) }, () => {
  // The lists: from an axis, with error items and literals, and from the list ops that build a list.
  const base = fc.constantFrom<Expr>(ns, each(axes.all, w), inv, each(axes.where(axes.all, ref("b")), n), each(axes.window(-1, 1), n), each(axes.reverse(axes.all), w), LIT, BAD, EMPTY, op("fill", lit(0), lit(1)), op("fill", lit(0), op("divide", lit(1), lit(0))), op("fill", lit(0), n), op("fill", lit(0), op("divide", n, w)));
  const opts = fc.boolean().map((s) => (s ? [strict] : []));
  const built: fc.Arbitrary<Expr> = fc.oneof(
    base,
    fc.tuple(base, fc.integer({ min: -1, max: 3 }), opts).map(([l, k, o]) => op("drop", l, lit(k), ...o)),
    fc.tuple(base, fc.integer({ min: -1, max: 3 }), fc.constantFrom<Expr>(n, lit(1), lit("a"), ref("b"), lit(null)), opts).map(([l, k, x, o]) => op("setNth", l, lit(k), x, ...o)),
    fc.tuple(base, base, opts).map(([l, m, o]) => op("append", l, m, ...o)),
    fc.tuple(base, base, opts).map(([l, m, o]) => op("without", l, m, ...o)),
    fc.tuple(base, fc.integer({ min: 0, max: 2 })).map(([l, k]) => op("take", op("sortBy", op("append", l, ns)), lit(k))),
    // LIST.SORT.BY: the sort values come from an op of NumDomain. sqrt and ln fail for some numbers.
    fc.tuple(base, fc.constantFrom("abs", "negate", "floor", "sqrt", "ln"), fc.integer({ min: 0, max: 3 }), fc.boolean()).map(([l, o, k, st]) => op("take", op("sortBy", op("append", l, ns), lit({ by: o, ...(st ? { strict: true } : {}) })), lit(k))),
    fc.tuple(fc.constantFrom(axes.window(-1, 0), axes.all, axes.where(axes.all, ref("b"))), opts).map(([a, o]) => op("flat", each(axes.all, each(a, op("divide", n, w))), ...o)),
  );
  const list: fc.Arbitrary<Expr> = fc.oneof(built, fc.tuple(built, built).map(([l, m]) => op("append", op("drop", l, lit(1)), m)));
  const keys = fc.constantFrom<Expr>(id, v("k"), lit("a"), lit("0"), lit(1), ref("n"));
  const values = fc.constantFrom<Expr>(n, lit(1), lit("a"), ref("b"), lit(null));
  const uses: fc.Arbitrary<(l: Expr) => Expr> = fc.oneof(
    fc.tuple(fc.constantFrom("count", "sum", "first", "max", "mean"), opts).map(([o, s]) => (l: Expr) => op(o, l, ...s)),
    fc.tuple(keys, opts).map(([k, s]) => (l: Expr) => op("get", l, k, ...s)),
    fc.tuple(values, opts).map(([x, s]) => (l: Expr) => op("indexOf", l, x, ...s)),
    // The list through a let, as a builder sheet prints it.
    fc.constant((l: Expr) => op("sum", let_({ $0: lit(1) }, l))),
    // The list as the state of a loop: a stack, a queue and a layout that reads the old values with get.
    fc.integer({ min: 0, max: 3 }).map((k) => (l: Expr) => let_({ xs: l }, iterate(k, { p: v("xs") }, { p: op("append", op("drop", v("p"), lit(1)), v("xs")) }, op("count", v("p"))))),
    fc.integer({ min: 0, max: 3 }).map((k) => (l: Expr) => iterate(k, { p: l }, { p: op("setNth", v("p"), lit(0), lit(k)) }, op("count", v("p")))),
    fc.constant((l: Expr) => let_({ xs: l }, fold(axes.all, { st: v("xs") }, { st: op("without", v("st"), each(axes.window(0, 0), n)) }, op("count", v("st"))))),
    fc.integer({ min: 0, max: 3 }).map((k) => (l: Expr) => let_({ xs: l }, op("get", iterate(k, { p: v("xs") }, { p: op("append", each(axes.all, op("get", v("p"), ref("id"))), v("p")) }, v("p")), id))),
  );
  // A list that grows in place while the loop reads it (COMPILE.MODULE.APPEND.OWN, COMPILE.MODULE.APPEND.LET). The step
  // pushes into the array of the name, also after a let gave that array to its body. Each read of the body can keep a
  // cache on the array: `get` keeps its index, and an argument, a field or a call keeps its `vex.list` (V-096).
  const acc = v("acc");
  const one = (x: Expr): Expr => op("fill", lit(1), x);
  const NONE = op("fill", lit(0), lit(0));
  // The new items. In a fold, a later item can bring a new key, so `get` of that key needs the new items of the index.
  const later = op("if", op("gt", n, lit(0)), lit(vexList([item("c", 5)])), LIT);
  const more = fc.constantFrom<Expr>(one(n), one(w), one(op("divide", lit(1), w)), each(axes.window(0, 0), n), each(axes.window(-1, 0), op("divide", n, w)), LIT, BAD, later);
  // A first list that is fresh and clean gives its array to the loop (COMPILE.MODULE.FUSE.ADOPT).
  // An empty literal has no kind of item, so a module refuses a test of its items. NONE is an empty list of numbers.
  const starts = fc.oneof(fc.constantFrom<Expr>(NONE, one(n), op("append", ns, LIT)), base.filter((x) => x !== EMPTY));
  // The reads of the list. `get`, an argument and a call keep a cache on the array. The other reads keep none.
  const reader: fc.Arbitrary<(l: Expr) => Expr> = fc.oneof(
    { arbitrary: fc.tuple(fc.constantFrom<Expr>(id, v("k"), lit("a"), lit("c"), lit("0")), opts).map(([k, s]) => (l: Expr) => guard(op("get", l, k, ...s))), weight: 2 },
    { arbitrary: fc.constant((l: Expr) => op("weigh", lit(0), l)), weight: 3 },
    { arbitrary: fc.constant((l: Expr) => call("f", l)), weight: 2 },
    fc.constantFrom<(l: Expr) => Expr>(
      (l) => op("weigh", lit(0), each(axes.list(l), v("y"), undefined, ["y"])),
      (l) => guard(op("nth", l, lit(1))),
      (l) => op("count", l),
      (l) => guard(fold(axes.list(l), { s: lit(0) }, { s: op("add", v("s"), v("x")) }, v("s"), undefined, ["x"])),
    ),
  );
  // The body of a let: a test of a read, and another list or the list itself.
  const other = fc.constantFrom<(l: Expr) => Expr>((l) => op("take", l, lit(1)), (l) => op("drop", l, lit(1)), () => NONE, (l) => op("append", l, one(lit(9))));
  const body = fc.tuple(reader, fc.integer({ min: -1, max: 6 }), other, fc.boolean()).map(([r, t, o, flip]) => (l: Expr) => (flip ? op("if", op("gt", r(l), lit(t)), l, o(l)) : op("if", op("gt", r(l), lit(t)), o(l), l)));
  // A filter of the list of the name. In a branch of the step, it moves the kept items down in the array of the loop
  // (COMPILE.MODULE.APPEND.KEEP). Its test reads the item, and its body keeps the item or makes a new one. A module
  // refuses a read of the record in an each over a list.
  const y = v("y");
  const kept = fc
    .tuple(fc.integer({ min: -1, max: 6 }), fc.constantFrom<Expr>(one(y), one(op("divide", lit(1), op("subtract", y, lit(2)))), lit(vexList([item("k", 7)]))))
    .map(([t, x]) => op("flat", each(axes.list(acc), op("if", op("ifError", op("gt", y, lit(t)), lit(false)), x, NONE), undefined, ["y"])));
  const growSteps = fc.letrec<{ step: Expr }>((tie) => ({
    step: fc.oneof(
      { maxDepth: 3, depthSize: "small" },
      fc.constant(acc),
      { arbitrary: fc.tuple(tie("step"), more, fc.boolean()).map(([h, x, s]) => op("append", h, x, ...(s ? [strict] : []))), weight: 3 },
      fc.tuple(fc.constantFrom(ref("b"), op("gt", n, lit(0))), tie("step"), tie("step")).map(([c, yes, no]) => op("if", c, yes, no)),
      { arbitrary: fc.tuple(fc.constantFrom(ref("b"), op("gt", n, lit(0))), kept, tie("step"), fc.boolean()).map(([c, k, x, flip]) => (flip ? op("if", c, x, k) : op("if", c, k, x))), weight: 2 },
      tie("step").map((x) => op("sortBy", x)),
      // The new item reads the list, so the module copies the list (COMPILE.MODULE.APPEND.OWN). A wrong read gives a wrong item.
      { arbitrary: fc.tuple(tie("step"), reader, fc.boolean()).map(([x, r, own]) => (own ? let_({ acc: x }, op("append", acc, one(r(acc)))) : let_({ all: x }, op("append", v("all"), one(r(v("all"))))))), weight: 3 },
      { arbitrary: fc.tuple(tie("step"), body, fc.boolean()).map(([x, f, own]) => (own ? let_({ acc: x }, f(acc)) : let_({ all: x }, f(v("all"))))), weight: 3 },
    ),
  })).step;
  // The shape of V-096 at the top of a step: a let binds a push into the array of the name, and its body reads the array.
  const grown = fc.tuple(growSteps, more, body, fc.boolean()).map(([x, m, f, own]) => (own ? let_({ acc: op("append", x, m) }, f(acc)) : let_({ all: op("append", x, m) }, f(v("all")))));
  // A push after the read of the body: the next step and the result read the array after this push.
  const tops = fc.oneof(growSteps, { arbitrary: grown, weight: 2 }, { arbitrary: fc.tuple(grown, more).map(([g, m]) => op("append", g, m)), weight: 2 });
  // The result reads the list after the loop, also in a field of a record (COMPILE.MODULE.LIST.FIELD). The function f
  // reads its parameter with an argument and with `get`.
  const results = fc.oneof(reader, fc.constantFrom<(l: Expr) => Expr>((l) => l, (l) => rec({ l, c: op("count", l) })));
  const f = fn(["q"], op("add", op("weigh", lit(0), v("q")), guard(op("get", v("q"), lit("1")))));
  // The name r reads the list before the step of acc (COMPILE.MODULE.APPEND.READ), and that step can push the old value
  // of r. Most such reads make the module copy the list for each push, so the name r is rare.
  const growing = fc.tuple(fc.boolean(), starts, tops, fc.oneof({ arbitrary: fc.constant(undefined), weight: 4 }, reader), fc.boolean(), results).map(([isFold, init, step, before, feed, after]) => {
    const first = before === undefined ? { acc: init } : { r: lit(0), acc: init };
    const next = before === undefined ? { acc: step } : { r: before(acc), acc: feed ? op("append", step, one(v("r"))) : step };
    const result = before === undefined ? after(acc) : rec({ a: after(acc), r: v("r") });
    return let_({ f }, isFold ? fold(axes.all, first, next, result) : iterate(3, first, next, result));
  });
  const programs = fc.oneof({ arbitrary: fc.tuple(list, uses).map(([l, use]) => use(l)), weight: 2 }, { arbitrary: growing, weight: 1 });

  it("P17 COMPILE.MODULE.LIST LOOP.LIST: a module with the list ops of design E gives the value of the interpreter at each key", async () => {
    await fc.assert(
      fc.property(programs, records, fc.constantFrom("0", "1", "a", "x"), fc.boolean(), (e, rs, k, fuse) => {
        const options = { ...LOOP_OPTIONS, fuse };
        // `setNth` on an empty list can start a list of text. Then the number of the step does not fit, and a module refuses the loop.
        fc.pre(reasonOf(e, options) !== NO_FIT);
        expectSame(make(sourceOf(e, options)), e, rs, { a: 1, k }, options);
      }),
    );
  });
});

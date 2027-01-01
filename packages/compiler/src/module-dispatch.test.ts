/**
 * Standalone modules that find the domain of each op in the run (docs/COMPILER.md §4.4, COMPILE.MODULE.DISPATCH). A
 * module with the option `dispatch` at `run` gives the values and the errors of the interpreter, for values of each kind.
 */
import { type AnyDomain, app, axes, type Axis, call, defineDomain, each, evaluate, type Expr, fix, fn, fold, index, isVexList, iterate, key, dataLimit, let_, lit, type ListItem, offset, origin, other, parent, rec, ref, space, v, vexList } from "@mark1russell7/vex";
import { BoolDomain, JsonDomain, NumDomain, TextDomain, XYDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DispatchModuleOptions, emitModule } from "./module.ts";

type Run = (records: unknown, vars: unknown) => readonly unknown[];
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
}

const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, XYDomain, JsonDomain];
/** The field `x` has a value of each kind, and `a` is a variable of each kind. */
const SCHEMA = { fields: { x: "any", n: "number", s: "string" }, vars: { a: "any", b: "any" } } as const;
const OPTIONS: DispatchModuleOptions = { domains: DOMAINS, schema: SCHEMA, dispatch: "run" };

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const item = (k: string, value: unknown): ListItem => ({ key: k, result: { ok: true, value } });
const errorItem = (k: string): ListItem => ({ key: k, result: { ok: false, error: { code: "#N/A", kind: "missing-field", message: "no value", path: [] } } });

/** This function makes the module of a source with `new Function`. */
function make(source: string): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as Loaded;
}

/** This function gives the module of a program, and fails the test for a program that cannot be a module. */
function moduleOf(e: Expr, options: DispatchModuleOptions = OPTIONS): Loaded {
  const m = emitModule(e, options);
  if (!m.ok) throw new Error(m.reason);
  return make(m.source);
}

/** This function gives the reason that a program cannot be a module, or "" for a module. */
function reasonOf(e: Expr, options: Readonly<Record<string, unknown>> = {}): string {
  const m = emitModule(e, { ...OPTIONS, ...options });
  return m.ok ? "" : m.reason;
}

/** This function gives a value of the interpreter in the form of a module: an error item has the error `VEX_ERROR`. */
function asModule(value: unknown, error: unknown): unknown {
  if (isVexList(value)) return { kind: "vex.list", items: value.items.map((x) => ({ key: x.key, result: x.result.ok ? { ok: true, value: asModule(x.result.value, error) } : { ok: false, error } })) };
  if (Array.isArray(value)) return value.map((x) => asModule(x, error));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, asModule(x, error)]));
}

/** This function gives the values of the interpreter at each key, in the form of a module. */
function wanted(e: Expr, records: readonly unknown[], vars: Readonly<Record<string, unknown>>, error: unknown, domains: readonly AnyDomain[] = DOMAINS): readonly unknown[] {
  const s = space.array(records);
  return s.keys.map((at) => {
    const r = evaluate(e, { space: s, origin: at, vars, domains });
    return r.ok ? asModule(r.value, error) : error;
  });
}

const RECORDS = [
  { x: 3, n: 1, s: "a" },
  { x: "text", n: -2.5, s: "0" },
  { x: true, n: 0, s: "" },
  { x: { x: 1, y: 2 }, n: 7, s: "1" },
  { x: [3, 1, 2], n: 1e300, s: "b" },
  { x: null, n: 2, s: "2" },
  { x: { kind: "k", list: [1, null, "z"] }, n: 3, s: "a" },
  { x: vexList([item("0", 2), errorItem("q"), item("5", { x: 0, y: 1 }), item("a", [4, 5])]), n: 4, s: "5" },
];
const VARS = { a: vexList([item("0", 1), item("1", "one"), errorItem("2"), item("1", 4)]), b: { x: 5, y: -1 } };

/** This function compares the module of a program with the interpreter at each key. */
function expectSame(e: Expr, records: readonly unknown[] = RECORDS, vars: Readonly<Record<string, unknown>> = VARS): void {
  const m = moduleOf(e);
  // A list of the input that the program gives back keeps its own errors, so the two sides get the error of the module.
  expect(asModule(m.run(records, vars), m.VEX_ERROR)).toStrictEqual(wanted(e, records, vars, m.VEX_ERROR));
}

/** This function gives a record with one field for each part. A part that fails has the text "error". */
const parts = (...es: readonly Expr[]): Expr => rec(Object.fromEntries(es.map((e, i) => [`f${String(i)}`, op("ifError", e, lit("error"))])));

const x = ref("x");
const n = ref("n");
const a = v("a");
const strict = lit({ strict: true });

describe("COMPILE.MODULE.DISPATCH: a module that finds the domain of each op in the run", () => {
  it("COMPILE.MODULE.DISPATCH: gives the op of the first domain that accepts the value, with its lift, checks and errors", () => {
    expectSame(parts(x, op("add", x, n), op("add", x, x), op("add", n, x), op("eq", x, x), op("eq", x, n), op("scale", x, n), op("concat", x, x), op("concat", ref("s"), x), op("length", x), op("not", x), op("fields", x), op("kinds", x)));
    // A number for a parameter of XYDomain is lifted, and a value that is not finite is an error.
    expectSame(parts(op("add", v("b"), lit(1)), op("add", lit(1), v("b")), op("multiply", n, lit(1e300)), op("divide", n, lit(0)), op("subtract", v("b"), x)));
  });

  it("COMPILE.MODULE.DISPATCH.ANY: an op gives a value of each kind, and another op takes it", () => {
    const field = op("field", x, lit("list"));
    expectSame(parts(field, op("count", field), op("nth", field, lit(0)), op("add", op("nth", field, lit(0)), n), op("field", x, lit("kind")), op("concat", op("field", x, lit("kind")), n), op("field", x, ref("s")), op("kind", field)));
    // The value of a loop over an array that an op gives, and the key of an item as the focus.
    expectSame(each(axes.list(field), op("kind", v("i")), undefined, ["i"]));
    expectSame(each(axes.list(op("fields", x)), op("concat", v("i"), v("k")), undefined, ["i", "k"]));
  });

  it("COMPILE.MODULE.DISPATCH.RECORD: a record is a value for an op, a list, a loop and a path", () => {
    const record = rec({ x: n, y: lit(2), list: each(axes.all, n) });
    expectSame(parts(record, op("add", rec({ x: n, y: n }), v("b")), op("field", rec({ q: x }), lit("q")), op("kind", record)));
    expectSame(op("nth", each(axes.all, rec({ x: n, y: lit(1) })), lit(1)));
    expectSame(let_({ r: rec({ x: n, y: n }) }, op("add", v("r"), v("r"))));
    expectSame(parts(ref("x.x"), ref("x.kind"), ref("x.list.length"), ref("x.items"), ref("x.constructor"), ref([])));
  });

  it("COMPILE.MODULE.DISPATCH.LIST: each list op gives the values of the interpreter for a list, an array and each other value", () => {
    const names = ["count", "sum", "mean", "min", "max", "any", "all", "none", "values", "keys", "first", "flat", "distinct", "sortBy"];
    for (const list of [x, a, each(axes.all, n), each(axes.all, x), op("append", a, x), lit([3, 1, 1]), lit(vexList([]))]) {
      expectSame(parts(...names.flatMap((name) => [op(name, list), op(name, list, strict)])));
      expectSame(
        parts(
          op("take", list, lit(2)), op("drop", list, lit(1)), op("take", list, lit(-1)), op("drop", list, n), op("nth", list, lit(1)), op("nth", list, lit(9)), op("nth", list, x), op("take", list, lit(1), strict),
          op("append", list, list), op("append", list, n), op("append", list), op("without", list, a), op("without", list, x), op("get", list, ref("s")), op("get", list, lit("1")), op("get", list, n),
          op("setNth", list, lit(0), x), op("setNth", list, lit(7), x), op("setNth", list, lit(0)), op("indexOf", list, x), op("indexOf", list, n), op("includes", list, x), op("includes", list, n), op("includes", list), op("includes", list, rec({ q: n })),
          op("join", list, lit("-")), op("join", list, n), op("group", list, list), op("group", list, each(axes.all, ref("s"))), op("group", each(axes.all, x), each(axes.all, ref("s"))), op("group", list),
        ),
      );
      expectSame(
        parts(
          op("reduce", list, lit("add")), op("reduce", list, lit("multiply"), lit({ domain: "Num" })), op("reduce", list, lit("add"), strict), op("reduce", list, lit("eq")), op("reduce", list, lit("noSuchOp")), op("reduce", list, lit(1)), op("reduce", list),
          op("reduce", lit(vexList([])), lit("multiply"), lit({ domain: "none" })), op("sortBy", list, lit({ by: "negate" })), op("sortBy", list, lit({ by: "length" })), op("sortBy", list, lit({ by: 1 })), op("sortBy", list, lit({ by: "noSuchOp" })), op("sortBy", list, rec({ by: lit("negate"), strict: lit(true) })),
        ),
      );
    }
    expectSame(parts(op("fill", lit(3), x), op("fill", n, x), op("fill", x, n), op("fill", lit(2)), op("fill", lit(100_001), n)));
  });

  it("COMPILE.MODULE.DISPATCH: each axis, move and loop gives the values of the interpreter", () => {
    const all: readonly Axis[] = [axes.all, axes.others, axes.other, axes.window(-1, 1), axes.reverse(axes.all), axes.reverse(axes.window(0, 2)), axes.list(x), axes.reverse(axes.list(x)), axes.where(axes.all, op("lt", n, lit(3)))];
    for (const axis of all) {
      expectSame(each(axis, rec({ x: op("ifError", x, lit("none")), n: op("ifError", n, lit("none")) })));
      expectSame(fold(axis, { s: lit(0), t: lit("") }, { s: op("add", v("s"), lit(1)), t: op("concat", v("t"), v("s")) }, rec({ s: v("s"), t: v("t") })));
      expectSame(parts(each(axis, n, [offset(1)]), each(axis, n, [origin]), each(axis, n, [key("1")]), each(axis, n, [key(ref("s"))]), each(axis, n, [index(n)]), each(axis, n, [other])));
    }
    // An axis with a test that reads a name with no value is not a program, so the test has the name in a let.
    expectSame(let_({ j: n }, each(axes.where(axes.list(x), op("eq", v("j"), n)), v("i"), undefined, ["i"])));
    expectSame(each(axes.list(x), rec({ i: v("i"), k: v("k"), n: op("ifError", n, lit("no record")) }), undefined, ["i", "k"]));
    expectSame(each(axes.reverse(axes.list(x)), v("k"), undefined, ["i", "k"]));
    expectSame(each(axes.where(axes.list(x), op("gt", n, lit(-1))), rec({ i: v("i"), k: v("k") }), undefined, ["i", "k"]));
    expectSame(fold(axes.list(x), { s: lit(0) }, { s: op("add", v("s"), v("i")) }, v("s"), undefined, ["i"]));
    expectSame(parts(ref("n", [offset(-1)]), ref("n", [key(ref("s"))]), ref("n", [index(n)]), ref("n", [index(1)]), ref("n", [key("1")]), ref("n", [key("01")]), ref("n", [other]), ref("n", [origin])));
    expectSame(ref("n", [other]), RECORDS.slice(0, 2));
    expectSame(each(axes.other, x), RECORDS.slice(0, 2));
    expectSame(iterate(5, { p: n, q: lit(0) }, { p: op("divide", v("p"), lit(2)), q: op("add", v("q"), lit(1)) }, rec({ p: v("p"), q: v("q") })));
    expectSame(iterate(5, { p: n }, { p: op("divide", v("p"), lit(2)) }, v("p"), op("lt", v("p"), lit(1))));
    expectSame(iterate(dataLimit(axes.list(x)), { p: n }, { p: op("add", v("p"), n) }, v("p")));
    expectSame(iterate(dataLimit(axes.all), { p: n }, { p: op("add", v("p"), n) }, v("p")));
  });

  it("COMPILE.MODULE.DISPATCH: the special forms, a binding and a function give their errors where the interpreter gives them", () => {
    const fail = op("divide", n, lit(0));
    expectSame(parts(op("if", x, n, x), op("if", op("lt", n, lit(1)), x, fail), op("if", lit(true), n), op("if", lit(false), n), op("and", x, lit(true)), op("and", op("lt", n, lit(1)), x), op("or", op("lt", n, lit(1)), x), op("or", x), op("ifError", x, n), op("ifError", fail)));
    // A part with statements inside each special form.
    const loop = op("count", each(axes.list(x), v("i"), undefined, ["i"]));
    const many = op("gt", fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), n) }, v("s")), n);
    expectSame(parts(op("if", many, loop, fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), n) }, v("s"))), op("and", op("lt", n, lit(3)), many, op("lt", n, lit(9))), op("or", op("lt", n, lit(1)), many), op("ifError", fold(axes.list(x), { s: lit(0) }, { s: op("add", v("s"), v("i")) }, v("s"), undefined, ["i"]), many)));
    expectSame(let_({ p: fail, q: n }, op("if", op("lt", v("q"), lit(1)), v("q"), v("p"))));
    // A function reads the record of its call, an argument that fails has an effect only at its read, and a call can nest.
    expectSame(let_({ f: fn(["p", "q"], op("if", op("lt", n, lit(1)), v("p"), v("q"))) }, each(axes.all, call("f", n, fail))));
    expectSame(let_({ f: fn(["p"], op("add", v("p"), n)), g: n }, call("f", call("f", v("g")))));
    expectSame(let_({ f: fn(["p"], op("add", v("p"), ref("n"))) }, each(axes.list(x), call("f", v("i")), undefined, ["i"])));
  });

  // The printer omits the catch of a part that cannot throw. A wrong omission stops the run at an error that the program never
  // reads. So each part that can fail is at each place that catches an error, and the interpreter gives the expected value.
  const failing: Readonly<Record<string, Expr>> = {
    "an op": op("divide", n, lit(0)),
    "a field of the kind any": x,
    "a path in a field": ref(["x", "list"]),
    "a record out of the space": ref("n", [offset(3)]),
    "a variable list with an error item": op("nth", a, lit(2)),
    "the first item of an empty list": op("first", lit(vexList([]))),
    "a record with a part that fails": rec({ q: op("divide", n, lit(0)), r: n }),
    "a condition that is not a boolean": op("if", n, lit(1), lit(2)),
    "an if without its last part": op("if", op("lt", n, lit(1)), lit(1)),
    "an if with a branch that fails": op("if", op("lt", n, lit(1)), lit(1), op("divide", n, lit(0))),
    "an and of a number": op("and", lit(true), n),
    "an or of an op that fails": op("or", op("lt", n, lit(1)), op("divide", n, lit(0))),
    "a fallback that fails": op("ifError", op("divide", n, lit(0)), op("divide", lit(1), lit(0))),
    "a loop with a step that fails": iterate(2, { p: n }, { p: op("divide", v("p"), lit(0)) }, v("p")),
    "a fold over a value that is no list": fold(axes.list(n), { p: n }, { p: v("i") }, v("p"), undefined, ["i"]),
    "a function that fails": let_({ f: fn(["p"], op("divide", v("p"), lit(0))) }, call("f", n)),
  };
  const places: Readonly<Record<string, (e: Expr) => Expr>> = {
    "a name that no part reads": (e) => let_({ p: e }, n),
    "a name with a fallback": (e) => let_({ p: e }, op("ifError", v("p"), lit("error"))),
    "a name of a name": (e) => let_({ p: e }, let_({ q: v("p"), r: rec({ t: v("p") }) }, op("ifError", v("q"), op("ifError", v("r"), lit("error"))))),
    "a name that two parts read": (e) => let_({ p: e }, rec({ q: op("ifError", v("p"), lit(1)), r: op("ifError", v("p"), lit(2)) })),
    "an argument that the function does not read": (e) => let_({ f: fn(["p"], n) }, call("f", e)),
    "the items of a loop": (e) => each(axes.all, e),
    "the items of a loop in a loop": (e) => each(axes.window(0, 1), op("ifError", each(axes.window(0, 1), rec({ p: e })), lit("error"))),
    "a branch that the condition does not select": (e) => op("if", op("gt", n, lit(1e301)), e, n),
    "the second part of an and": (e) => op("ifError", op("and", op("lt", n, lit(3)), e), lit("error")),
    "the first value of a loop": (e) => op("ifError", iterate(1, { p: e }, { p: v("p") }, v("p")), lit("error")),
    "the fallback of an error": (e) => op("ifError", op("ifError", op("divide", n, lit(0)), e), lit("error")),
  };
  it.each(Object.entries(places))("COMPILE.MODULE.DISPATCH: an error stops only the part that the interpreter stops: %s", (_name, place) => {
    for (const e of Object.values(failing)) expectSame(place(e));
  });

  it("COMPILE.MODULE.DISPATCH.REASON: each axis of a tree, a graph or a table gives a reason with its name", () => {
    const others: readonly Axis[] = [axes.ancestors, axes.descendants, axes.siblings, axes.children, axes.successors, axes.predecessors, axes.neighbors(), axes.reachable];
    for (const axis of others) expect(reasonOf(each(axis, n))).toBe(`the axis "${axis.t}" with the option "dispatch" at "run"`);
  });

  it("COMPILE.MODULE.DISPATCH.ONCE: a loop that reads only the space and the variables of the run evaluates one time for the run", () => {
    // The host object counts the reads of its field, so the count of the reads is the count of the evaluations.
    let reads = 0;
    const b = { get x(): number { reads += 1; return 1; }, y: 2 };
    const sum = op("sum", each(axes.all, op("field", op("add", v("b"), v("b")), lit("x"))));
    const e = op("add", sum, n);
    const records = Array.from({ length: 50 }, (_x, i) => ({ x: i, n: i, s: "" }));
    const m = moduleOf(e);
    m.run(records, { a: 1, b });
    const many = reads;
    reads = 0;
    m.run(records.slice(0, 1), { a: 1, b });
    expect(reads).toBeGreaterThan(0);
    // One loop over 50 records has 50 evaluations. A loop at each key has 2,500.
    expect(many).toBe(50 * reads);
    // The error of such a part is the error of each key that reads it, and a run has its own values.
    expectSame(op("ifError", op("add", op("sum", each(axes.all, x), strict), n), n));
    expect(m.run(records.slice(0, 1), { a: 1, b: { x: 2, y: 2 } })).toEqual([4]);
  });

  it("COMPILE.MODULE.DISPATCH.INPUT: an input that does not keep the schema throws, and a missing field of the kind any gives an error of Vex", () => {
    const m = moduleOf(op("add", x, n));
    const contract = (records: unknown, vars: unknown): string => {
      try {
        m.run(records, vars);
      } catch (thrown) {
        return (thrown as Error).message;
      }
      return "";
    };
    expect(contract({}, VARS)).toBe("the records are not an array");
    expect(contract([null], VARS)).toBe("the record 0 does not keep the schema");
    expect(contract([RECORDS[0], { x: 1, n: "1", s: "" }], VARS)).toBe("the record 1 does not keep the schema");
    expect(contract([], { a: 1 })).toBe("the variables do not keep the schema");
    expect(contract([], null)).toBe("the variables do not keep the schema");
    expect(m.run([{ n: 1, s: "" }, { x: null, n: 1, s: "" }, { x: 2, n: 1, s: "" }], VARS)).toEqual([m.VEX_ERROR, m.VEX_ERROR, 3]);
    // A list kind accepts a list and an array, and the module tests each item.
    const lists = moduleOf(op("sum", v("l")), { ...OPTIONS, schema: { vars: { l: { list: "number" } } } });
    expect(lists.run([{}], { l: [1, 2] })).toEqual([3]);
    expect(lists.run([{}], { l: vexList([item("a", 1), errorItem("b")]) })).toEqual([1]);
    for (const l of [["1"], 1, null, { kind: "vex.list", items: [1] }, { kind: "vex.list", items: [{ key: "a", result: { ok: false, error: 1 } }] }, vexList([{ key: "a", result: { ok: false, error: { code: "#DEPTH!", kind: "depth", message: "deep", path: [] } } }])]) expect(() => lists.run([{}], { l })).toThrow("the variables do not keep the schema");
    // The kind of a domain in the schema uses the test of the domain.
    const vec = moduleOf(op("add", v("p"), v("p")), { ...OPTIONS, schema: { vars: { p: "domain:XY" } } });
    expect(vec.run([{}], { p: { x: 1, y: 2 } })).toEqual([{ x: 2, y: 4 }]);
    expect(() => vec.run([{}], { p: 1 })).toThrow("the variables do not keep the schema");
  });

  it("COMPILE.MODULE.DISPATCH.REASON: a part that such a module does not have gives a reason", () => {
    const need = 'with the option "dispatch" at "run"';
    expect(reasonOf(n, { space: "tree" })).toBe(`the space "tree" ${need}`);
    expect(reasonOf(n, { lists: "plain" })).toBe(`the option "lists" at "plain" ${need}`);
    expect(reasonOf(n, { keys: true })).toBe(`the option "keys" ${need}`);
    expect(reasonOf(n, { dispatch: "later" })).toContain("dispatch");
    expect(reasonOf(n, { name: "class" })).not.toBe("");
    expect(reasonOf(op("errors", a))).toBe('the list op "errors", because a module does not keep the errors of Vex');
    expect(reasonOf(fix("n", "max", n, n))).toBe(`the form "fix" ${need}`);
    expect(reasonOf(each(axes.children, n))).toBe(`the axis "children" ${need}`);
    expect(reasonOf(ref("n", [parent]))).toBe(`the move "parent" ${need}`);
    expect(reasonOf(ref("z"))).toBe('a read of a field that is not in the schema: "z"');
    expect(reasonOf(v("z"))).toBe('a variable that is not in the schema: "z"');
    expect(reasonOf(op("noSuchOp", n))).toBe('no domain of the program has the op "noSuchOp"');
    expect(reasonOf(op("reduce", a, ref("s")))).toBe('the op of "reduce" is not a literal');
    expect(reasonOf(op("sortBy", a, rec({ by: ref("s") })))).toBe('the option of "sortBy" is not a literal');
    const methods = defineDomain({ name: "Host", is: (u: unknown): u is Date => u instanceof Date, methods: "all", ops: {} });
    expect(reasonOf(n, { domains: [methods] })).toBe("the domain Host takes each method of a value as an op, so a module cannot copy its ops");
    const noSamples = defineDomain({ name: "Bare", is: (u: unknown): u is { q: number } => typeof u === "object" && u !== null && "q" in u, ops: { probe: { fn: (p: { q: number }): number => p.q, returns: "number" } } });
    expect(reasonOf(op("probe", x), { domains: [noSamples] })).toBe("the domain Bare gives no samples, so a module cannot check a copy of its op");
    const base = 2;
    const outer = defineDomain({ name: "Outer", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { probe: { fn: (p: number): number => p * base, returns: "number" } } });
    expect(reasonOf(op("probe", n), { domains: [outer] })).toBe('the op "probe" of the domain Outer reads a name outside itself, so a module cannot copy it');
    // Without the option, a kind any gives a reason that names the option.
    expect(reasonOf(x, { dispatch: "print" })).toBe('the schema gives "x" the kind any, which needs the option "dispatch" at "run"');
  });

  it("COMPILE.MODULE.DISPATCH: the name of the run and the option faults are the ones of the other modules", () => {
    const named = emitModule(op("add", x, n), { ...OPTIONS, name: "P" });
    if (!named.ok) throw new Error(named.reason);
    expect(named.source).toContain("export { ");
    expect(named.source).toContain(" as P };");
    const quiet = emitModule(each(axes.all, op("add", x, n)), { ...OPTIONS, faults: "value" });
    if (!quiet.ok) throw new Error(quiet.reason);
    expect(quiet.source).not.toContain("throw x;");
    const m = make(quiet.source);
    expect(m.run(RECORDS, VARS)).toStrictEqual(wanted(each(axes.all, op("add", x, n)), RECORDS, VARS, m.VEX_ERROR));
  });
});

/** The generator of random programs for random values of each kind. */
const value: fc.Arbitrary<unknown> = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { maxDepth: 3, depthSize: "small" },
    fc.constantFrom<unknown>(0, 1, 2, -1, 0.5, "", "0", "1", "a", "x", true, false, null),
    fc.record({ x: fc.integer({ min: -3, max: 3 }), y: fc.integer({ min: -3, max: 3 }) }),
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(fc.constantFrom("x", "y", "a", "list"), tie("value"), { maxKeys: 3 }),
    fc.array(fc.tuple(fc.constantFrom("0", "1", "a", "b"), fc.option(tie("value"), { nil: undefined })), { maxLength: 4 }).map((items) => vexList(items.map(([k, y]) => (y === undefined ? errorItem(k) : item(k, y))))),
  ),
})).value;

const LIST_OPS = ["count", "sum", "mean", "min", "max", "any", "all", "values", "keys", "first", "flat", "distinct", "sortBy"];
const OPS_1 = ["negate", "not", "length", "fields", "kinds", "kind", "abs", ...LIST_OPS];
const OPS_2 = ["add", "subtract", "multiply", "divide", "lt", "eq", "field", "take", "drop", "nth", "append", "without", "get", "indexOf", "includes", "group", "join", "scale", "ifError", "and", "or", "fill"];

const program: fc.Arbitrary<Expr> = fc.letrec<{ e: Expr }>((tie) => {
  const e = tie("e");
  const axis: fc.Arbitrary<Axis> = fc.oneof(
    fc.constantFrom<Axis>(axes.all, axes.others, axes.other, axes.window(-1, 1), axes.reverse(axes.all)),
    e.map((l) => axes.list(l)),
    e.map((l) => axes.reverse(axes.list(l))),
    e.map((l) => axes.where(axes.all, op("lt", l, lit(1)))),
  );
  // The names p and q always have a value: the program has a let of them at its root.
  const names = fc.constantFrom<readonly [string, string]>(["p", "q"], ["q", "p"]);
  return {
    e: fc.oneof(
      { maxDepth: 5, depthSize: "small" },
      fc.constantFrom<Expr>(x, n, ref("s"), a, v("b"), v("p"), v("q"), lit(0), lit(1), lit("a"), lit(true), lit([1, 2]), ref([]), ref("n", [offset(1)]), ref("x.x")),
      fc.tuple(fc.constantFrom(...OPS_1), e).map(([name, p]) => op(name, p)),
      fc.tuple(fc.constantFrom(...OPS_2), e, e).map(([name, p, q]) => op(name, p, q)),
      // The text of a list with an error has the text of that error, which a module does not have. Thus concat takes no list.
      fc.tuple(e, fc.constantFrom<Expr>(n, ref("s"), lit(true))).map(([p, q]) => op("concat", p, q)),
      fc.tuple(e, e, e).map(([p, q, r]) => op("if", op("lt", p, lit(1)), q, r)),
      fc.tuple(e, e, e).map(([p, q, r]) => op("setNth", p, q, r)),
      fc.tuple(e, fc.constantFrom("add", "multiply", "and", "eq")).map(([p, name]) => op("reduce", p, lit(name))),
      fc.tuple(e, e).map(([p, q]) => rec({ x: p, y: q })),
      fc.tuple(names, e, e).map(([[p], q, r]) => let_({ [p]: q }, r)),
      fc.tuple(e, e).map(([body, arg]) => let_({ f: fn(["p"], body) }, op("add", call("f", arg), call("f", n)))),
      fc.tuple(axis, e).map(([over, body]) => (over.t === "list" ? each(over, body, undefined, ["p", "q"]) : each(over, body))),
      fc.tuple(axis, e, e, e).map(([over, first, step, result]) => fold(over, { p: first }, { p: step }, result)),
      fc.tuple(e, e, e).map(([first, step, result]) => iterate(2, { p: first }, { p: step }, result)),
    ),
  };
}).e.map((e) => let_({ p: x, q: n }, e));

describe("COMPILE.MODULE.DISPATCH: random programs", () => {
  it("COMPILE.MODULE.DISPATCH: a random program gives the values and the errors of the interpreter for random values", async () => {
    const records = fc.array(fc.record({ x: value, n: fc.constantFrom(0, 1, 2, -1, 0.5, 3), s: fc.constantFrom("0", "1", "a", "") }), { minLength: 1, maxLength: 3 });
    await fc.assert(
      fc.property(program, records, fc.record({ a: value, b: value }), (e, rs, vars) => {
        const refused = reasonOf(e);
        if (refused === "") return expectSame(e, rs, vars);
        // The interpreter refuses a loop whose values grow too fast, so a module refuses it too (LOOP.SIZE).
        expect(refused).toContain("(LOOP.SIZE)");
        expect(evaluate(e, { space: space.array(rs), origin: "0", vars, domains: DOMAINS })).toMatchObject({ ok: false, error: { message: refused } });
        return undefined;
      }),
    );
  });
});

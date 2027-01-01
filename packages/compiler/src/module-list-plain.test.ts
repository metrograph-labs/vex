/**
 * Plain lists in standalone modules (COMPILE.MODULE.LIST.PLAIN). With the option `lists: "plain"`, a list of the input
 * is an array of the values of its items, and a list of the result is an array too. The key of an item of the input is
 * its position, and the result has no keys. The value `VEX_ERROR` of the module is an error item in both directions.
 */
import { createHash } from "node:crypto";
import { app, axes, cell, defineDomain, each, evaluate, fold, isVexList, let_, lit, rec, ref, SheetRun, space, v, vexList, type Expr, type ListItem, type VexError } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain, XYDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { NODE_SCHEMA, NODE_SHAPE, SHAPE_COLUMNS, SHAPE_DOMAINS, SHAPE_KINDS, SHAPE_SCHEMA } from "../../pilots/src/ireko-shapes.ts";
import { emitModule, emitSheetModule, type Emitted, type ModuleOptions, type SheetModuleOptions } from "./module.ts";

type Run = (records: unknown, vars: unknown, parents?: unknown) => unknown;
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
}

const SCHEMA = { fields: { n: "number", xs: { list: "number" }, ps: { list: "domain:XY" }, nest: { list: { list: "number" } } }, vars: { a: "number" } } as const;
const OPTIONS: ModuleOptions = { domains: [NumDomain, BoolDomain, TextDomain, XYDomain], schema: SCHEMA };
const PLAIN: ModuleOptions = { ...OPTIONS, lists: "plain" };
/** The depth of the lists of each list field of the schema: 0 for a list of values. */
const DEPTHS: Readonly<Record<string, number>> = { xs: 0, ps: 0, nest: 1 };

/** This function gives the records of the tests in the plain form, with the error item `X`. */
const recordsOf = (X: unknown): readonly Record<string, unknown>[] => [
  { n: 1, xs: [3, 1, 2], ps: [{ x: 1, y: 2 }, { x: -1, y: 0.5 }], nest: [[1, 2], []] },
  { n: 2, xs: [5, X, -1], ps: [X], nest: [[X, 4]] },
  { n: 0, xs: [], ps: [], nest: [] },
  { n: -3, xs: [7], ps: [{ x: 3, y: 4 }], nest: [X, [0]] },
];

/** This function makes the module of a source with `new Function`, as a build loads it. */
function make(source: string, name = "run"): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run: ${name}, VEX_ERROR };`)() as Loaded;
}

/** This function gives the source of a module, and fails the test for a program that cannot be a module. */
function sourceOf(m: Emitted): string {
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function gives the first 16 digits of the hash of a source. */
const hash = (source: string): string => createHash("sha256").update(source).digest("hex").slice(0, 16);

/** The error of an error item of the input of the interpreter. */
const error: VexError = { code: "#N/A", kind: "missing-field", message: "no value", path: [] };

/** This function gives forty records in the plain form, with the error item `X`. */
const many = (X: unknown): readonly Record<string, unknown>[] =>
  Array.from({ length: 40 }, (_x, i) => ({ n: i, xs: Array.from({ length: i % 5 }, (_y, k) => (k === 2 && i % 3 === 0 ? X : (i * 7 + k) % 11)), ps: [], nest: [[i], X] }));

/**
 * This function gives a plain list as the interpreter reads it: a `vex.list` with the text of the position of each item
 * as its key. The value `X` is an error item. The depth `h` is the number of the levels of lists in the items.
 */
function envelopeOf(l: readonly unknown[], h: number, X: unknown): unknown {
  return vexList(l.map((x, i): ListItem => ({ key: String(i), result: x === X ? { ok: false, error } : { ok: true, value: h > 0 ? envelopeOf(x as readonly unknown[], h - 1, X) : x } })));
}

/** This function gives the records of the interpreter for the plain records of a module. */
const envelopesOf = (records: readonly Record<string, unknown>[], X: unknown): readonly unknown[] =>
  records.map((r) => Object.fromEntries(Object.entries(r).map(([f, x]) => [f, f in DEPTHS ? envelopeOf(x as readonly unknown[], DEPTHS[f] ?? 0, X) : x])));

/** This function gives a value of the interpreter in the form of a module: a list in a record is a `vex.list`. */
function asModule(value: unknown, X: unknown): unknown {
  if (isVexList(value)) return { kind: "vex.list", items: value.items.map((x) => ({ key: x.key, result: x.result.ok ? { ok: true, value: asModule(x.result.value, X) } : { ok: false, error: X } })) };
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, asModule(x, X)]));
}

/** This function gives a value of the interpreter in the plain form: a list is an array, and an error item is `X`. */
function plainOf(value: unknown, X: unknown): unknown {
  return isVexList(value) ? value.items.map((x) => (x.result.ok ? plainOf(x.result.value, X) : X)) : asModule(value, X);
}

/** This function compares the plain values of a module with the interpreter at each key (P17), with fuse on and off. */
function expectSame(e: Expr, records: (X: unknown) => readonly Record<string, unknown>[] = recordsOf, options: ModuleOptions = PLAIN): void {
  for (const fuse of [true, false]) {
    const m = make(sourceOf(emitModule(e, { ...options, fuse })));
    const plain = records(m.VEX_ERROR);
    const s = space.array(envelopesOf(plain, m.VEX_ERROR));
    const expected = s.keys.map((origin) => {
      const r = evaluate(e, { space: s, origin, vars: { a: 2 }, domains: options.domains ?? [] });
      return r.ok ? plainOf(r.value, m.VEX_ERROR) : m.VEX_ERROR;
    });
    expect(m.run(plain, { a: 2 })).toStrictEqual(expected);
  }
}

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const n = ref("n");
const xs = ref("xs");
const nest = ref("nest");
const ps = ref("ps");
const item = (key: string, value: unknown): ListItem => ({ key, result: { ok: true, value } });
const errorItem = (key: string): ListItem => ({ key, result: { ok: false, error } });
/** A list literal with the keys of texts and an error item. */
const KEYED = lit(vexList([item("a", 1), errorItem("b"), item("c", 4)]));

describe("COMPILE.MODULE.LIST.PLAIN: the option lists", () => {
  const programs: readonly Expr[] = [xs, op("take", xs, lit(2)), each(axes.all, n), each(axes.all, xs), rec({ xs, k: op("count", nest) }), op("sum", xs)];

  it("COMPILE.MODULE.LIST.PLAIN: the default is envelope, and envelope prints the same module", () => {
    for (const e of programs) expect(sourceOf(emitModule(e, { ...OPTIONS, lists: "envelope" }))).toBe(sourceOf(emitModule(e, OPTIONS)));
    const node = { domains: SHAPE_DOMAINS, schema: NODE_SCHEMA, name: "nodeShape", faults: "value" } as const;
    const shapes: SheetModuleOptions = { domains: SHAPE_DOMAINS, schema: SHAPE_SCHEMA, kinds: SHAPE_KINDS, space: "tree", name: "shapesOf", faults: "value" };
    expect(sourceOf(emitModule(NODE_SHAPE, { ...node, lists: "envelope" }))).toBe(sourceOf(emitModule(NODE_SHAPE, node)));
    expect(sourceOf(emitSheetModule(SHAPE_COLUMNS, { ...shapes, lists: "envelope" }))).toBe(sourceOf(emitSheetModule(SHAPE_COLUMNS, shapes)));
    // The hash of the module of the sheet of ireko with fuse false, as COMPILE.MODULE.FUSE.OFF pins it.
    expect(hash(sourceOf(emitSheetModule(SHAPE_COLUMNS, { ...shapes, fuse: false, lists: "envelope" })))).toBe("1a5615b67f0d262e");
  });

  it("COMPILE.MODULE.LIST.PLAIN: a value of lists that is not envelope or plain gives a reason", () => {
    expect(emitModule(xs, { ...OPTIONS, lists: "flat" as unknown as "plain" })).toStrictEqual({ ok: false, reason: 'the option "lists" is flat, not "envelope" or "plain"' });
    expect(emitSheetModule(new Map([["c", lit(1)]]), { domains: [NumDomain], schema: {}, lists: 0 as unknown as "plain" })).toStrictEqual({ ok: false, reason: 'the option "lists" is 0, not "envelope" or "plain"' });
  });

  it("COMPILE.MODULE.LIST.PLAIN: the module of a small list program reads and gives arrays, with no vex.list", () => {
    // The list of the input can hold error items, so the module gives it with LP.
    const e = xs;
    const plain = sourceOf(emitModule(e, PLAIN));
    const envelope = sourceOf(emitModule(e, OPTIONS));
    expect(plain).toContain('LA(r["xs"], 0, is_number)');
    expect(plain).toContain('LA(r["nest"], 1, is_number) === undefined');
    expect(plain).toContain("out[o] = LP(");
    expect(plain).toContain("function LP(l, h) { return l.map((x) => (x === E ? VEX_ERROR : h > 0 ? LP(x, h - 1) : x)); }");
    expect(plain).not.toContain("vex.list");
    expect(plain).not.toMatch(/\bL[IO]C?\(/);
    expect(envelope).toContain('LI(r["xs"], 0, is_number)');
    expect(envelope).toContain("out[o] = LO(");
    expect(envelope).not.toMatch(/\bL[AP]C?\(/);
    // A list that the facts prove clean gives the clean form, also for a list of lists.
    const clean = sourceOf(emitModule(each(axes.all, each(axes.window(0, 1), n)), PLAIN));
    expect(clean).toContain("out[o] = LPC(");
    expect(clean).toContain(", 1);");
    expect(clean).toContain("function LPC(l, h) { return h > 0 ? l.map((x) => LPC(x, h - 1)) : l.slice(); }");
    expect(clean).not.toContain("function LP(");
    // With fuse false, no list is clean.
    expect(sourceOf(emitModule(each(axes.all, n), { ...PLAIN, fuse: false }))).toContain("out[o] = LP(");
  });

  it("COMPILE.MODULE.LIST.PLAIN: the module of NODE_SHAPE replaces LI and LSC, and its text is in a golden file", async () => {
    const node = { domains: SHAPE_DOMAINS, schema: NODE_SCHEMA, name: "nodeShape", faults: "value" } as const;
    const plain = sourceOf(emitModule(NODE_SHAPE, { ...node, lists: "plain" }));
    const envelope = sourceOf(emitModule(NODE_SHAPE, node));
    await expect(plain).toMatchFileSnapshot("./__golden__/module-plain.js");
    // LA reads the input, and LPC gives the result. No part of the plain module reads a key, so its lists have no keys
    // (COMPILE.MODULE.FUSE.VALUES). The envelope shows the keys of the result, so its lists keep them.
    expect(plain).not.toMatch(/\bL[IOS]C?\(|\.push\(\[|\[q\d+\]\[[01]\]/);
    expect(envelope).toContain("o.push([it.key, v]);");
    expect(envelope).toContain("return LSC(G(c103()), 1);");
    expect(plain).toContain('(LF3[i] = LA(r["rows"], is_3)) === undefined');
    expect(plain).toContain("out[o] = LPC(G(c103()), 1);");
  });
});

describe("COMPILE.MODULE.LIST.PLAIN: the values of the interpreter in the plain form (P17)", () => {
  it("COMPILE.MODULE.LIST.PLAIN: a list of the input is a result, with its error items as VEX_ERROR", () => {
    for (const e of [xs, ps, nest, op("take", xs, lit(2)), op("drop", xs, lit(1)), op("sortBy", xs), op("append", xs, xs), op("flat", nest), op("take", nest, lit(1))]) expectSame(e);
  });

  it("COMPILE.MODULE.LIST.PLAIN: the key of an item of the input is the text of its position", () => {
    for (const e of [op("ifError", op("get", xs, lit("1")), lit(-1)), op("ifError", op("get", xs, lit("a")), lit(-1)), op("without", xs, op("take", xs, lit(1))), op("count", op("without", nest, op("drop", nest, lit(1))))]) expectSame(e);
    const m = make(sourceOf(emitModule(op("ifError", op("get", xs, lit("2")), lit(-1)), PLAIN)));
    expect(m.run([{ n: 0, xs: [4, 5, 6], ps: [], nest: [] }], { a: 2 })).toStrictEqual([6]);
  });

  it("COMPILE.MODULE.LIST.PLAIN: the lists of the program, also with keys of texts, error items, no items and lists of lists", () => {
    const programs: readonly Expr[] = [
      each(axes.all, n),
      each(axes.all, op("divide", lit(1), n)),
      each(axes.all, xs),
      each(axes.all, each(axes.window(0, 1), n)),
      each(axes.all, each(axes.window(0, 1), op("divide", lit(1), n))),
      KEYED,
      op("append", KEYED, xs),
      lit(vexList([])),
      op("take", xs, lit(0)),
      op("fill", lit(2), n),
      op("fill", lit(2), xs),
      op("take", xs, lit(-1)),
      op("if", op("gt", n, lit(0)), xs, op("take", xs, lit(0))),
      let_({ l: op("sortBy", xs) }, op("append", v("l"), v("l"))),
    ];
    for (const e of programs) expectSame(e);
  });

  it("COMPILE.MODULE.LIST.PLAIN: an error item and an error value are VEX_ERROR itself, never a value", () => {
    const m = make(sourceOf(emitModule(each(axes.all, op("divide", lit(1), n)), PLAIN)));
    const X = m.VEX_ERROR;
    const out = m.run([{ n: 2, xs: [], ps: [], nest: [] }, { n: 0, xs: [], ps: [], nest: [] }], { a: 2 }) as readonly (readonly unknown[])[];
    expect(out[0]).toStrictEqual([0.5, X]);
    expect(out[0]?.[1]).toBe(X);
    const whole = make(sourceOf(emitModule(op("take", xs, n), PLAIN)));
    const values = whole.run([{ n: -1, xs: [1], ps: [], nest: [] }, { n: 1, xs: [2, 3], ps: [], nest: [] }], { a: 2 }) as readonly unknown[];
    expect(values).toStrictEqual([whole.VEX_ERROR, [2]]);
    expect(values[0]).toBe(whole.VEX_ERROR);
    // An error item of the input stays an error item of the result.
    const same = make(sourceOf(emitModule(xs, PLAIN)));
    const items = same.run([{ n: 0, xs: [same.VEX_ERROR, 2], ps: [], nest: [] }], { a: 2 }) as readonly (readonly unknown[])[];
    expect(items).toStrictEqual([[same.VEX_ERROR, 2]]);
    expect(items[0]?.[0]).toBe(same.VEX_ERROR);
  });

  it("COMPILE.MODULE.LIST.PLAIN: a list in a record and in an argument of an op stays a vex.list", () => {
    expectSame(rec({ xs, nest, n }));
    expectSame(rec({ l: each(axes.all, n), k: KEYED }));
    expectSame(op("ifError", op("add", lit(1), xs), lit(-1)));
    const m = make(sourceOf(emitModule(rec({ xs }), PLAIN)));
    const out = m.run([{ n: 0, xs: [4], ps: [], nest: [] }], { a: 2 }) as readonly { readonly xs: unknown }[];
    expect(out[0]?.xs).toStrictEqual({ kind: "vex.list", items: [{ key: "0", result: { ok: true, value: 4 } }] });
  });

  it("COMPILE.MODULE.LIST.PLAIN: a module of forty records keeps the lists of each record", () => {
    expectSame(rec({ sum: op("sum", xs), all: op("count", op("flat", each(axes.all, xs))) }), many);
    expectSame(op("flat", each(axes.window(-1, 1), xs)), many);
    expectSame(op("sortBy", op("flat", nest)), many);
  });
});

/** This function tells if a source has a pair of a key and a value, or a read of a part of a pair. The pairs of `SK` are not such pairs: they hold an item and its sort value. */
const hasPairs = (source: string): boolean => /\.push\(\[|\[q\d+\]\[[01]\]|\[1\] [!=]== E|f\(x\[1\]\)|o\[i\] = \[|const \[, \w+\d\]/.test(source);

describe("COMPILE.MODULE.FUSE.VALUES: the lists of a module that reads no key have no keys", () => {
  const add = op("add", v("y"), lit(1));
  const acc = v("acc");

  /** Programs that read no key: the ops of a list, the loops over a list, and lists of lists. */
  const values: Readonly<Record<string, Expr>> = {
    input: xs,
    nested: nest,
    ops: op("append", op("take", op("sortBy", xs), lit(2)), op("drop", xs, lit(1))),
    by: op("sortBy", xs, lit({ by: "negate" })),
    freshBy: op("sortBy", op("flat", nest), lit({ by: "negate" })),
    fill: op("append", op("fill", lit(2), n), op("fill", lit(1), n)),
    setNth: op("ifError", op("setNth", xs, lit(0), n), lit(vexList([]))),
    reads: op("ifError", op("add", op("add", op("nth", xs, lit(1)), op("first", xs)), op("add", op("indexOf", xs, lit(5)), op("count", xs))), lit(-1)),
    each: each(axes.list(xs), add, undefined, ["y"]),
    errors: each(axes.list(xs), op("divide", lit(1), v("y")), undefined, ["y"]),
    fold: fold(axes.list(op("take", xs, lit(9))), { acc: lit(vexList([])) }, { acc: op("append", acc, op("fill", lit(1), add)) }, acc, undefined, ["y"]),
    literal: KEYED,
    flat: op("flat", each(axes.window(-1, 1), op("if", op("gt", n, lit(0)), op("append", xs, op("fill", lit(1), n)), lit(vexList([]))))),
  };

  it("COMPILE.MODULE.FUSE.VALUES: a plain module that reads no key has no pair, and it gives the values of the interpreter (P17)", () => {
    for (const [name, e] of Object.entries(values)) {
      expect({ name, pairs: hasPairs(sourceOf(emitModule(e, PLAIN))) }).toStrictEqual({ name, pairs: false });
      expectSame(e);
      expectSame(e, many);
    }
    // A list that is only inside the program has no keys with the envelopes too. fuse false keeps the pairs.
    const inside = op("sum", op("sortBy", op("flat", each(axes.window(-1, 1), xs))));
    expect(hasPairs(sourceOf(emitModule(inside, OPTIONS)))).toBe(false);
    expect(hasPairs(sourceOf(emitModule(inside, { ...PLAIN, fuse: false })))).toBe(true);
  });

  it("COMPILE.MODULE.FUSE.VALUES: a module that reads or shows a key keeps the pairs of its lists", () => {
    const keyed: Readonly<Record<string, Expr>> = {
      get: op("ifError", op("get", xs, lit("1")), lit(-1)),
      getKeyed: op("ifError", op("get", op("append", KEYED, xs), lit("c")), lit(-1)),
      without: op("count", op("without", xs, op("take", xs, lit(1)))),
      record: rec({ l: op("take", xs, lit(1)) }),
      // The list of the axis gives the records of its keys, so the loop reads the record at each key.
      axis: each(axes.list(op("take", each(axes.all, n), lit(2))), op("multiply", n, lit(10))),
    };
    for (const [name, e] of Object.entries(keyed)) {
      expect({ name, pairs: hasPairs(sourceOf(emitModule(e, PLAIN))) }).toStrictEqual({ name, pairs: true });
      expectSame(e);
    }
    // A result in envelopes shows its keys.
    expect(hasPairs(sourceOf(emitModule(op("take", xs, lit(1)), OPTIONS)))).toBe(true);
  });

  it("COMPILE.MODULE.FUSE.VALUES: a new clean list is the array of the result with no copy, and each key has its own array", () => {
    const e = op("append", op("fill", lit(1), n), op("fill", lit(1), lit(4)));
    const source = sourceOf(emitModule(e, PLAIN));
    expect(source).not.toContain("LPC(");
    const m = make(source);
    const rows = recordsOf(m.VEX_ERROR);
    const out = m.run(rows, { a: 2 }) as unknown[][];
    expect(out).toStrictEqual(rows.map((r) => [r["n"], 4]));
    out[0]?.push(9);
    expect(out[1]).toStrictEqual([2, 4]);
    // A list that other keys read, and a list of the input, keep the copy.
    for (const shared of [each(axes.all, op("abs", n)), op("take", op("fill", lit(2), lit(1)), lit(1)), xs]) {
      const x = make(sourceOf(emitModule(shared, PLAIN)));
      const input = recordsOf(x.VEX_ERROR);
      const lists = x.run(input, { a: 2 }) as unknown[][];
      expect(new Set(lists).size).toBe(lists.length);
      for (const [i, l] of lists.entries()) expect(l).not.toBe(input[i]?.["xs"]);
    }
  });

  it("COMPILE.MODULE.LIST.COPY: the array of a clean result is a copy that the engine makes, at each level", async () => {
    // The caller promises an input with no error item, so each list of the input is clean.
    const trust: ModuleOptions = { ...PLAIN, input: "trust" };
    const programs: readonly Expr[] = [xs, nest, each(axes.all, xs), op("append", each(axes.all, xs), op("fill", lit(1), xs)), op("take", nest, lit(2))];
    for (const e of programs) expect(sourceOf(emitModule(e, trust))).toContain("function LPC(l, h) { return h > 0 ? l.map((x) => LPC(x, h - 1)) : l.slice(); }");
    const numbers = fc.array(fc.integer({ min: -9, max: 9 }), { maxLength: 5 });
    const rows = fc.array(fc.record({ n: fc.integer(), xs: numbers, ps: fc.constant([]), nest: fc.array(numbers, { maxLength: 3 }) }), { minLength: 1, maxLength: 4 });
    /** This function gives each array of a value, also the arrays in the arrays. */
    const arraysOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? [value, ...value.flatMap(arraysOf)] : []);
    await fc.assert(fc.property(fc.constantFrom(...programs), rows, (e, records) => {
      expectSame(e, () => records, trust);
      const lists = make(sourceOf(emitModule(e, trust))).run(records, { a: 2 }) as unknown[];
      // No array of the result is an array of the caller, so a later change of the input does not change a result.
      const own = new Set<unknown>(records.flatMap((r) => [...arraysOf(r.xs), ...arraysOf(r.nest)]));
      expect(lists.flatMap(arraysOf).filter((l) => own.has(l))).toStrictEqual([]);
    }), { numRuns: 200 });
  });

  it("COMPILE.MODULE.LIST.COPY: a module with pairs of keys and values gives the values", () => {
    const list = op("append", op("fill", lit(1), n), op("fill", lit(1), lit(4)));
    // The ops `get` and `without` read a key, so the lists keep their pairs.
    for (const e of [op("append", list, op("fill", lit(1), op("get", list, lit("0")))), op("without", list, op("take", list, lit(1)))]) {
      const source = sourceOf(emitModule(e, PLAIN));
      expect(source).toMatch(/function LPC\(l, h\) \{ return l\.map\(h > 0 \? \(x\) => LPC\(x\[1\], h - 1\) : \(x\) => x\[1\]\); \}/);
      expectSame(e);
    }
  });

  it("COMPILE.MODULE.FUSE.VALUES: a text of the program with the marks of the printer stays that text", () => {
    const marks = "\u0001a\u0002b\u0003\u0004\u0005c\u0006\u0007[NO_KEY]\u000ed\u000f";
    for (const lists of ["plain", "envelope"] as const) {
      const m = make(sourceOf(emitModule(op("append", op("fill", lit(1), lit(marks)), op("fill", lit(1), lit("z"))), { ...OPTIONS, lists })));
      expect(JSON.stringify(m.run([{ n: 0, xs: [], ps: [], nest: [] }].map((r) => (lists === "plain" ? r : (envelopesOf([r], m.VEX_ERROR)[0]))), { a: 2 }))).toContain(JSON.stringify(marks));
    }
  });
});

describe("COMPILE.MODULE.LIST.PLAIN: an input against the kind of a plain list", () => {
  // The emit runs in a beforeEach, not in the body of the describe. So the mutation lane gives its code to each test, not to all tests.
  let m: Loaded;
  let X: Loaded["VEX_ERROR"];
  beforeEach(() => {
    m = make(sourceOf(emitModule(op("count", xs), PLAIN)));
    X = m.VEX_ERROR;
  });
  const good = { n: 1, xs: [1], ps: [{ x: 0, y: 0 }], nest: [[1]] };

  it("COMPILE.MODULE.LIST.PLAIN: a good input passes the check, also with error items at each depth", () => {
    expect(m.run([good, { ...good, xs: [X] }, { ...good, xs: [] }, { ...good, xs: [X, 2, X, 3] }, { ...good, ps: [X], nest: [X, [X], []] }], { a: 2 })).toStrictEqual([1, 0, 0, 2, 1]);
  });

  it.each([
    ["a number", 5],
    ["null", null],
    ["undefined", undefined],
    ["an object", { 0: 1, length: 1 }],
    ["a vex.list", { kind: "vex.list", items: [{ key: "0", result: { ok: true, value: 1 } }] }],
    ["an item of the wrong kind", ["1"]],
    ["an item undefined", [1, undefined]],
    // oxlint-disable-next-line no-sparse-arrays -- a hole of an array is a value undefined.
    ["a hole", [, 1]],
    ["an object like VEX_ERROR", [{ vexError: true }]],
    ["a list of lists", [[1]]],
  ])("COMPILE.MODULE.LIST.PLAIN: a list of numbers with %s is against the schema", (_name, value) => {
    expect(() => m.run([good, { ...good, xs: value }], { a: 2 })).toThrow("the record 1 does not keep the schema");
  });

  it("COMPILE.MODULE.LIST.PLAIN: a list that the program does not read is checked too, also in its depth and in its domain", () => {
    for (const bad of [{ ps: [{ x: 0 }] }, { ps: [[]] }, { nest: [1] }, { nest: [[[1]]] }, { nest: [[1, "2"]] }, { nest: [{ kind: "vex.list", items: [] }] }]) {
      expect(() => m.run([{ ...good, ...bad }], { a: 2 })).toThrow("the record 0 does not keep the schema");
    }
  });

  it("COMPILE.MODULE.LIST.PLAIN: VEX_ERROR is an error item, also where the test of the domain accepts it", () => {
    const Any = defineDomain({ name: "Any", is: (u: unknown): u is object => typeof u === "object" && u !== null, samples: () => [{}], ops: {} });
    const any = make(sourceOf(emitModule(op("count", ref("os")), { domains: [NumDomain, Any], schema: { fields: { os: { list: "domain:Any" } } }, lists: "plain" })));
    expect(any.run([{ os: [any.VEX_ERROR, { vexError: true }, {}] }], {})).toStrictEqual([2]);
    // The VEX_ERROR of another module is a value.
    expect(any.run([{ os: [X] }], {})).toStrictEqual([1]);
  });
});

describe("COMPILE.MODULE.LIST.PLAIN: plain lists in a module of a sheet", () => {
  const columns = new Map<string, Expr>([
    ["count", op("count", xs)],
    ["head", op("take", xs, lit(2))],
    ["total", op("add", op("sum", cell("head")), op("sum", op("flat", nest)))],
    ["pairs", each(axes.all, op("take", nest, lit(1)))],
    ["up", op("ifError", op("count", ref("xs", [{ t: "parent" }])), lit(-1))],
  ]);
  const parents = [-1, 0, 0, 1];

  /** This function compares the plain columns of a module of a sheet with `SheetRun` at each cell. */
  const expectSameSheet = (options: SheetModuleOptions): string => {
    const source = sourceOf(emitSheetModule(columns, options));
    const m = make(source);
    const X = m.VEX_ERROR;
    const plain = recordsOf(X);
    const s = space.tree(Object.fromEntries(envelopesOf(plain, X).map((r, i) => [String(i), r])), Object.fromEntries(parents.flatMap((p, i) => (p < 0 ? [] : [[String(i), String(p)]]))));
    const sheet = new SheetRun(columns, { space: s, domains: options.domains ?? [], vars: { a: 2 }, cells: options.cells ?? new Map() });
    const expected = Object.fromEntries([...columns.keys()].map((c) => [c, s.keys.map((k) => {
      const r = sheet.cell(c, k);
      return r.ok ? plainOf(r.value, X) : X;
    })]));
    expect(m.run(plain, { a: 2 }, parents)).toStrictEqual(expected);
    return source;
  };

  it("COMPILE.MODULE.LIST.PLAIN COMPILE.MODULE.SHEET.LIST: a column of lists gives an array in each cell, with the results of SheetRun", () => {
    const tree: SheetModuleOptions = { ...OPTIONS, space: "tree", lists: "plain" };
    const direct = expectSameSheet(tree);
    expect(direct).toContain("function LCP(d, h) { for (let k = 0; k < d.length; k++) if (d[k] !== VEX_ERROR) d[k] = LP(d[k], h); return d; }");
    expect(direct).toContain('"pairs": LCP(DO(D[3]), 2)');
    expect(direct).not.toContain("vex.list");
    // A formula of a cell starts the search, and the columns stay plain.
    const search = expectSameSheet({ ...tree, cells: new Map([["head", new Map([["1", op("drop", xs, lit(1))]])]]) });
    expect(search).toContain('"head": LCP(SS.o(1), 0)');
    expect(sourceOf(emitSheetModule(columns, { ...tree, lists: "envelope" }))).toContain('"head": LC(DO(D[1]), 0)');
  });
});

/** Records of the plain form with no error item. */
const goodRecords = (): readonly Record<string, unknown>[] => [
  { n: 1, xs: [3, 1, 2], ps: [{ x: 1, y: 2 }, { x: -1, y: 0.5 }], nest: [[1, 2], []] },
  { n: 2, xs: [5, -1], ps: [], nest: [[4]] },
  { n: 0, xs: [], ps: [], nest: [] },
];

/** Programs over the lists of the input: a loop, an op that changes a new list, a list of lists and the list itself. */
const INPUT_PROGRAMS: readonly Expr[] = [
  op("sum", xs),
  op("append", xs, op("fill", lit(1), n)),
  op("sortBy", op("take", xs, lit(2))),
  op("flat", nest),
  op("count", op("nth", nest, lit(0))),
  fold(axes.list(xs), { out: xs }, { out: op("append", v("out"), op("fill", lit(1), v("y"))) }, v("out"), undefined, ["y"]),
  xs,
  nest,
  op("sum", v("vs")),
  op("append", v("vs"), xs),
];
const WITH_LIST_VAR = { fields: SCHEMA.fields, vars: { a: "number", vs: { list: "number" } } } as const;

/** This function freezes an array and each array in it. */
function frozen<T>(x: T): T {
  if (Array.isArray(x)) for (const y of x) frozen(y);
  return Array.isArray(x) ? Object.freeze(x) : x;
}

/** The check of a list of the input in a module, with the two values of an error item. */
interface InputCheck {
  readonly LA: (x: unknown, ...rest: readonly unknown[]) => unknown;
  readonly E: unknown;
  readonly VEX_ERROR: unknown;
}

/** This function gives the check of a list of the input from the source of a module. */
function checkOf(source: string): InputCheck {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { LA, E, VEX_ERROR };`)() as InputCheck;
}

/** The test of a number, as a module has it. */
const isNumber = (y: unknown): boolean => typeof y === "number";

/** This function compares the values of a module with the interpreter over frozen lists of the host (P17). */
function expectOverFrozen(e: Expr, options: ModuleOptions, records: (X: unknown) => readonly Record<string, unknown>[]): void {
  const m = make(sourceOf(emitModule(e, options)));
  const plain = records(m.VEX_ERROR).map((r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, frozen(x)])));
  const s = space.array(envelopesOf(plain, m.VEX_ERROR));
  const expected = s.keys.map((origin) => {
    const r = evaluate(e, { space: s, origin, vars: { a: 2, vs: envelopeOf([4, 2], 0, m.VEX_ERROR) }, domains: options.domains ?? [] });
    return r.ok ? plainOf(r.value, m.VEX_ERROR) : m.VEX_ERROR;
  });
  const vs = frozen([4, 2]);
  const got = m.run(plain, { a: 2, vs }) as readonly unknown[];
  expect(got).toStrictEqual(expected);
  // The result holds no array of the host, so a write to it does not change the input.
  const host = new Set<unknown>([vs, ...plain.flatMap((r) => [r["xs"], r["nest"], ...(r["nest"] as readonly unknown[])])]);
  expect(got.flatMap((x) => (Array.isArray(x) ? [x, ...(x as readonly unknown[])] : [])).filter((x) => Array.isArray(x) && host.has(x))).toStrictEqual([]);
}

describe("COMPILE.MODULE.FUSE.INPUT: a list of values of the input is the array of the host", () => {
  const options: ModuleOptions = { ...PLAIN, schema: WITH_LIST_VAR };

  it("COMPILE.MODULE.FUSE.INPUT: the check of a plain list makes no copy, and it copies only a list with an error item", () => {
    const text = sourceOf(emitModule(op("sum", xs), { ...PLAIN, schema: { fields: { xs: { list: "number" } } } }));
    const check = checkOf(text);
    const good = frozen([1, 2, 3]);
    expect(check.LA(good, isNumber)).toBe(good);
    const bad = frozen([1, check.VEX_ERROR, 3, check.VEX_ERROR]);
    expect(check.LA(bad, isNumber)).toStrictEqual([1, check.E, 3, check.E]);
    for (const x of [[1, "2"], [1, undefined], "12", undefined]) expect(check.LA(x, isNumber)).toBeUndefined();
  });

  it("COMPILE.MODULE.FUSE.INPUT: a list of lists is a copy only when one of its lists is a copy", () => {
    const text = sourceOf(emitModule(op("sum", op("flat", nest)), { ...PLAIN, schema: { fields: { nest: { list: { list: "number" } } } } }));
    const check = checkOf(text);
    const good = frozen([[1, 2], []]);
    expect(check.LA(good, 1, isNumber)).toBe(good);
    const bad = frozen([[1, 2], [check.VEX_ERROR]]);
    const copy = check.LA(bad, 1, isNumber) as readonly unknown[];
    expect(copy).toStrictEqual([[1, 2], [check.E]]);
    expect(copy[0]).toBe(bad[0]);
  });

  it("COMPILE.MODULE.FUSE.INPUT P17: no module writes to a list of the host, and no result holds one", () => {
    expect(INPUT_PROGRAMS).toHaveLength(10);
    for (const e of INPUT_PROGRAMS) expectOverFrozen(e, options, recordsOf);
  });

  it("COMPILE.MODULE.FUSE.INPUT: a module with a helper that keeps a note on a list makes its own copy of each list", () => {
    // `nth` keeps the items with values on a list that can have an error item, so the array of the host cannot be the list.
    const reads = let_({ l: xs }, op("sum", each(axes.list(v("l")), op("nth", v("l"), op("mod", v("y"), lit(2))), undefined, ["y"])));
    const noted = sourceOf(emitModule(reads, options));
    expect(noted).toContain("l.vw = o;");
    expect(noted).not.toContain("let o = x;");
    expectOverFrozen(reads, options, recordsOf);
  });
});

describe("COMPILE.MODULE.INPUT: the option input", () => {
  const programs = [...INPUT_PROGRAMS, n, op("add", n, v("a")), rec({ n, k: op("count", nest) }), op("sum", each(axes.all, n))];

  it("COMPILE.MODULE.INPUT: the default is check, and check prints the same module", () => {
    for (const e of programs) {
      const options = { ...PLAIN, schema: WITH_LIST_VAR };
      expect(sourceOf(emitModule(e, { ...options, input: "check" }))).toBe(sourceOf(emitModule(e, options)));
    }
  });

  it("COMPILE.MODULE.INPUT P17: with trust, the values stay the values of the interpreter, in each form of the lists", () => {
    for (const e of programs) for (const fuse of [true, false]) expectOverFrozen(e, { ...PLAIN, schema: WITH_LIST_VAR, input: "trust", fuse }, goodRecords);
    for (const e of [op("sum", xs), op("append", xs, op("fill", lit(1), n)), op("add", n, v("a"))]) {
      const m = make(sourceOf(emitModule(e, { ...OPTIONS, input: "trust" })));
      const records = envelopesOf(goodRecords(), m.VEX_ERROR);
      const checked = make(sourceOf(emitModule(e, OPTIONS)));
      expect(m.run(records, { a: 2 })).toStrictEqual(checked.run(records, { a: 2 }));
    }
  });

  it("COMPILE.MODULE.INPUT: a module with trust has no check of the schema, and a module with check keeps it", () => {
    for (const e of [op("sum", xs), op("add", n, v("a")), op("sum", v("vs"))]) {
      const options = { ...PLAIN, schema: WITH_LIST_VAR };
      expect(sourceOf(emitModule(e, options))).toContain("the record ${i} does not keep the schema");
      const text = sourceOf(emitModule(e, { ...options, input: "trust" }));
      expect(text).not.toContain("do not keep the schema");
      expect(text).not.toContain("the record ${i}");
      expect(text).not.toContain("the records are not an array");
    }
  });

  it("COMPILE.MODULE.INPUT COMPILE.MODULE.FUSE.OUT: with trust, the keys share the plain list of a value that reads no key", () => {
    const whole = op("append", op("fill", lit(1), v("a")), op("fill", lit(2), v("a")));
    const lists = (options: object): readonly unknown[] => make(sourceOf(emitModule(whole, { ...PLAIN, ...options }))).run(goodRecords(), { a: 4, vs: [] }) as readonly unknown[];
    const [first, ...others] = lists({ input: "trust" });
    expect(first).toStrictEqual([4, 4, 4]);
    for (const x of others) expect(x).toBe(first);
    // With check, a host can change the array of one key, so each key has an array of its own.
    expect(others.length).toBeGreaterThan(0);
    expect(new Set(lists({})).size).toBe(others.length + 1);
    expect(new Set(lists({ input: "trust", fuse: false })).size).toBe(others.length + 1);
    // A list that reads the record is not the same at each key.
    expect(make(sourceOf(emitModule(op("fill", lit(1), n), { ...PLAIN, input: "trust" }))).run([{ n: 1 }, { n: 2 }], { a: 4 })).toStrictEqual([[1], [2]]);
  });

  it("COMPILE.MODULE.INPUT: the checks of the parents, the edges and the keys stay with trust", () => {
    const parents = make(sourceOf(emitModule(op("sum", each(axes.children, n)), { ...PLAIN, space: "tree", input: "trust" })));
    expect(() => parents.run([{ n: 1 }, { n: 2 }], { a: 1 }, [1, 0])).toThrow(/parent/);
    expect(parents.run([{ n: 1 }, { n: 2 }], { a: 1 }, [-1, 0])).toStrictEqual([2, 0]);
  });

  it("COMPILE.MODULE.INPUT: a value that is not check or trust gives a reason, and trust needs the domains in the print", () => {
    for (const bad of ["yes", true, 0, null]) expect(emitModule(n, { ...PLAIN, input: bad as never })).toStrictEqual(bad === null ? emitModule(n, PLAIN) : { ok: false, reason: `the option "input" is ${String(bad)}, not "check" or "trust"` });
    expect(emitModule(n, { ...PLAIN, dispatch: "run", input: "trust" } as never)).toStrictEqual({ ok: false, reason: 'the option "input" at "trust" needs the option "dispatch" at "print"' });
    const sheet: SheetModuleOptions = { ...PLAIN, kinds: { t: "number" } } as never;
    expect(emitSheetModule(new Map([["t", n]]), { ...sheet, input: "all" as never })).toStrictEqual({ ok: false, reason: 'the option "input" is all, not "check" or "trust"' });
  });
});

/**
 * Standalone modules (docs/COMPILER.md §4.4). A module gives the value of the interpreter at each key, `VEX_ERROR` for
 * an error of Vex, and a `VexContractError` for an input against the schema (COMPILE.MODULE).
 */
import { app, axes, call, dataLimit, defineDomain, each, evaluate, ext, fn, fold, index, iterate, key, let_, lit, offset, rec, ref, space, toDocument, v, type AnyDomain, type Axis, type Expr, type Move, type PrimitiveKind, type Space } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain, Vec2Domain, XYDomain } from "@mark1russell7/vex-domains";
import { arbDoubling, fromCore } from "@mark1russell7/vex-testkit";
import * as fc from "fast-check";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { emitModule, MODULE_GLOBALS, type ModuleOptions } from "./module.ts";
import { nameFaults } from "../test/names.ts";
import { tiered } from "./tiers.ts";
import { unshared } from "./unshared.ts";

type Run = (records: unknown, vars: unknown, parents?: unknown) => readonly unknown[];
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
  readonly VexContractError: new (m: string) => Error;
}

const SCHEMA = { fields: { n: "number", w: "number", s: "string", b: "boolean" }, vars: { a: "number", t: "string" } } as const;
const OPTIONS: ModuleOptions = { domains: [NumDomain, BoolDomain, TextDomain], schema: SCHEMA };
const RECORDS = [
  { n: 1, w: 4, s: "x", b: true },
  { n: -2, w: 0, s: "yz", b: false },
  { n: 3, w: 2.5, s: "", b: true },
];
/** More than 12 records, so the key "12" is in the space. */
const MANY = Array.from({ length: 14 }, (_v, i) => ({ n: ((i * 7) % 5) - 2, w: ((i * 5) % 7) / 2 - 1, s: "xyz".slice(0, i % 3), b: i % 3 !== 1 }));
const VARS = { a: 2, t: "x" };

const dir = mkdtempSync(join(tmpdir(), "vex-module-"));
let files = 0;

/** This function imports the source of a module from a file, as a host imports it. */
async function load(source: string): Promise<Loaded> {
  const file = join(dir, `m${files++}.mjs`);
  writeFileSync(file, source);
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Loaded;
}

/**
 * This function gives the globals that the code of a text reads. These are the names of `globalThis` outside the
 * comments and the texts, and not after a dot.
 */
function globalsOf(text: string): string[] {
  const code = text
    .replaceAll(/\/\*[\s\S]*?\*\//g, " ")
    .replaceAll(/(^|[^:\\])\/\/[^\n]*/gm, "$1 ")
    .replaceAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, " ");
  return [...code.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].map((m) => m[0]).filter((t) => Object.hasOwn(globalThis, t));
}

/** This function makes the module of a source with `new Function`, for the many programs of a property. */
function make(source: string): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR, VexContractError };`)() as Loaded;
}

/** This function gives the source of a program, and fails the test for a program that cannot be a module. */
function sourceOf(e: Expr, options: ModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  if (!m.ok) throw new Error(m.reason);
  // A name that reads itself throws at the run, and the catch of the key hides it as an error of Vex (V-073).
  if (/\bconst (\w+) = \1;/.test(m.source)) throw new Error("the module declares a name from itself");
  // A read of a pack with no declaration throws at the run, and the catch of an item hides it as an error of Vex (V-077).
  for (const [, pack] of m.source.matchAll(/\b(pk\d+)\[/g)) if (!m.source.includes(`const ${pack} = `)) throw new Error(`the module reads ${pack} with no declaration`);
  return m.source;
}

/** This function gives two times a number. A copy of an op that calls it does not have it. */
const twice = (a: number): number => a * 2;

/** This function gives the reason that a program cannot be a module, or "" for a module. */
function reasonOf(e: Expr, options: ModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  return m.ok ? "" : m.reason;
}

/**
 * This function compares the values of a module with the interpreter at each key. The module gets a copy of the
 * records, so a module that changes its input gives other values.
 */
function expectSame(m: Loaded, e: Expr, records: readonly unknown[] = RECORDS, vars: Readonly<Record<string, unknown>> = VARS, options: ModuleOptions = OPTIONS): void {
  const got = m.run(structuredClone(records), vars);
  const s = space.array(records);
  const expected = s.keys.map((origin) => {
    const r = evaluate(e, { space: s, origin, vars, ...(options.domains === undefined ? {} : { domains: options.domains }) });
    return r.ok ? r.value : m.VEX_ERROR;
  });
  expect(got).toStrictEqual(expected);
}

/** This function compares a program in a module and in the fastest tier with the interpreter at each key. */
function expectBothTiers(e: Expr, records: readonly unknown[], vars: Readonly<Record<string, unknown>>): void {
  expectSame(make(sourceOf(e)), e, records, vars);
  const s = space.array(records);
  const fast = tiered(e, OPTIONS);
  const results = s.keys.map((origin) => evaluate(e, { space: s, origin, vars, domains: OPTIONS.domains ?? [] }));
  expect(s.keys.map((origin) => fromCore(fast.run({ space: s, origin, vars })))).toStrictEqual(results.map((r) => fromCore(r)));
}

/** The options of a module of a tree space (COMPILE.MODULE.TREE), and the move to the parent. */
const TREE: ModuleOptions = { ...OPTIONS, space: "tree" };
const PARENT = { t: "parent" } as const;

/** This function gives the tree space of some records: the key of a record is the text of its position, and -1 is a root. */
function treeOf(records: readonly unknown[], parents: readonly number[]): Space {
  return space.tree(Object.fromEntries(records.map((r, i) => [String(i), r])), Object.fromEntries(parents.map((p, i) => [String(i), p < 0 ? null : String(p)])));
}

/** This function compares the values of a module of a tree space with the interpreter at each key. */
function expectSameTree(m: Loaded, e: Expr, records: readonly unknown[], parents: readonly number[], vars: Readonly<Record<string, unknown>> = VARS, options: ModuleOptions = TREE): void {
  const got = m.run(structuredClone(records), vars, [...parents]);
  const s = treeOf(records, parents);
  const expected = s.keys.map((origin) => {
    const r = evaluate(e, { space: s, origin, vars, ...(options.domains === undefined ? {} : { domains: options.domains }) });
    return r.ok ? r.value : m.VEX_ERROR;
  });
  expect(got).toStrictEqual(expected);
}

/** The options of a module of a graph space (COMPILE.MODULE.GRAPH). */
const GRAPH: ModuleOptions = { ...OPTIONS, space: "graph" };

/** This function gives the graph space of some records: the key of a record is the text of its position. */
function graphOf(records: readonly unknown[], edges: readonly (readonly number[])[]): Space {
  return space.graph(Object.fromEntries(records.map((r, i) => [String(i), r])), Object.fromEntries(edges.map((ends, i) => [String(i), ends.map(String)])));
}

/** This function compares the values of a module of a graph space with the interpreter at each key. */
function expectSameGraph(m: Loaded, e: Expr, records: readonly unknown[], edges: readonly (readonly number[])[], vars: Readonly<Record<string, unknown>> = VARS): void {
  const got = m.run(structuredClone(records), vars, structuredClone(edges));
  const s = graphOf(records, edges);
  const expected = s.keys.map((origin) => {
    const r = evaluate(e, { space: s, origin, vars, domains: GRAPH.domains ?? [] });
    return r.ok ? r.value : m.VEX_ERROR;
  });
  expect(got).toStrictEqual(expected);
}

/**
 * A tree of 9 records with two roots, 0 and 5. A parent can come after its child: 4 is the parent of 3 and of 6. The
 * record 8 is the third child of 4, and 7 is the only child of 5.
 */
const PARENTS: readonly number[] = [-1, 0, 0, 4, 1, -1, 4, 5, 4];
const TREE_RECORDS = MANY.slice(0, 9);

/** This function makes a function from its source, so the test decides the text that the printer reads. */
function fnOf(src: string, outside?: unknown): (...a: never[]) => unknown {
  // oxlint-disable-next-line typescript/no-implied-eval -- the test decides the source of the function.
  return new Function("OUTSIDE", `return (${src});`)(outside) as (...a: never[]) => unknown;
}

/** This function gives the reason for a program that calls one op of a domain, with the function of that op from a source. */
function reasonOfPick(src: string): string {
  const pick = fnOf(src, 1) as (x: object) => object;
  const box = defineDomain({ name: "Box", is: (u: unknown): u is object => typeof u === "object" && u !== null, samples: () => [[1]], ops: { pick: { fn: pick, params: [], returns: "domain" } } });
  return reasonOf(op("pick", ref("o")), { domains: [NumDomain, box], schema: { fields: { o: "domain:Box" } } });
}

/** This function makes a domain of one primitive kind, with the ops of some sources and their kinds of result. */
function domainOf(name: string, primitive: PrimitiveKind, ops: Readonly<Record<string, readonly [string, PrimitiveKind]>>, valid?: string): AnyDomain {
  return defineDomain({
    name,
    is: (u: unknown): u is unknown => typeof u === primitive,
    primitive,
    ops: Object.fromEntries(Object.entries(ops).map(([op, [src, returns]]) => [op, { fn: fnOf(src) as (self: unknown, ...args: never[]) => unknown, returns }])),
    ...(valid === undefined ? {} : { valid: fnOf(valid) as (x: unknown) => boolean }),
  }) as AnyDomain;
}

const n = ref("n");
const w = ref("w");
const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);

/** This function gives a test of a record with the work of a column of the run. */
function hard(limit: Expr): Expr {
  return op("and", ref("b"), op("gt", limit, op("if", op("eq", ref("s"), v("t")), lit(0), lit(0))));
}

/**
 * This function gives a fold whose step reads a column at its item, and has a sum that reads no name of the fold. The
 * fold inside that sum hides the name s of the step (V-077).
 */
function shadowed(first: Expr, test: Expr, seed: Expr): Expr {
  const inner = fold(axes.all, { s: seed }, { s: op("add", lit(1), v("s")) }, v("s"));
  const sum = op("sum", each(axes.where(axes.all, test), inner));
  const start = op("if", first, lit(1), lit(2));
  return fold(axes.all, { s: lit(0) }, { s: op("subtract", iterate(1, { s: start }, { s: op("add", v("s"), sum) }, v("s")), v("s")) }, v("s"));
}

/**
 * This function gives true when the module calls the op of a source, and false for an inline form. The module gives the
 * values of the interpreter (P17), and it does not change its records.
 */
function called(src: string, kind: PrimitiveKind, returns: PrimitiveKind): boolean {
  const options: ModuleOptions = { domains: [domainOf("Tokens", kind, { probe: [src, returns] }), NumDomain, BoolDomain, TextDomain], schema: SCHEMA };
  const x = kind === "number" ? n : ref("s");
  const e = rec({ value: op("probe", x), x });
  const source = sourceOf(e, options);
  expectSame(make(source), e, MANY, VARS, options);
  return /const op_\d+_\d+ = /.test(source);
}
/** The keys of the origin, for the nodes of the memo. */
const K = ref("n", [{ t: "origin" }]);
const KW = ref("w", [{ t: "origin" }]);
const column = op("mod", K, lit(2));

/** This function gives the axis all with each test, the first test inside. */
const allWhere = (...tests: Expr[]): Axis => tests.reduce<Axis>((a, t) => axes.where(a, t), axes.all);
/** The reasons of the printer. */
const field = (path: string): string => `a read of a field that is not in the schema: "${path}"`;
const undecided = (name: string): string => `the kinds of the values of "${name}" do not decide its op`;
const badOptions = (name: string): string => `the options of "${name}" are not a literal with strict`;
const copy = (name: string, what: string): string => `the op "probe" of the domain ${name} ${what}`;

/** A list op over the items whose test against the key `k` is true. */
const where = (test: Expr, body: Expr, o = "count"): Expr => op(o, each(axes.where(axes.all, test), body));

/** This function gives the run of a module with the name of the run. The scope of a function holds the names of a module. */
function runNamed(e: Expr, name: string): Run {
  const source = sourceOf(e, { ...OPTIONS, name });
  const inner = /^export \{ (\S+) as \S+ \};$/m.exec(source)?.[1] ?? name;
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return new Function(`${source.replace(/^export \{.*$/m, "").replaceAll(/^export /gm, "")}\nreturn ${inner};`)() as Run;
}

describe("COMPILE.MODULE: a standalone module", () => {
  it("is an ES module without imports that gives the value of the interpreter at each key", async () => {
    const e = rec({ x: op("add", n, v("a")), y: op("sum", each(axes.others, w)), z: op("upper", ref("s")) });
    const source = sourceOf(e);
    expect(source).not.toContain("import");
    const m = await load(source);
    expectSame(m, e);
    // A record of a module is a new object, not frozen.
    expect(Object.isFrozen(m.run(RECORDS, VARS)[0])).toBe(false);
  });

  it("checks the schema once and throws a VexContractError for an input against it", async () => {
    const m = await load(sourceOf(op("add", n, v("a"))));
    expect(() => m.run("not records", VARS)).toThrow(m.VexContractError);
    expect(() => m.run("not records", VARS)).toThrow("the records are not an array");
    expect(() => m.run([null], VARS)).toThrow("the record 0 does not keep the schema");
    expect(() => m.run([{ ...RECORDS[0], n: "1" }], VARS)).toThrow("the record 0 does not keep the schema");
    expect(() => m.run(RECORDS, { a: "2", t: "x" })).toThrow("the variables do not keep the schema");
    expect(() => m.run(RECORDS, null)).toThrow(m.VexContractError);
    expect(m.run([], VARS)).toEqual([]);
  });

  it("gives VEX_ERROR at each key with an error, and ifError, the list ops and the bindings catch the errors as the interpreter does", async () => {
    const cases: readonly Expr[] = [
      op("divide", n, lit(0)),
      op("ifError", op("divide", n, op("subtract", w, w)), lit(-1)),
      let_({ bad: op("divide", lit(1), lit(0)), good: op("add", n, lit(1)) }, op("multiply", v("good"), lit(2))),
      let_({ bad: op("divide", lit(1), lit(0)) }, op("if", ref("b"), v("bad"), lit(0))),
      op("sum", each(axes.all, op("divide", lit(1), w))),
      op("sum", each(axes.all, op("divide", lit(1), w)), lit({ strict: true })),
      op("mean", each(axes.where(axes.all, op("gt", n, lit(5))), n)),
      op("max", each(axes.where(axes.others, ref("b")), w)),
      op("min", each(axes.window(-1, 1), n)),
      op("first", each(axes.window(1, 2), ref("s"))),
      op("count", each(axes.where(axes.all, op("eq", ref("s"), lit("x"))), w)),
      op("and", op("any", each(axes.all, ref("b"))), op("not", op("all", each(axes.all, ref("b"))))),
      op("none", each(axes.all, op("lt", n, lit(-5)))),
      op("sum", each(axes.all, ref("s"))),
      op("any", each(axes.all, n)),
      op("if", n, lit(1), lit(2)),
      op("or", ref("b"), op("gt", op("divide", lit(1), lit(0)), lit(0))),
      // An argument of a kind that the op does not accept, a branch of each kind, and the literal -0.
      op("add", n, lit("x")),
      op("eq", n, lit("x")),
      op("if", ref("b"), n, ref("s")),
      op("divide", lit(1), lit(-0)),
      // A binding that the body does not read: its error and its key do not matter.
      let_({ x: op("add", n, lit("x")) }, lit(1)),
      let_({ x: n }, lit(1)),
      // A value that is not a boolean before the stop of and and or.
      op("and", n, ref("b")),
      op("or", n, ref("b")),
      // The items of a list op whose kind the printer does not know, and a sum that is not finite.
      op("sum", each(axes.all, op("if", ref("b"), n, ref("s")))),
      op("any", each(axes.all, op("if", ref("b"), ref("b"), n))),
      op("sum", each(axes.all, op("multiply", w, lit(1e308)))),
      // A test of the key with one argument, and an address of the axis all that can fail.
      where(op("eq", K), w),
      op("count", each(axes.where(axes.all, op("eq", n, K)), w, [index(5)])),
    ];
    for (const e of cases) expectSame(await load(sourceOf(e)), e);
  });

  it("COMPILE.MODULE V-051: the axis all with an address that fails at some keys gives the error at those keys", () => {
    // V-051: the module did not evaluate the address of the axis all, so it gave a value at each key.
    for (const at of [[offset(1)], [offset(-1)], [index(1)], [index(5)], [{ t: "origin" as const }]]) {
      const e = op("count", each(axes.all, n, at));
      expectSame(make(sourceOf(e)), e);
    }
  });

  it("DOC.ENTRY: a document gives the module of its expression, and a document that is not valid gives the reason", () => {
    const e = op("add", n, op("sum", each(axes.others, w)));
    const d = toDocument(e);
    if (!d.ok) throw new Error(d.error.message);
    const m = emitModule(d.value, OPTIONS);
    expect(m.ok).toBe(true);
    expect(m).toEqual(emitModule(e, OPTIONS));
    const bad = { type: "each", value: { axis: { type: ["axes", "nope"], value: {} }, body: 1 } };
    expect(emitModule(bad, OPTIONS)).toEqual({ ok: false, reason: 'the document is not valid at "/value/axis": The world has no kind axes.nope.' });
  });

  it("needs no domains and no schema for a program of literals", () => {
    const m = make(sourceOf(rec({ a: lit(1), b: op("if", lit(true), lit("x"), lit(false)) }), { schema: {} }));
    expect(m.run([{}, {}], {})).toEqual([{ a: 1, b: "x" }, { a: 1, b: "x" }]);
    // Without domains, the check of a number is that it is finite.
    const sum = op("sum", each(axes.all, lit(1)));
    expectSame(make(sourceOf(sum, { schema: {} })), sum, [{}, {}], {}, { schema: {} });
  });

  it("reads the record at each address of an array space", async () => {
    const at = (m: Parameters<typeof ref>[1]): Expr => op("ifError", ref("n", m), lit(99));
    const e = rec({
      prev: at([offset(-1)]),
      next: at([offset(1)]),
      half: at([offset(0.5)]),
      grid: at([offset(1, 1)]),
      origin: at([{ t: "origin" }]),
      first: at([index(0)]),
      third: at([index(2)]),
      far: at([index(7)]),
      neg: at([index(-1)]),
      k1: at([key("1")]),
      k9: at([key("9")]),
      k12: at([key("12")]),
      bad: at([key("01")]),
      other: at([{ t: "other" }]),
      parent: at([{ t: "parent" }]),
      sum: op("sum", each(axes.others, n, [offset(1)])),
      // NAV.COMPUTED: a position or a key from an expression. A position that is not whole, or a key that is not the
      // text of an index, has no record.
      byN: at([index(n)]),
      byW: at([index(w)]),
      byText: at([key(ref("s"))]),
      byNumber: at([key(n)]),
      keyOne: at([key(lit("1"))]),
      keyZero: at([key(op("if", ref("b"), lit("0"), lit("01")))]),
      afterIndex: at([index(lit(0)), offset(1)]),
      fromN: op("ifError", op("sum", each(axes.others, n, [index(op("add", n, lit(1)))])), lit(-1)),
    });
    const m = make(sourceOf(e));
    expectSame(m, e);
    // A space of two keys has the move other.
    expectSame(m, e, RECORDS.slice(0, 2));
    expectSame(m, e, MANY);
  });

  it("evaluates a node of the memo once for each value of its keys, and nodes with the same expression share a function", () => {
    const group = (k: Expr): Expr => op("max", each(axes.where(axes.all, op("eq", op("mod", n, lit(2)), k)), w));
    const e = op("add", group(column), op("multiply", group(column), lit(2)));
    const source = sourceOf(e);
    // The two groups share one function. The nodes above them have no loop of their own, so they have no function.
    expect(source.match(/= (?:M1?|S)\(/g)).toHaveLength(1);
    expectSame(make(source), e);
    const records = Array.from({ length: 40 }, (_v, i) => ({ n: i, w: i % 7, s: "", b: true }));
    expectSame(make(source), e, records);
    // Two nodes with other keys of the same kind share the function too.
    const others = op("add", group(column), group(op("mod", KW, lit(2))));
    expect(sourceOf(others).match(/= (?:M1?|S)\(/g)).toHaveLength(1);
    expectSame(make(sourceOf(others)), others, MANY);
    // Two groups that differ only by 0 and -0 have two functions: -0 + 0 is 0, but -0 + -0 is -0.
    const signed = (zero: number): Expr => op("max", each(axes.where(axes.all, op("eq", op("mod", n, lit(2)), column)), op("add", w, lit(zero))));
    const zeros = rec({ plus: signed(0), minus: signed(-0) });
    expect(sourceOf(zeros).match(/= (?:M1?|S)\(/g)).toHaveLength(2);
    expectSame(make(sourceOf(zeros)), zeros, [{ n: 0, w: -0, s: "", b: true }, { n: 1, w: -0, s: "", b: true }]);
    // The offsets [1, 1] and [11] are not the same, so the nodes do not share a function.
    const moved = (d: readonly number[]): Expr => op("ifError", op("max", each(axes.where(axes.all, op("eq", n, K)), op("ifError", ref("w", [offset(...d)]), lit(0)))), lit(-1));
    const offsets = rec({ two: moved([1, 1]), one: moved([11]) });
    expect(sourceOf(offsets).match(/= (?:M1?|S)\(/g)).toHaveLength(2);
    expectSame(make(sourceOf(offsets)), offsets, MANY);
  });

  it("gives a reason for a program that cannot be a module", () => {
    expect(reasonOf(ref("missing"))).toBe(field("missing"));
    expect(reasonOf(ref(["n", "x"]))).toBe(field("n.x"));
    expect(reasonOf(ref([]))).toBe(field(""));
    expect(reasonOf(n, { schema: {} })).toBe(field("n"));
    expect(reasonOf(v("free"))).toBe('a variable that is not in the schema: "free"');
    expect(reasonOf(v("a"), { schema: {} })).toBe('a variable that is not in the schema: "a"');
    expect(reasonOf(op("abs", each(axes.all, n)))).toBe('a list as the receiver of the op "abs"');
    expect(reasonOf(ext("note", null))).toBe('the extension "note"');
    expect(reasonOf(op("add", n, lit(null)))).toBe(undecided("add"));
    expect(reasonOf(op("count"))).toBe(undecided("count"));
    // The branches of the if have two kinds, so the kind of the if is not known.
    expect(reasonOf(op("add", op("if", ref("b"), n, ref("s")), lit(1)))).toBe(undecided("add"));
    expect(reasonOf(op("count", each(axes.children, n)))).toBe('the axis "children"');
    expect(reasonOf(op("count", each(axes.window(0.5, 1), n)))).toBe('the axis "window" with a bound that is not an integer');
    expect(reasonOf(op("count", each(axes.window(0, 1.5), n)))).toBe('the axis "window" with a bound that is not an integer');
    for (const o of [lit("x"), lit(1), lit(null), lit({ strict: true, other: 1 }), v("a")]) expect(reasonOf(op("count", each(axes.all, n), o))).toBe(badOptions("count"));
    expect(reasonOf(op("count", each(axes.all, n), lit({ strict: true }), lit(1)))).toBe('"count" with more than one option');
    expect(reasonOf(lit(Number.NaN))).toBe("a literal is a number that is not finite");
    expect(reasonOf(lit({ x: 1 }))).toBe("a literal is not a number, a text, a boolean or null");
    expect(reasonOf(op("if", ref("b"), n))).toBe("an if without three arguments");
    expect(reasonOf(op("if", ref("b"), n, w, n))).toBe("an if without three arguments");
    expect(reasonOf(op("ifError", n))).toBe("an ifError without two arguments");
    expect(reasonOf(op("ifError", n, w, n))).toBe("an ifError without two arguments");
    expect(reasonOf(op("and"))).toBe("an and without arguments");
    expect(reasonOf(op("or"))).toBe("an or without arguments");
    expect(reasonOf(op("date", n, lit(1), lit(1)))).toBe('the op "date" of the domain Num reads a name outside itself, so a module cannot copy it');
    expect(reasonOf(op("add", n, lit(1)), { domains: [Vec2Domain, NumDomain], schema: SCHEMA })).toBe(undecided("add"));
    expect(reasonOf(op("sum", each(axes.all, n)), { domains: [Vec2Domain, NumDomain], schema: SCHEMA })).toBe("a domain without a primitive type comes before the domain of a number");
    expect(reasonOf(n, { ...OPTIONS, name: "not a name" })).toBe('the name "not a name" is not a JavaScript name');
    // A node of the memo that keeps its items gives the reasons of a list op too.
    expect(reasonOf(where(op("eq", n, K), w, "keys"))).toBe('the list op "keys"');
    expect(reasonOf(op("count", each(axes.where(axes.children, op("eq", n, K)), w)))).toBe('the axis "children"');
    expect(reasonOf(op("sum", each(axes.where(axes.all, op("eq", n, K)), w), lit("x")))).toBe(badOptions("sum"));
    expect(reasonOf(op("count", each(axes.where(axes.where(axes.all, op("and")), op("eq", n, K)), w)))).toBe("an and without arguments");
    expect(reasonOf(where(op("lt", op("if", ref("b"), n, ref("s")), K), w))).toBe(undecided("lt"));
  });

  it("V-060 COMPILE.MODULE: the name of the run is not a reserved word or a name that a module exports", () => {
    // V-060: such a name gave a module that did not parse.
    const e = op("add", n, lit(1));
    expect(sourceOf(e)).toContain("const k_number = ");
    // A node of the memo with two keys declares the helper M and the constant Z. A node that keeps its items declares the
    // helper S and the constants N and W.
    const memo = rec({ two: op("sum", each(axes.where(axes.all, op("lt", n, K)), op("multiply", w, KW))), kept: op("sum", each(axes.where(axes.all, op("eq", n, K)), w)) });
    expect(sourceOf(memo)).toMatch(/^const Z = \{\};\nconst N = \{\}, W = \{\};\n[\s\S]*^function M\(f\) \{$[\s\S]*^function S\(/m);
    const cases: readonly (readonly [Expr, string, string])[] = [
      ...["class", "function", "await", "let", "yield", "enum", "static", "implements", "eval", "arguments", "true"].map((x) => [e, x, "a reserved word of JavaScript"] as const),
      ...["VEX_ERROR", "VexContractError"].map((x) => [e, x, "a name of the module"] as const),
    ];
    for (const [program, name, why] of cases) expect(reasonOf(program, { ...OPTIONS, name })).toBe(`the name "${name}" is ${why}`);
    // Each other name gives a module that parses and gives the values of the interpreter (COMPILE.MODULE.NAME).
    const names = ["run", "plusOne", "$", "_", "R", "records", "Run", "Intl", "JSON", "globalThis", "M", "S", "Z", "N", "W", "F", "C", "E", "k_number", ...MODULE_GLOBALS];
    expect(runNamed(e, "run")(RECORDS, VARS)).toEqual([2, -1, 4]);
    for (const program of [e, memo]) {
      const want = runNamed(program, "run")(RECORDS, VARS);
      for (const name of names) expect(runNamed(program, name)(RECORDS, VARS)).toEqual(want);
    }
  });

  it("V-060 COMPILE.MODULE: MODULE_GLOBALS has each global that the text of a module of a golden file reads, and no other global", () => {
    // A golden file with another global fails this test, so the list grows with the printer.
    const golden = new URL("./__golden__/", import.meta.url);
    const modules = readdirSync(golden).filter((f) => /^module-.*\.js$/.test(f));
    expect(modules.length).toBeGreaterThan(20);
    const used = new Set(modules.flatMap((f) => globalsOf(readFileSync(new URL(f, golden), "utf8"))));
    expect([...used].toSorted((a, b) => a.localeCompare(b))).toEqual([...MODULE_GLOBALS].toSorted((a, b) => a.localeCompare(b)));
  });

  it("copies only a function whose source is an expression that reads no name outside itself", () => {
    const outside = "reads a name outside itself, so a module cannot copy it";
    const none = "has no source that a module can copy";
    // The op probe calls a function of this file, so its copy would throw.
    const calls = defineDomain({ name: "Calls", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { probe: { fn: (a: number, b: unknown): number => twice(a) + Number(b === null), params: ["any"], returns: "number" } } });
    expect(reasonOf(op("probe", n, w), { domains: [calls], schema: SCHEMA })).toBe('the op "probe" of the domain Calls reads a name outside itself, so a module cannot copy it');
    // Only the values of a known kind are samples, and a value of another kind is not one.
    expect(reasonOf(op("probe", n, op("if", ref("b"), n, ref("s"))), { domains: [calls], schema: SCHEMA })).toBe('the op "probe" of the domain Calls reads a name outside itself, so a module cannot copy it');
    // The op concat of TextDomain has the text of each value in its own function, so a module can copy it.
    expect(reasonOf(op("concat", ref("s"), v("t")))).toBe("");
    const native = defineDomain({ name: "Native", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { probe: { fn: Math.hypot, returns: "number" } } });
    expect(reasonOf(op("probe", n, w), { domains: [native], schema: SCHEMA })).toBe(copy("Native", none));
    // An arrow function with super has a source, but the source does not compile alone.
    const withSuper = ({ make(): (a: number) => number {
      return (a: number): number => a + Number(super.valueOf === undefined);
    } }).make();
    const odd = defineDomain({ name: "Odd", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { probe: { fn: withSuper, returns: "number" } } });
    expect(reasonOf(op("probe", n), { domains: [odd], schema: SCHEMA })).toBe(copy("Odd", none));
    // A method has a source, but the source is not an expression.
    // oxlint-disable-next-line typescript/unbound-method -- the test needs the source of a method.
    const method = defineDomain({ name: "Method", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { probe: { fn: { probe(a: number): number { return a; } }.probe, returns: "number" } } });
    expect(reasonOf(op("probe", n), { domains: [method], schema: SCHEMA })).toBe(copy("Method", none));
    // Each function reads a name outside itself at one sample only, and gives undefined there. Thus only that sample
    // tells the copy from the function.
    const samples: readonly (readonly [PrimitiveKind, string, Expr])[] = [
      ["number", "-1", n],
      ["number", "-0", n],
      ["number", "-7", n],
      ["string", '""', ref("s")],
      ["string", '"a"', ref("s")],
      ["string", '"ab c"', ref("s")],
      ["boolean", "true", ref("b")],
      ["boolean", "false", ref("b")],
    ];
    for (const [kind, sample, x] of samples) {
      const probe = domainOf("Probe", kind, { probe: [`(x) => (Object.is(x, ${sample}) ? OUTSIDE : x)`, kind] });
      expect({ sample, reason: reasonOf(op("probe", x), { domains: [probe], schema: SCHEMA }) }).toEqual({ sample, reason: copy("Probe", outside) });
    }
  });

  it("gives an exception of the printer that is not a reason to the caller", () => {
    const schema = {
      get fields(): never {
        throw new Error("a defect");
      },
    };
    expect(() => emitModule(n, { schema })).toThrow("a defect");
  });
});

/** This function compares a module with its golden file and the interpreter (docs/COMPILER.md §10). */
async function expectGolden(name: string, e: Expr, options: ModuleOptions = OPTIONS): Promise<void> {
  const source = sourceOf(e, { ...options, faults: "value" });
  await expect(source).toMatchFileSnapshot(`./__golden__/module-${name}.js`);
  // The module of fuse false keeps the text of the version before the clean form (COMPILE.MODULE.FUSE.OFF).
  const off = sourceOf(e, { ...options, fuse: false, faults: "value" });
  // A module that fusion does not change has no file of its own for fuse false.
  await expect(off).toMatchFileSnapshot(`./__golden__/module-${name}${off === source ? ".js" : ".off.js.txt"}`);
  for (const m of [make(sourceOf(e, options)), make(sourceOf(e, { ...options, fuse: false }))]) {
    expectSame(m, e, RECORDS, VARS, options);
    expectSame(m, e, MANY, VARS, options);
  }
}

/**
 * The golden files of the modules. The text of a module is a part of a host, for example the core of ireko, and its
 * size and its speed come from the text. Thus a change of the text shows as a readable diff in review. To accept a
 * change, run `vitest run -u` and commit the new files.
 */
describe("COMPILE.MODULE: the text of a module", () => {
  it("the forms: literals, reads, ops, constants of the run, if, and, or, ifError and bindings", async () => {
    const safe = (x: Expr, d: Expr = lit(0)): Expr => op("ifError", x, d);
    const e = rec({
      lit: rec({ x: lit(1.5), z: lit(-0), s: lit('q"x'), b: lit(true), u: lit(null) }),
      refs: rec({
        origin: K,
        prev: safe(ref("n", [offset(-1)])),
        k1: safe(ref("w", [key("1")])),
        k12: safe(ref("w", [key("12")])),
        k01: safe(ref("w", [key("01")])),
        i0: safe(ref("w", [index(0)])),
        neg: safe(ref("w", [index(-1)])),
        frac: safe(ref("w", [index(1.5)])),
        half: safe(ref("w", [offset(0.5)])),
        two: safe(ref("w", [offset(1, 1)])),
        other: safe(ref("w", [{ t: "other" }])),
        parent: safe(ref("w", [{ t: "parent" }])),
      }),
      ops: rec({
        inline: safe(op("add", n, w)),
        cmp: op("gt", n, v("a")),
        called: op("length", ref("s")),
        upper: op("upper", ref("s")),
        bad: safe(op("add", n, lit("x"))),
        badEq: safe(op("eq", n, lit("x")), lit(false)),
        clamp: safe(op("clamp", w, lit(0), v("a"))),
        neg: op("negate", n),
      }),
      consts: rec({
        once: op("add", v("a"), lit(1)),
        again: op("multiply", op("add", v("a"), lit(1)), lit(2)),
        div: op("divide", lit(1), v("a")),
        caught: safe(op("divide", v("a"), lit(0))),
        fixed: safe(op("add", ref("w", [index(0)]), lit(1))),
      }),
      ifs: rec({
        plain: op("if", ref("b"), n, w),
        stmts: op("if", op("gt", n, lit(0)), safe(op("divide", lit(1), n)), lit(1)),
        unknown: safe(op("if", op("ifError", ref("b"), ref("s")), lit(1), lit(2))),
        nb: safe(op("if", n, lit(1), lit(2))),
      }),
      andOr: rec({
        and: op("and", ref("b"), op("gt", n, lit(0))),
        or: op("or", ref("b"), op("gt", safe(op("divide", lit(1), n)), lit(0))),
        and3: op("and", ref("b"), op("gt", safe(op("divide", lit(1), n)), lit(0)), op("lt", w, lit(3))),
        nb: safe(op("or", n, ref("b")), lit(false)),
      }),
      ifError: rec({ safe: safe(n), unsafe: safe(op("divide", n, w), lit(-1)) }),
      lets: let_({ k: op("add", v("a"), lit(1)), x: op("divide", lit(1), w), y: n }, let_({ z: v("x") }, rec({ k: v("k"), z: safe(op("add", v("z"), v("y"))) }))),
      unused: let_({ u: op("divide", n, lit(0)) }, lit(1)),
    });
    await expectGolden("forms", e);
  });

  it("the list ops over the axes all, others and window", async () => {
    const e = rec({
      count: op("count", each(axes.all, n)),
      countStrict: op("count", each(axes.all, n), lit({ strict: true })),
      countTest: op("count", each(axes.where(axes.all, ref("b")), n)),
      countUnsafe: op("count", each(axes.all, op("divide", lit(1), w))),
      sum: op("sum", each(axes.all, w)),
      sumStrict: op("ifError", op("sum", each(axes.all, op("divide", lit(1), w)), lit({ strict: true })), lit(0)),
      mean: op("ifError", op("mean", each(axes.where(axes.others, op("gt", w, lit(0))), n)), lit(0)),
      min: op("min", each(axes.window(-1, 1), n)),
      max: op("ifError", op("max", each(axes.all, op("if", ref("b"), n, ref("s")))), lit(0)),
      any: op("any", each(axes.all, ref("b"))),
      all: op("all", each(axes.all, op("gt", n, lit(0)))),
      none: op("ifError", op("none", each(axes.all, op("if", ref("b"), ref("b"), n))), lit(false)),
      first: op("ifError", op("first", each(axes.window(1, 2), ref("s"))), lit("")),
      from: op("ifError", op("sum", each(axes.others, n, [offset(1)])), lit(0)),
      fromOrigin: op("sum", each(axes.others, n, [{ t: "origin" }])),
      nested: op("count", each(axes.all, op("count", each(axes.all, ref("s")), lit({ strict: true })))),
      outer: op("sum", each(axes.all, op("multiply", n, ref("w", [{ t: "origin" }])))),
      constant: op("sum", each(axes.all, v("a"))),
      big: op("ifError", op("sum", each(axes.all, op("multiply", w, lit(1e308)))), lit(0)),
    });
    await expectGolden("lists", e);
  });

  it("COMPILE.MODULE V-052: a move before a fixed key or the origin can fail, so the module evaluates it", async () => {
    // V-052: the printer kept only the code of the last fixed move, so the module read a record where the interpreter
    // gives #REF!. A move from the focus that fails makes the read fail too.
    const safe = (at: Parameters<typeof ref>[1]): Expr => op("ifError", ref("n", at), lit(99));
    const e = rec({
      key: safe([offset(1), key("0")]),
      index: safe([offset(-1), index(0)]),
      origin: safe([offset(1), { t: "origin" }]),
      computed: safe([offset(1), index(lit(0))]),
      twice: safe([{ t: "origin" }, offset(2), key("1")]),
      list: op("ifError", op("count", each(axes.all, n, [offset(1), key("0")])), lit(-1)),
    });
    expectSame(make(sourceOf(e)), e);
    expectSame(make(sourceOf(e)), e, MANY);
    // An offset or other after a move that can fail reads the index of that move, so it needs no other check. The origin cannot
    // fail, so a fixed key after it needs no check, and the read is a constant of the run.
    const checks = rec({
      offsets: safe([offset(1), offset(1)]),
      computed: safe([index(n), offset(-1)]),
      origin: safe([{ t: "origin" }, key("1")]),
      last: safe([key("0"), offset(1)]),
      other: safe([offset(1), { t: "other" }]),
    });
    await expectGolden("checks", checks);
  });

  it("LOOP.NAMES: fold and iterate are for loops with a variable for each name", async () => {
    const mid = op("divide", op("add", v("lo"), v("hi")), lit(2));
    const below = op("gt", lit(2), op("multiply", mid, mid));
    const e = rec({
      // A fold in the order of the axis, which depends on no key: a constant of the run.
      digits: fold(axes.all, { s: lit(0) }, { s: op("add", op("multiply", v("s"), lit(10)), n) }, v("s")),
      // A fold from the key, and a fold with a test and a result at the node.
      window: op("ifError", fold(axes.window(0, 1), { s: lit(0) }, { s: op("add", v("s"), w) }, v("s"), [offset(1)]), lit(-1)),
      tested: fold(axes.where(axes.others, ref("b")), { s: lit(0), k: K }, { s: op("add", v("s"), op("multiply", n, v("k"))) }, op("add", v("s"), n)),
      // A bisection with two names: a constant of the run. A swap of two names at each key.
      root: iterate(30, { lo: lit(0), hi: lit(2) }, { lo: op("if", below, mid, v("lo")), hi: op("if", below, v("hi"), mid) }, v("hi")),
      swap: iterate(3, { a: w, b: n }, { a: v("b"), b: v("a") }, op("subtract", v("a"), v("b"))),
      // An iteration that a test stops, and one whose test is never true.
      until: iterate(10, { x: lit(1) }, { x: op("multiply", v("x"), lit(2)) }, v("x"), op("gt", v("x"), K)),
      never: op("ifError", iterate(2, { x: lit(1) }, { x: v("x") }, v("x"), op("gt", v("x"), lit(5))), lit(-1)),
    });
    await expectGolden("loops", e);
    // A name needs a kind, and a step keeps the kind of its name.
    expect(reasonOf(iterate(1, { x: op("if", ref("b"), n, ref("s")) }, {}, lit(0)))).toBe('the first value of the name "x" of a loop has no kind');
    expect(reasonOf(iterate(1, { x: lit(0) }, { x: ref("b") }, lit(0)))).toBe('a step of a loop changes the kind of the name "x"');
    expect(reasonOf(fold(axes.children, { x: lit(0) }, {}, v("x")))).toBe('the axis "children"');
  });

  it("a part that cannot fail needs no try: and and or of safe booleans, a count of the records, and a list from the origin", async () => {
    const e = rec({
      and: let_({ x: op("and", ref("b"), op("not", ref("b"))) }, op("if", v("x"), n, w)),
      or: let_({ x: op("or", op("not", ref("b")), ref("b")) }, op("if", v("x"), n, w)),
      count: op("count", each(axes.all, ref("b"))),
      origin: let_({ x: op("count", each(axes.all, ref("b"), [{ t: "origin" }])) }, op("add", v("x"), n)),
      moved: op("ifError", op("count", each(axes.all, ref("b"), [offset(1)])), lit(-1)),
      // The option strict: false is the default: a list op skips each item with an error.
      lax: op("sum", each(axes.all, op("divide", lit(1), n)), lit({ strict: false })),
    });
    await expectGolden("safe", e);
  });

  it("COMPILE.GROUP: the nodes of the memo with keys, at the edges of the items that a node keeps", async () => {
    const e = rec({
      // Two keys vary, so the function of the node takes both. A key that can fail is a name with an error.
      two: op("add", op("count", each(axes.where(axes.all, op("and", op("eq", n, K), op("lt", w, KW))), n)), lit(1)),
      failing: let_({ k: op("divide", lit(6), n) }, op("count", each(allWhere(op("eq", w, v("k"))), n))),
      sum: op("sum", each(allWhere(op("eq", n, K)), w)),
      // The axis others, a body that reads the key, a second test that reads the key, and a test with one argument do not
      // keep their items.
      others: op("count", each(axes.where(axes.others, op("eq", n, K)), n)),
      body: op("sum", each(allWhere(op("eq", n, K)), op("add", w, K))),
      second: op("count", each(allWhere(op("eq", n, K), op("gt", w, K)), n)),
      single: op("count", each(allWhere(op("not", op("eq", n, K))), n)),
    });
    await expectGolden("keys", e);
  });

  it("LOOP.NAMES: a fold and an iteration that read a name of the origin depend on the origin", () => {
    // The step, the test and the result of a fold read the name o of the origin, so the loop is not a constant of the run.
    const e = let_(
      { o: n },
      rec({
        step: fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), op("multiply", w, v("o"))) }, v("s")),
        test: fold(axes.where(axes.all, op("gt", n, v("o"))), { s: lit(0) }, { s: op("add", v("s"), w) }, v("s")),
        result: fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), w) }, op("add", v("s"), v("o"))),
        iterate: iterate(2, { s: lit(0) }, { s: op("add", v("s"), v("o")) }, v("s")),
      }),
    );
    expectSame(make(sourceOf(e)), e);
    expectSame(make(sourceOf(e)), e, MANY);
  });

  it("two constants of the run with the same structure but other names do not share one value", () => {
    const plus = op("multiply", op("add", v("x"), lit(1)), n);
    const e = rec({ p: let_({ x: v("a") }, plus), q: let_({ x: op("multiply", v("a"), lit(10)) }, plus) });
    expectSame(make(sourceOf(e)), e);
  });

  it("each helper of a module brings the helpers that it needs", async () => {
    // In these programs, the helper F comes only from the helper that needs it: X, I, K or U.
    const programs: Readonly<Record<string, Expr>> = {
      offset: ref("s", [offset(1)]),
      index: ref("s", [index(n)]),
      key: ref("s", [key(ref("s"))]),
      any: op("any", each(axes.all, ref("b"))),
      first: op("first", each(axes.all, ref("s"))),
    };
    const lines = Object.entries(programs).map(([name, e]) => {
      const source = sourceOf(e);
      expectSame(make(source), e);
      const helpers = source.split("\n").flatMap((l) => /^(?:function|const) ([A-Z]\d?)\b/.exec(l)?.[1] ?? []);
      return `${name}: ${helpers.join(" ")}`;
    });
    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("./__golden__/module-helpers.txt");
  });

  it("two constants of the run with one structure share one value, and a constant that can fail keeps its error", async () => {
    // With the variable a = 2, the quotient 1 / (a - 2) is not finite, so its constant holds the error.
    const e = rec({
      x: op("multiply", op("add", v("a"), lit(1)), n),
      y: op("subtract", n, op("add", v("a"), lit(1))),
      z: op("subtract", n, op("add", v("a"), lit(2))),
      q: op("add", n, op("divide", lit(1), op("subtract", v("a"), lit(2)))),
      r: op("ifError", op("add", n, op("divide", lit(1), op("subtract", v("a"), lit(2)))), lit(-1)),
    });
    const source = sourceOf(e);
    expect(source.match(/const c\d+ = /g)).toHaveLength(3);
    await expectGolden("constants", e);
  });

  it("a part of a loop over the targets that depends only on the target is a column of the run", async () => {
    // The part has enough work, so each run computes it once for each record. Two loops share the column.
    const heavy = op("max", op("abs", op("subtract", w, op("divide", n, lit(2)))), op("abs", op("add", w, op("multiply", n, lit(3)))));
    const e = rec({
      loop: iterate(3, { x: lit(0) }, { x: op("add", v("x"), op("sum", each(axes.all, heavy))) }, v("x")),
      again: op("ifError", op("max", each(axes.others, heavy)), lit(0)),
      // A light part, and a part that reads the origin, are not columns.
      light: op("sum", each(axes.all, op("add", w, lit(1)))),
      origin: op("sum", each(axes.all, op("max", heavy, K))),
    });
    const source = sourceOf(e);
    expect(source.match(/= Q\(/g)).toHaveLength(1);
    await expectGolden("columns", e);
    // The edges of the decision. A part with a work of 10 is a column, and a part with a work of 9 is not. A node of the
    // memo and a constant of the run count as one read. A name from the origin, and a node of the memo with keys, stop a
    // column.
    const nine = op("add", op("multiply", w, n), op("subtract", w, op("divide", n, lit(2))));
    const constant = op("multiply", op("add", v("a"), lit(1)), op("subtract", op("multiply", v("a"), lit(3)), lit(2)));
    const edges = rec({
      ten: op("sum", each(axes.all, op("abs", nine))),
      nine: op("sum", each(axes.all, nine)),
      memo: op("sum", each(axes.all, op("add", w, op("sum", each(axes.all, heavy))))),
      constant: op("sum", each(axes.all, op("add", w, constant))),
      outside: let_({ o: n }, op("sum", each(axes.all, op("add", heavy, v("o"))))),
      keyed: op("sum", each(axes.all, op("add", heavy, let_({ t: n }, op("count", each(axes.where(axes.all, op("eq", n, v("t"))), n)))))),
    });
    await expectGolden("columns-edges", edges);
  });

  it("KIND.DOMAIN: a value of a domain without a primitive type has the kind of its domain, so a kernel is in a module", async () => {
    type Span = { readonly lo: number; readonly hi: number };
    const Interval = defineDomain({
      name: "Interval",
      size: "fixed",
      is: (u: unknown): u is Span => typeof u === "object" && u !== null && typeof (u as Partial<Span>).lo === "number" && typeof (u as Partial<Span>).hi === "number",
      ops: {
        span: { fn: (i: Span): number => i.hi - i.lo, returns: "number" },
        grow: { fn: (i: Span, d: number): Span => ({ lo: i.lo - d, hi: i.hi + d }), params: ["number"], returns: "domain" },
        merge: { fn: (a: Span, b: Span): Span => ({ lo: Math.min(a.lo, b.lo), hi: Math.max(a.hi, b.hi) }), params: ["domain"], returns: "domain" },
      },
      samples: (): readonly Span[] => [{ lo: 0, hi: 1 }, { lo: -2, hi: 5 }],
    });
    const options: ModuleOptions = { domains: [NumDomain, Interval], schema: { fields: { iv: "domain:Interval", n: "number" } } };
    const rows = [{ iv: { lo: 0, hi: 2 }, n: 1 }, { iv: { lo: -3, hi: -1 }, n: 2 }, { iv: { lo: 5, hi: 6 }, n: 0.5 }];
    const iv = ref("iv");
    const e = rec({
      span: op("span", op("grow", iv, ref("n"))),
      // A fold builds an interval of all the rows, and a constant of the run keeps it.
      all: fold(axes.all, { u: ref("iv", [index(0)]) }, { u: op("merge", v("u"), iv) }, op("span", v("u"))),
    });
    const m = make(sourceOf(e, options));
    expectSame(m, e, rows, {}, options);
    // A record against the kind of the domain is against the schema.
    expect(() => m.run([{ iv: { lo: 0 }, n: 1 }], {})).toThrow(m.VexContractError);
    // A domain needs samples, and an op of a kernel must not read a name outside itself.
    const noSamples = defineDomain({ name: "Interval", is: Interval.is, ops: Interval.ops });
    expect(reasonOf(op("span", iv), { ...options, domains: [NumDomain, noSamples] })).toBe("the domain Interval gives no samples, so a module cannot check a copy of its op");
    const outside = { lo: 0 };
    const leaky = defineDomain({ ...Interval, ops: { span: { fn: (i: Span): number => i.hi - outside.lo, returns: "number" } } });
    expect(reasonOf(op("span", iv), { ...options, domains: [NumDomain, leaky] })).toBe('the op "span" of the domain Interval reads a name outside itself, so a module cannot copy it');
    expect(reasonOf(iv, { ...options, schema: { fields: { iv: "domain:Nope" } } })).toBe("the schema has the kind domain:Nope, and no domain has it");
    // A domain without a primitive type before the domain of the value can accept it, so the kinds do not decide the op.
    expect(reasonOf(op("span", iv), { ...options, domains: [Vec2Domain, Interval] })).toBe(undecided("span"));
    // An op that the domain of the value does not have can be a method of the value, or an op of a later domain.
    expect(reasonOf(op("nope", iv), options)).toBe(undecided("nope"));
    // A domain with valid checks each result of its kind. A variable can have the kind of a domain too.
    const checked = defineDomain({ ...Interval, valid: (i: Span): boolean => i.lo <= i.hi });
    const withVar: ModuleOptions = { domains: [NumDomain, checked], schema: { fields: { iv: "domain:Interval", n: "number" }, vars: { base: "domain:Interval" } } };
    const grown = rec({ grown: op("span", op("grow", iv, ref("n"))), merged: op("span", op("merge", v("base"), iv)) });
    const mv = make(sourceOf(grown, withVar));
    expectSame(mv, grown, [...rows, { iv: { lo: 0, hi: 1 }, n: -2 }], { base: { lo: 10, hi: 11 } }, withVar);
    expect(() => mv.run(rows, { base: 3 })).toThrow(mv.VexContractError);
    await expect(sourceOf(grown, { ...withVar, faults: "value" })).toMatchFileSnapshot("./__golden__/module-kernel.js");
    // The copy of an op must give the same structure at each sample: not another prototype, not null for a record, not a
    // record for null, not other fields, not another function, and not an object for a text. OUTSIDE is a name of the
    // original only.
    const copies = [
      "(i, d) => (typeof OUTSIDE === 'undefined' ? { lo: i.lo, hi: i.hi } : Object.assign(Object.create(null), { lo: i.lo, hi: i.hi }))",
      "(i, d) => (typeof OUTSIDE === 'undefined' ? { lo: i.lo, hi: i.hi } : null)",
      "(i, d) => (typeof OUTSIDE === 'undefined' ? null : { lo: i.lo, hi: i.hi })",
      "(i, d) => ({ lo: typeof OUTSIDE === 'undefined' ? i.lo : i.hi, hi: i.hi })",
      "(i, d) => () => i",
      // A text and a text object have the same prototype and the same JSON text.
      "(i, d) => (typeof OUTSIDE === 'undefined' ? Object('x') : 'x')",
    ];
    // A domain without a primitive type before the domain of booleans can accept a boolean result, so its check is not known.
    expect(reasonOf(op("gt", n, lit(1)), { domains: [NumDomain, Vec2Domain, BoolDomain], schema: SCHEMA })).toBe("a domain without a primitive type comes before the domain of a boolean");
    for (const src of copies) {
      const other = defineDomain({ ...Interval, ops: { ...Interval.ops, grow: { fn: fnOf(src, 1) as (i: Span, d: number) => Span, params: ["number"], returns: "domain" } } });
      expect(reasonOf(op("span", op("grow", iv, ref("n"))), { ...options, domains: [NumDomain, other] })).toBe('the op "grow" of the domain Interval reads a name outside itself, so a module cannot copy it');
    }
  });

  it("V-093: the check of a copy sees each difference inside data, and it accepts the same data", () => {
    const refused = 'the op "pick" of the domain Box reads a name outside itself, so a module cannot copy it';
    // Each pair differs, so the check refuses the copy. OUTSIDE is a name of the original only, so the copy gives the second
    // value. Each pair of this first group has one JSON text, so only the walk tells them apart.
    const differ: readonly (readonly [string, string])[] = [
      ["[Infinity]", "[null]"],
      ["[-Infinity]", "[null]"],
      ["[NaN]", "[null]"],
      ["[undefined]", "[null]"],
      ["({ a: undefined })", "({})"],
      ["new Map([[1, 2]])", "new Map([[1, 3]])"],
      ["new Set([1])", "new Set([2])"],
      ["Object.assign(new Error('x'), { a: Infinity })", "Object.assign(new Error('x'), { a: null })"],
      ["[-0]", "[0]"],
      ["[{ a: Object.create(null) }]", "[{ a: {} }]"],
      // These values have no JSON text, so only the walk tells them apart.
      ["[1n]", "[2n]"],
      ["(() => { const c = [1]; c.push(c); return c; })()", "(() => { const c = [2]; c.push(c); return c; })()"],
      // Only the JSON text tells these pairs apart, because the walk ignores the order of the fields and sees no field of
      // a date or of a number object.
      ["({ a: 1, b: 2 })", "({ b: 2, a: 1 })"],
      ["new Date(0)", "new Date(1)"],
      ["Object(1)", "Object(2)"],
      // The control: both forms tell this pair apart.
      ["[1]", "[2]"],
    ];
    for (const [original, inCopy] of differ) expect({ original, reason: reasonOfPick(`(_x) => (typeof OUTSIDE === 'undefined' ? ${inCopy} : ${original})`) }).toEqual({ original, reason: refused });
    // The function and the copy give the same data here, so the check accepts the copy. This source reads no outside name,
    // because the gate of the names reads each printed module of this file.
    const equal = [
      "[Infinity]",
      "[NaN]",
      "[undefined]",
      "[-0]",
      "({ a: undefined })",
      "new Map([[1, 2]])",
      "new Set([1])",
      "Object.assign(new Error('x'), { a: Infinity })",
      "new Date(0)",
      "[1n]",
      "[Object.create(null)]",
      "(() => { const c = [1]; c.push(c); return c; })()",
    ];
    for (const value of equal) expect({ value, reason: reasonOfPick(`(_x) => (${value})`) }).toEqual({ value, reason: "" });
  });

  it("V-062 REC.FIELDS: a record of a module has a field __proto__ as an own field, as the interpreter does", () => {
    // V-062: the key "__proto__" of an object literal sets the prototype, so the module lost the field.
    const e = rec(JSON.parse('{"__proto__":{"tag":"ref","path":["n"]},"m":{"tag":"ref","path":["w"]}}') as Readonly<Record<string, Expr>>);
    const m = make(sourceOf(e));
    expectSame(m, e);
    for (const [i, out] of m.run(RECORDS, VARS).entries()) {
      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(out, "__proto__")?.value).toBe(RECORDS[i]?.n);
    }
  });

  it("V-061 KIND.DOMAIN: the check of a result of a domain has a JavaScript name for each name of the domain", () => {
    // V-061: the name of the check held the name of the domain. A name with a space, a dot, a parenthesis or a second
    // colon gave a module that did not parse.
    type Span = { readonly lo: number; readonly hi: number };
    const odd = "A b.c(d):e";
    const Odd = defineDomain({
      name: odd,
      is: (u: unknown): u is Span => typeof u === "object" && u !== null && typeof (u as Partial<Span>).lo === "number" && typeof (u as Partial<Span>).hi === "number",
      valid: (i: Span): boolean => i.lo <= i.hi,
      ops: {
        span: { fn: (i: Span): number => i.hi - i.lo, returns: "number" },
        grow: { fn: (i: Span, d: number): Span => ({ lo: i.lo - d, hi: i.hi + d }), params: ["number"], returns: "domain" },
      },
      samples: (): readonly Span[] => [{ lo: 0, hi: 1 }, { lo: -2, hi: 5 }],
    });
    const options: ModuleOptions = { domains: [NumDomain, Odd], schema: { fields: { iv: `domain:${odd}`, n: "number" } } };
    const e = op("span", op("grow", ref("iv"), ref("n")));
    const source = sourceOf(e, { ...options, faults: "value" });
    // The check has the index of the domain in its name. This module reads the check one time, so the check holds its body.
    expect(source).toContain("const k_d1 = (x) => ((");
    expect(source).not.toContain("v_1");
    // The second record grows to an interval that is not valid, so its value is an error.
    expectSame(make(source), e, [{ iv: { lo: 0, hi: 2 }, n: 1 }, { iv: { lo: 0, hi: 1 }, n: -2 }], {}, options);
  });

  it("AXIS.REVERSE: a module loops over the reverse order of all and of a window from the end", () => {
    const e = rec({
      // A step that depends on the order, a list op with a test, and the first item of the reverse order.
      digits: fold(axes.reverse(axes.all), { s: lit(0) }, { s: op("add", op("multiply", v("s"), lit(10)), n) }, v("s")),
      window: op("sum", each(axes.where(axes.reverse(axes.window(-1, 1)), op("gt", w, lit(0))), w)),
      first: op("first", each(axes.reverse(axes.all), n)),
    });
    const source = sourceOf(e);
    expect(source).toContain("--) {");
    expectSame(make(source), e);
    expectSame(make(source), e, MANY);
  });

  it("FN.CALL: a module calls a printed function, with the names of the place of its binding", () => {
    const bind = { plus: fn(["x", "y"], op("add", v("x"), op("multiply", v("y"), n))), k: lit(10) };
    const parts: Readonly<Record<string, Expr>> = {
      once: call("plus", w, v("a")),
      loop: op("sum", each(axes.all, call("plus", n, v("k")))),
      fold: fold(axes.reverse(axes.all), { s: lit(0) }, { s: call("plus", v("s"), lit(1)) }, v("s")),
      // The body of g sees k of the place of its binding. The name a of the call does not change the variable a of the body.
      nested: let_({ g: fn(["z"], call("plus", v("z"), op("add", v("k"), v("a")))) }, let_({ k: lit(1000), a: lit(5) }, call("g", lit(2)))),
      // A name of a loop hides the function plus.
      hidden: iterate(2, { plus: lit(1) }, { plus: op("add", v("plus"), lit(1)) }, v("plus")),
    };
    const e = let_(bind, rec(parts));
    const m = make(sourceOf(e));
    expectSame(m, e);
    expectSame(m, e, MANY);
    // A call that is not valid is not a module.
    expect(reasonOf(let_(bind, call("plus", lit(1))))).toBe('a call of "plus" with 1 arguments, not 2');
    expect(reasonOf(let_(bind, call("k")))).toBe('a call of "k", which is not a function');
    expect(reasonOf(let_(bind, iterate(1, { plus: lit(0) }, { plus: lit(1) }, call("plus", lit(1), lit(2)))))).toBe('a call of "plus", which is not a function');
    expect(reasonOf(let_(bind, v("plus")))).toBe('the name "plus" is a function, not a value');
    expect(reasonOf(op("add", lit(1), fn(["x"], v("x"))))).toBe("the expression has a function outside the bindings of a let, or a function with parameters that are not distinct names");
    // Two functions with one name are two functions, so two calls with the same text do not share one constant.
    const named = rec({
      a: let_({ f: fn(["x"], op("add", v("x"), lit(10))) }, op("add", n, call("f", lit(1)))),
      b: let_({ f: fn(["x"], op("multiply", v("x"), lit(10))) }, op("add", n, call("f", lit(1)))),
      c: let_({ k: lit(2) }, let_({ f: fn(["x"], op("add", v("x"), v("k"))) }, op("add", n, call("f", lit(1))))),
      d: let_({ k: lit(3) }, let_({ f: fn(["x"], op("add", v("x"), v("k"))) }, op("add", n, call("f", lit(1))))),
    });
    expectSame(make(sourceOf(named)), named);
    // A part of a loop with a call is a column of the run only if the names that the function reads are constants.
    const big = op("add", op("multiply", w, w), op("subtract", op("multiply", n, w), op("add", n, lit(1))));
    const inner = op("sum", each(axes.all, let_({ k: w }, let_({ f: fn(["x"], op("add", v("x"), v("k"))) }, call("f", big)))));
    expectSame(make(sourceOf(inner)), inner);
    expectSame(make(sourceOf(inner)), inner, MANY);
    // The levels of a call: of each argument, of the focus and the origin that the body reads, and of the names of the
    // binding. Each of these calls depends on the key, so none is a constant of the run.
    const levels = let_(
      { one: fn(["x"], lit(1)), here: fn([], n), there: fn([], ref("n", [{ t: "origin" }])), m: w },
      let_(
        { local: fn(["x"], op("add", v("x"), v("m"))) },
        rec({ arg: call("one", n), focus: call("here"), origin: call("there"), binding: call("local", lit(1)) }),
      ),
    );
    expectSame(make(sourceOf(levels)), levels);
    expectSame(make(sourceOf(levels)), levels, MANY);
    // The arguments: a safe value with statements, a value with statements that can fail, and one function for each
    // kind of its arguments. A function of a let hides a value of an outer let with its name.
    const args = let_(
      { id: fn(["x"], v("x")), f: lit(1) },
      let_(
        { f: fn(["x"], op("add", v("x"), lit(1))) },
        rec({
          safe: call("f", op("count", each(axes.where(axes.window(-1, 1), ref("b")), n))),
          unsafe: op("ifError", call("f", op("sum", each(axes.window(-1, 1), op("divide", lit(1), w)))), lit(-1)),
          number: op("add", call("id", n), lit(1)),
          text: op("length", call("id", ref("s"))),
          hidden: call("f", lit(1)),
        }),
      ),
    );
    expectSame(make(sourceOf(args)), args);
    expectSame(make(sourceOf(args)), args, MANY);
    // A part of a loop that calls a function at its binding is not a column, also when the call is deeper in the part.
    const deeper = op("sum", each(axes.all, let_({ k: w }, let_({ f: fn(["x"], op("add", v("x"), v("k"))) }, op("multiply", call("f", big), lit(2))))));
    expectSame(make(sourceOf(deeper)), deeper);
    expectSame(make(sourceOf(deeper)), deeper, MANY);
    // A part of a loop that calls a function at the start of a run is a column, also when its arguments are not columns.
    const atStart = let_({ f: fn(["x", "y", "z"], op("add", op("multiply", v("x"), v("y")), v("z"))) }, op("sum", each(axes.all, call("f", op("add", w, n), op("multiply", w, n), op("subtract", w, n)))));
    expect(sourceOf(atStart)).toMatch(/const col\d+ = /);
    expectSame(make(sourceOf(atStart)), atStart);
    // A function is printed once for each signature of its arguments, also for many calls.
    const calls = let_({ f: fn(["x"], op("add", v("x"), n)) }, rec(Object.fromEntries(Array.from({ length: 300 }, (_x, i) => [`c${String(i)}`, call("f", lit(i))]))));
    const many = sourceOf(calls);
    expect(many.match(/const fn\d+ =/g)).toHaveLength(1);
    expectSame(make(many), calls);
    // The text grows with the number of functions, not with the calls: each function calls the one before it twice, so
    // the program puts the body of f1 in 2 ** 14 places, and the module has 15 functions.
    let chain: Expr = call("f15", lit(0));
    for (let i = 15; i >= 1; i--) chain = let_({ [`f${String(i)}`]: fn(["x"], i === 1 ? op("add", v("x"), lit(1)) : call(`f${String(i - 1)}`, call(`f${String(i - 1)}`, v("x")))) }, chain);
    expect(sourceOf(chain).match(/const fn\d+ =/g)).toHaveLength(15);
    expectSame(make(sourceOf(chain)), chain);
  });

  it("COMPILE.MODULE: a part of a loop in a loop of a function that reads a parameter and no name of a loop is a column of the call", () => {
    // The part reads the parameter r and the target of the inner loop. The body has a loop in a loop, so each call keeps
    // the part for each target, at the start of the body.
    const part = (r: Expr): Expr => op("add", op("multiply", r, w), op("subtract", op("multiply", n, r), op("add", w, lit(1))));
    const nested = let_({ f: fn(["r"], op("sum", each(axes.all, op("sum", each(axes.all, op("add", part(v("r")), n)))))) }, call("f", v("a")));
    const nestedSource = sourceOf(nested);
    expect(nestedSource).toMatch(/const fn\d+ = \(p\d+\) => \{\n\s*const col\d+ = Q\(/);
    expectSame(make(nestedSource), nested);
    expectSame(make(nestedSource), nested, MANY);
    // A body with one loop reads each part once in a call, so the part is no column of the call.
    const single = let_({ f: fn(["r"], op("sum", each(axes.all, op("add", part(v("r")), n)))) }, call("f", v("a")));
    expect(sourceOf(single)).not.toMatch(/=> \{\n\s*const col\d+ = Q\(/);
    expectSame(make(sourceOf(single)), single);
    // A binding at the root of the body is at the start of the body, so a column of the call reads it.
    const root = let_({ f: fn(["r"], let_({ s: op("multiply", v("r"), lit(2)) }, op("sum", each(axes.all, op("sum", each(axes.all, part(v("s")))))))) }, call("f", v("a")));
    expect(sourceOf(root)).toMatch(/const col\d+ = Q\(/);
    expectSame(make(sourceOf(root)), root);
    expectSame(make(sourceOf(root)), root, MANY);
    // A binding in a branch is in a block of the body, so a column at the start of the body cannot read it.
    const branch = let_({ f: fn(["r"], op("if", op("gt", v("r"), lit(0)), let_({ s: op("multiply", v("r"), lit(2)) }, op("sum", each(axes.all, op("sum", each(axes.all, part(v("s"))))))), lit(0))) }, call("f", v("a")));
    expectSame(make(sourceOf(branch)), branch);
    expectSame(make(sourceOf(branch)), branch, MANY);
    expectSame(make(sourceOf(branch)), branch, RECORDS, { a: -1, t: "x" });
    const atStart = /=> \{\n\s*const col\d+ = Q\(/;
    const loops = (body: Expr): Expr => op("sum", each(axes.all, op("sum", each(axes.all, body))));
    const check = (e: Expr, atCall: boolean): void => {
      const source = sourceOf(e);
      expect(atStart.test(source)).toBe(atCall);
      expectSame(make(source), e);
      expectSame(make(source), e, MANY);
    };
    // A fold and an iteration are loops too, so an axis in one is a loop in a loop.
    const step = (r: Expr): Readonly<Record<string, Expr>> => ({ s: op("add", v("s"), op("sum", each(axes.all, part(r)))) });
    check(let_({ f: fn(["r"], fold(axes.all, { s: lit(0) }, step(v("r")), v("s"))) }, call("f", v("a"))), true);
    check(let_({ f: fn(["r"], iterate(3, { s: lit(0) }, step(v("r")), v("s"))) }, call("f", v("a"))), true);
    // A part that also reads the origin is a column of the call: the origin does not change in a call.
    const withOrigin = op("add", op("multiply", v("r"), K), op("subtract", op("multiply", w, K), op("add", w, lit(1))));
    check(let_({ f: fn(["r"], loops(withOrigin)) }, call("f", v("a"))), true);
    // A part at the root of the body evaluates once in a call, so it is no column.
    check(let_({ f: fn(["r"], op("add", part(v("r")), loops(op("add", v("r"), w)))) }, call("f", v("a"))), false);
    // A part that reads no parameter is a column of the run, or no column. Two functions with the same part reading the
    // origin each compute it, because a column of one call is not a variable of the other function.
    const noParam = op("add", op("multiply", K, w), op("subtract", op("multiply", n, K), op("add", w, lit(1))));
    check(let_({ f: fn(["r"], op("add", v("r"), loops(part(lit(3))))) }, call("f", v("a"))), false);
    expect(sourceOf(let_({ f: fn(["r"], op("add", v("r"), loops(part(lit(3))))) }, call("f", v("a"))))).toMatch(/const col\d+ = Q\(/);
    check(let_({ f: fn(["r"], op("add", v("r"), loops(noParam))), g: fn(["r"], op("multiply", v("r"), loops(noParam))) }, rec({ f: call("f", v("a")), g: call("g", v("a")) })), false);
    // The bindings of a let at the root of the body of another let at the root are at the start of the body too.
    check(let_({ f: fn(["r"], let_({ s: op("multiply", v("r"), lit(2)) }, let_({ u: op("add", v("s"), lit(1)) }, loops(part(v("u")))))) }, call("f", v("a"))), true);
    // A function that the body calls is printed before the loops of the body, and the loops still see their own function.
    check(let_({ g: fn(["x"], op("add", v("x"), lit(1))) }, let_({ f: fn(["r"], op("add", call("g", v("r")), loops(part(v("r"))))) }, call("f", v("a")))), true);
  });

  it("V-055: a constant that reads a lazy constant or calls a function with a loop is lazy too", () => {
    // The name $x holds a loop, so it is lazy. The sum reads it, so it waits for its first read too, and a run that takes
    // the other branch starts no loop.
    const reads = let_({ $x: iterate(10, { x: lit(1) }, { x: op("multiply", v("x"), lit(2)) }, v("x")) }, op("if", op("gt", n, lit(100)), op("add", v("$x"), v("a")), n));
    const readsSource = sourceOf(reads);
    expect(readsSource).toMatch(/const c\d+ = L\(\(\) => \{\n\s*return [^\n]*c\d+\(\)/);
    expect(readsSource).not.toMatch(/= T\(\(\) => [^\n]*\bc\d+\(\)/);
    expectSame(make(readsSource), reads);
    expectSame(make(readsSource), reads, MANY);
    // A call of a function with a loop in its body is lazy, also when the call itself has no loop.
    const calls = let_({ f: fn(["y"], iterate(10, { x: v("y") }, { x: op("add", v("x"), lit(1)) }, v("x"))) }, op("if", op("gt", n, lit(100)), call("f", v("a")), n));
    const callsSource = sourceOf(calls);
    expect(callsSource).toMatch(/const c\d+ = L\(\(\) => \{\n\s*return fn\d+\(/);
    expect(callsSource).not.toMatch(/= T\(\(\) => [^\n]*fn\d+\(/);
    expectSame(make(callsSource), calls);
    // The names of the constants and of the functions can have more than one digit.
    const pad = (e: Expr): Expr => let_({ id: fn(["x"], v("x")) }, rec({ p1: call("id", lit(1)), p2: call("id", lit("x")), p3: call("id", op("gt", n, lit(1))), x: e }));
    expect(sourceOf(pad(reads))).toMatch(/const c\d\d = L\(\(\) => \{\n\s*return [^\n]*c\d\d\(\)/);
    expectSame(make(sourceOf(pad(reads))), pad(reads));
    expect(sourceOf(pad(calls))).toMatch(/const c\d+ = L\(\(\) => \{\n\s*return fn\d\d\(/);
    expectSame(make(sourceOf(pad(calls))), pad(calls));
    // A constant that reads neither stays eager.
    const plain = op("if", op("gt", n, lit(100)), op("multiply", v("a"), op("add", v("a"), lit(1))), n);
    expect(sourceOf(plain)).not.toMatch(/= L\(/);
    expectSame(make(sourceOf(plain)), plain);
  });

  it("V-054: the work of a call counts the body of its function, so a costly call is a column of the run", () => {
    const big = op("add", op("multiply", w, w), op("subtract", op("multiply", n, w), op("add", n, lit(1))));
    // The work of a call adds the work of the body. A body of nine nodes is not a column itself, but its call is, so the
    // body evaluates once for each record. The window reads each record at more than one key, so the column stays.
    const nine = let_({ f: fn([], op("add", op("multiply", w, w), op("subtract", op("multiply", n, w), lit(1)))) }, op("sum", each(axes.window(-1, 1), op("add", call("f"), n))));
    const nineSource = sourceOf(nine);
    expect(nineSource).toMatch(/const col\d+ = Q\(\((\w+)\) => \{\n\s*return k_number\(\(G\(fn\d+\(\1\)\)\)/);
    expectSame(make(nineSource), nine);
    expectSame(make(nineSource), nine, MANY);
    // A body that is a column of the run is one read, so its call is not a second column of the same value.
    const columned = let_({ f: fn([], big) }, op("sum", each(axes.all, op("add", call("f"), n))));
    const columnedSource = sourceOf(columned);
    expect(columnedSource).toMatch(/const col\d+ = /);
    expect(columnedSource).not.toMatch(/return fn\d+\(\w+\);/);
    expectSame(make(columnedSource), columned);
    // A light body costs less than the read of a column, so its call stays a call.
    const light = let_({ f: fn([], op("add", n, lit(1))) }, op("sum", each(axes.all, op("add", call("f"), w))));
    expect(sourceOf(light)).not.toMatch(/const col\d+ = /);
    expectSame(make(sourceOf(light)), light);
    // The work of each body counts once, so a chain of functions that each call the one before twice prints at once.
    let chain: Expr = op("sum", each(axes.all, call("f40")));
    for (let i = 40; i >= 1; i--) chain = let_({ [`f${String(i)}`]: fn([], op("add", call(`f${String(i - 1)}`), call(`f${String(i - 1)}`))) }, chain);
    expect(sourceOf(let_({ f0: fn([], n) }, chain))).toMatch(/const col\d+ = /);
    // So does a chain of bodies that read only their parameter, which are no columns.
    let params: Expr = op("sum", each(axes.all, op("add", call("g40", w), n)));
    for (let i = 40; i >= 1; i--) params = let_({ [`g${String(i)}`]: fn(["x"], op("add", call(`g${String(i - 1)}`, v("x")), call(`g${String(i - 1)}`, v("x")))) }, params);
    expect(sourceOf(let_({ g0: fn(["x"], op("multiply", v("x"), lit(2))) }, params))).toMatch(/const col\d+ = /);
  });

  it("FN.CALL: the text of a module with functions: one function for each signature, at the start of a run or at its binding", async () => {
    const e = let_(
      { k: lit(3), f: fn(["x"], op("add", v("x"), n)), g: fn(["x", "y"], op("multiply", v("x"), v("y"))), first: fn(["x"], v("x")) },
      let_(
        // h calls f, reads k of its binding and the field n at the origin. The function of the name m reads w at the key of the run, so it is at its binding.
        { h: fn(["x"], op("add", call("f", v("x")), op("add", v("k"), ref("n", [{ t: "origin" }])))), m: w },
        let_(
          { local: fn(["x"], op("subtract", v("x"), v("m"))) },
          rec({
            // The calls of f with numbers share one function, also a call with a value that can hold an error.
            a: op("add", call("f", lit(1)), call("f", n)),
            b: call("f", op("divide", lit(1), w)),
            // g reads no position, so its calls with constants are a constant of the run.
            c: call("g", lit(2), lit(5)),
            d: op("sum", each(axes.all, call("h", w))),
            e: call("local", call("first", w)),
          }),
        ),
      ),
    );
    await expectGolden("functions", e);
    const source = sourceOf(e);
    // The function of local reads m, a name of the key of the run, so it comes after the binding of m.
    expect(source.indexOf("const fn")).toBeLessThan(source.indexOf("for (let o = 0"));
    expect(source.lastIndexOf("const fn")).toBeGreaterThan(source.indexOf("for (let o = 0"));
  });

  it("LIST.VALUE AXIS.LIST: a module keeps a list as an array, with the order and the errors of the interpreter", async () => {
    const strict = lit({ strict: true });
    const sorted = op("sortBy", each(axes.all, n));
    const e = let_(
      // A list of the run evaluates once, before the keys. A list of a window depends on the key.
      { xs: sorted, near: each(axes.window(-1, 1), w), inv: each(axes.all, op("divide", lit(1), w)) },
      rec({
        // The axis list goes over the order of the list, also from its end and with a test.
        firstW: op("first", each(axes.list(v("xs")), w)),
        lastW: op("first", each(axes.reverse(axes.list(v("xs"))), w)),
        digits: fold(axes.list(v("xs")), { d: lit(0) }, { d: op("add", op("multiply", v("d"), lit(10)), n) }, v("d")),
        tested: op("count", each(axes.where(axes.list(v("xs")), op("gt", w, lit(0))), n)),
        // The list ops over a name of a list, and over sortBy and take.
        sum: op("sum", v("near")),
        mean: op("mean", v("near")),
        top: op("max", op("take", v("xs"), lit(2))),
        second: op("nth", v("xs"), lit(1)),
        texts: op("first", op("sortBy", each(axes.all, ref("s")))),
        // An error item: 1 / 0 is not finite. A lenient op skips it, and strict gives the error.
        lenient: op("count", op("sortBy", v("inv"))),
        strict: op("ifError", op("count", op("sortBy", v("inv"), strict)), lit(-1)),
        nth: op("ifError", op("nth", v("inv"), lit(0), strict), lit(-1)),
        errorItem: op("ifError", fold(axes.list(v("inv")), { c: lit(0) }, { c: op("add", v("c"), lit(1)) }, v("c")), lit(-1)),
        // A value that is not a list, a wrong count and values of two kinds give an error.
        badCount: op("ifError", op("count", op("take", v("xs"), lit(-1))), lit(-1)),
        badKind: op("ifError", op("count", op("sortBy", each(axes.all, ref("b")))), lit(-1)),
        noCount: op("ifError", op("count", op("take", v("xs"))), lit(-1)),
        noPosition: op("ifError", op("nth", v("xs")), lit(-1)),
        strictCount: op("ifError", op("count", v("inv"), strict), lit(-1)),
        // A count or a position with statements, and the axis list over fewer items than the records.
        counted: op("count", op("take", v("xs"), op("count", each(axes.window(-1, 0), n)))),
        positioned: op("nth", v("xs"), op("count", each(axes.window(0, 1), n))),
        listCount: op("count", each(axes.list(op("take", v("xs"), lit(2))), n)),
        records: op("add", op("count", each(axes.all, n)), lit(1)),
        // A list of each key, a list with error items of the axis list, a list with a safe test, and a list of others.
        // A call is opaque to the memo, so the list of each key gets its levels from its body.
        perKey: let_({ o: fn([], ref("n", [{ t: "origin" }])) }, let_({ ps: each(axes.all, op("add", n, call("o"))) }, op("sum", v("ps")))),
        withErrors: let_({ ys: each(axes.list(v("inv")), n) }, op("count", v("ys"))),
        safeTest: let_({ zs: each(axes.where(axes.all, ref("b")), n) }, op("sum", v("zs"))),
        others: let_({ os: each(axes.others, n) }, op("sum", v("os"))),
      }),
    );
    await expectGolden("list-values", e);
    // A list is a value only at a place that takes one. The value of the program is such a place (COMPILE.MODULE.LIST.RESULT).
    expect(reasonOf(each(axes.all, n))).toBe("");
    expect(reasonOf(let_({ xs: sorted }, v("xs")))).toBe("");
    // An argument of an op takes a list too (COMPILE.MODULE.LIST.ARG). add takes a number, so the list is an error.
    for (const x of [op("add", lit(1), op("take", sorted, lit(1))), op("add", lit(1), let_({ a: lit(1) }, sorted))]) expectSame(make(sourceOf(x)), x);
    expect(reasonOf(op("abs", op("take", sorted, lit(1))))).toBe('a list as the receiver of the op "abs"');
    expect(reasonOf(op("count", op("sortBy", lit(5))))).toBe("a list op on a value that is not a list");
    expect(reasonOf(op("count", v("a")))).toBe('the kinds of the values of "count" do not decide its op');
    // A list of each key in a loop: the memo does not follow the axis list, so each key has its own list.
    const memo = let_({ xs: each(axes.window(-1, 1), n) }, op("sum", each(axes.all, op("count", each(axes.list(v("xs")), w)))));
    expectSame(make(sourceOf(memo)), memo);
    expectSame(make(sourceOf(memo)), memo, MANY);
    // A node of the memo with a list as its value keeps the list: here the sorted values of each group of b.
    const grouped = op("sum", each(axes.all, op("nth", op("sortBy", each(axes.where(axes.all, op("eq", ref("b"), ref("b", [{ t: "origin" }]))), w)), lit(0))));
    expectSame(make(sourceOf(grouped)), grouped);
    expectSame(make(sourceOf(grouped)), grouped, MANY);
    // nth over the items of an axis, and an op on the order of a list without a list.
    const nthOfItems = op("nth", each(axes.all, w), lit(1));
    expectSame(make(sourceOf(nthOfItems)), nthOfItems);
    expect(reasonOf(op("count", app("sortBy")))).toBe(undecided("sortBy"));
    expect(reasonOf(op("sum", each(axes.list(sorted), n, [offset(1)])))).toBe('the axis "list" with an address');
  });

  it("KIND.RETURNS: the grid in 2D with vectors as plain data is a standalone module", async () => {
    // The op xy of NumDomain gives a value of XYDomain (returns: "domain:XY"), so each op on the vectors has a static site.
    const xy = (a: Expr, b: Expr): Expr => op("xy", a, b);
    const e = let_(
      // The cell: the component-wise maximum of the sizes, at least 1 by 1. The module has no reduce, so a fold gives it.
      { cell: op("max", fold(axes.all, { c: xy(lit(0), lit(0)) }, { c: op("max", v("c"), xy(ref("w"), ref("h"))) }, v("c")), xy(lit(1), lit(1))) },
      let_(
        { pitch: op("add", v("cell"), xy(v("gap"), v("gap"))) },
        let_(
          { corner: op("multiply", xy(op("mod", ref("i"), v("cols")), op("floor", op("divide", ref("i"), v("cols")))), v("pitch")) },
          rec({ left: op("x", v("corner")), top: op("y", v("corner")), width: ref("w"), height: ref("h") }),
        ),
      ),
    );
    const options: ModuleOptions = { domains: [NumDomain, XYDomain, BoolDomain], schema: { fields: { w: "number", h: "number", i: "number" }, vars: { gap: "number", cols: "number" } } };
    const source = sourceOf(e, options);
    await expect(sourceOf(e, { ...options, faults: "value" })).toMatchFileSnapshot("./__golden__/module-grid-xy.js");
    const m = make(source);
    expectSame(m, e, [{ w: 10, h: 20, i: 0 }, { w: 30, h: 5, i: 1 }, { w: 7, h: 7, i: 2 }], { gap: 12, cols: 2 }, options);
    const items = fc.array(fc.record({ w: fc.integer({ min: 0, max: 400 }), h: fc.double({ min: 0, max: 400, noNaN: true }) }), { maxLength: 12 });
    await fc.assert(
      fc.property(items, fc.integer({ min: 1, max: 5 }), fc.integer({ min: 0, max: 40 }), (rs, cols, gap) => {
        expectSame(m, e, rs.map((r, i) => ({ ...r, i })), { gap, cols }, options);
      }),
    );
  });

  it("NAV.COMPUTED: the moves with a position or a key from an expression", async () => {
    const safe = (x: Expr): Expr => op("ifError", x, lit(-1));
    const e = rec({
      position: safe(ref("w", [index(n)])),
      key: safe(ref("w", [key(ref("s"))])),
      origin: safe(ref("w", [index(op("add", K, lit(1)))])),
      run: safe(ref("w", [index(v("a"))])),
      list: safe(op("sum", each(axes.window(0, 1), w, [index(n)]))),
      body: op("sum", each(axes.all, safe(ref("w", [index(n)])))),
    });
    await expectGolden("computed", e);
  });

  it("the nodes of the memo: a group, a prefix, a scan, one key, two keys and no key", async () => {
    const e = rec({
      group: where(op("eq", op("mod", n, lit(2)), column), w, "max"),
      again: op("multiply", where(op("eq", op("mod", n, lit(2)), column), w, "max"), lit(2)),
      shared: where(op("eq", op("mod", n, lit(2)), op("mod", KW, lit(2))), w, "max"),
      prefix: where(op("lt", n, K), w, "sum"),
      keyFirst: where(op("gt", K, n), w),
      scan: where(op("gt", n, K), w),
      body: op("sum", each(axes.all, op("multiply", w, K))),
      two: op("sum", each(axes.where(axes.all, op("lt", n, K)), op("multiply", w, KW))),
      nested: where(op("lt", w, op("add", K, n)), w),
      twice: op("count", each(axes.where(axes.where(axes.all, op("lt", n, K)), op("gt", w, K)), w)),
      constant: op("sum", each(axes.all, op("add", w, v("a")))),
      notList: op("max", where(op("eq", n, K), w, "sum"), lit(1)),
      first: op("ifError", op("add", where(op("eq", n, K), w, "first"), lit(1)), lit(0)),
      anyNot: op("not", where(op("eq", n, K), ref("b"), "any")),
      text: where(op("eq", ref("s"), ref("s", [{ t: "origin" }])), w),
      contains: where(op("contains", ref("s"), ref("s", [{ t: "origin" }])), w),
    });
    await expectGolden("memo", e);
  });

  it("the nodes that keep their items: strict, the kind of the items and the tests before and after the key", async () => {
    const before = op("gt", op("ifError", op("divide", lit(1), w), lit(0)), lit(0));
    const all = rec({
      strict: op("ifError", op("sum", each(axes.where(axes.where(axes.where(axes.all, before), op("eq", op("mod", n, lit(2)), column)), op("lt", n, lit(2))), op("divide", lit(1), n)), lit({ strict: true })), lit(0)),
      ok: op("ifError", where(op("lt", n, K), op("if", ref("b"), w, ref("s")), "max"), lit(0)),
      pre: op("count", each(axes.where(axes.where(axes.all, ref("b")), op("eq", n, K)), w)),
      and: op("count", each(axes.where(axes.all, op("and", ref("b"), op("gt", w, lit(0)), op("eq", n, K))), w)),
      mean: op("ifError", where(op("eq", n, K), w, "mean"), lit(0)),
      min: op("ifError", where(op("lte", n, K), w, "min"), lit(0)),
      all: where(op("gte", K, n), ref("b"), "all"),
      none: where(op("eq", n, K), ref("b"), "none"),
    });
    await expectGolden("items-all", all);
    // Each part of the helper S comes only with the nodes that need it.
    const strict = op("ifError", op("sum", each(axes.where(axes.all, op("eq", n, K)), op("divide", lit(1), w)), lit({ strict: true })), lit(0));
    await expectGolden("items-strict", strict);
    const ok = op("ifError", where(op("eq", n, K), op("if", ref("b"), w, ref("s")), "sum"), lit(0));
    await expectGolden("items-ok", ok);
  });

  it("the inline forms of the ops, and the ops that the module calls", async () => {
    const forms = domainOf("Forms", "number", {
      tight: ["(a,b)=>a+b", "number"],
      loose: ["(  a  ,  b  )  =>  a  -  b", "number"],
      bare: ["a => -a", "number"],
      square: ["(a) => a * a", "number"],
      finite: ["(a) => Number.isFinite(a)", "boolean"],
      decimal: ["(a) => a * 2.5 + .5", "number"],
      // Loose tests and a group after a parameter are inline forms too.
      looseEq: ["(a, b) => a == b", "boolean"],
      looseNe: ["(a, b) => a != b", "boolean"],
      grouped: ["(a) => a + (1)", "number"],
      ...Object.fromEntries(["abs", "ceil", "floor", "round", "trunc", "sign", "sqrt", "cbrt", "exp", "log", "log10", "log2", "sin", "cos", "tan"].map((f) => [f, [`(a) => Math.${f}(a)`, "number"] as const])),
      ...Object.fromEntries(["min", "max", "pow", "hypot", "atan2"].map((f) => [f, [`(a) => Math.${f}(a, 2)`, "number"] as const])),
      // The module calls these ops.
      quoted: ['(a) => "a" + a', "string"],
      assign: ["(a) => (a = 5)", "number"],
      increment: ["(a) => a++", "number"],
      call: ["(a) => !a(1)", "boolean"],
      group: ["(a) => !(a)(1)", "boolean"],
      spacedCall: ["(a) => !a (1)", "boolean"],
      spacedGroup: ["(a) => !(a) (1)", "boolean"],
      unused: ["(a, b) => a", "number"],
      exponent: ["(a) => a * 1e3", "number"],
      member: ["(a) => a.toFixed(1)", "string"],
      fn: ["function (a) { return a + 1; }", "number"],
      none: ["() => 1", "number"],
      arrow: ["(a) => (b) => a", "number"],
    });
    const options: ModuleOptions = { domains: [forms, NumDomain, BoolDomain], schema: SCHEMA };
    const safe = (x: Expr): Expr => op("ifError", x, lit(0));
    const e = rec({
      tight: op("tight", n, w),
      loose: op("loose", n, w),
      bare: op("bare", n),
      square: rec({ plain: op("square", v("a")), read: op("square", n) }),
      finite: op("finite", n),
      decimal: op("decimal", n),
      math: rec(Object.fromEntries(["abs", "ceil", "floor", "round", "trunc", "sign", "sqrt", "cbrt", "exp", "log", "log10", "log2", "sin", "cos", "tan", "min", "max", "pow", "hypot", "atan2"].map((f) => [f, safe(op(f, w))]))),
      quoted: op("quoted", n),
      assign: rec({ value: op("assign", n), n }),
      increment: rec({ value: op("increment", n), n }),
      call: let_({ x: op("call", n) }, lit(1)),
      group: let_({ x: op("group", n) }, lit(1)),
      spacedCall: let_({ x: op("spacedCall", n) }, lit(1)),
      spacedGroup: let_({ x: op("spacedGroup", n) }, lit(1)),
      looseEq: op("looseEq", n, w),
      looseNe: op("looseNe", n, w),
      grouped: op("grouped", n),
      unused: safe(op("unused", n, op("divide", lit(1), w))),
      exponent: op("exponent", n),
      member: op("member", n),
      fn: op("fn", n),
      none: op("none", n),
      // A call with more arguments than the form has parameters, and a call with fewer, use the function.
      more: op("tight", n, w, lit(1)),
      fewer: safe(op("tight", n)),
    });
    await expectGolden("inline", e, options);
  });

  it("COMPILE.MODULE V-057: the tokens of the text between the names of an inline form take a time that is linear in its length", () => {
    // V-057: a repeated group of the tokens split each "!==" in two ways. A text of many "!==" and then a quote failed
    // only after each split, so the time was exponential (CodeQL js/redos), and emitModule ran for hours.
    const start = performance.now();
    expect(called(`(a) => a + "x${"!==".repeat(40)}"`, "string", "string")).toBe(true);
    expect(called(`(a) => a + 1 ${"!== 1 ".repeat(40)}+ "x"`, "number", "boolean")).toBe(true);
    expect(performance.now() - start).toBeLessThan(1000);
    // The tokenizer takes the first token at each position, and these texts are inline forms.
    const inline: readonly (readonly [string, PrimitiveKind])[] = [
      ["(a) => a == 1", "boolean"],
      ["(a) => a === 1", "boolean"],
      ["(a) => a != 1", "boolean"],
      ["(a) => a !== 1", "boolean"],
      ["(a) => a < 1", "boolean"],
      ["(a) => a <= 1", "boolean"],
      ["(a) => a > 1", "boolean"],
      ["(a) => a >= 1", "boolean"],
      ["(a) => a << 1", "number"],
      ["(a) => a >> 1", "number"],
      ["(a) => a >>> 1", "number"],
      ["(a) => a * .5 + 1.5", "number"],
      ["(a) => (a % 3) ** 2 - -4 / 2", "number"],
      ["(a) => (a & 3) | (4 ^ ~5)", "number"],
      ["(a) => (!a ? 1 : 2)", "number"],
      ["(a) => Math.max(a, 2)", "number"],
    ];
    expect(inline.filter(([src, returns]) => called(src, "number", returns))).toEqual([]);
  });

  it("COMPILE.MODULE V-058: an assignment is not an inline form, so the module does not change the field of a record", () => {
    // V-058: the check took `<<=` as `<` and `<=`, so the inline form of `(a) => (a <<= 1)` wrote the field of the record.
    // The tokenizer takes `<<`, `>>` and `>>>` first, so a shift with an assignment leaves a lone "=", as `+=` does.
    const assignments = ["(a) => (a <<= 1)", "(a) => (a >>= 1)", "(a) => (a >>>= 1)", "(a) => (a += 1)", "(a) => (a === 1 ? 2 : (a = 3))"];
    expect(assignments.filter((src) => !called(src, "number", "number"))).toEqual([]);
  });

  it("the checks of the results: a domain with valid, and a valid that is only the check of a finite number", async () => {
    const positive = domainOf("Positive", "number", {}, "(x) => Number.isFinite(x) && typeof x === 'number' && x > -100");
    const e = rec({ sum: op("ifError", op("sum", each(axes.all, op("multiply", w, lit(40)))), lit(0)), x: op("ifError", op("multiply", n, lit(60)), lit(0)) });
    await expectGolden("valid", e, { domains: [positive, NumDomain, BoolDomain], schema: SCHEMA });
    for (const finite of ["x=>Number.isFinite(x)", "( x )  =>  Number.isFinite( x )"]) expect(sourceOf(e, { domains: [domainOf("Finite", "number", {}, finite), NumDomain], schema: SCHEMA, fuse: false })).not.toContain("v_0");
    for (const other of ["(x) => Number.isFinite(x + 1)", "(x) => Number.isFinite(x) || x > 0", "(x) => Number.isFinite(1)"]) {
      const options: ModuleOptions = { domains: [domainOf("Other", "number", {}, other), NumDomain], schema: SCHEMA };
      // The check keeps its name in the text of fuse false. A module with one read of a check holds its body (COMPILE.MODULE.SIZE.INLINE).
      expect(sourceOf(e, { ...options, fuse: false })).toContain("v_0");
      expectSame(make(sourceOf(e, options)), e, MANY, VARS, options);
    }
    // A text is not a number, so the check of a text keeps the check of its domain.
    const text = rec({ s: op("ifError", op("upper", ref("s")), lit("!")) });
    const textOptions: ModuleOptions = { domains: [domainOf("Finite", "string", {}, "(x) => Number.isFinite(x)"), TextDomain], schema: SCHEMA };
    expect(sourceOf(text, { ...textOptions, fuse: false })).toContain("v_0");
    expectSame(make(sourceOf(text, textOptions)), text, MANY, VARS, textOptions);
    // A check of a boolean: a node of the memo with a test checks it, so the node does not keep its items.
    const strictBool = domainOf("True", "boolean", {}, "(x) => x");
    const memo = rec({ count: where(op("eq", n, K), w), not: op("ifError", op("not", ref("b")), lit(true)) });
    await expectGolden("valid-boolean", memo, { domains: [NumDomain, strictBool, BoolDomain], schema: SCHEMA });
    // A check that reads a name outside itself gives a reason, also when only the values of its kind tell it.
    const limit = defineDomain({ name: "Limit", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: {}, valid: fnOf("(x) => (typeof x === 'number' ? x < OUTSIDE : true)", 100) as (x: unknown) => boolean });
    expect(reasonOf(e, { domains: [limit, NumDomain], schema: SCHEMA })).toBe('the check "valid" of the domain Limit reads a name outside itself, so a module cannot copy it');
  });
});

describe("COMPILE.MODULE.TREE: a module of a tree space", () => {
  it("COMPILE.MODULE.TREE: the run takes the parents, and a parent that is not -1 or a position, or a cycle, throws a VexContractError", () => {
    const e = op("count", each(axes.children, n));
    const m = make(sourceOf(e, TREE));
    expectSameTree(m, e, TREE_RECORDS, PARENTS);
    expect(() => m.run(RECORDS, VARS)).toThrow("the parents are not an array with one parent for each record");
    expect(() => m.run(RECORDS, VARS, [-1, 0])).toThrow(m.VexContractError);
    for (const bad of [3, -2, 1.5, "0", null, Number.NaN]) expect(() => m.run(RECORDS, VARS, [-1, 0, bad])).toThrow("the parent of the record 2 is not -1 or the position of a record");
    expect(() => m.run(RECORDS, VARS, [0, -1, -1])).toThrow("the parents of the record 0 make a cycle");
    expect(() => m.run(RECORDS, VARS, [-1, 2, 1])).toThrow("the parents of the record 1 make a cycle");
    expect(() => m.run(RECORDS, VARS, [1, 2, 0])).toThrow(m.VexContractError);
    // The interpreter throws for the same parents, when it makes the space.
    expect(() => treeOf(RECORDS, [-1, 2, 1])).toThrow(TypeError);
    // A walk that meets a key of an earlier walk ends there. -0 is the position 0.
    expect(m.run(RECORDS, VARS, [-1, 0, 1])).toEqual([1, 1, 0]);
    expect(m.run(RECORDS, VARS, [2, 2, -1])).toEqual([0, 0, 2]);
    expect(m.run(RECORDS, VARS, [-1, -0, -0])).toEqual([2, 0, 0]);
    expect(m.run([], VARS, [])).toEqual([]);
    // The module does not change the parents.
    const parents = [-1, 0, 0];
    m.run(RECORDS, VARS, parents);
    expect(parents).toEqual([-1, 0, 0]);
    // Only the module of a tree space takes the parents. A space of another name gives a reason.
    expect(sourceOf(e, TREE)).toContain("export function run(records, vars, parents) {");
    expect(sourceOf(n)).toContain("export function run(records, vars) {");
    expect(reasonOf(n, { ...OPTIONS, space: "grid" as "tree" })).toBe('the space "grid" is not "array", "tree", "graph" or "record"');
  });

  it("COMPILE.MODULE.TREE NAV.PARENT NAV.OFFSET.TREE AXIS.TREE AXIS.GRAPH AXIS.WINDOW: the moves and the axes of a tree give the targets of the interpreter", async () => {
    const safe = (x: Expr): Expr => op("ifError", x, lit(-99));
    // The step depends on the order of the targets, so a loop in another order gives another value.
    const order = (a: Axis, at?: readonly Move[]): Expr => safe(fold(a, { s: lit(0) }, { s: op("subtract", op("multiply", v("s"), lit(3)), n) }, v("s"), at));
    const e = rec({
      moves: rec({
        parent: safe(ref("w", [PARENT])),
        grand: safe(ref("n", [PARENT, PARENT])),
        next: safe(ref("n", [offset(1)])),
        prev: safe(ref("w", [offset(-1)])),
        uncle: safe(ref("n", [PARENT, offset(1)])),
        far: safe(ref("n", [offset(5)])),
        zero: ref("n", [offset(0)]),
        two: safe(ref("n", [offset(1, 1)])),
        half: safe(ref("n", [offset(0.5)])),
        fixed: safe(ref("n", [key("4"), PARENT])),
        root: safe(ref("n", [key("0"), PARENT])),
      }),
      axes: rec({
        children: order(axes.children),
        ancestors: order(axes.ancestors),
        descendants: order(axes.descendants),
        siblings: order(axes.siblings),
        window: order(axes.window(-1, 1)),
        wide: order(axes.window(-20, 20)),
        none: order(axes.window(2, 1)),
        successors: order(axes.successors),
        predecessors: order(axes.predecessors),
        reachable: order(axes.reachable),
        all: order(axes.all),
        others: op("sum", each(axes.others, n)),
      }),
      reversed: rec({
        children: order(axes.reverse(axes.children)),
        descendants: order(axes.reverse(axes.descendants)),
        ancestors: order(axes.reverse(axes.ancestors)),
        window: order(axes.reverse(axes.window(-1, 1))),
      }),
      at: rec({
        parent: order(axes.children, [PARENT]),
        cousins: order(axes.descendants, [PARENT, PARENT]),
        next: order(axes.siblings, [offset(1)]),
      }),
      // EXAMPLE.TREE: the cost of the team of a person, and the depth of a person.
      team: op("add", w, op("sum", each(axes.descendants, w))),
      depth: op("count", each(axes.ancestors, n)),
      tested: op("count", each(axes.where(axes.descendants, ref("b")), n)),
      list: let_({ xs: each(axes.children, n) }, op("sum", v("xs"))),
      // A node of the memo with a loop over the children of each key evaluates once for each run.
      memo: op("sum", each(axes.all, op("count", each(axes.children, n)))),
    });
    await expect(sourceOf(e, { ...TREE, faults: "value" })).toMatchFileSnapshot("./__golden__/module-tree.js");
    // The module of fuse false keeps the text of the version before the clean form (COMPILE.MODULE.FUSE.OFF).
    await expect(sourceOf(e, { ...TREE, fuse: false, faults: "value" })).toMatchFileSnapshot("./__golden__/module-tree.off.js.txt");
    for (const m of [make(sourceOf(e, TREE)), make(sourceOf(e, { ...TREE, fuse: false }))]) {
      expectSameTree(m, e, TREE_RECORDS, PARENTS);
      // A flat tree, a chain, one root with each other key as its child, and an empty tree.
      expectSameTree(m, e, TREE_RECORDS, TREE_RECORDS.map(() => -1));
      expectSameTree(m, e, TREE_RECORDS, TREE_RECORDS.map((_r, i) => i - 1));
      expectSameTree(m, e, TREE_RECORDS, TREE_RECORDS.map((_r, i) => (i === 0 ? -1 : 0)));
      expectSameTree(m, e, [], []);
    }
  });

  it("COMPILE.MODULE.TREE: a module computes only the parts of the tree that the program reads", () => {
    // The parent needs no lists of children, the children need no order, and a module of an array space has no tree.
    const parts = (e: Expr, options: ModuleOptions = TREE): string => {
      const source = sourceOf(e, options);
      return ["PT", "CH", "SG", "PR", "UP", "SO", "AN", "BF"].filter((x) => source.includes(`function ${x}(`)).join(" ");
    };
    expect(parts(ref("n", [PARENT]))).toBe("PT UP");
    expect(parts(op("count", each(axes.children, n)))).toBe("PT CH");
    expect(parts(op("count", each(axes.siblings, n)))).toBe("PT CH SG");
    expect(parts(ref("n", [offset(1)]))).toBe("PT CH SG SO");
    expect(parts(op("count", each(axes.descendants, n)))).toBe("PT PR");
    expect(parts(rec({ a: op("count", each(axes.descendants, n)), b: op("count", each(axes.children, n)) }))).toBe("PT CH PR");
    // COMPILE.MODULE.TREE.ALLOC: the ancestors are a walk up the parents, and only the reverse order needs their array.
    expect(parts(op("count", each(axes.ancestors, n)))).toBe("PT");
    expect(parts(op("count", each(axes.reverse(axes.ancestors), n)))).toBe("PT AN");
    expect(parts(op("count", each(axes.reachable, n)))).toBe("PT CH BF");
    expect(parts(op("count", each(axes.all, n)))).toBe("PT");
    expect(parts(ref("n", [PARENT]), OPTIONS)).toBe("");
    // In an array space, the move parent fails at each key, and the axes of a tree give a reason. In a tree, the move
    // parent reads the index of the move before it, so that move needs no check of its own.
    expectSame(make(sourceOf(op("ifError", ref("n", [PARENT]), lit(1)))), op("ifError", ref("n", [PARENT]), lit(1)));
    expect(sourceOf(ref("n", [offset(1), PARENT]))).toContain('R[(X(o + 1, n), F())]["n"]');
    expect(sourceOf(ref("n", [offset(1), PARENT]), TREE)).toContain('R[UP(P, SO(GP, SI, o, 1))]["n"]');
    expect(reasonOf(op("count", each(axes.descendants, n)))).toBe('the axis "descendants"');
    expect(reasonOf(op("count", each(axes.ancestors, n)))).toBe('the axis "ancestors"');
    expect(reasonOf(op("count", each(axes.reachable, n)))).toBe('the axis "reachable"');
    // A tree space has no neighbors of a grid, and a module has no axis other or table.
    expect(reasonOf(op("count", each(axes.neighbors(4), n)), TREE)).toBe('the axis "neighbors"');
    expect(reasonOf(op("count", each(axes.window(0.5, 1), n)), TREE)).toBe('the axis "window" with a bound that is not an integer');
  });

  it("COMPILE.MODULE.TREE: a costly part of a loop over the children is a column of the run, and a node of the memo can have the parent of the origin as its key", () => {
    const heavy = op("max", op("abs", op("subtract", w, op("divide", n, lit(2)))), op("abs", op("add", w, op("multiply", n, lit(3)))));
    const e = rec({
      columns: op("sum", each(axes.all, op("sum", each(axes.children, heavy)))),
      // The key is the field n of the parent of the origin, so the node keeps its items. A root has no parent, so its key
      // is an error.
      keyed: op("ifError", op("count", each(axes.where(axes.all, op("eq", n, ref("n", [{ t: "origin" }, PARENT]))), w)), lit(-1)),
      // Inside the loop, the parent is the parent of the target.
      targets: op("count", each(axes.where(axes.all, op("eq", n, op("ifError", ref("n", [PARENT]), lit(9)))), w)),
    });
    const source = sourceOf(e, TREE);
    expect(source).toContain("Q((");
    expect(source).toContain("= S(n, 1, ");
    expectSameTree(make(source), e, TREE_RECORDS, PARENTS);
    expectSameTree(make(source), e, TREE_RECORDS, TREE_RECORDS.map((_r, i) => i - 1));
  });
});

/**
 * The parts of a space in a grammar of random programs: the reads of a field, the axes of the list ops and of the
 * folds, the addresses of the axes, and the axes of the list ops over booleans.
 */
interface Grammar {
  readonly reads: readonly Expr[];
  readonly axes: readonly Axis[];
  readonly ats: readonly (readonly Move[] | undefined)[];
  readonly foldAts: readonly (readonly Move[] | undefined)[];
  readonly boolAxes: readonly [Axis, ...Axis[]];
  /** The ops of `reduce` over numbers and over booleans (COMPILE.MODULE.REDUCE). The grammar of the array space has none. */
  readonly folds?: { readonly num: readonly [string, ...string[]]; readonly bool: readonly [string, ...string[]] };
}

/** The options of `reduce` in a grammar: none, strict, the domain of the op, a domain with no identity, and no domain. */
const REDUCE_OPTIONS: readonly (Readonly<Record<string, unknown>> | undefined)[] = [undefined, { strict: true }, { domain: "Num" }, { domain: "Bool" }, { domain: "Nope" }];

/** This function gives `reduce` with an op, over the values of a body at the targets of an axis. */
const reduceOf = ([name, a, body, options]: readonly [string, Axis, Expr, Readonly<Record<string, unknown>> | undefined]): Expr => op("reduce", each(a, body), lit(name), ...(options === undefined ? [] : [lit(options)]));

/** This function gives the programs over numbers, texts and booleans of a grammar, from the part of the language that a module has. */
const programOf = (g: Grammar): { readonly num: fc.Arbitrary<Expr>; readonly bool: fc.Arbitrary<Expr> } =>
  fc.letrec<{ num: Expr; bool: Expr }>((tie) => ({
    num: fc.oneof(
      { maxDepth: 4, depthSize: "small" },
      fc.integer({ min: -3, max: 3 }).map((x) => lit(x)),
      fc.constantFrom(...g.reads),
      tie("num").map((x) => ref("w", [index(x)])),
      fc.tuple(fc.constantFrom("add", "subtract", "multiply", "divide", "max", "min", "mod"), tie("num"), tie("num")).map(([o, a, b]) => op(o, a, b)),
      fc.tuple(tie("bool"), tie("num"), tie("num")).map(([c, a, b]) => op("if", c, a, b)),
      fc.tuple(tie("num"), tie("num")).map(([a, b]) => op("ifError", a, b)),
      fc
        .tuple(fc.constantFrom("sum", "count", "max", "mean"), fc.constantFrom(...g.axes), tie("num"), fc.option(tie("bool"), { nil: undefined }), fc.boolean(), fc.constantFrom(...g.ats))
        .map(([o, a, body, test, strict, at]) => op(o, each(test === undefined ? a : axes.where(a, test), body, at), ...(strict ? [lit({ strict: true })] : []))),
      fc.tuple(tie("num"), tie("num")).map(([a, b]) => let_({ x: a }, op("add", v("x"), b))),
      fc.constant(op("length", ref("s"))),
      // The loops: a name s with a first value and a step, as an iteration or as a fold over an axis.
      fc.tuple(fc.integer({ min: 0, max: 3 }), tie("num"), tie("num")).map(([k, init, step]) => iterate(k, { s: init }, { s: op("add", v("s"), step) }, v("s"))),
      fc
        .tuple(fc.constantFrom(...g.axes), tie("num"), tie("num"), fc.constantFrom(...g.foldAts))
        // The step depends on the order of the targets, so a loop in the wrong order gives another value.
        .map(([a, init, step, at]) => fold(a, { s: init }, { s: op("subtract", step, v("s")) }, v("s"), at)),
      ...(g.folds === undefined ? [] : [fc.tuple(fc.constantFrom(...g.folds.num), fc.constantFrom(...g.axes), tie("num"), fc.constantFrom(...REDUCE_OPTIONS)).map(reduceOf)]),
    ),
    bool: fc.oneof(
      { maxDepth: 4, depthSize: "small" },
      fc.constantFrom(ref("b"), lit(true), op("eq", ref("s"), v("t"))),
      fc.tuple(fc.constantFrom("gt", "lt", "eq"), tie("num"), tie("num")).map(([o, a, b]) => op(o, a, b)),
      fc.tuple(fc.constantFrom("and", "or"), tie("bool"), tie("bool")).map(([o, a, b]) => op(o, a, b)),
      tie("bool").map((x) => op("not", x)),
      // One axis keeps the programs of the array space as they were before the tree space.
      g.boolAxes.length === 1
        ? fc.tuple(fc.constantFrom("any", "all", "none"), tie("bool")).map(([o, body]) => op(o, each(g.boolAxes[0], body)))
        : fc.tuple(fc.constantFrom("any", "all", "none"), fc.constantFrom(...g.boolAxes), tie("bool")).map(([o, a, body]) => op(o, each(a, body))),
      ...(g.folds === undefined ? [] : [fc.tuple(fc.constantFrom(...g.folds.bool), fc.constantFrom(...g.boolAxes), tie("bool"), fc.constantFrom(...REDUCE_OPTIONS)).map(reduceOf)]),
    ),
  }));

/** A program of an array space. */
const program = programOf({
  reads: [n, w, v("a"), ref("n", [{ t: "origin" }]), ref("w", [offset(-1)]), ref("n", [offset(1)]), ref("w", [index(n)]), ref("n", [index(v("a"))]), ref("w", [offset(1), key("0")]), ref("n", [offset(-1), { t: "origin" }])],
  axes: [axes.all, axes.others, axes.window(-1, 0), axes.reverse(axes.all), axes.reverse(axes.window(-1, 0))],
  ats: [undefined, [offset(1)], [index(1)], [{ t: "origin" as const }], [index(n)], [index(v("a"))], [offset(1), index(0)]],
  foldAts: [undefined, [offset(1)]],
  boolAxes: [axes.all],
});

/** A program of a tree space: the move parent, the offsets among the siblings, and the axes of a tree (COMPILE.MODULE.TREE). */
const treeProgram = programOf({
  reads: [n, w, ref("n", [{ t: "origin" }]), ref("w", [PARENT]), ref("n", [PARENT, PARENT]), ref("w", [offset(-1)]), ref("n", [offset(1)]), ref("w", [PARENT, offset(1)]), ref("n", [index(n)]), ref("w", [key("2"), PARENT])],
  axes: [axes.children, axes.ancestors, axes.descendants, axes.siblings, axes.window(-1, 1), axes.successors, axes.predecessors, axes.reachable, axes.reverse(axes.children), axes.reverse(axes.descendants), axes.reverse(axes.ancestors), axes.reverse(axes.window(-2, 0)), axes.all, axes.others],
  ats: [undefined, [PARENT], [offset(1)], [index(1)], [{ t: "origin" as const }], [PARENT, PARENT], [index(n)]],
  foldAts: [undefined, [PARENT], [offset(-1)]],
  boolAxes: [axes.children, axes.descendants, axes.siblings, axes.ancestors, axes.reverse(axes.ancestors)],
});

/**
 * A program of a graph space (COMPILE.MODULE.GRAPH): the axes of a graph and `reduce`. An offset and the move parent
 * give an error in a graph, and the grammar has them as reads.
 */
const graphProgram = programOf({
  reads: [n, w, ref("n", [{ t: "origin" }]), ref("w", [offset(1)]), ref("n", [PARENT]), ref("n", [index(n)]), ref("w", [key("2")])],
  axes: [axes.successors, axes.predecessors, axes.reachable, axes.reverse(axes.successors), axes.reverse(axes.predecessors), axes.reverse(axes.reachable), axes.all, axes.others],
  ats: [undefined, [index(1)], [{ t: "origin" as const }], [index(n)], [key("0")]],
  foldAts: [undefined, [{ t: "origin" as const }]],
  boolAxes: [axes.successors, axes.predecessors, axes.reachable],
  folds: { num: ["add", "multiply", "max", "subtract"], bool: ["and", "or", "xor"] },
});

const record = fc.record({
  n: fc.integer({ min: -4, max: 4 }),
  w: fc.oneof(fc.integer({ min: -3, max: 3 }), fc.double({ noNaN: true, min: -10, max: 10 }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e308)),
  s: fc.constantFrom("", "x", "abc"),
  b: fc.boolean(),
});
const records = fc.array(record, { maxLength: 6 });

/** The parent of the position `i` in each shape of a tree, or a negative number for a root. */
const SHAPES: readonly ((i: number) => number)[] = [
  // A chain, one root with each other key as its child, and a forest of roots.
  (i) => i - 1,
  (i) => (i === 0 ? -1 : 0),
  () => -1,
  // A balanced tree, a spine with one leaf at each key, and two chains.
  (i) => ((i + 1) >> 1) - 1,
  (i) => (i === 0 ? -1 : i - 2 + (i & 1)),
  (i) => i - 2,
];

/**
 * The records and the parents of a tree of one of `SHAPES`. A shuffle gives each position its key, so a parent can come
 * after its child in the key order.
 */
const shapedTrees: fc.Arbitrary<readonly [readonly unknown[], readonly number[]]> = fc.tuple(fc.constantFrom(...SHAPES), fc.array(record, { maxLength: 12 })).chain(([shape, rs]) => {
  const keys = rs.map((_r, i) => i);
  return fc.shuffledSubarray(keys, { minLength: keys.length, maxLength: keys.length }).map((order): readonly [readonly unknown[], readonly number[]] => {
    const parents = keys.map(() => -1);
    order.forEach((k, i) => {
      parents[k] = order[shape(i)] ?? -1;
    });
    return [rs, parents];
  });
});

/**
 * The records of a random tree and their parents. A random order of the keys gives each key a parent among the keys
 * before it, or no parent. Thus a parent can come after its child in the key order, and the tree has no cycle.
 */
const trees: fc.Arbitrary<readonly [readonly unknown[], readonly number[]]> = fc.array(record, { maxLength: 9 }).chain((rs) => {
  const keys = rs.map((_r, i) => i);
  return fc.tuple(fc.constant(rs), fc.shuffledSubarray(keys, { minLength: keys.length, maxLength: keys.length }), fc.array(fc.nat(), { minLength: keys.length, maxLength: keys.length })).map(([xs, order, picks]): readonly [readonly unknown[], readonly number[]] => {
    const parents = keys.map(() => -1);
    order.forEach((k, i) => {
      // An even pick gives one of the two keys just before the key in the order, so the tree gets deep. An odd pick gives
      // no parent for c = 0, or the key at the place c - 1.
      const p = picks[i] ?? 0;
      const c = p % 2 === 0 && i > 0 ? i - ((p >> 1) % Math.min(2, i)) : (p >> 1) % (i + 1);
      parents[k] = c === 0 ? -1 : (order[c - 1] ?? -1);
    });
    return [xs, parents];
  });
});

/**
 * The records of a random graph and the ends of the edges of each record. An edge can go to its own record, and two
 * edges of a record can go to the same record. The edges can make cycles.
 */
const graphs: fc.Arbitrary<readonly [readonly unknown[], readonly (readonly number[])[]]> = fc
  .array(record, { maxLength: 7 })
  .chain((rs) => fc.tuple(fc.constant(rs), fc.array(fc.array(fc.nat({ max: Math.max(0, rs.length - 1) }), { maxLength: rs.length === 0 ? 0 : 4 }), { minLength: rs.length, maxLength: rs.length })));

/** This function gives the depth of the key at the position `k` of a tree: 0 for a root. */
const depth = (parents: readonly number[], k: number): number => (k < 0 ? -1 : 1 + depth(parents, parents[k] ?? -1));

const S_ORIGIN = ref("s", [{ t: "origin" }]);

/**
 * A list op whose test reads a key of the origin: a node of the memo that keeps its items. The value T, the key, the
 * other tests and the body can fail, and the list op can be strict.
 */
const keyed: fc.Arbitrary<Expr> = fc
  .record({
    op: fc.constantFrom("count", "sum", "mean", "min", "max", "any", "all", "none", "first"),
    test: fc.oneof(
      fc.record({
        cmp: fc.constantFrom("eq", "lt", "lte", "gt", "gte"),
        t: fc.constantFrom<Expr>(n, w, op("mod", n, lit(2)), op("divide", lit(1), w)),
        key: fc.constantFrom<Expr>(K, column, op("divide", lit(1), KW)),
      }),
      // A test of texts, a test whose op is not a test of the key, a test of the wrong kind, and a test that is not a
      // boolean.
      fc.record({ cmp: fc.constantFrom("eq", "contains"), t: fc.constant<Expr>(ref("s")), key: fc.constant<Expr>(S_ORIGIN) }),
      fc.record({ cmp: fc.constant("eq"), t: fc.constant<Expr>(ref("s")), key: fc.constant<Expr>(K) }),
      fc.record({ cmp: fc.constant("add"), t: fc.constant<Expr>(n), key: fc.constant<Expr>(K) }),
    ),
    keyFirst: fc.boolean(),
    before: fc.array(fc.constantFrom<Expr>(ref("b"), op("gt", w, lit(0)), op("gt", op("divide", lit(1), w), lit(0)), op("gt", op("ifError", op("divide", lit(1), w), lit(0)), lit(0)), op("and", ref("b"), op("gt", n, lit(0)))), { maxLength: 2 }),
    // The test of the key and the tests before it in one test and.
    and: fc.boolean(),
    after: fc.option(fc.constantFrom<Expr>(ref("b"), op("lt", n, lit(2)), op("gt", op("divide", lit(1), n), lit(0))), { nil: undefined }),
    numBody: fc.constantFrom<Expr>(w, n, op("divide", lit(1), n), op("add", w, KW)),
    boolBody: fc.constantFrom<Expr>(ref("b"), op("gt", w, lit(1)), op("gt", op("divide", lit(1), w), lit(0)), w),
    anyBody: fc.constantFrom<Expr>(ref("s"), ref("b"), w),
    strict: fc.boolean(),
  })
  .map((r) => {
    const keyTest = r.keyFirst ? op(r.test.cmp, r.test.key, r.test.t) : op(r.test.cmp, r.test.t, r.test.key);
    const front = r.and && r.before.length > 0 ? [op("and", ...r.before, keyTest)] : [...r.before, keyTest];
    const tests = [...front, ...(r.after === undefined ? [] : [r.after])];
    const axis = tests.reduce<Axis>((a, t) => axes.where(a, t), axes.all);
    const body = ["any", "all", "none"].includes(r.op) ? r.boolBody : ["count", "first"].includes(r.op) ? r.anyBody : r.numBody;
    return op(r.op, each(axis, body), ...(r.strict ? [lit({ strict: true })] : []));
  });

/** The names of the loops, the lets and the parameters of `reusing`. Each depth draws from this set, so an inner name hides an outer name. */
const NAMES = ["s", "u", "x"] as const;
const someName = fc.constantFrom(...NAMES);
const twoNames = fc.shuffledSubarray([...NAMES], { minLength: 2, maxLength: 2 }).map(([x, y]) => [x as string, y as string] as const);

/** This function gives a part of an item with more work than the limit of a column of the run. It reads the part `x`. */
const costly = (x: Expr): Expr => op("max", op("abs", op("subtract", x, op("divide", n, lit(2)))), op("abs", op("add", x, op("multiply", n, lit(3)))));

/**
 * This function gives programs over the names of `NAMES`. Each name is valid at each depth, so a read can reach an inner
 * loop, an outer loop or the root. The list `calls` has the functions that a program can call.
 */
const reusing = (calls: readonly string[]): fc.Arbitrary<Expr> =>
  fc.letrec<{ num: Expr; test: Expr }>((tie) => ({
    num: fc.oneof(
      { maxDepth: 5, depthSize: "small" },
      fc.integer({ min: -2, max: 2 }).map((x) => lit(x)),
      fc.constantFrom(n, w, v("a"), K),
      someName.map((x) => v(x)),
      fc.oneof(someName.map((x) => v(x)), fc.constantFrom(n, w)).map(costly),
      fc.tuple(fc.constantFrom("add", "subtract", "multiply", "divide", "max"), tie("num"), tie("num")).map(([o, a, b]) => op(o, a, b)),
      fc.tuple(tie("test"), tie("num"), tie("num")).map(([c, a, b]) => op("if", c, a, b)),
      fc.tuple(tie("num"), tie("num")).map(([a, b]) => op("ifError", a, b)),
      // A let with one name and a let with two names. A value can read another name, so two names can have one variable.
      fc.tuple(someName, tie("num"), tie("num")).map(([x, value, body]) => let_({ [x]: value }, body)),
      fc.tuple(twoNames, tie("num"), tie("num"), tie("num")).map(([[x, y], a, b, body]) => let_({ [x]: a, [y]: b }, body)),
      // The loops. A test of an axis reads the names outside the fold, so it reads another variable than the step.
      fc.tuple(someName, fc.integer({ min: 0, max: 2 }), tie("num"), tie("num")).map(([x, k, init, step]) => iterate(k, { [x]: init }, { [x]: step }, v(x))),
      fc.tuple(someName, fc.constantFrom<Axis>(axes.all, axes.all, axes.reverse(axes.all), axes.others, axes.window(-1, 0)), tie("num"), tie("num")).map(([x, a, init, step]) => fold(a, { [x]: init }, { [x]: op("subtract", step, v(x)) }, v(x))),
      fc.tuple(someName, tie("test"), tie("num"), tie("num")).map(([x, test, init, step]) => fold(axes.where(axes.all, test), { [x]: init }, { [x]: step }, v(x))),
      fc.tuple(twoNames, tie("num"), tie("num"), tie("num")).map(([[x, y], a, b, step]) => fold(axes.all, { [x]: a, [y]: b }, { [x]: step, [y]: v(x) }, op("subtract", v(x), v(y)))),
      // A column in the step of a fold over all the records: the printer prints the step a second time.
      fc.tuple(someName, tie("num"), tie("num")).map(([x, init, step]) => fold(axes.all, { [x]: init }, { [x]: op("subtract", op("add", costly(w), step), v(x)) }, v(x))),
      // A fast sum with a column in its term, and the list ops. A list op with a test of the origin is a node of the memo.
      tie("num").map((x) => op("sum", each(axes.all, op("add", costly(w), x)))),
      fc.tuple(fc.constantFrom("sum", "count", "max"), fc.constantFrom<Axis>(axes.all, axes.others, axes.window(-1, 0)), fc.option(tie("test"), { nil: undefined }), tie("num")).map(([o, a, test, body]) => op(o, each(test === undefined ? a : axes.where(a, test), body))),
      fc.tuple(someName, tie("num")).map(([x, body]) => memoed(x, body)),
      // A function at the place of its call, with a body that reads the names of that place.
      fc.tuple(someName, tie("num"), tie("num")).map(([p, body, arg]) => let_({ h: fn([p], body) }, call("h", arg))),
      ...(calls.includes("f") ? [tie("num").map((x) => call("f", x))] : []),
      ...(calls.includes("g") ? [fc.tuple(tie("num"), tie("num")).map(([x, y]) => call("g", x, y))] : []),
    ),
    test: fc.oneof(
      { maxDepth: 3, depthSize: "small" },
      fc.constantFrom(ref("b"), op("eq", ref("s"), v("t"))),
      fc.tuple(fc.constantFrom("gt", "lt", "eq"), tie("num"), tie("num")).map(([o, a, b]) => op(o, a, b)),
      tie("num").map(hard),
      tie("test").map((x) => op("not", x)),
      tie("test").map((x) => op("any", each(axes.all, x))),
    ),
  })).num;

/** A read of the origin in a test of an axis: the node of the memo that the program `reused` holds in the field `t`. */
const memoed = (x: string, body: Expr): Expr => op("sum", each(axes.where(axes.all, op("eq", n, op("add", K, v(x)))), body));

/** This function gives a call of a function with a column in the step of a fold. The column reads the parameter and the origin, so the second print of the fold reads its pack (V-081). */
const columned = (x: string, term: Expr): Expr => let_({ h: fn([x], fold(axes.all, { y: lit(0) }, { y: op("add", term, memoed(x, lit(1))) }, v("y"))) }, call("h", lit(0)));

/** This function gives one object for each structure of a program, so one object holds a read under each let. A node of a literal keeps its value. */
function interned(e: Expr): Expr {
  const seen = new Map<string, unknown>();
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (typeof x !== "object" || x === null) return x;
    const tag = (x as { readonly tag?: unknown }).tag;
    const out = tag === "lit" ? x : Object.fromEntries(Object.entries(x).map(([name, part]) => [name, walk(part)]));
    if (typeof tag !== "string") return out;
    const text = JSON.stringify(x);
    if (!seen.has(text)) seen.set(text, out);
    return seen.get(text);
  };
  return walk(e) as Expr;
}

/** This function gives the body of a function. With `nested`, the body has a column of each call, which reads the parameter `p`. */
const bodyOf = (body: Expr, p: string, nested: boolean): Expr => (nested ? op("add", body, op("sum", each(axes.all, op("sum", each(axes.all, costly(v(p))))))) : body);

/** This arbitrary gives the value of a name of the root. */
const rootOf: fc.Arbitrary<Expr> = fc.constantFrom<Expr>(lit(1), lit(1), op("sum", each(axes.all, n)), v("a"));

/**
 * A program with the names of `NAMES` at the root, two functions and three fields. Two names of the root can hold one
 * value. The fields put constants, columns and calls side by side, so one key can reach two of them.
 */
const reused: fc.Arbitrary<Expr> = fc
  .record({
    roots: fc.tuple(rootOf, rootOf, rootOf),
    f: fc.record({ p: someName, body: reusing([]), nested: fc.boolean() }),
    g: fc.record({ ps: twoNames, body: reusing(["f"]), nested: fc.boolean() }),
    p: reusing(["f", "g"]),
    q: reusing(["f", "g"]),
    t: fc.tuple(someName, reusing([])).map(([x, body]) => memoed(x, body)),
    c: fc.tuple(someName, reusing([])),
  })
  .map(({ roots: [s, u, x], f, g, p, q, t, c }) =>
    let_({ s, u, x }, let_({ f: fn([f.p], bodyOf(f.body, f.p, f.nested)) }, let_({ g: fn(g.ps, bodyOf(g.body, g.ps[0], g.nested)) }, rec({ p, q, r: n, t, c: columned(...c) })))),
  );

describe("COMPILE.MODULE: the text of the modules of a fixed set of random programs", () => {
  it("each module gives the value of the interpreter, and the golden file has the hash of the text of each module", async () => {
    // A change of the printer changes the text of some of these modules. Thus the file finds a change of a decision that
    // keeps the values, for example a constant that a module computes twice, or a column of the run that it does not make.
    const programs = await fc.sample(fc.oneof(program.num, program.bool, keyed, fc.tuple(keyed, keyed).map(([a, b]) => rec({ a, b }))), { seed: 20261016, numRuns: 60 });
    const lines = programs.map((e, i) => {
      expectSame(make(sourceOf(e)), e, MANY);
      const source = sourceOf(e, { ...OPTIONS, faults: "value" });
      return `${String(i)} ${String(source.length)} ${createHash("sha256").update(source).digest("hex").slice(0, 16)}`;
    });
    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("./__golden__/module-corpus.txt");
  });
});

// Each property prints the program with the option `fuse` or without it (step 9 of docs/COMPILER.md §7.6).
describe("COMPILE.MODULE: random programs", () => {
  it("P17 COMPILE.MODULE: a node of the memo that keeps its items gives the value of the interpreter at each key", async () => {
    let cached = 0;
    await fc.assert(
      fc.property(keyed, records, fc.boolean(), (e, rs, fuse) => {
        const source = sourceOf(e, { ...OPTIONS, fuse });
        if (source.includes("= S(n, ")) cached++;
        expectSame(make(source), e, rs, VARS);
      }),
    );
    // Most of these programs have a node that keeps its items.
    expect(cached).toBeGreaterThan(30);
  });

  it("P17 COMPILE.MODULE: two nodes that keep their items share the helper, with the parts of each node", async () => {
    await fc.assert(
      fc.property(keyed, keyed, records, fc.boolean(), (a, b, rs, fuse) => {
        const e = rec({ a, b });
        expectSame(make(sourceOf(e, { ...OPTIONS, fuse })), e, rs, VARS);
      }),
    );
  });

  it("P17 COMPILE.MODULE LIST.VALUE: a module with lists gives the value of the interpreter at each key", async () => {
    // A list from an axis, sorted or not, and the first items of a list. Some lists have error items, texts or NaN.
    const base = fc.constantFrom(each(axes.all, n), each(axes.all, w), each(axes.all, ref("s")), each(axes.where(axes.all, ref("b")), w), each(axes.window(-1, 1), n), each(axes.all, op("divide", lit(1), w)), each(axes.reverse(axes.all), n));
    const list: fc.Arbitrary<Expr> = fc.oneof(
      base,
      fc.tuple(base, fc.boolean()).map(([l, strict]) => op("sortBy", l, ...(strict ? [lit({ strict: true })] : []))),
      fc.tuple(base, fc.integer({ min: -1, max: 3 }), fc.boolean()).map(([l, k, sort]) => op("take", sort ? op("sortBy", l) : l, lit(k))),
    );
    const uses: readonly ((l: Expr, i: number, opts: readonly Expr[]) => Expr)[] = [
      ...["count", "sum", "first", "max", "mean"].map((o) => (l: Expr, _i: number, opts: readonly Expr[]) => op(o, l, ...opts)),
      (l, i, opts) => let_({ xs: l }, op("nth", v("xs"), lit(i), ...opts)),
      (l, _i, opts) => let_({ xs: l }, op("sum", each(axes.where(axes.list(v("xs")), op("gt", w, lit(-1))), w), ...opts)),
      (l) => let_({ xs: l }, fold(axes.list(v("xs")), { d: lit(0) }, { d: op("subtract", n, v("d")) }, v("d"))),
      (l, _i, opts) => let_({ xs: l }, op("first", each(axes.reverse(axes.list(v("xs"))), op("add", n, w)), ...opts)),
    ];
    const lists = fc.tuple(list, fc.constantFrom(...uses), fc.integer({ min: -1, max: 3 }), fc.boolean()).map(([l, use, i, strict]) => use(l, i, strict ? [lit({ strict: true })] : []));
    // The clean form and the form of fuse false give the same values (COMPILE.MODULE.FUSE.CLEAN).
    await fc.assert(
      fc.property(lists, records, fc.boolean(), (e, rs, fuse) => {
        expectSame(make(sourceOf(e, { ...OPTIONS, fuse })), e, rs, VARS);
      }),
    );
  });

  it("P17 COMPILE.MODULE FN.CALL: a module with functions gives the value of the interpreter at each key", async () => {
    // A function f with a body that reads the record at the call, and a function g that calls f. The forms call them at
    // the node, in a list op, in the step of a fold, under a name a of the call, and under a name of a loop that hides f.
    const forms: readonly ((arg: Expr, other: Expr) => Expr)[] = [
      (arg) => call("f", arg),
      (arg) => op("sum", each(axes.all, call("f", arg))),
      (arg) => fold(axes.reverse(axes.all), { s: arg }, { s: call("f", v("s")) }, v("s")),
      (_arg, other) => let_({ a: other }, call("g", v("a"))),
      (arg, other) => iterate(2, { f: arg }, { f: op("add", v("f"), other) }, v("f")),
      (arg) => call("g", call("f", arg)),
    ];
    const withFns = fc
      .tuple(program.num, program.num, program.num, fc.constantFrom("add", "subtract", "multiply", "max"), fc.constantFrom(...forms))
      .map(([body, arg, other, o, form]) => let_({ f: fn(["x"], op(o, v("x"), body)), k: other }, let_({ g: fn(["y"], call("f", op("add", v("y"), v("k")))) }, form(arg, other))));
    await fc.assert(
      fc.property(withFns, records, fc.integer({ min: -3, max: 3 }), (e, rs, a) => {
        expectSame(make(sourceOf(e)), e, rs, { a, t: "x" });
      }),
    );
  });

  it("V-077 COMPILE.MODULE: a constant in the step of a fold reads no pack of the fold", () => {
    // The long run of 2026-11-04 found this program after 116,362 runs with the seed 2144591889.
    const e = JSON.parse("{\"tag\":\"let\",\"bind\":{\"f\":{\"tag\":\"fn\",\"params\":[\"x\"],\"body\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"x\"},{\"tag\":\"fold\",\"axis\":{\"t\":\"all\"},\"init\":{\"s\":{\"tag\":\"app\",\"op\":\"if\",\"args\":[{\"tag\":\"app\",\"op\":\"any\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"all\"},\"body\":{\"tag\":\"app\",\"op\":\"and\",\"args\":[{\"tag\":\"app\",\"op\":\"and\",\"args\":[{\"tag\":\"ref\",\"path\":[\"b\"]},{\"tag\":\"app\",\"op\":\"any\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"all\"},\"body\":{\"tag\":\"ref\",\"path\":[\"b\"]}}]}]},{\"tag\":\"ref\",\"path\":[\"b\"]}]}}]},{\"tag\":\"lit\",\"value\":0},{\"tag\":\"lit\",\"value\":0}]}},\"step\":{\"s\":{\"tag\":\"app\",\"op\":\"subtract\",\"args\":[{\"tag\":\"iterate\",\"limit\":1,\"init\":{\"s\":{\"tag\":\"app\",\"op\":\"sum\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"where\",\"axis\":{\"t\":\"all\"},\"test\":{\"tag\":\"app\",\"op\":\"not\",\"args\":[{\"tag\":\"app\",\"op\":\"and\",\"args\":[{\"tag\":\"ref\",\"path\":[\"b\"]},{\"tag\":\"app\",\"op\":\"eq\",\"args\":[{\"tag\":\"ref\",\"path\":[\"s\"]},{\"tag\":\"var\",\"name\":\"t\"}]}]}]}},\"body\":{\"tag\":\"lit\",\"value\":0},\"at\":[{\"t\":\"offset\",\"d\":[1]},{\"t\":\"index\",\"i\":0}]},{\"tag\":\"lit\",\"value\":{\"strict\":true}}]}},\"step\":{\"s\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"s\"},{\"tag\":\"app\",\"op\":\"sum\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"where\",\"axis\":{\"t\":\"all\"},\"test\":{\"tag\":\"app\",\"op\":\"and\",\"args\":[{\"tag\":\"ref\",\"path\":[\"b\"]},{\"tag\":\"app\",\"op\":\"gt\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"app\",\"op\":\"if\",\"args\":[{\"tag\":\"app\",\"op\":\"eq\",\"args\":[{\"tag\":\"ref\",\"path\":[\"s\"]},{\"tag\":\"var\",\"name\":\"t\"}]},{\"tag\":\"lit\",\"value\":0},{\"tag\":\"lit\",\"value\":0}]}]}]}},\"body\":{\"tag\":\"fold\",\"axis\":{\"t\":\"all\"},\"init\":{\"s\":{\"tag\":\"lit\",\"value\":0}},\"step\":{\"s\":{\"tag\":\"app\",\"op\":\"subtract\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"var\",\"name\":\"s\"}]}},\"result\":{\"tag\":\"var\",\"name\":\"s\"}}}]}]}},\"result\":{\"tag\":\"var\",\"name\":\"s\"}},{\"tag\":\"var\",\"name\":\"s\"}]}},\"result\":{\"tag\":\"var\",\"name\":\"s\"}}]}},\"k\":{\"tag\":\"iterate\",\"limit\":0,\"init\":{\"s\":{\"tag\":\"app\",\"op\":\"sum\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"all\"},\"body\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"app\",\"op\":\"ifError\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"lit\",\"value\":0}]}]}}]}},\"step\":{\"s\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"s\"},{\"tag\":\"fold\",\"axis\":{\"t\":\"all\"},\"init\":{\"s\":{\"tag\":\"lit\",\"value\":0}},\"step\":{\"s\":{\"tag\":\"app\",\"op\":\"subtract\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"var\",\"name\":\"s\"}]}},\"result\":{\"tag\":\"var\",\"name\":\"s\"}}]}},\"result\":{\"tag\":\"var\",\"name\":\"s\"}}},\"body\":{\"tag\":\"let\",\"bind\":{\"g\":{\"tag\":\"fn\",\"params\":[\"y\"],\"body\":{\"tag\":\"call\",\"fn\":\"f\",\"args\":[{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"y\"},{\"tag\":\"var\",\"name\":\"k\"}]}]}}},\"body\":{\"tag\":\"call\",\"fn\":\"f\",\"args\":[{\"tag\":\"app\",\"op\":\"length\",\"args\":[{\"tag\":\"ref\",\"path\":[\"s\"]}]}]}}}") as Expr;
    const blank = { n: 0, w: Number.NaN, s: "", b: false };
    expect(() => {
      expectSame(make(sourceOf(e)), e, [blank, blank], { a: 0, t: "x" });
    }).not.toThrow();
    // The small form. A module with faults as values skipped each item of the sum and gave 0 at each key, with no error.
    const rs = [{ n: 1, w: 0, s: "ab", b: true }, { n: 2, w: 0, s: "x", b: false }, { n: 3, w: 0, s: "abc", b: true }];
    const small = shadowed(hard(lit(1)), hard(lit(2)), lit(5));
    expectSame(make(sourceOf(small, { ...OPTIONS, faults: "value" })), small, rs, { a: 0, t: "x" });
  });

  describe("V-094 COMPILE.MODULE: a call in the step of a fold over all the records", () => {
    // The Weekly derivation of 2026-11-05 found these programs. The argument -1 of the call is not a plain name.
    const window = app("sum", each(axes.window(-1, 0), lit(0)));
    const step = app("add", app("max", app("divide", ref("n"), lit(2)), app("abs", app("add", lit(0), app("multiply", ref("n"), lit(3))))), call("g", ref("n", [{ t: "origin" }]), lit(-1)));
    const withTest = (test: Expr): Expr => let_({ g: fn(["x", "u"], app("if", test, window, lit(0))) }, fold(axes.all, { s: lit(0) }, { s: step }, v("s")));
    // The second print kept -1 in a local of its loop, and the run read that local out of the loop.
    const loud = withTest(app("gt", v("u"), lit(0)));
    // A test with a loop has its read in the try of a key, so the free name gave an error of Vex with no throw.
    const quiet = withTest(app("gt", app("add", v("u"), app("sum", each(axes.all, lit(0)))), lit(0)));

    it("a module reads each argument in the scope of its declaration", () => {
      for (const e of [loud, quiet]) for (const options of [OPTIONS, { ...OPTIONS, faults: "value" as const }]) expect(nameFaults(sourceOf(e, options))).toStrictEqual([]);
    });

    it("a module gives the value of the interpreter at each key, also when the read is in the try of a key", () => {
      for (const e of [loud, quiet]) {
        expectSame(make(sourceOf(e)), e);
        expectSame(make(sourceOf(e, { ...OPTIONS, faults: "value" })), e, RECORDS, VARS, { ...OPTIONS, faults: "value" });
      }
    });

    it("the two checks fail on a copy of the module with a free name in the try of a key", () => {
      // The faults at `value` catch each error in the try of a key, as in a build of a user. The tests print with `throw`.
      const source = sourceOf(quiet, { ...OPTIONS, faults: "value" });
      // The fault copy puts a name with no declaration in the place of the argument -1, as the defect did.
      const fault = source.replace(/(fn\d+\(R\[o\]\["n"\], )-1(, j1\))/u, "$1b99$2");
      expect(fault).not.toBe(source);
      expect(nameFaults(fault).some((line) => line.includes("the name b99 has no declaration"))).toBe(true);
      expect(() => {
        expectSame(make(fault), quiet, RECORDS, VARS, { ...OPTIONS, faults: "value" });
      }).toThrow(/to strictly equal/u);
    });
  });

  it("P17 COMPILE.MODULE: a loop in the step of a fold gives the value of the interpreter when its name hides the name of the fold", async () => {
    // The sum has no read of the fold, so the printer moves it out of the loop. Its inner fold hides the name s of the step.
    const hidden = fc.tuple(program.num, program.num, program.num).map(([first, test, seed]) => shadowed(hard(first), hard(test), seed));
    await fc.assert(
      fc.property(hidden, records, fc.integer({ min: -3, max: 3 }), (e, rs, a) => {
        expectSame(make(sourceOf(e)), e, rs, { a, t: "x" });
      }),
    );
  });

  it("V-081 V-086 COMPILE.MODULE: a module of each combination of the modes has no read of a name without a declaration", async () => {
    // The gate reads each function of the module, so each free name of a function needs a declaration or a known global.
    const modes = fc.record<Partial<ModuleOptions>>({ faults: fc.constantFrom("value", "throw"), fuse: fc.boolean(), keys: fc.boolean() });
    await fc.assert(
      fc.property(fc.oneof(reused, program.num), modes, (e, mode) => {
        // The option keys refuses this one shape. Each other refusal fails the test.
        const m = emitModule(e, { ...OPTIONS, ...mode });
        expect(m.ok ? nameFaults(m.source) : [m.reason].filter((x) => !x.startsWith('an offset or the axis "window"'))).toStrictEqual([]);
      }),
    );
  });

  it("P17 COMPILE.MODULE: a module gives the value of the interpreter when each depth uses the names of the outer depths", async () => {
    await fc.assert(
      fc.property(reused, fc.array(record, { minLength: 1, maxLength: 4 }), fc.integer({ min: -3, max: 3 }), (e, rs, a) => {
        expectSame(make(sourceOf(e)), e, rs, { a, t: "x" });
      }),
    );
    // A fixed sample holds each form that moves code out of its scope.
    const sources = (await fc.sample(reused, { seed: 20261104, numRuns: 200 })).map((e) => sourceOf(e));
    const count = (form: RegExp): number => sources.filter((x) => form.test(x)).length;
    // A constant of the run, a column of the run, a node of the memo, a function at the start of the run, and a pack.
    expect(count(/\bconst c\d+ = /)).toBeGreaterThan(20);
    expect(count(/\bconst col\d+ = Q\(/)).toBeGreaterThan(20);
    expect(count(/\bconst m\d+ = M1?\(/)).toBeGreaterThan(5);
    expect(count(/\bconst fn\d+ = /)).toBeGreaterThan(20);
    expect(count(/\bconst pk\d+ = /)).toBeGreaterThan(5);
    // A column of a call is in the function of the call.
    expect(count(/^ {2,}const col\d+ = Q\(/m)).toBeGreaterThan(5);
  });

  it("V-080 P17 COMPILE.MODULE: one object at two places gives the value of the interpreter in a module and in tier 2", async () => {
    await fc.assert(
      fc.property(fc.oneof(reused.map(interned), arbDoubling()), fc.array(record, { minLength: 1, maxLength: 4 }), fc.integer({ min: -3, max: 3 }), (e, rs, a) => {
        expectBothTiers(e, rs, { a, t: "x" });
      }),
    );
    // A fixed sample holds programs that share objects, and programs of tier 2.
    const programs = await fc.sample(reused.map(interned), { seed: 20261104, numRuns: 100 });
    expect(programs.filter((e) => unshared(e) !== e).length).toBeGreaterThan(90);
    expect(programs.filter((e) => tiered(e, OPTIONS).tier === 2).length).toBeGreaterThan(20);
  });

  it("P17 COMPILE.MODULE.TREE: a module of a tree space gives the value of the interpreter at each key, or VEX_ERROR", async () => {
    await fc.assert(
      fc.property(fc.oneof(treeProgram.num, treeProgram.bool), trees, fc.integer({ min: -3, max: 3 }), fc.boolean(), (e, [rs, parents], a, fuse) => {
        expectSameTree(make(sourceOf(e, { ...TREE, fuse })), e, rs, parents, { a, t: "x" });
      }),
    );
    // The random trees have depth: a fixed sample has trees with a key of depth 3 or more, and trees with two roots or more.
    const sample = await fc.sample(trees, { seed: 20261024, numRuns: 200 });
    expect(sample.filter(([, p]) => p.some((_x, k) => depth(p, k) >= 3)).length).toBeGreaterThan(40);
    expect(sample.filter(([, p]) => p.filter((x) => x < 0).length >= 2).length).toBeGreaterThan(60);
    // Some parents come after their child in the key order.
    expect(sample.filter(([, p]) => p.some((x, k) => x > k)).length).toBeGreaterThan(60);
  });

  it("P17 COMPILE.MODULE.TREE.ALLOC: a module gives the value of the interpreter in a tree of each shape, in each key order", async () => {
    // Each fold stops at false or at true. A name with no stop goes on, so the rest of the walk gives its value too.
    // A step can move to the origin, so the rest of the walk prints an alias of the origin a second time (V-073).
    const stops = fc.tuple(fc.constantFrom("and", "or"), treeProgram.bool, treeProgram.num, fc.constantFrom(axes.ancestors, axes.reverse(axes.ancestors)), fc.boolean()).map(([o, test, x, a, moved]) => {
      const y = lit(o === "and");
      const value = moved ? op("sum", each(axes.children, x, [{ t: "origin" }])) : x;
      return fold(a, { y, s: lit(0) }, { y: op(o, v("y"), test), s: op("subtract", value, v("s")) }, op("if", v("y"), v("s"), lit(-1)));
    });
    await fc.assert(
      fc.property(fc.oneof(treeProgram.num, treeProgram.bool, stops), shapedTrees, fc.integer({ min: -3, max: 3 }), fc.boolean(), (e, [rs, parents], a, fuse) => {
        expectSameTree(make(sourceOf(e, { ...TREE, fuse })), e, rs, parents, { a, t: "x" });
      }),
    );
    // Each shape occurs: a chain of all the keys, a key with all the other keys as its children, and a key order with a
    // parent after its child.
    const sample = await fc.sample(shapedTrees, { seed: 20261103, numRuns: 400 });
    expect(sample.filter(([, p]) => p.length > 4 && Math.max(...p.map((_x, k) => depth(p, k))) === p.length - 1).length).toBeGreaterThan(20);
    expect(sample.filter(([, p]) => p.length > 4 && p.filter((x) => x < 0).length === 1 && new Set(p).size === 2).length).toBeGreaterThan(20);
    expect(sample.filter(([, p]) => p.some((x, k) => x > k)).length).toBeGreaterThan(100);
  });

  it("V-073 COMPILE.MODULE.EXIT: a step that moves to the origin gives its value in the rest of a walk", () => {
    // The stop prints the steps a second time. The alias of the origin in the second print must stay a new name.
    const e = fold(axes.ancestors, { y: lit(true), s: lit(0) }, { y: op("and", v("y"), ref("b")), s: op("add", v("s"), op("sum", each(axes.children, lit(1), [{ t: "origin" }]))) }, op("if", v("y"), v("s"), lit(-1)));
    const m = make(sourceOf(e, TREE));
    expectSameTree(m, e, RECORDS, [1, 2, -1]);
    expect(m.run(RECORDS, VARS, [1, 2, -1])).not.toContainEqual(m.VEX_ERROR);
  });

  it("COMPILE.MODULE.TREE.ALLOC: a chain of 5000 keys has no recursion and no limit of depth in the walk and in the order", () => {
    const count = 5000;
    const rs = Array.from({ length: count }, () => ({ n: 1, w: 1, s: "x", b: true }));
    const parents = rs.map((_r, i) => i - 1);
    const e = rec({ up: op("count", each(axes.ancestors, n)), down: op("count", each(axes.descendants, n)) });
    expect(make(sourceOf(e, TREE)).run(rs, VARS, parents)).toEqual(rs.map((_r, i) => ({ up: i, down: count - 1 - i })));
  });

  it("V-070 COMPILE.MODULE.GRAPH: a sum that overflows in an index gives the error of the interpreter", () => {
    // The long run of 2026-11-02 found this program after 299,147 runs. The sum of two values of 1e308 is not finite.
    const e = JSON.parse("{\"tag\":\"ref\",\"path\":[\"w\"],\"at\":[{\"t\":\"index\",\"i\":{\"tag\":\"app\",\"op\":\"sum\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"where\",\"axis\":{\"t\":\"all\"},\"test\":{\"tag\":\"app\",\"op\":\"and\",\"args\":[{\"tag\":\"app\",\"op\":\"not\",\"args\":[{\"tag\":\"ref\",\"path\":[\"b\"]}]},{\"tag\":\"app\",\"op\":\"or\",\"args\":[{\"tag\":\"app\",\"op\":\"gt\",\"args\":[{\"tag\":\"let\",\"bind\":{\"x\":{\"tag\":\"ref\",\"path\":[\"n\"],\"at\":[{\"t\":\"origin\"}]}},\"body\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"x\"},{\"tag\":\"lit\",\"value\":0}]}},{\"tag\":\"let\",\"bind\":{\"x\":{\"tag\":\"lit\",\"value\":0}},\"body\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"x\"},{\"tag\":\"lit\",\"value\":0}]}}]},{\"tag\":\"app\",\"op\":\"not\",\"args\":[{\"tag\":\"app\",\"op\":\"reduce\",\"args\":[{\"tag\":\"each\",\"axis\":{\"t\":\"successors\"},\"body\":{\"tag\":\"ref\",\"path\":[\"b\"]}},{\"tag\":\"lit\",\"value\":\"and\"},{\"tag\":\"lit\",\"value\":{\"domain\":\"Num\"}}]}]}]}]}},\"body\":{\"tag\":\"let\",\"bind\":{\"x\":{\"tag\":\"app\",\"op\":\"ifError\",\"args\":[{\"tag\":\"lit\",\"value\":0},{\"tag\":\"lit\",\"value\":0}]}},\"body\":{\"tag\":\"app\",\"op\":\"add\",\"args\":[{\"tag\":\"var\",\"name\":\"x\"},{\"tag\":\"ref\",\"path\":[\"w\"],\"at\":[{\"t\":\"index\",\"i\":{\"tag\":\"lit\",\"value\":0}}]}]}}}]}}]}") as Expr;
    const big = { n: -2, w: 1e308, s: "abc", b: false };
    const rs = [big, big, { n: -2, w: Number.NEGATIVE_INFINITY, s: "x", b: false }, { n: 1, w: 1, s: "", b: false }, { n: 1, w: 0, s: "abc", b: false }];
    const edges = [[], [], [], [], []];
    expect(() => {
      expectSameGraph(make(sourceOf(e, GRAPH)), e, rs, edges, { a: 0, t: "x" });
    }).not.toThrow();
  });

  it("P17 COMPILE.MODULE.GRAPH COMPILE.MODULE.REDUCE: a module of a graph space gives the value of the interpreter at each key, or VEX_ERROR", async () => {
    await fc.assert(
      fc.property(fc.oneof(graphProgram.num, graphProgram.bool), graphs, fc.integer({ min: -3, max: 3 }), fc.boolean(), (e, [rs, edges], a, fuse) => {
        expectSameGraph(make(sourceOf(e, { ...GRAPH, fuse })), e, rs, edges, { a, t: "x" });
      }),
    );
    // The random graphs have cycles, duplicate edges and edges to their own record.
    const sample = await fc.sample(graphs, { seed: 20261026, numRuns: 200 });
    expect(sample.filter(([, g]) => g.some((ends, i) => ends.includes(i))).length).toBeGreaterThan(40);
    expect(sample.filter(([, g]) => g.some((ends) => new Set(ends).size < ends.length)).length).toBeGreaterThan(40);
    expect(sample.filter(([, g]) => g.some((ends, i) => ends.some((j) => j !== i && (g[j] ?? []).includes(i)))).length).toBeGreaterThan(20);
  });

  it("P17 COMPILE.MODULE: a module gives the value of the interpreter at each key, or VEX_ERROR", async () => {
    await fc.assert(
      fc.property(fc.oneof(program.num, program.bool), records, fc.integer({ min: -3, max: 3 }), fc.constantFrom("x", "y"), fc.boolean(), (e, rs, a, t, fuse) => {
        expectSame(make(sourceOf(e, { ...OPTIONS, fuse })), e, rs, { a, t });
      }),
    );
  });
});

describe("a data limit in a module (ITERATE.LIMIT.DATA)", () => {
  const count = (a: Axis, until?: Expr): Expr => iterate(dataLimit(a), { i: lit(0) }, { i: op("add", v("i"), lit(1)) }, v("i"), until);
  const CAP = op("fill", lit(100_000), lit(0));

  it("ITERATE.LIMIT.DATA COMPILE.MODULE: a module counts the targets of an axis, as the interpreter does", () => {
    const programs = [
      count(axes.all),
      count(axes.others),
      count(axes.window(-1, 0)),
      count(axes.reverse(axes.all)),
      count(axes.where(axes.all, ref("b"))),
      count(axes.where(axes.where(axes.all, ref("b")), op("gt", n, lit(0)))),
      count(axes.list(each(axes.all, n))),
      count(axes.list(op("fill", lit(3), lit(0)))),
      count(axes.all, op("gt", v("i"), lit(1))),
      op("ifError", count(axes.all, op("gt", v("i"), lit(99))), lit(-1)),
      op("add", n, count(axes.all)),
    ];
    for (const e of programs) expectSame(make(sourceOf(e)), e, MANY);
  });

  it("ITERATE.LIMIT.DATA COMPILE.MODULE: a limit reads the field of a test, and a limit over the focus is not a constant", () => {
    // The module reads the field b only in the test of the limit, so the reads of the limit must count.
    const e = count(axes.where(axes.all, ref("b")));
    expect(sourceOf(e)).toContain('["b"]');
    // Each node has its own count of children, so one constant for all keys gives the wrong value.
    const children = count(axes.children);
    expectSameTree(make(sourceOf(children, TREE)), children, TREE_RECORDS, PARENTS, VARS, TREE);
    expect(sourceOf(count(axes.all))).not.toContain("children");
  });

  it("ITERATE.LIMIT.DATA COMPILE.MODULE: the limit reads the names outside the loop, after init", () => {
    const outer = let_({ xs: each(axes.all, n) }, iterate(dataLimit(axes.list(v("xs"))), { xs: lit(0) }, { xs: op("add", v("xs"), lit(1)) }, v("xs")));
    expectSame(make(sourceOf(outer)), outer, MANY);
    const first = iterate(dataLimit(axes.all), { i: op("divide", lit(1), op("subtract", n, n)) }, {}, v("i"));
    expectSame(make(sourceOf(first)), first, MANY);
  });

  it("ITERATE.LIMIT.ERROR COMPILE.MODULE: a module gives VEX_ERROR for each limit that is not valid", () => {
    const above = iterate(dataLimit(axes.list(op("append", CAP, op("fill", lit(1), lit(1))))), {}, {}, lit(1));
    const fits = iterate(dataLimit(axes.list(CAP)), {}, {}, lit(1));
    const item = count(axes.list(each(axes.all, op("divide", lit(1), op("subtract", n, n)))));
    const caught = op("ifError", above, lit(-1));
    for (const e of [above, fits, item, caught]) expectSame(make(sourceOf(e)), e);
  });

  it("P17 ITERATE.LIMIT.DATA COMPILE.MODULE: a module of a random program with a data limit gives the value of the interpreter", async () => {
    const limited = fc
      .tuple(fc.constantFrom<Axis>(axes.all, axes.others, axes.window(-1, 0), axes.reverse(axes.all), axes.where(axes.all, ref("b")), axes.list(each(axes.all, n)), axes.list(each(axes.all, op("divide", lit(1), n)))), program.num, program.num)
      .map(([a, init, step]) => iterate(dataLimit(a), { s: init }, { s: op("add", v("s"), step) }, v("s")));
    await fc.assert(
      fc.property(limited, records, fc.integer({ min: -3, max: 3 }), fc.constantFrom("x", "y"), fc.boolean(), (e, rs, a, t, fuse) => {
        expectSame(make(sourceOf(e, { ...OPTIONS, fuse })), e, rs, { a, t });
      }),
    );
  });
});

describe("the count of the arguments and the rounding in a module", () => {
  it("CALL.COUNT: a wrong count of arguments is an error at each key, in a module and in tier 2", () => {
    for (const e of [app("add", ref("n")), app("add", ref("n"), ref("w"), ref("w")), app("abs", ref("n"), lit(1)), app("slice", ref("s")), app("slice", ref("s"), lit(0), lit(1), lit(2))]) {
      expectBothTiers(e, MANY, VARS);
      const m = make(sourceOf(e));
      expect(m.run(structuredClone(MANY), VARS)).toStrictEqual(MANY.map(() => m.VEX_ERROR));
    }
    expectBothTiers(app("slice", ref("s"), lit(1)), MANY, VARS);
  });

  it("NUM.FLOOR-MOD NUM.ROUND-HALF-AWAY: the ops have the result of the interpreter, with negative numbers and halves", () => {
    for (const e of [app("floorMod", ref("n"), ref("w")), app("mod", ref("n"), ref("w")), app("roundHalfAway", ref("w")), app("round", ref("w"))]) {
      expectBothTiers(e, MANY, VARS);
      const m = make(sourceOf(e));
      // The records have rows with a value, so the two tiers do not agree on errors only.
      expect(m.run(structuredClone(MANY), VARS).some((x) => typeof x === "number")).toBe(true);
    }
  });
});

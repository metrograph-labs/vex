/**
 * The fields of a record state in names (COMPILE.MODULE.FIELDS). The programs give the values of the interpreter (P17).
 * The rule also has tests on lines of code, because these tests can reach each case of the rule.
 */
import { app, axes, defineDomain, evaluate, fold, lit, ref, space, v, vexList, type AnyDomain, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { parse, parseExpressionAt } from "acorn";
import { describe, expect, it, vi } from "vitest";
import { fieldStates } from "./module-fields.ts";
import { emitModule, type ModuleOptions } from "./module.ts";

// The tests count the calls of the parser. Each call still gives its tree.
vi.mock("acorn", { spy: true });

interface Range {
  readonly lo: number;
  readonly hi: number;
}

/** A domain of a record with a check that reads its fields. A range with an invalid number is not a value. */
const RangeDomain = defineDomain({
  name: "Range",
  size: "fixed",
  is: (u: unknown): u is Range => typeof u === "object" && u !== null && Object.keys(u).length === 2 && typeof (u as Partial<Range>).lo === "number" && typeof (u as Partial<Range>).hi === "number",
  valid: (r: Range): boolean => !Number.isNaN(r.lo) && r.hi < 1000,
  ops: {
    low: { fn: (r: Range): number => r.lo, params: [], returns: "number" },
    high: { fn: (r: Range): number => r.hi, params: [], returns: "number" },
    hull: { fn: (r: Range, q: Range): Range => ({ lo: q.lo < r.lo ? q.lo : r.lo, hi: q.hi > r.hi ? q.hi : r.hi }), params: ["domain"], returns: "domain" },
    swap: { fn: (r: Range): Range => ({ lo: r.hi, hi: r.lo }), params: [], returns: "domain" },
    until: { fn: (r: Range, q: Range): Range => ({ lo: r.lo, hi: q.hi }), params: ["domain"], returns: "domain" },
    wide: { fn: (r: Range): boolean => r.hi - r.lo > 2, params: [], returns: "boolean" },
  },
  samples: (): readonly Range[] => [{ lo: 0, hi: 1 }, { lo: -2, hi: 5 }],
}) as AnyDomain;

/** The range with a check in three parts. The first part reads the two fields, so a step that sets one field keeps two parts. */
const PartsDomain = defineDomain({
  name: "Parts",
  size: "fixed",
  is: (u: unknown): u is Range => typeof u === "object" && u !== null && Object.keys(u).length === 2 && typeof (u as Partial<Range>).lo === "number" && typeof (u as Partial<Range>).hi === "number",
  valid: (r: Range): boolean => (r.lo > 0 || r.hi > 0) && r.lo < 1000 && r.hi < 1000,
  ops: {
    low: { fn: (r: Range): number => r.lo, params: [], returns: "number" },
    high: { fn: (r: Range): number => r.hi, params: [], returns: "number" },
    until: { fn: (r: Range, b: number): Range => ({ lo: r.lo, hi: b }), params: ["number"], returns: "domain" },
    from: { fn: (r: Range, a: number): Range => ({ lo: a, hi: r.hi }), params: ["number"], returns: "domain" },
    both: { fn: (r: Range, a: number): Range => ({ lo: a, hi: r.lo }), params: ["number"], returns: "domain" },
  },
  samples: (): readonly Range[] => [{ lo: 0, hi: 1 }, { lo: 2, hi: 5 }],
}) as AnyDomain;

/** A domain of the numbers with the op that makes a range of `PartsDomain`. */
const SpanDomain = defineDomain({
  name: "Span",
  is: (u: unknown): u is number => typeof u === "number",
  primitive: "number",
  ops: { span: { fn: (a: number, b: number): Range => ({ lo: a, hi: b }), params: ["number"], returns: "domain:Parts" } },
}) as AnyDomain;

/** The options of a build. A test gives `faults` for its own form, because the setup of the tests has the default `throw`. */
const OPTIONS: ModuleOptions = { faults: "value", domains: [NumDomain, BoolDomain, RangeDomain], schema: { fields: { r: "domain:Range", rs: { list: "domain:Range" } } } };
/** This function gives a record: the first value of the state and the list of the fold. */
const rowOf = (r: Range, ...rs: readonly Range[]): object => ({ r, rs: vexList(rs.map((x, i) => ({ key: String(i), result: { ok: true, value: x } }))) });
const RECORDS = [rowOf({ lo: 3, hi: 4 }, { lo: 1, hi: 2 }, { lo: -4, hi: 9 }, { lo: 0, hi: 30 }), rowOf({ lo: 1, hi: 0 }, { lo: 0, hi: 2 }, { lo: 5, hi: 6 }), rowOf({ lo: 7, hi: 8 })];

/** This function gives the values of a module, with each error as the text `error`. */
function valuesOf(e: Expr, options: ModuleOptions, records: readonly unknown[]): { readonly source: string; readonly values: readonly unknown[] } {
  const m = emitModule(e, options);
  if (!m.ok) throw new Error(m.reason);
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
  const { run, VEX_ERROR } = new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as { readonly run: (records: unknown, vars: unknown) => readonly unknown[]; readonly VEX_ERROR: unknown };
  return { source: m.source, values: run(structuredClone(records), {}).map((x) => (x === VEX_ERROR ? "error" : x)) };
}

/** This function compares the module of a program with the interpreter at each key, with fuse true and fuse false (P17). It gives the fused text. */
function expectSame(e: Expr, records: readonly unknown[] = RECORDS, options: ModuleOptions = OPTIONS): string {
  const s = space.array(records);
  const expected = s.keys.map((origin) => evaluate(e, { space: s, origin, vars: {}, domains: options.domains ?? [] })).map((r) => (r.ok ? r.value : "error"));
  const fused = valuesOf(e, options, records);
  expect(fused.values).toStrictEqual(expected);
  for (const more of [{ fuse: false }, { faults: "throw" }] as const) {
    const other = valuesOf(e, { ...options, ...more }, records);
    expect(other.values).toStrictEqual(expected);
    // An op prints at its call only with fusion and with faults at `value`, so the other two forms keep the record.
    expect(other.source).not.toMatch(NAMES);
  }
  return fused.source;
}

/** The declaration of the fields of a state in names. */
const NAMES = /let \{ lo: l(\d+)_lo, hi: l\1_hi \} = /;

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const s = v("s");
const q = v("q");
/** A fold over the list of the record, with the range `s` as its state and the item `q`. */
const folded = (step: Expr, result: Expr): Expr => fold(axes.list(ref("rs")), { s: ref("r") }, { s: step }, result, undefined, ["q"]);
const size = op("subtract", op("high", s), op("low", s));

describe("COMPILE.MODULE.FIELDS: the programs", () => {
  it("COMPILE.MODULE.FIELDS: a fold with a record state makes no record for a step", () => {
    const text = expectSame(folded(op("hull", s, q), size));
    expect(text).toMatch(NAMES);
    // The only record of the state is the value of the input.
    expect(text.slice(text.search(NAMES)).split("\n").slice(1).join("\n")).not.toMatch(/\{ ?lo:/);
  });

  it("COMPILE.MODULE.FIELDS: a step reads each field before it changes one", () => {
    expect(expectSame(folded(op("swap", s), size))).toMatch(NAMES);
  });

  it("COMPILE.MODULE.FIELDS: a field that a step keeps has no assignment", () => {
    const text = expectSame(folded(op("until", s, q), size));
    expect(text).toMatch(NAMES);
    expect(text).not.toMatch(/_lo = /);
  });

  it("COMPILE.MODULE.FIELDS: a step with two ways can keep the state, take another record or make one", () => {
    const wide = op("wide", q);
    for (const step of [op("if", wide, op("hull", s, q), s), op("if", wide, op("hull", s, q), q), op("if", op("gt", op("low", q), lit(0)), q, op("if", op("wide", s), op("until", s, q), op("swap", s)))]) expect(expectSame(folded(step, op("high", s)))).toMatch(NAMES);
  });

  it("COMPILE.MODULE.FIELDS: a step that fails its check is an error", () => {
    const records = [...RECORDS, rowOf({ lo: 1, hi: 2 }, { lo: 5, hi: 2000 }), rowOf({ lo: 1, hi: 2 }, { lo: 5, hi: 2000 }, { lo: 6, hi: 40 })];
    expect(expectSame(folded(op("until", s, q), size), records)).toMatch(NAMES);
    expect(expectSame(op("ifError", folded(op("until", s, q), size), lit(-1)), records)).toMatch(NAMES);
    // A step that catches the error sets the state at two places, so the state stays a record.
    expect(expectSame(folded(op("ifError", op("until", s, q), s), size), records)).not.toMatch(NAMES);
  });

  it("COMPILE.MODULE.FIELDS: a state that is the result, or that only takes other records, stays a record", () => {
    expect(expectSame(folded(op("hull", s, q), s))).not.toMatch(NAMES);
    expect(expectSame(folded(q, size))).not.toMatch(NAMES);
  });

  it("COMPILE.MODULE.FIELDS: random folds give the values of the interpreter", async () => {
    const end = fc.oneof(fc.integer({ min: -5, max: 5 }), fc.constantFrom(-0, 0.5, 999, 1000, 2000));
    const step: fc.Arbitrary<Expr> = fc.letrec<{ step: Expr }>((tie) => ({
      step: fc.oneof(
        { depthSize: "small" },
        fc.constantFrom(s, q, op("hull", s, q), op("hull", q, s), op("swap", s), op("until", s, q), op("until", q, s)),
        fc.tuple(fc.constantFrom(op("wide", s), op("wide", q)), tie("step"), tie("step")).map(([test, yes, no]) => op("if", test, yes, no)),
      ),
    })).step;
    const range = fc.record({ lo: end, hi: end });
    const rows = fc.array(fc.tuple(range, fc.array(range, { maxLength: 4 })).map(([r, rs]) => rowOf(r, ...rs)), { minLength: 1, maxLength: 3 });
    let named = 0;
    await fc.assert(fc.property(step, rows, (x, records) => {
      if (NAMES.test(expectSame(folded(x, size), records))) named++;
      expectSame(folded(op("ifError", x, s), size), records);
    }), { numRuns: 200 });
    // The rule changes a large part of the programs.
    expect(named).toBeGreaterThan(50);
  });
});

/** This function gives a clean list of numbers of the input. */
const list = (xs: readonly number[]): object => vexList(xs.map((x, i) => ({ key: String(i), result: { ok: true, value: x } })));
/** This function gives the line that tests each part of the check. */
const whole = (a: string, b: string): string => `    if (!((${a} > 0 || ${b} > 0) && ${a} < 9 && ${b} < 9)) F();`;

describe("COMPILE.MODULE.FIELDS.HELD: the check of a state", () => {
  const partsOptions: ModuleOptions = { ...OPTIONS, domains: [NumDomain, BoolDomain, SpanDomain, PartsDomain], schema: { fields: { r: "domain:Parts", a: "number", xs: { list: "number" } } } };
  /** This function gives a fold whose first value is the result of an op, or a value of the input. */
  const heldFold = (first: Expr, step: Expr): Expr => fold(axes.list(ref("xs")), { s: first }, { s: step }, op("subtract", op("high", s), op("low", s)), undefined, ["q"]);
  const spanned = op("span", ref("a"), lit(1));

  it("COMPILE.MODULE.FIELDS.HELD: a program tests the changed field, and a value of the input keeps the whole test", () => {
    const records = [{ r: { lo: 1, hi: 2 }, a: 1, xs: list([1, 2, -5, 3]) }, { r: { lo: -3, hi: 2 }, a: -1, xs: list([4, -1]) }, { r: { lo: 5, hi: 2 }, a: 2000, xs: list([]) }, { r: { lo: 5, hi: 2 }, a: 20, xs: list([999, 1000]) }];
    const text = expectSame(heldFold(spanned, op("until", s, q)), records, partsOptions);
    expect(text).toMatch(/if \(!\(\(l\d+_lo > 0 \|\| n\d+_hi > 0\) && n\d+_hi < 1000\)\) F\(\);/);
    const input = expectSame(heldFold(ref("r"), op("until", s, q)), records, partsOptions);
    expect(input).toMatch(/if \(!\(\(l\d+_lo > 0 \|\| n\d+_hi > 0\) && l\d+_lo < 1000 && n\d+_hi < 1000\)\) F\(\);/);
  });

  it("COMPILE.MODULE.FIELDS.HELD: random folds give the values of the interpreter, with fuse true and fuse false", async () => {
    const end = fc.constantFrom(-2, -1, 0, 1, 2, 998, 999, 1000, 1001);
    const single = fc.constantFrom(op("until", s, q), op("until", s, q), op("from", s, q), op("from", s, q), op("both", s, q), op("span", q, q), op("until", s, op("low", s)), s);
    const step = fc.oneof(single, fc.tuple(single, single).map(([yes, no]) => op("if", op("gt", op("high", s), q), yes, no)));
    const rows = fc.array(fc.record({ r: fc.record({ lo: end, hi: end }), a: end, xs: fc.array(end, { maxLength: 5 }).map(list) }), { minLength: 1, maxLength: 3 });
    let held = 0;
    await fc.assert(fc.property(step, fc.constantFrom(spanned, ref("r")), rows, (x, first, records) => {
      if (/if \(!\((?:\([^()]*\) && )?[nl]\d+_(?:lo|hi) < 1000\)\) F/.test(expectSame(heldFold(first, x), records, partsOptions))) held++;
    }), { numRuns: 300 });
    expect(held).toBeGreaterThan(10);
  });
});

/** The check of a domain with the fields `a` and `b`. */
const CHECKED = ["k_domain_P", "const k_domain_P = (x) => ((x.a > 0 && x.b.c !== x.a) ? x : F());"] as const;
const DECLS = new Map<string, string>([CHECKED, ["k_value", "const k_value = (x) => (x === undefined ? F() : x);"]]);

/** This function gives the lines of a loop with one step and one read. */
const loopOf = (step: string, read = "use(l1.a, l1.b);", init = "G(c1)"): readonly string[] => [`  let l1 = ${init};`, "  for (let i = 0; i < n; i++) {", `    l1 = ${step};`, "  }", `  ${read}`];

/** The lines of a first value that passed the check of the domain, as the printer writes a constant of the run. */
const PASSED = ["  const c1 = T(() => k_domain_P(op_1(0)));"];

/** This function gives the lines of the step after the rule. */
const stepOf = (step: string, decls: ReadonlyMap<string, string> = DECLS): readonly string[] => {
  const out = fieldStates(decls, loopOf(step));
  expect(out.slice(0, 2)).toStrictEqual(["  let { a: l1_a, b: l1_b } = G(c1);", "  for (let i = 0; i < n; i++) {"]);
  expect(out.slice(-2)).toStrictEqual(["  }", "  use(l1_a, l1_b);"]);
  return out.slice(2, -2);
};

/** This function gives the test of the check with two names. */
const failed = (a: string, b: string): string => `if (!(${a} > 0 && ${b}.c !== ${a})) F();`;

/** This function gives the lines of a block with one state. */
const stateOf = (name: string): readonly string[] => [`    let ${name} = G(c1);`, `    ${name} = k_domain_P({ a: ${name}.b, b: ${name}.b });`, `    use(${name}.a);`];

/** This function gives the lines of `stateOf` after the rule, for the digits of a name. */
const namedOf = (name: string): readonly string[] => [`    let { a: l${name}_a, b: l${name}_b } = G(c1);`, `    const n${name}_a = l${name}_b;`, `    ${failed(`n${name}_a`, `l${name}_b`)}`, `    l${name}_a = n${name}_a;`, `    use(l${name}_a);`];

/** This function gives the lines with a test after the rule, for a check with the test `body`. */
const partsLeft = (body: string): readonly string[] => fieldStates(new Map([["k_domain_P", `const k_domain_P = (x) => ((${body}) ? x : F());`]]), [...PASSED, ...loopOf("k_domain_P({ a: l1.a, b: y2.b })")]).filter((x) => x.includes("F()"));

describe("COMPILE.MODULE.FIELDS: the lines", () => {
  it("COMPILE.MODULE.FIELDS: a new record sets its fields after its check", () => {
    expect(stepOf("k_domain_P(({ a: l1.b, b: l1.a + y2.a }))")).toStrictEqual(["    const n1_a = l1_b;", "    const n1_b = l1_a + y2.a;", `    ${failed("n1_a", "n1_b")}`, "    l1_a = n1_a;", "    l1_b = n1_b;"]);
    // A field that keeps its value has no new name.
    expect(stepOf("k_domain_P(k_value({ a: l1.a, b: y2.b }))")).toStrictEqual(["    const n1_b = y2.b;", `    ${failed("l1_a", "n1_b")}`, "    l1_b = n1_b;"]);
  });

  it("COMPILE.MODULE.FIELDS: the names have the order of the fields of the first record", () => {
    expect(fieldStates(DECLS, loopOf("k_domain_P({ b: y2.b, a: l1.a })"))).toStrictEqual([
      "  let { b: l1_b, a: l1_a } = G(c1);",
      "  for (let i = 0; i < n; i++) {",
      "    const n1_b = y2.b;",
      `    ${failed("l1_a", "n1_b")}`,
      "    l1_b = n1_b;",
      "  }",
      "  use(l1_a, l1_b);",
    ]);
  });

  it("COMPILE.MODULE.FIELDS: a text keeps its characters, and a field with the name of the state stays", () => {
    expect(stepOf('k_domain_P({ a: f("l1.a", l1.a), b: y2.l1.a + g(...l1.b) })')).toStrictEqual(['    const n1_a = f("l1.a", l1_a);', "    const n1_b = y2.l1.a + g(...l1_b);", `    ${failed("n1_a", "n1_b")}`, "    l1_a = n1_a;", "    l1_b = n1_b;"]);
  });

  it("COMPILE.MODULE.FIELDS: a step with ways prints a block for each way", () => {
    expect(stepOf("l1.a > 1 ? k_domain_P({ a: 1, b: l1.b }) : k_domain_P(k_value(p ? y2 : l1))")).toStrictEqual([
      "    if (l1_a > 1) {",
      "      const n1_a = 1;",
      `      ${failed("n1_a", "l1_b")}`,
      "      l1_a = n1_a;",
      "    } else {",
      "      if (p) {",
      "        k_value(y2);",
      "        k_domain_P(y2);",
      "        l1_a = y2.a;",
      "        l1_b = y2.b;",
      "      } else {",
      `        ${failed("l1_a", "l1_b")}`,
      "      }",
      "    }",
    ]);
  });

  it("COMPILE.MODULE.FIELDS: records with the fields in two orders set the same names", () => {
    expect(stepOf("p ? k_domain_P({ a: 1, b: 2 }) : k_domain_P({ b: 3, a: 4 })")).toStrictEqual([
      "    if (p) {",
      "      const n1_a = 1;",
      "      const n1_b = 2;",
      `      ${failed("n1_a", "n1_b")}`,
      "      l1_a = n1_a;",
      "      l1_b = n1_b;",
      "    } else {",
      "      const n1_b = 3;",
      "      const n1_a = 4;",
      `      ${failed("n1_a", "n1_b")}`,
      "      l1_a = n1_a;",
      "      l1_b = n1_b;",
      "    }",
    ]);
  });

  it("COMPILE.MODULE.FIELDS: each state of the lines has its own names, and the lines after its block stay", () => {
    const out = fieldStates(DECLS, ["  {", ...stateOf("l1"), "  }", "  use(l1.a);", "  {", ...stateOf("l23"), "  }"]);
    expect(out).toStrictEqual(["  {", ...namedOf("1"), "  }", "  use(l1.a);", "  {", ...namedOf("23"), "  }"]);
  });

  it("COMPILE.MODULE.FIELDS.HELD: a state that passed its check tests only the parts that read a changed field", () => {
    const decls = new Map([["k_domain_P", "const k_domain_P = (x) => (((x.a > 0 || x.b > 0) && x.a < 9 && x.b < 9) ? x : F());"]]);
    const checkOf = (code: string, first: readonly string[] = PASSED, init = "G(c1)"): readonly string[] => fieldStates(decls, [...first, ...loopOf(code, undefined, init)]).filter((x) => x.includes("F()"));
    // The part that joins its tests with || keeps its parentheses.
    expect(checkOf("k_domain_P({ a: l1.a, b: y2.b })")).toStrictEqual(["    if (!((l1_a > 0 || n1_b > 0) && n1_b < 9)) F();"]);
    expect(checkOf("k_domain_P({ a: y2.b, b: l1.a })")).toStrictEqual([whole("n1_a", "n1_b")]);
    // A step that keeps each field has nothing to check.
    expect(checkOf("p ? k_domain_P({ a: 1, b: 2 }) : k_domain_P(l1)")).toStrictEqual([whole("n1_a", "n1_b").replace("    ", "      ")]);
    // A first value with no proof of the check keeps the whole test. The name of a constant can hold the error sentinel.
    const kept = [whole("l1_a", "n1_b")];
    for (const [first, init] of [[[], "G(c1)"], [["  const c1 = T(() => op_1(0));"], "G(c1)"], [["  const c1 = T(() => { return k_domain_P(op_1(0)); });"], "G(c1)"], [["  const c1 = {"], "G(c1)"], [["  const c1 = T(() => k_domain_Q(op_1(0)));"], "G(c1)"], [PASSED, "R[0].r"], [PASSED, "c1"], [PASSED, "T(() => k_domain_P(y2))"], [PASSED, "f(c1)"], [PASSED, "G(c1, 1)"], [PASSED, "o.G(c1)"]] as const) expect(checkOf("k_domain_P({ a: l1.a, b: y2.b })", first, init)).toStrictEqual(kept);
    for (const init of ["k_domain_P(y2)", "k_value(k_domain_P(y2))"]) expect(checkOf("k_domain_P({ a: l1.a, b: y2.b })", PASSED, init)).toHaveLength(1);
    for (const init of ["k_domain_P(y2)", "k_value(k_domain_P(y2))"]) expect(checkOf("k_domain_P({ a: l1.a, b: y2.b })", PASSED, init)).not.toStrictEqual(kept);
  });

  it("COMPILE.MODULE.FIELDS.HELD: a step that sets the state with no check of the domain keeps the whole test", () => {
    const decls = new Map([...DECLS, ["k_domain_Q", "const k_domain_Q = (x) => ((x.a > 5 && x.b > 5) ? x : F());"]]);
    // The second way has the check Q and not the check P, so no check holds at each step.
    const out = fieldStates(decls, [...PASSED, ...loopOf("p ? k_domain_P({ a: l1.a, b: 2 }) : k_domain_Q({ a: 1, b: l1.b })")]);
    expect(out.filter((x) => x.includes("F()"))).toStrictEqual([`      ${failed("l1_a", "n1_b")}`, "      if (!(n1_a > 5 && l1_b > 5)) F();"]);
  });

  const step = "k_domain_P({ a: l1.a + 1, b: 2 })";

  it("COMPILE.MODULE.FIELDS: the rule parses no expression, because the first run of a parser is a large part of a small print", () => {
    vi.mocked(parseExpressionAt).mockClear();
    vi.mocked(parse).mockClear();
    const decls = new Map([["k_domain_P", "const k_domain_P = (x) => ((x.a > 0 && (x.b < 9 || x.b > 20)) ? x : F());"]]);
    const lines = [...PASSED, ...loopOf(`l1.a > 1 ? ${step} : y2`)];
    expect(fieldStates(decls, lines)).not.toStrictEqual(lines);
    for (const other of ["l1 + 1", "k_number(l1 + f(2))", "op_1({ a: 1, b: 2 })"]) expect(fieldStates(decls, loopOf(other))).toStrictEqual(loopOf(other));
    expect(parseExpressionAt).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });

  it("COMPILE.MODULE.FIELDS: a step has the same parts as in the tree of a parser", () => {
    // A choice in the test, in the first way and in the second way. The names of the ways are in the text of the rule.
    const block = (code: string): string => stepOf(code).map((x) => x.trim()).filter((x) => !x.includes("F()") && !x.startsWith("const ") && !/^l1_. = /.test(x)).join(" ");
    expect(block(`p ? q ? ${step} : l1 : r ? l1 : ${step}`)).toBe("if (p) { if (q) { } else { } } else { if (r) { } else { } }");
    expect(block(`p ? (q ? r ? l1 : ${step} : l1) : l1`)).toBe("if (p) { if (q) { if (r) { } else { } } else { } } else { }");
    expect(block(`(p ? q : r) ? ${step} : l1`)).toBe("if (p ? q : r) { } else { }");
    expect(block(`f(p ? 1 : 2) ? ${step} : l1`)).toBe("if (f(p ? 1 : 2)) { } else { }");
    // A text and a record in a value can have the signs of the rule.
    expect(stepOf('k_domain_P({ a: f(" ? , : }", { a: 1 }), b: [1, 2][0] })').slice(0, 2)).toStrictEqual(['    const n1_a = f(" ? , : }", { a: 1 });', "    const n1_b = [1, 2][0];"]);
    // A value with a choice or a function stays in its field.
    expect(stepOf("k_domain_P({ a: p ? 1 : 2, b: g((x) => x) })").slice(0, 2)).toStrictEqual(["    const n1_a = p ? 1 : 2;", "    const n1_b = g((x) => x);"]);
    // Two parentheses beside each other are not one pair.
    expect(stepOf("k_domain_P({ a: (p) + (q), b: ((q)) })").slice(0, 2)).toStrictEqual(["    const n1_a = (p) + (q);", "    const n1_b = q;"]);
  });

  it("COMPILE.MODULE.FIELDS.HELD: a part keeps its parentheses when a sign in it binds less than &&", () => {
    expect(partsLeft("x.a > 0 && (x.b > 0 || x.a > 1) && (x.b < 9 && x.a < 9)")).toStrictEqual(["    if (!((n1_b > 0 || l1_a > 1) && n1_b < 9)) F();"]);
    expect(partsLeft("x.a > 0 && (x.b ?? x.a)")).toStrictEqual(["    if (!((n1_b ?? l1_a))) F();"]);
    expect(partsLeft("x.a > 0 && (x.b ? x.a : false)")).toStrictEqual(["    if (!((n1_b ? l1_a : false))) F();"]);
  });

  it("COMPILE.MODULE.FIELDS: another use of the state stops the rule", () => {
    expect(fieldStates(DECLS, loopOf(step))).not.toStrictEqual(loopOf(step));
    for (const read of ["use(l1);", "use([...l1]);", "use(l1?.a);", "use(l1.c);", "l1 = y2;", "use(`${l1}`);", "return l1;", "use({ l1: 0 });"]) expect(fieldStates(DECLS, loopOf(step, read))).toStrictEqual(loopOf(step, read));
    for (const other of ["k_domain_P({ a: l1, b: 2 })", "k_domain_P({ a: l1.c, b: 2 })", `l1 ? ${step} : y2`, `l1.c ? ${step} : y2`, `p ? ${step} : k_domain_P({ a: l1, b: 2 })`]) expect(fieldStates(DECLS, loopOf(other))).toStrictEqual(loopOf(other));
  });

  it("COMPILE.MODULE.FIELDS: another form of a step stops the rule", () => {
    for (const other of [
      "y2",
      "k_domain_P(y2)",
      "{ a: 1, b: 2 }",
      "k_value({ a: 1, b: 2 })",
      "op_1({ a: 1, b: 2 })",
      "o.k_domain_P({ a: 1, b: 2 })",
      "k_domain_P({ a: 1, b: 2 }, 1)",
      "k_domain_P()",
      "{ a: 1, b: 2 }.c",
      "true ? l1 : { a: 1, b: 2 }.c",
      `p ? ${step} : this`,
      `p ? ${step} : null`,
      `p ? ${step} : 1`,
      `p ? ${step} : f({})(y2)`,
      "() => ({ a: 1, b: 2 })",
      "y2 = { a: 1, b: 2 }",
      "k_domain_P({ a: 1, b: (2, 3) })",
      "k_domain_P({ a: 1, b })",
      "k_domain_P({ a: 1, b: 2 }); f()",
      "k_domain_P([{ a: 1, b: 2 }])",
      "k_domain_P({ ...y2, a: 1, b: 2 })",
      "k_domain_P({ [a]: 1, b: 2 })",
      'k_domain_P({ "a": 1, b: 2 })',
      "k_domain_P({ a() { return 1; }, b: 2 })",
      "k_domain_P({ get a() { return 1; }, b: 2 })",
      "k_domain_P({ a: 1, a: 2, b: 2 })",
      "k_domain_P({ a: 1, b: 2, __proto__: y2 })",
      "k_domain_P({ a: 1, b: 2, $c: 3 })",
      "k_domain_P({ a: 1 })",
      "k_domain_Q({ a: 1, b: 2 })",
      `p ? ${step} : f({})`,
      `p ? f({}) : ${step}`,
      `p ? ${step} : k_domain_P({ a: 1, b: 2, c: 3 })`,
      `p ? ${step} : k_domain_P({ a: 1, c: 3 })`,
      `p ? ${step} : { a: 1, b: 2 }`,
      `p ? ${step} : k_domain_Q(y2)`,
    ]) expect(fieldStates(DECLS, loopOf(other))).toStrictEqual(loopOf(other));
  });

  it("COMPILE.MODULE.FIELDS: a check with another form stops the rule", () => {
    for (const check of ["(v_1(x) ? x : F())", "((x.a > 0 && f(x)) ? x : F())", "((x.c > 0) ? x : F())", "((p) ? x : F())", "((x.a.every((y) => y > 0)) ? x : F())", "((x.a > 0) ? x : H())"]) {
      const decls = new Map([["k_domain_P", `const k_domain_P = (x) => ${check};`]]);
      expect(fieldStates(decls, loopOf(step))).toStrictEqual(loopOf(step));
    }
  });

  it("COMPILE.MODULE.FIELDS: a declaration with another form stops the rule", () => {
    for (const first of ["  let l1;", "  const l1 = G(c1);", "  let l1 = G(() => {", "  let k1 = G(c1);", '  f("let l1 = 0;");']) {
      const lines = [first, ...loopOf(step).slice(1)];
      expect(fieldStates(DECLS, lines)).toStrictEqual(lines);
    }
    // A state with no step, and a step on more than one line.
    for (const lines of [["  let l1 = G(c1);", "  use(l1.a);"], ["  let l1 = G(c1);", "  l1 = f(() => {", "    return { a: 1 };", "  });"], ["  let l1 = G(c1);", `  l1 = ${step};`, `  l1 = ${step};`]]) expect(fieldStates(DECLS, lines)).toStrictEqual(lines);
  });
});

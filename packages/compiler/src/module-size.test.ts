/**
 * The smaller form of a module (COMPILE.MODULE.SIZE). Each rule has a program that shows it and a program where it must
 * not fire. Each program gives the values of the interpreter (P17). The functions of the last pass also have tests on
 * lines of code, because these tests can reach each case of a rule.
 */
import { app, axes, call, defineDomain, each, evaluate, fn, fold, isVexList, let_, lit, rec, ref, space, v, vexList, type AnyDomain, type Axis, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { NODE_SCHEMA, NODE_SHAPE, SHAPE_DOMAINS } from "../../pilots/src/ireko-shapes.ts";
import { propertyTimeout } from "../../testkit/src/fc-timeout.ts";
import { emitModule, emitSheetModule, type Emitted, type ModuleOptions } from "./module.ts";
import type * as Module from "./module.ts";
import { codeOf } from "./module-lines.ts";
import { aliases, copies, deadConstants, deadKeys, heldOnce, inlineOps, keepsLength, literals, liveDecls, onceCells, onceColumns, stores, tidy, tidyLines, type Tidied } from "./module-tidy.ts";

interface Span {
  readonly lo: number;
  readonly hi: number;
}

/** A domain with ops that have no inline form of the printer. */
const SpanDomain = defineDomain({
  name: "Span",
  is: (u: unknown): u is Span => typeof u === "object" && u !== null && typeof (u as Partial<Span>).lo === "number" && typeof (u as Partial<Span>).hi === "number",
  ops: {
    size: { fn: (i: Span): number => i.hi - i.lo, returns: "number" },
    twice: { fn: (i: Span): number => i.hi - i.lo + (i.hi - i.lo), returns: "number" },
    fails: { fn: (i: Span): number => (i.hi > 1 ? Number.NaN : i.lo), returns: "number" },
    grown: { fn: (i: Span, d: number): Span => ({ lo: i.lo - d, hi: i.hi + d }), params: ["number"], returns: "domain" },
  },
  samples: (): readonly Span[] => [{ lo: 0, hi: 1 }, { lo: -2, hi: 5 }],
}) as AnyDomain;

const SCHEMA = { fields: { n: "number", w: "number", b: "boolean", xs: { list: "number" } }, vars: { t: "boolean" } } as const;
const OPTIONS: ModuleOptions = { domains: [NumDomain, BoolDomain, TextDomain], schema: SCHEMA };
const SPANS: ModuleOptions = { domains: [NumDomain, SpanDomain], schema: { fields: { iv: "domain:Span", n: "number" } } };

/** This function gives the text of the run of a source, with no helper. */
const runOf = (source: string): string => source.slice(source.indexOf("export function run"));

type Run = (records: unknown, vars: unknown) => readonly unknown[];
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
}

/** This function makes the module of a source with `new Function`, as a build loads it. */
function make(source: string): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as Loaded;
}

/** This function gives the source of a module, and fails the test for a program that cannot be a module. */
function sourceOf(m: Emitted): string {
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function gives a value of the interpreter in the form of a module: an error item has the error `VEX_ERROR`. */
function asModule(value: unknown, error: unknown): unknown {
  if (isVexList(value)) return { kind: "vex.list", items: value.items.map((x) => ({ key: x.key, result: x.result.ok ? { ok: true, value: asModule(x.result.value, error) } : { ok: false, error } })) };
  return value;
}

/** This function gives a list of the input. An item with the value `undefined` is an error item. */
const input = (...values: (number | undefined)[]): object => ({
  kind: "vex.list",
  items: values.map((x, i) => (x === undefined ? { key: String(i), result: { ok: false, error: { code: "#N/A", kind: "missing-field", message: "no value", path: [] } } } : { key: String(i), result: { ok: true, value: x } })),
});

const RECORDS = [
  { n: 3, w: 1, b: true, xs: input(3, 0, 2) },
  { n: -1, w: 0, b: false, xs: input(5, undefined, -1) },
  { n: 0, w: 2, b: true, xs: input() },
  { n: 2, w: -1, b: false, xs: input(undefined) },
];
const SPAN_RECORDS = [
  { iv: { lo: 0, hi: 1 }, n: 3 },
  { iv: { lo: 2, hi: 5 }, n: -1 },
];
const VARS = { t: true };

/** This function compares the module of a program with the interpreter at each key, with fuse true and fuse false (P17). */
function expectSame(e: Expr, options: ModuleOptions = OPTIONS, records: readonly unknown[] = RECORDS): string {
  const s = space.array(records);
  const results = s.keys.map((origin) => evaluate(e, { space: s, origin, vars: VARS, domains: options.domains ?? [] }));
  const small = sourceOf(emitModule(e, options));
  for (const source of [small, sourceOf(emitModule(e, { ...options, fuse: false }))]) {
    const m = make(source);
    expect(m.run(structuredClone(records), VARS)).toStrictEqual(results.map((r) => (r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR)));
  }
  return small;
}

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const n = ref("n");
const w = ref("w");
const one = op("fill", lit(1), n);
const EMPTY = lit(vexList([]));
/** A `fill` with no items and a value that cannot fail. */
const NOTHING = op("fill", lit(0), op("add", lit(1), lit(2)));
/** A `fill` with no items and a value that fails at each key. */
const FAILS = op("fill", lit(0), op("divide", lit(1), lit(0)));
/** A `fill` with no items and a value that fails at the key with `w` 0. */
const FAILS_AT_KEY = op("fill", lit(0), op("divide", n, w));
const y = v("y");
/** A `flat` over a list, where each item gives `yes` or `no`. The fused loop prints this `if` as a statement. */
const branches = (yes: Expr, no: Expr, ...rest: Expr[]): Expr => op("flat", each(axes.list(ref("xs")), op("if", op("gt", y, lit(0)), yes, no), undefined, ["y"]), ...rest);
/** One item for each positive item of the list, or the items of `other`. */
const orElse = (other: Expr): Expr => branches(op("fill", lit(1), y), other);

describe("COMPILE.MODULE.SIZE.FILL: a fill with no items", () => {
  it("COMPILE.MODULE.SIZE.FILL: a value that cannot fail prints the empty array, with no FI", () => {
    for (const e of [op("count", NOTHING), op("count", op("fill", lit(0), n)), op("sum", op("append", NOTHING, each(axes.all, n)))]) expect(expectSame(e)).not.toContain("FI(");
    const looped = fold(axes.all, { xs: NOTHING }, { xs: op("append", v("xs"), one) }, op("count", v("xs")));
    expect(expectSame(looped)).toMatch(/let l\d+ = \[\];/);
  });

  it("COMPILE.MODULE.SIZE.FILL: a value that can fail keeps FI and its error", () => {
    for (const e of [op("count", FAILS), op("count", FAILS_AT_KEY), op("ifError", op("count", FAILS), lit(-1)), op("append", FAILS, NOTHING)]) expect(expectSame(e)).toContain("FI(0, ");
    // A count that is not the literal 0 keeps FI, with the error of a count that is not valid. A sum reads the array, because a count makes none (COMPILE.MODULE.FILL.RANGE).
    for (const e of [op("sum", op("fill", n, lit(1))), op("sum", op("fill", lit(-1), lit(1))), op("sum", op("fill", lit(2), lit(1)))]) expect(expectSame(e)).toContain("FI(");
    // A second option is not a form of this rule.
    expect(emitModule(op("count", op("fill", lit(0), lit(1), lit(2))), OPTIONS).ok).toBe(emitModule(op("count", op("fill", lit(0), lit(1), lit(2))), { ...OPTIONS, fuse: false }).ok);
  });

  it("COMPILE.MODULE.SIZE.FILL: fuse false keeps the text of FI, and a refusal of the value stays", () => {
    expect(sourceOf(emitModule(op("count", NOTHING), { ...OPTIONS, fuse: false }))).toContain("FI(0, ");
    expect(sourceOf(emitModule(op("count", op("fill", lit(0), n)), { ...OPTIONS, fuse: false }))).toContain("FI(0, ");
    const refused = op("count", op("fill", lit(0), op("nope", lit(1))));
    expect(emitModule(refused, OPTIONS)).toStrictEqual(emitModule(refused, { ...OPTIONS, fuse: false }));
  });

  it("COMPILE.MODULE.SIZE.FILL COMPILE.MODULE.FUSE.OUT: the empty list of a constant of the run is one frozen list", () => {
    const m = make(expectSame(NOTHING));
    const [first, second] = m.run(structuredClone(RECORDS), VARS);
    expect(first).toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
  });

  it("COMPILE.MODULE.SIZE.FILL: a branch that appends a list with no items prints nothing, and it reads no constant", () => {
    const source = runOf(expectSame(orElse(NOTHING)));
    expect(source).not.toContain("else");
    expect(source).not.toContain("FI(0");
    expect(source).not.toMatch(/const c\d+ = /);
    expect(runOf(expectSame(orElse(op("fill", lit(0), y))))).not.toContain("else");
  });

  it("COMPILE.MODULE.SIZE.FILL: a branch with a value that can fail keeps its read of the list", () => {
    for (const e of [orElse(FAILS), orElse(op("fill", lit(0), op("divide", lit(1), y))), branches(op("fill", lit(1), y), FAILS, lit({ strict: true }))]) {
      const source = runOf(expectSame(e));
      expect(source).toContain("FI(0, ");
      expect(source).toContain("else");
    }
  });
});

describe("COMPILE.MODULE.SIZE.KEY: a key that no code reads", () => {
  it("COMPILE.MODULE.SIZE.KEY: a loop over a list that reads no key has no key", () => {
    const list = op("append", each(axes.all, n), one);
    expect(expectSame(op("sum", each(axes.list(ref("xs")), lit(1))))).not.toMatch(/const j\d+ = /);
    expect(expectSame(fold(axes.list(list), { s: lit(0) }, { s: op("add", v("s"), lit(1)) }, v("s")))).not.toMatch(/const j\d+ = A/);
  });

  it("COMPILE.MODULE.SIZE.KEY: a loop that reads the key keeps it", () => {
    expect(expectSame(op("sum", each(axes.all, n)))).toMatch(/R\[j\d+\]\["n"\]/);
    expect(expectSame(op("sum", each(axes.list(each(axes.all, n)), n)))).toMatch(/const j\d+ = /);
  });

  it("COMPILE.MODULE.SIZE.KEY: the pass reads the head of the loop", () => {
    const loop = ["for (let q1 = 0; q1 < A2.length; q1++) {", "  const j3 = A2[q1][0];", "  use(1);", "}", "use(j3);"];
    expect(deadKeys(loop)).toStrictEqual([loop[0], loop[2], loop[3], loop[4]]);
    const down = ["for (let q1 = A2.length - 1; q1 >= 0; q1--) {", "  const j3 = A2[q1];", "}"];
    expect(deadKeys(down)).toStrictEqual([down[0], down[2]]);
    const read = ["for (let q1 = 0; q1 < A2.length; q1++) {", "  const j3 = A2[q1][0];", "  use(j3);", "}"];
    expect(deadKeys(read)).toStrictEqual(read);
    // The first line of another loop, and a read of a pair with no loop over its array, can throw.
    for (const other of [["for (let q9 = 0; q9 < A2.length; q9++) {", "  const j3 = A2[q1][0];", "}"], ["if (x) {", "  const j3 = A2[q1];", "}"], ["for (let q1 = 0; q1 < B2.length; q1++) {", "  const j3 = A2[q1][0];", "}"], ["for (let q1 = 0; q1 < xA2.length; q1++) {", "  const j3 = A2[q1][0];", "}"], ["for (let q1 = 0; q1 < x.A2.length; q1++) {", "  const j3 = A2[q1][0];", "}"], ["  const j3 = A2[q1];"]]) expect(deadKeys(other)).toStrictEqual(other);
    // A read of a position alone reads an array at a position, so it needs only the head of its loop.
    const range = ["for (let q1 = lo; q1 < hi; q1++) {", "  const j3 = A2[q1];", "}"];
    expect(deadKeys(range)).toStrictEqual([range[0], range[2]]);
  });
});

describe("COMPILE.MODULE.SIZE.ALIAS: a second name of a value", () => {
  it("COMPILE.MODULE.SIZE.ALIAS: a module reads the first name", () => {
    expect(expectSame(op("sum", each(axes.window(-1, 1), n)))).not.toMatch(/const f\d+ = o;/);
    const chain = op("append", one, op("flat", each(axes.all, one)));
    expect(expectSame(chain)).not.toMatch(/const o\d+ = o\d+;/);
  });

  it("V-073 COMPILE.MODULE.SIZE.ALIAS: a block that declares the alias again keeps both aliases", () => {
    const lines = ["for (let o = 0; o < n; o++) {", "  const f1 = o;", "  const a2 = H[f1];", "  if (a2) {", "    const f1 = o;", "    x(H[f1]);", "  }", "}"];
    expect(aliases(lines)).toStrictEqual(lines);
  });

  it("COMPILE.MODULE.SIZE.ALIAS: a name that the block writes keeps its alias", () => {
    const reader = fold(axes.all, { xs: EMPTY }, { xs: fold(axes.list(v("xs")), { a: one }, { a: v("a") }, v("a")) }, op("count", v("xs")));
    expect(expectSame(reader)).toMatch(/const A\d+ = l\d+;/);
  });

  it("COMPILE.MODULE.SIZE.ALIAS: the pass renames each read, and no text, property or key", () => {
    const lines = ["const t2 = o1;", 'use(t2, "t2", t2.t2, { t2: t2 }, ...t2, 1e2, f(a, { x: 1, t2: 2 }));', "}", "after(1);"];
    expect(aliases(lines.map((x) => `  ${x}`).slice(0, 2).concat(["}"]))).toStrictEqual(['  use(o1, "t2", o1.t2, { t2: o1 }, ...o1, 1e2, f(a, { x: 1, t2: 2 }));', "}"]);
    expect(aliases(["  const f1 = o;", "  use(f1);"])).toStrictEqual(["  use(o);"]);
    expect(aliases(["  const a1 = b2;", "  const c3 = a1;", "  use(c3);"])).toStrictEqual(["  use(b2);"]);
    expect(aliases(["  const a1 = b2;", '  use("a text with \\" and a1", `a1`, \'a1\');'])).toStrictEqual(['  use("a text with \\" and a1", `a1`, \'a1\');']);
    // A literal and a name without digits are not this form.
    for (const other of [["  const a1 = true;", "  use(a1);"], ["  const a1 = n;", "  use(a1);"], ["  const a = b1;", "  use(a);"], ["  let a1 = b2;", "  use(a1);"]]) expect(aliases(other)).toStrictEqual(other);
  });

  it("COMPILE.MODULE.SIZE.ALIAS: a write stops the rule when it can change the value of a read", () => {
    const refused: readonly (readonly string[])[] = [
      // A write in the block, in each form.
      ["  let b1 = 0;", "  const a2 = b1;", "  b1 = 1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  b1++;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  ++b1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  --b1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  b1 += 1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  b1 >>>= 1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  b1 ??= 1;", "  use(a2);"],
      ["  let b1 = 0;", "  const a2 = b1;", "  for (;;) {", "    b1 = 1;", "  }", "  use(a2);"],
      // A function can read the alias after a write of the name.
      ["  let b1 = 0;", "  {", "    const a2 = b1;", "    keep(() => a2);", "  }", "  b1 = 1;"],
      ["  let b1 = 0;", "  {", "    const a2 = b1;", "    keep(function () { return a2; });", "  }", "  b1 = 1;"],
      // A write in a function can start in a call in the block.
      ["  let b1 = 0;", "  const f3 = () => {", "    b1 = 1;", "  };", "  {", "    const a2 = b1;", "    f3();", "    use(a2);", "  }"],
      ["  let b1 = 0;", "  const f3 = () => (b1 = 1);", "  {", "    const a2 = b1;", "    f3();", "    use(a2);", "  }"],
      ["  let b1 = 0;", "  function f3() {", "    b1 = 1;", "  }", "  {", "    const a2 = b1;", "    f3();", "    use(a2);", "  }"],
      // A name that this function does not declare.
      ["  const f3 = () => {", "    const a2 = b1;", "    use(a2);", "  };", "  b1 = 1;"],
      ["  {", "    const a2 = b1;", "    use(a2);", "  }", "  b1 = 1;"],
      // A declaration of the name in the block hides the name.
      ["  const a2 = b1;", "  {", "    const b1 = 2;", "    use(a2);", "  }"],
      ["  const a2 = b1;", "  {", "    let x, b1 = 2;", "    use(a2);", "  }"],
      ["  const a2 = b1;", "  keep((b1) => a2);"],
      ["  const a2 = b1;", "  keep((x, b1) => a2);"],
      ["  const a2 = b1;", "  keep(b1 => a2);"],
      ["  const a2 = b1;", "  keep(function (x, b1) { return a2; });"],
      ["  const a2 = b1;", "  const [x, b1] = y;", "  use(a2);"],
      // A read out of the block, as in two copies of a text.
      ["  {", "    const a2 = b1;", "  }", "  use(a2);"],
      ["  {", "    const a2 = b1;", "  }", "  {", "    const a2 = c3;", "    use(a2);", "  }", "  use(a2);"],
    ];
    for (const lines of refused) expect(aliases(lines)).toStrictEqual(lines);
    // A write before the block, in the same function, does not change a read in the block.
    expect(aliases(["  let b1 = 0;", "  b1 = 1;", "  {", "    const a2 = b1;", "    use(a2);", "  }", "  b1 = 2;"])).toStrictEqual(["  let b1 = 0;", "  b1 = 1;", "  {", "    use(b1);", "  }", "  b1 = 2;"]);
    // Each write in the arrow of the alias, also for a name of that arrow.
    expect(aliases(["  const f3 = () => {", "    let b1 = 0;", "    b1 = 1;", "    {", "      const a2 = b1;", "      use(a2);", "    }", "  };"])).toStrictEqual(["  const f3 = () => {", "    let b1 = 0;", "    b1 = 1;", "    {", "      use(b1);", "    }", "  };"]);
    // A comparison and an arrow are not writes.
    expect(aliases(["  const a2 = b1;", "  use(a2 === b1, b1 == 2, b1 <= 3, b1 >= 3, b1 != 1, b1 !== 2, keep((x) => a2));"])).toStrictEqual(["  use(b1 === b1, b1 == 2, b1 <= 3, b1 >= 3, b1 != 1, b1 !== 2, keep((x) => b1));"]);
    // A property with the name of a variable is not a write of the variable.
    expect(aliases(["  const a2 = b1;", "  x.b1 = 1;", "  keep(() => a2);"])).toStrictEqual(["  x.b1 = 1;", "  keep(() => b1);"]);
    expect(aliases(["  const a2 = b1;", "  const b1x = 1;", "  use(a2);"])).toStrictEqual(["  const b1x = 1;", "  use(b1);"]);
  });
});

/** The lines of a lazy cell with one `return`. */
const cell = (name: string, value: string): readonly string[] => [`  const ${name} = L(() => {`, `    return ${value};`, "  });"];

describe("COMPILE.MODULE.SIZE.ONCE: a lazy cell with one read", () => {
  it("COMPILE.MODULE.SIZE.ONCE: the module of NODE_SHAPE prints a cell at its read, and the cell of each key stays", () => {
    const node = { domains: SHAPE_DOMAINS, schema: NODE_SCHEMA, name: "nodeShape" };
    const source = sourceOf(emitModule(NODE_SHAPE, node));
    expect(source).toMatch(/\.push\(\[0, G\(fn\d+\(c\d+\)\)\]\);/);
    expect(source).toMatch(/out\[o\] = G\(c\d+\(\)\);/);
  });

  it("COMPILE.MODULE.SIZE.ONCE P17: a program with a cell gives the value of the interpreter", () => {
    const total = fn(["x"], op("sum", each(axes.all, op("add", n, v("x")))));
    const e = let_({ total }, op("add", op("sum", op("append", op("fill", lit(1), call("total", lit(1))), op("fill", lit(1), call("total", lit(2))))), n));
    expect(expectSame(e)).toContain("out[o] = ");
  });

  it("COMPILE.MODULE.SIZE.ONCE: the pass prints the cell at a read in another cell, in a try and in a branch", () => {
    const inner = [...cell("c1", "f(x)"), "  const c2 = L(() => {", "    try {", "      if (t) {", "        use(G(c1()));", "      } else {", "        use(2);", "      }", "    } catch {", "      use(3);", "    }", "  });"];
    expect(onceCells(inner)).toStrictEqual(["  const c2 = L(() => {", "    try {", "      if (t) {", "        use(G(f(x)));", "      } else {", "        use(2);", "      }", "    } catch {", "      use(3);", "    }", "  });"]);
    const otherBranches = (open: string): readonly string[] => [...cell("c1", "f(x)"), "  const c2 = L(() => {", `    ${open}`, "      use(G(c1()));", "    }", "  });"];
    expect(onceCells(otherBranches("if (t) {"))[2]).toBe("      use(G(f(x)));");
    expect(onceCells(otherBranches("} else {"))[2]).toBe("      use(G(f(x)));");
    expect(onceCells(otherBranches("} else if (t) {"))[2]).toBe("      use(G(f(x)));");
    expect(onceCells(otherBranches("} catch {"))[2]).toBe("      use(G(f(x)));");
    expect(onceCells(otherBranches("try {"))[2]).toBe("      use(G(f(x)));");
    // A read at the top of the run runs once.
    expect(onceCells([...cell("c1", "f(x)"), "  try {", "    use(G(c1()));", "  } catch {", "  }"])).toStrictEqual(["  try {", "    use(G(f(x)));", "  } catch {", "  }"]);
    // The read can be in a cell before the cell, and the lines between the two stay.
    expect(onceCells(["  const c2 = L(() => {", "    use(1);", "    use(G(c1()));", "  });", "  use(2);", ...cell("c1", "f(x)"), "  use(3);"])).toStrictEqual(["  const c2 = L(() => {", "    use(1);", "    use(G(f(x)));", "  });", "  use(2);", "  use(3);"]);
    // A cell that reads a cell: the rule starts again after each change. A value with the text of a pattern stays.
    expect(onceCells([...cell("c1", "f('$&')"), ...cell("c2", "G(c1()) + 1"), "  use(G(c2()));"])).toStrictEqual(["  use(G(G(f('$&')) + 1));"]);
  });

  it("COMPILE.MODULE.SIZE.ONCE: the cell stays when the read does not run once, or it is not the form G(c())", () => {
    const refused: readonly (readonly string[])[] = [
      // Two reads.
      [...cell("c1", "f(x)"), "  use(G(c1()));", "  use(G(c1()));"],
      // A read of the cell that holds the sentinel.
      [...cell("c1", "f(x)"), "  use(c1());"],
      // A read in a loop, in a function, in the head of a loop and in a line with an arrow.
      [...cell("c1", "f(x)"), "  for (const o of K) {", "    use(G(c1()));", "  }"],
      [...cell("c1", "f(x)"), "  while (t) {", "    use(G(c1()));", "  }"],
      [...cell("c1", "f(x)"), "  const c2 = Q((j) => {", "    use(G(c1()));", "  });"],
      [...cell("c1", "f(x)"), "  const f2 = () => {", "    use(G(c1()));", "  };"],
      [...cell("c1", "f(x)"), "  for (let q = 0; q < G(c1()); q++) use(q);"],
      [...cell("c1", "f(x)"), "  while (G(c1())) use(1);"],
      [...cell("c1", "f(x)"), "  do use(G(c1())); while (t);"],
      [...cell("c1", "f(x)"), "  keep(() => G(c1()));"],
      // A read in a block that is not a way of an `if` or a `try`, and not the block of a cell.
      ...["switch (t) {", "retry: if (t) {", "if (t) again: {", "} else again: {", "} finally {", "c2 = L(() => {", "const c2 = L((x) => {"].map((open) => [...cell("c1", "f(x)"), `  ${open}`, "    use(G(c1()));", "  }"]),
      // A read in a word that holds the name of G, and a read after a property.
      [...cell("c1", "f(x)"), "  use(BG(c1()));"],
      [...cell("c1", "f(x)"), "  use(a.G(c1()));"],
      // A cell with statements, and a cell in a block.
      ["  const c1 = L(() => {", "    const x = 1;", "    return x;", "  });", "  use(G(c1()));"],
      ["  {", "    const c1 = L(() => {", "      return 1;", "    });", "    use(G(c1()));", "  }"],
    ];
    for (const lines of refused) expect(onceCells(lines)).toStrictEqual(lines);
  });
});

/** The lines of a column with the target `j1` and one `return`. */
const oneReturn = (name: string, value: string, indent = "  "): readonly string[] => [`${indent}const ${name} = Q((j1) => {`, `${indent}  return ${value};`, `${indent}});`];

/** The lines of a column with a statement before its `return`. */
const longColumn: readonly string[] = ["  const col1 = Q((j1) => {", "    let b3;", "    try {", "      b3 = f(R[j1], a.j1);", "    } catch {", "      b3 = E;", "    }", "    return g(b3, j1);", "  });"];

/** A loop over the targets `j2` with the lines of its body. */
const overTargets = (...body: readonly string[]): readonly string[] => ["  for (let j2 = 0; j2 < n; j2++) {", ...body, "  }"];

/** The lines of the loop over the targets after `longColumn` goes before the statement. */
const longPrint = (statement: string): readonly string[] => overTargets("    let b3;", "    try {", "      b3 = f(R[j2], a.j1);", "    } catch {", "      b3 = E;", "    }", `    ${statement}`);

describe("COMPILE.MODULE.SIZE.COLUMN: a column with one read for each target", () => {
  it("COMPILE.MODULE.SIZE.COLUMN P17: a costly part of a loop that runs once has no column, and a loop at each key keeps it", () => {
    const part = op("add", op("multiply", n, n), op("subtract", op("multiply", n, lit(3)), op("add", n, lit(1))));
    const total = (axis: Axis, value: Expr): Expr => op("sum", op("flat", each(axis, op("fill", lit(1), value))));
    const share = op("divide", lit(6), part);
    // The part evaluates once for each record in the loop over all records. The window reads each record at more keys.
    expect(expectSame(total(axes.all, share))).not.toContain("= Q(");
    expect(expectSame(total(axes.window(-1, 1), share))).toContain("= Q(");
    // Two loops share one column.
    expect(expectSame(op("add", total(axes.all, share), op("max", op("flat", each(axes.all, op("fill", lit(1), op("add", lit(6), share))))))).match(/ = Q\(/g)).toHaveLength(1);
    // The part has statements of its own: a loop over a list. They go before a statement that only keeps the value.
    const steps = op("sum", each(axes.list(op("fill", lit(3), part)), op("add", v("y"), lit(2)), undefined, ["y"]));
    const text = expectSame(total(axes.all, steps));
    expect(expectSame(total(axes.all, op("add", lit(6), steps)))).toContain("= Q(");
    expect(text).not.toContain("= Q(");
  });

  it("COMPILE.MODULE.SIZE.COLUMN: the pass prints a column at a read in the loop over its target, in a block that runs once", () => {
    const open = "  for (let j2 = 0; j2 < n; j2++) {";
    expect(onceColumns([...oneReturn("col1", "f(R[j1])"), open, "    use(G(col1(j2)));", "  }"])).toStrictEqual([open, "    use(G(f(R[j2])));", "  }"]);
    expect(onceColumns([...oneReturn("col1", "f(R[j1])"), "  try {", `  ${open}`, "      if (t) {", "        use(G(col1(j2)));", "      }", "    }", "  } catch {", "  }"])).toStrictEqual(["  try {", `  ${open}`, "      if (t) {", "        use(G(f(R[j2])));", "      }", "    }", "  } catch {", "  }"]);
    // A loop in a lazy cell runs once too, and a target can have the name of the column.
    const cellLoop = ["  const c1 = L(() => {", "    for (let j1 = n - 1; j1 >= 0; j1--) {", "      use(G(col1(j1)));", "    }", "    return 1;", "  });"];
    expect(onceColumns([...oneReturn("col1", '"$&" + j1'), ...cellLoop])).toStrictEqual(cellLoop.map((x) => x.replace("G(col1(j1))", () => 'G("$&" + j1)')));
    // A column at the target of another column, also in a chain.
    expect(onceColumns([...oneReturn("col1", "f(j1)"), ...oneReturn("col2", "G(col1(j1)) + 1"), ...oneReturn("col3", "G(col2(j1)) + 2"), "  use(col3, col3);"])).toStrictEqual([...oneReturn("col3", "G(G(f(j1)) + 1) + 2"), "  use(col3, col3);"]);
    // The columns of a function are at the start of its body.
    expect(onceColumns(["  const fn2 = (p1) => {", ...oneReturn("col1", "p1 + j1", "    "), ...oneReturn("col2", "G(col1(j1))", "    "), "    return h(col2, col2);", "  };"])).toStrictEqual(["  const fn2 = (p1) => {", ...oneReturn("col2", "G(p1 + j1)", "    "), "    return h(col2, col2);", "  };"]);
  });

  it("COMPILE.MODULE.SIZE.COLUMN: the statements of a column go before a statement that only keeps its value", () => {
    expect(onceColumns([...longColumn, ...overTargets("    o4.push(G(col1(j2)));")])).toStrictEqual(longPrint("o4.push(G(g(b3, j2)));"));
    expect(onceColumns([...longColumn, ...overTargets("    const x4 = G(col1(j2));")])).toStrictEqual(longPrint("const x4 = G(g(b3, j2));"));
    expect(onceColumns([...longColumn, ...overTargets("    x4 = G(col1(j2));")])).toStrictEqual(longPrint("x4 = G(g(b3, j2));"));
    // Each other statement can fail or stop before the read, so the column stays.
    for (const x of ["o4.push(h(G(col1(j2))));", "x4 = t ? G(col1(j2)) : 0;", "if (t) x4 = G(col1(j2));", "x4 += G(col1(j2));", "o4.push(G(col1(j2)), 1);"]) {
      const lines = [...longColumn, ...overTargets(`    ${x}`)];
      expect(onceColumns(lines)).toStrictEqual(lines);
    }
  });

  it("COMPILE.MODULE.SIZE.COLUMN: the column stays when a target can read it again, or when its code has no place at the read", () => {
    const read = oneReturn("col1", "f(j1)");
    const refused: readonly (readonly string[])[] = [
      // Two reads, a read of the value with its sentinel, and a read in a word or a text.
      [...read, ...overTargets("    use(G(col1(j2)));", "    use(G(col1(j2)));")],
      [...read, ...overTargets("    use(col1(j2));")],
      [...read, ...overTargets("    use(BG(col1(j2)));")],
      [...read, ...overTargets('    use("G(col1(j2))");')],
      // A loop in the loop over the target, a loop over the loop, a function, and a line with an arrow.
      [...read, ...overTargets("    for (let q3 = 0; q3 < 2; q3++) {", "      use(G(col1(j2)));", "    }")],
      [...read, "  for (let o = 0; o < n; o++) {", ...overTargets("    use(G(col1(j2)));").map((x) => `  ${x}`), "  }"],
      [...read, "  const f3 = (j2) => {", "    use(G(col1(j2)));", "  };"],
      [...read, "  const f3 = () => {", ...overTargets("    use(G(col1(j2)));").map((x) => `  ${x}`), "  };"],
      [...read, ...overTargets("    use(() => G(col1(j2)));")],
      // A loop that has not the form of a loop over the target.
      ...["for (let j2 = 0; j2 < n; j2 += 2) {", "for (let k2 = 0; k2 < n; j2++) {", "for (let k2 = n; k2 >= 0; j2--) {", "for (let j2 = 0; j2 < n; k2++) {", "for (let j2 of K) {"].map((head) => [...read, `  ${head}`, "    use(G(col1(j2)));", "  }"]),
      // A read whose target is not a name, and a read after a property.
      [...read, ...overTargets("    use(G(col1(j2 + 1)));")],
      [...read, ...overTargets("    use(a.G(col1(j2)));")],
      // Another target than the target of the loop or of the column, and a read at the top of the run.
      [...read, ...overTargets("    use(G(col1(k2)));")],
      [...read, ...oneReturn("col2", "G(col1(k2))"), "  use(col2, col2);"],
      [...read, "  use(G(col1(k2)));"],
      // A line of the column that gives a name another meaning, and a second return.
      ["  const col1 = Q((j1) => {", "    return f((j2) => j1 + j2);", "  });", ...overTargets("    use(G(col1(j2)));")],
      ["  const col1 = Q((j1) => {", "    return f((j1) => j1);", "  });", ...overTargets("    use(G(col1(j2)));")],
      ["  const col1 = Q((j1) => {", "    if (t) return 1;", "    return f(j1);", "  });", ...overTargets("    x4 = G(col1(j2));")],
    ];
    for (const lines of refused) expect(onceColumns(lines)).toStrictEqual(lines);
  });
});

describe("COMPILE.MODULE.SIZE.LITERAL: a constant with a short literal", () => {
  it("COMPILE.MODULE.SIZE.LITERAL: the pass prints the literal at each read of its block", () => {
    expect(literals(["  const t1 = true;", "  use(t1, t12, a.t1);", "  if (t1) {", "    l2 = t1;", "  }"])).toStrictEqual(["  use(true, t12, a.t1);", "  if (true) {", "    l2 = true;", "  }"]);
    expect(literals(["  if (b) {", "    const t1 = false;", "    use(t1);", "  }", "  const y3 = 40;", "  use(y3);"])).toStrictEqual(["  if (b) {", "    use(false);", "  }", "  use(40);"]);
    // A text of the program keeps its words.
    expect(literals(["  const t1 = 7;", '  use(t1, "t1");'])).toStrictEqual(['  use(7, "t1");']);
  });

  it("COMPILE.MODULE.SIZE.LITERAL: another value and a name with a second declaration stay", () => {
    const refused: readonly (readonly string[])[] = [
      ["  const t1 = -1;", "  use(-t1);"],
      ["  const t1 = 1.5;", "  use(t1);"],
      ["  const t1 = null;", "  use(t1);"],
      ["  let t1 = 1;", "  use(t1);"],
      ["  const t1 = 1, t2 = 2;", "  use(t1);"],
      ["  const t = 1;", "  use(t);"],
      ["  const t1 = 1;", "  if (b) {", "    const t1 = f(2);", "    use(t1);", "  }"],
      ["  const t1 = 1;", "  use((t1) => t1);"],
      // A function before the constant reads it.
      ["  const f9 = () => {", "    return t1;", "  };", "  const t1 = 1;", "  use(f9, t1);"],
    ];
    for (const lines of refused) expect(literals(lines)).toStrictEqual(lines);
  });
});

/** A statement with three ways, where each way ends with a write to a name. */
const choice = (name: string, ...first: readonly string[]): readonly string[] => [...first, "  if (b) {", "    k();", `    ${name} = f(1);`, "  } else if (c) {", `    ${name} = f(2);`, "  } else {", `    ${name} = f(3);`, "  }"];

/** A statement that sets the fresh name `t1`, with the store of that name after it. */
const ways = (...body: readonly string[]): readonly string[] => ["  let t1;", ...body, "  l2 = t1;"];

describe("COMPILE.MODULE.SIZE.STORE: a fresh name that only carries a value", () => {
  it("COMPILE.MODULE.SIZE.STORE P17: a fold that chooses its next value writes the choice to the name of the fold", () => {
    const total = op("sum", each(axes.list(v("list")), op("add", v("z"), y), undefined, ["z"]));
    const steps = { k: op("add", v("a"), y), a: op("if", op("gt", y, lit(1)), total, v("a")) };
    const e = let_({ list: ref("xs") }, fold(axes.list(v("list")), { k: lit(0), a: lit(0) }, steps, op("add", v("a"), v("k")), undefined, ["y"]));
    // The last value goes to its name at once. The first one stays in a fresh name, because the step of the last one reads the old value.
    expect(runOf(expectSame(e)).match(/\bl\d+ = t\d+;/g)).toHaveLength(1);
  });

  it("COMPILE.MODULE.SIZE.STORE: the statement before the store writes to the other name", () => {
    expect(stores(["  const t1 = f(l2);", "  l2 = t1;", "  use(l2);"])).toStrictEqual(["  l2 = f(l2);", "  use(l2);"]);
    expect(stores(["  const t1 = f(l2);", "  l3 = x4;", "  l5 = true;", "  l2 = t1;"])).toStrictEqual(["  l2 = f(l2);", "  l3 = x4;", "  l5 = true;"]);
    expect(stores([...choice("t1", "  let t1;"), "  l2 = t1;", "  use(l2);"])).toStrictEqual([...choice("l2"), "  use(l2);"]);
    expect(stores([...choice("t1", "  let t1;"), "  l3 = x4;", "  l2 = t1;"])).toStrictEqual([...choice("l2"), "  l3 = x4;"]);
    expect(stores(["  let t1;", "  try {", "    t1 = f('$&');", "  } catch {", "    t1 = E;", "  }", "  l2 = t1;"])).toStrictEqual(["  try {", "    l2 = f('$&');", "  } catch {", "    l2 = E;", "  }"]);
    // A statement in a way, and a store that ends a way of another fresh name.
    expect(stores(["  let t1;", "  if (b) {", "    let t3;", "    if (c) {", "      t3 = 1;", "    } else {", "      t3 = 2;", "    }", "    t1 = t3;", "  } else {", "    t1 = 4;", "  }", "  l2 = t1;"])).toStrictEqual(["  if (b) {", "    if (c) {", "      l2 = 1;", "    } else {", "      l2 = 2;", "    }", "  } else {", "    l2 = 4;", "  }"]);
  });

  it("COMPILE.MODULE.SIZE.STORE: the fresh name stays when another code reads it, or when a way does not end with its write", () => {
    const refused: readonly (readonly string[])[] = [
      ["  const t1 = f(1);", "  l2 = t1;", "  use(t1);"],
      // A function before the declaration reads the name.
      ["  const f9 = () => {", "    return t1;", "  };", "  const t1 = f(1);", "  l2 = t1;"],
      ["  const f9 = () => {", "    return t1;", "  };", ...ways("  try {", "    t1 = f(1);", "  } catch {", "    t1 = E;", "  }")],
      ["  const t1 = f(1);", "  g();", "  l2 = t1;"],
      ["  const t1 = f(1);", "  l3 = l2;", "  l2 = t1;"],
      ["  const t1 = f(1);", "  if (b) {", "    l2 = t1;", "  }"],
      ["  l2 = t1;"],
      ways("  if (b) {", "    t1 = f(1);", "    g();", "  } else {", "    t1 = 2;", "  }"),
      ways("  if (b) {", "    t1 = f(1);", "  }"),
      ways("  if (b) {", "    t1 = f(1);", "  } else if (c) {", "    t1 = 2;", "  }"),
      ways("  if (b) {", "  } else {", "    t1 = 2;", "  }"),
      ways("  for (;;) {", "    t1 = 2;", "  }"),
      ways("  g();", "  if (b) {", "    t1 = 1;", "  } else {", "    t1 = 2;", "  }"),
      ways("  if (b) {", "    t1 = 1;", "    t1 = 1;", "  } else {", "    t1 = 2;", "  }"),
      [...ways("  if (b) {", "    t1 = 1;", "  } else {", "    t1 = 2;", "  }"), "  use(t1);"],
      ["  let t1;", "  {", "    if (b) {", "      t1 = 1;", "    } else {", "      t1 = 2;", "    }", "    l2 = t1;", "  }"],
    ];
    for (const lines of refused) expect(stores(lines)).toStrictEqual(lines);
  });
});

/** The lines that hold a value in the name `b1`. */
const held = (value: string, indent = "  "): readonly string[] => [`${indent}let b1;`, `${indent}try {`, `${indent}  b1 = ${value};`, `${indent}} catch {`, `${indent}  b1 = E;`, `${indent}}`];

describe("COMPILE.MODULE.SIZE.HELD: a held value with one read in the next statement", () => {
  it("COMPILE.MODULE.SIZE.HELD P17: a list that a loop reads at once prints at the loop, and its error stays", () => {
    const list = op("fill", op("divide", lit(4), w), n);
    const e = op("sum", each(axes.list(op("if", ref("b"), ref("xs"), list)), op("add", y, lit(1)), undefined, ["y"]));
    expect(runOf(expectSame(e))).not.toMatch(/let (b\d+);\n[^]*?const A\d+ = G\(\1\);/);
  });

  it("COMPILE.MODULE.SIZE.HELD: the pass prints the value at the read", () => {
    expect(heldOnce([...held("f(x)"), "  const A2 = G(b1);", "  use(A2);"])).toStrictEqual(["  const A2 = G(f(x));", "  use(A2);"]);
    expect(heldOnce(["  if (t) {", ...held("f('$&')", "    "), "    let l3 = l4;", "    if (h(G(b1))) {", "    }", "  }"])).toStrictEqual(["  if (t) {", "    let l3 = l4;", "    if (h(G(f('$&')))) {", "    }", "  }"]);
    // The read is an argument of another read, just after its start.
    expect(heldOnce([...held("f(x)"), "  const A2 = G(G(b1), G(c));"])).toStrictEqual(["  const A2 = G(G(f(x)), G(c));"]);
    // Two values in a row, where the second reads the first.
    expect(heldOnce([...held("f(x)"), ...held("G(b1) + 1").map((x) => x.replace("let b1", "let b2").replace("  b1 =", "  b2 =")), "  use(G(b2));"])).toStrictEqual(["  use(G(G(f(x)) + 1));"]);
  });

  it("COMPILE.MODULE.SIZE.HELD: the value stays when it has an effect, or when the read can run more than once", () => {
    const refused: readonly (readonly string[])[] = [
      // A value that changes a list or a name.
      ...["(l2.push(x), w3)", "AIC(l2, x, w3)", "AOC(l2, x, w3)", "AWC(l2, w3)", "f(z1++)", "f((w3 = x))"].map((x) => [...held(x), "  use(G(b1));"]),
      // A run with the search of a sheet.
      ["  use(RC(1, o));", ...held("f(x)"), "  use(G(b1));"],
      // A read in a loop, in a function, or in a statement that changes a list.
      [...held("f(x)"), "  for (let q = 0; q < G(b1); q++) {", "  }"],
      [...held("f(x)"), "  keep(() => G(b1));"],
      [...held("f(x)"), "  l2 = (l3.push(y), G(b1));"],
      // Two reads, a read of the sentinel, a read in a word or a text, and a later read.
      [...held("f(x)"), "  use(G(b1), G(b1));"],
      [...held("f(x)"), "  use(b1);"],
      [...held("f(x)"), "  use(BG(b1));"],
      [...held("f(x)"), "  use(a.G(b1));"],
      [...held("f(x)"), '  use("G(b1)");'],
      [...held("f(x)"), "  g();", "  use(G(b1));"],
      [...held("f(x)"), "  let l3 = g();", "  use(G(b1));"],
      // A function before the declaration reads the name: a column of the module radial does this.
      ["  const col9 = Q((j2) => {", "    return f(b1, j2);", "  });", ...held("f(x)"), "  use(G(b1));"],
      // Another form of the statement, and no statement after it.
      ["  let b1;", "  if (t) {", "    b1 = f(x);", "  } catch {", "    b1 = E;", "  }", "  use(G(b1));"],
      ["  let b2;", "  try {", "    b1 = f(x);", "  } catch {", "    b1 = E;", "  }", "  use(G(b1));"],
      ["  let b1;", "  try {", "    b1 = f(x);", "  } finally {", "    b1 = E;", "  }", "  use(G(b1));"],
      [...held("f(x)")],
    ];
    for (const lines of refused) expect(heldOnce(lines)).toStrictEqual(lines);
  });
});

/** A loop that copies its output `o11` into the output `o0` of the loop around it. */
const COPYING: readonly string[] = [
  "  const o0 = [];",
  "  for (let j1 = 0; j1 < n; j1++) {",
  "    const m15 = o0.length;",
  "    try {",
  "      const o11 = [];",
  "      for (const x of A1) {",
  "        const m9 = o11.length;",
  "        try {",
  "          o11.push(f(x));",
  "        } catch {",
  "          o11.length = m9;",
  "        }",
  "      }",
  "      const z14 = G(o11);",
  "      for (let i = 0; i < z14.length; i++) o0.push(z14[i]);",
  "    } catch {",
  "      o0.length = m15;",
  "    }",
  "  }",
  "  use(o0);",
];
/** This function gives `COPYING` with other lines in the place of the one line with the text `line`. */
function copying(line: string, ...lines: readonly string[]): readonly string[] {
  expect(COPYING.filter((x) => x.trimStart() === line)).toHaveLength(1);
  return COPYING.flatMap((x) => (x.trimStart() === line ? lines.map((text) => `${" ".repeat(x.length - line.length)}${text}`) : [x]));
}

/** A list with one item for each quotient of an item and `n`, for all the records, after the item 7. */
const quotients = (...rest: Expr[]): Expr => {
  const child = let_({ part: ref("xs"), a: n }, op("flat", each(axes.list(v("part")), op("fill", lit(1), op("divide", y, v("a"))), undefined, ["y"]), ...rest));
  return op("append", op("fill", lit(1), lit(7)), op("flat", each(axes.all, child)));
};

/** This function gives the two lines that copy the list `from` into the list `to`, with the name `z`. */
const copy = (z: string, from: string, to: string): readonly string[] => [`  const ${z} = G(${from});`, `  for (let i = 0; i < ${z}.length; i++) ${to}.push(${z}[i]);`];

describe("COMPILE.MODULE.SIZE.COPY: an output that a loop copies into the output around it", () => {
  it("COMPILE.MODULE.SIZE.COPY P17: a flat in a flat pushes into one output, and an item with an error adds nothing", () => {
    // With `strict`, an error item stops the list of its record after the first items, so these items go away.
    for (const list of [quotients(), quotients(lit({ strict: true }))]) {
      for (const e of [op("sum", list), let_({ k: list }, op("append", v("k"), v("k")))]) {
        const text = runOf(expectSame(e));
        expect(text).not.toMatch(/const z\d+/);
        expect(text.match(/const o\d+ = \[\];/g)).toHaveLength(1);
      }
    }
  });

  it("COMPILE.MODULE.SIZE.COPY: the module of NODE_SHAPE makes one array for the bands of all the children", () => {
    const text = sourceOf(emitModule(NODE_SHAPE, { domains: SHAPE_DOMAINS, schema: NODE_SCHEMA, name: "run", lists: "plain", input: "trust" }));
    expect(text).not.toMatch(/const z\d+ = G\(o\d+\);/);
  });

  it("COMPILE.MODULE.SIZE.COPY: the pass pushes into the output of the loop around it", () => {
    const small = [...COPYING.slice(0, 4), ...COPYING.slice(5, 13).map((x) => x.replace("o11", "o0")), ...COPYING.slice(15)];
    expect(copies(COPYING)).toStrictEqual(small);
    expect(copies(copying("const z14 = G(o11);", "const z14 = o11;"))).toStrictEqual(small);
    // With no `try` between the two, a failure leaves the block of the output.
    expect(copies(["  const o0 = [];", "  if (t) {", "    const o1 = [];", "    o1.push(1);", "    const z2 = G(o1);", "    for (let i = 0; i < z2.length; i++) o0.push(z2[i]);", "  }", "  use(o0);"])).toStrictEqual(["  const o0 = [];", "  if (t) {", "    o0.push(1);", "  }", "  use(o0);"]);
  });

  it("COMPILE.MODULE.SIZE.COPY: a copy of a copy pushes into the first output", () => {
    expect(copies(["  const o0 = [];", "  const o1 = [];", "  const o2 = [];", "  o2.push(1);", ...copy("z3", "o2", "o1"), ...copy("z4", "o1", "o0"), "  use(o0);"])).toStrictEqual(["  const o0 = [];", "  o0.push(1);", "  use(o0);"]);
  });

  it("COMPILE.MODULE.SIZE.COPY: the copy stays when a code can see the first output, or when a failure can leave its items", () => {
    const push = "o11.push(f(x));";
    const last = "for (let i = 0; i < z14.length; i++) o0.push(z14[i]);";
    const refused: readonly (readonly string[])[] = [
      // Another read or write of the first output, before and after the copy.
      copying(push, push, "use(o11);"),
      copying(push, "o11.push(o11.length);"),
      copying(push, push, "o11.length = 0;"),
      copying(last, last, "use(o11);"),
      // A code between the two reads the output of the loop around them.
      copying(push, "o11.push(o0.length);"),
      copying(push, push, "g(o0);"),
      // A statement that can leave before the copy, and a function.
      ...["continue;", "break;", "return 1;", "g(() => x);"].map((x) => copying(push, push, x)),
      // The `try` around the copy does not keep the length of the output, or it does not restore it first.
      copying("const m15 = o0.length;", "const m15 = o1.length;"),
      copying("const m15 = o0.length;", "const m15 = o0.length;", "g();"),
      copying("o0.length = m15;", "g();", "o0.length = m15;"),
      copying("o0.length = m15;", "o0.length = m14;"),
      copying("o0.length = m15;", "o1.length = m15;"),
      // Another read of the name of the copy, and another form of the loop.
      copying(last, last, "use(z14);"),
      copying(last, "for (let i = 0; i < z14.length; i++) if (z14[i] !== E) o0.push(z14[i]);"),
      copying(last, "for (let i = 0; i < z13.length; i++) o0.push(z14[i]);"),
      copying(last, "for (let i = 0; i < z14.length; i++) o0.push(z13[i]);"),
      copying(last, "g();", last),
      // The first output has another first value, or it is in another block.
      copying("const o11 = [];", "const o11 = [1];"),
      ["  const o0 = [];", "  const o1 = [];", "  if (t) {", "    o1.push(1);", "    const z2 = G(o1);", "    for (let i = 0; i < z2.length; i++) o0.push(z2[i]);", "  }", "  use(o0);"],
      ["  const o0 = [];", "  if (s) {", "    const o1 = [];", "  }", "  if (t) {", "    const z2 = G(o1);", "    for (let i = 0; i < z2.length; i++) o0.push(z2[i]);", "  }", "  use(o0);"],
      // The output of the loop around it has no declaration here, or its declaration comes after the first output.
      copying("const o0 = [];", "const o0 = f();"),
      ["  const o1 = [];", "  const o0 = [];", "  const z2 = G(o1);", "  for (let i = 0; i < z2.length; i++) o0.push(z2[i]);", "  use(o0);"],
      // The read is the last line.
      ["  const o1 = [];", "  const z2 = G(o1);"],
    ];
    for (const lines of refused) expect(copies(lines)).toStrictEqual(lines);
  });
});

describe("COMPILE.MODULE.SIZE.KEEP: the end of a filter in place", () => {
  const KS = "function KS(l, n) { while (l.length > n) l.pop(); if (l.ix !== undefined) l.ix = undefined; if (l.vl !== undefined) l.vl = undefined; }";
  const parts = (...more: (readonly [string, string])[]): Tidied => ({ decls: new Map([["KS", KS], ...more]), lines: ["  KS(o1, n2);", "  use(o1);"] });

  it("COMPILE.MODULE.SIZE.KEEP: a module with no cache of an array drops the last items in its own loop", () => {
    expect(keepsLength(parts(["F", "function F() { throw E; }"]), "")).toStrictEqual({ decls: new Map([["F", "function F() { throw E; }"]]), lines: ["  while (o1.length > n2) o1.pop();", "  use(o1);"] });
  });

  it("COMPILE.MODULE.SIZE.KEEP: a module that writes a cache keeps the helper", () => {
    for (const text of ["function LV(l) { l.vl = o; }", "function GT(l) { l.ix = x; }"]) {
      const p = parts(["X", text]);
      expect(keepsLength(p, "")).toBe(p);
      expect(keepsLength(parts(), text)).toStrictEqual(parts());
      expect(keepsLength({ decls: parts().decls, lines: [text] }, "")).toStrictEqual({ decls: parts().decls, lines: [text] });
    }
    const none: Tidied = { decls: new Map(), lines: ["  KS(o1, n2);"] };
    expect(keepsLength(none, "")).toBe(none);
  });
});

describe("COMPILE.MODULE.SIZE.FILL.ONE: a fill with one item", () => {
  it("COMPILE.MODULE.SIZE.FILL.ONE P17: a value of a known kind prints as a list literal, and its error stays", () => {
    const source = expectSame(op("sum", op("if", ref("b"), ref("xs"), op("fill", lit(1), op("divide", n, w)))));
    expect(source).not.toContain("FI(");
    // Another count keeps the helper, because the helper checks the count. So does fuse false.
    expect(expectSame(op("sum", op("if", ref("b"), ref("xs"), op("fill", lit(2), n))))).toContain("FI(2, ");
    expect(expectSame(op("sum", op("if", ref("b"), ref("xs"), op("fill", w, n))))).toContain("FI(");
    expect(sourceOf(emitModule(op("sum", op("if", ref("b"), ref("xs"), one)), { ...OPTIONS, fuse: false }))).toContain("FI(1, ");
  });
});

describe("COMPILE.MODULE.SIZE.DEAD: code that no code reads", () => {
  it("COMPILE.MODULE.SIZE.DEAD: a module has no helper, op or constant that no code reads", () => {
    const source = expectSame(op("count", op("fill", lit(0), op("add", op("abs", lit(1)), lit(2)))));
    for (const word of ["function FI", "function T(", "function V("]) expect(source).not.toContain(word);
    expect(sourceOf(emitModule(op("count", NOTHING), { ...OPTIONS, fuse: false }))).toContain("function FI");
  });

  it("COMPILE.MODULE.SIZE.DEAD: a name of a helper that the pass removed is a good name of the run", () => {
    expect(sourceOf(emitModule(op("count", NOTHING), { ...OPTIONS, name: "FI" }))).toContain("export function FI(records, vars) {");
    expect(sourceOf(emitModule(op("count", NOTHING), { ...OPTIONS, name: "FI", fuse: false }))).toMatch(/export \{ run\$0 as FI \};/);
  });

  it("COMPILE.MODULE.SIZE.DEAD: the pass removes a constant in each form, also through a chain of reads", () => {
    const t = "  const c1 = T(() => f());";
    expect(deadConstants([t, "  use(1);"])).toStrictEqual(["  use(1);"]);
    // The end of a line and the start of the next line are two words.
    expect(deadConstants(["  const c1 = [];", "x", "c1"])).toStrictEqual(["  const c1 = [];", "x", "c1"]);
    expect(deadConstants(["  const c1 = [];", "c1", "x"])).toStrictEqual(["  const c1 = [];", "c1", "x"]);
    expect(deadConstants(["  const c1 = [];", "  use(1);"])).toStrictEqual(["  use(1);"]);
    expect(deadConstants([...cell("c1", "1"), "  use(1);"])).toStrictEqual(["  use(1);"]);
    expect(deadConstants(["  const c1 = L(() => {", "    const x = 1;", "    return x;", "  });", "  use(1);"])).toStrictEqual(["  use(1);"]);
    expect(deadConstants(["  let c1;", "  try {", "    c1 = 1;", "  } catch {", "    c1 = E;", "  }", "  use(1);"])).toStrictEqual(["  use(1);"]);
    expect(deadConstants([t, "  const c2 = T(() => G(c1));", "  use(1);"])).toStrictEqual(["  use(1);"]);
  });

  it("COMPILE.MODULE.SIZE.DEAD: the pass removes a column and its pack at each depth, also through a chain of reads", () => {
    const column = ["    const col1 = Q((j1) => {", "      const f = (k) => {", "        return k;", "      };", "      return f(R[o1]);", "    });"];
    expect(deadConstants(["  const fn2 = (p1) => {", ...column, "    return 0;", "  };"])).toStrictEqual(["  const fn2 = (p1) => {", "    return 0;", "  };"]);
    expect(deadConstants(["  let PK1;", "  use(1);"])).toStrictEqual(["  use(1);"]);
    expect(deadConstants(["  let PK1;", "  const col1 = Q((j) => {", "    return PK1 || 1;", "  });", "  const col2 = Q((j) => {", "    return col1(j);", "  });", "  use(1);"])).toStrictEqual(["  use(1);"]);
  });

  it("COMPILE.MODULE.SIZE.DEAD: the pass keeps a column or a pack that a line reads", () => {
    const kept: readonly (readonly string[])[] = [
      ["  const col1 = Q((j) => {", "    return j;", "  });", "  use(col1(0));"],
      ["  let PK1;", "  use(PK1);"],
      // The pack of a column that a line reads.
      ["  let PK1;", "  const col1 = Q((j) => {", "    return PK1;", "  });", "  use(col1(0));"],
    ];
    for (const lines of kept) expect(deadConstants(lines)).toStrictEqual(lines);
  });

  it("COMPILE.MODULE.SIZE.DEAD: the pass keeps a constant that a line reads, and each other statement", () => {
    const kept: readonly (readonly string[])[] = [
      ["  const c1 = T(() => f());", "  use(c1);"],
      ["  const c1 = [];", "  use(c1);"],
      [...cell("c1", "1"), "  use(c1());"],
      ["  let c1;", "  try {", "    c1 = 1;", "  } catch {", "    c1 = E;", "  }", "  use(c1);"],
      // A name without digits, a block and a form that can throw.
      ["  const c = T(() => f());"],
      ["    const c1 = T(() => f());"],
      ["  const c1 = f();"],
      ["  let c1;", "  use(2);"],
      ["  let c;", "  try {", "  } catch {", "  }"],
      // A declaration with another value.
      ["  const c1 = T(() => f()) + 1;"],
      ["  const c1 = K(() => f());"],
      ["  const c1 = [1];"],
      ["  const c1 = M(() => {", "    return 1;", "  });"],
      ["  let c1 = f();", "  try {", "    c1 = 1;", "  } catch {", "    c1 = E;", "  }"],
      ["    let c1;", "  try {", "    c1 = 1;", "  } catch {", "    c1 = E;", "  }"],
      ["  let PK1 = f();"],
      ["  const PK1 = [];"],
      ["  const col1 = [];"],
      ["  const col1 = P((j) => {", "    return j;", "  });"],
      ["  const col1 = Q((j) => [", "    j,", "  ]);", "  });"],
    ];
    for (const lines of kept) expect(deadConstants(lines)).toStrictEqual(lines);
  });

  it("COMPILE.MODULE.SIZE.DEAD: a declaration stays when the roots read it, also through another declaration", () => {
    const decls = new Map([["A", "const A = B;"], ["B", "const B = 1;"], ["C", "const C = D;"], ["D", "const D = C;"]]);
    expect([...liveDecls(decls, "use(A)").keys()]).toStrictEqual(["A", "B"]);
    expect([...liveDecls(decls, "use(C)").keys()]).toStrictEqual(["C", "D"]);
    expect([...liveDecls(decls, "use()").keys()]).toStrictEqual([]);
  });
});

/** This function gives the number of calls of a method of a text while `run` works. The number is the same on each machine. */
function callsOf(method: "indexOf" | "charCodeAt", run: () => void): number {
  const spy = vi.spyOn(String.prototype, method);
  try {
    run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

/** This function gives the patterns that `run` executes, one for each execution. */
function executionsOf(run: () => void): readonly string[] {
  const spy = vi.spyOn(RegExp.prototype, "exec");
  try {
    run();
    return spy.mock.contexts.map(String);
  } finally {
    spy.mockRestore();
  }
}

/** This function gives the count of the different patterns that `run` executes. V8 compiles each of them. */
const patternsOf = (run: () => void): number => new Set(executionsOf(run)).size;

const numbers = (count: number): readonly number[] => Array.from({ length: count }, (_, i) => i);
/** Columns that no code reads, and lines that hold no name of them. */
const unread = (count: number): readonly string[] => numbers(count).flatMap((i) => [...oneReturn(`col${String(i)}`, "f(j1)"), `  use(x${String(i)});`]);
/** Columns with one read, each in its loop. */
const readOnce = (count: number): readonly string[] => numbers(count).flatMap((i) => [...oneReturn(`col${String(i)}`, "f(j1)"), ...overTargets(`    use(G(col${String(i)}(j2)));`)]);
/** Columns that stay, because a second loop is around each read. After them come columns with one read, and each of them goes. */
const stayAndGo = (count: number): readonly string[] => [
  ...numbers(count).flatMap((i) => [...oneReturn(`col${String(i)}`, "f(j1)"), "  for (let o = 0; o < n; o++) {", ...overTargets(`    use(G(col${String(i)}(j2)));`).map((x) => `  ${x}`), "  }"]),
  ...numbers(count).flatMap((i) => [...oneReturn(`col${String(count + i)}`, "g(j1)"), ...overTargets(`    use(G(col${String(count + i)}(j2)));`)]),
];
/** The names of constants, with a comma between them. */
const constants = (from: readonly number[]): string => from.map((k) => `c${String(k)}`).join(", ");

/** This function gives the statements after each rule in its order, and it leaves no rule out. */
const eachRule = (lines: readonly string[]): readonly string[] => [deadKeys, aliases, deadConstants, onceCells, onceColumns, literals, stores, heldOnce, copies, deadConstants].reduce((out, rule) => rule(out), lines);
/** This function gives a block with a head, the lines of its body and an end. */
const blockOf = (head: string, body: readonly string[], end = "}"): readonly string[] => [head, ...body.map((x) => `  ${x}`), end];

/** Names of columns where one name is the start of another name. A read of the longer name is not a read of the shorter name. */
const COLUMNS = ["col1", "col12", "col123", "col2", "col21"];
/**
 * This function gives the lines of a column and the lines after the columns that read it. The column reads the column
 * `from` at `target`, if there is one. A read at `j2` has a place only after the column goes to a loop over `j2`. The use is a read that a column with statements can go to, a read that only a value can go
 * to, a read in a second loop, or no read.
 */
const columnOf = (name: string, from: string | undefined, long: boolean, target: "j1" | "j2", use: "keep" | "value" | "loop" | "none"): readonly [readonly string[], readonly string[]] => {
  const value = from === undefined ? "f(j1)" : `G(${from}(${target}))`;
  const lines = long ? [`  const ${name} = Q((j1) => {`, `    const b1 = ${value};`, "    return b1;", "  });"] : oneReturn(name, value);
  const loop = overTargets(use === "value" ? `    use(h(G(${name}(j2))));` : `    x1 = G(${name}(j2));`);
  if (use === "none") return [lines, []];
  return [lines, use === "loop" ? ["  for (let o = 0; o < n; o++) {", ...loop.map((x) => `  ${x}`), "  }"] : loop];
};
/** The lines of a run with columns. A column reads only a column before it in `names`, so no column reads itself. The declarations have each order. */
const columnRuns = fc.shuffledSubarray(COLUMNS, { minLength: 1 }).chain((names) =>
  fc
    .tuple(
      fc.tuple(...names.map((name, i) => fc.tuple(fc.nat(i), fc.boolean(), fc.constantFrom("j1", "j1", "j2"), fc.constantFrom("keep", "value", "loop", "none", "none")).map(([k, long, target, use]) => columnOf(name, k === i ? undefined : names[k], long, target, use)))),
      fc.shuffledSubarray([...names.keys()], { minLength: names.length }),
    )
    .map(([columns, order]) => [...order.flatMap((i) => columns[i]?.[0] ?? []), ...columns.flatMap(([, use]) => use)]),
);

describe("COMPILE.MODULE.COST: the work of the last pass", () => {
  it("COMPILE.MODULE.COST: the searches of a removal grow with the count of the constants, and not with its square", () => {
    const small = callsOf("indexOf", () => deadConstants(unread(20)));
    const large = callsOf("indexOf", () => deadConstants(unread(80)));
    expect(small).toBeGreaterThan(0);
    expect(large).toBeLessThanOrEqual(small * 5);
    expect(deadConstants(unread(80))).toStrictEqual(numbers(80).map((i) => `  use(x${String(i)});`));
  });

  it("COMPILE.MODULE.COST: the searches for the columns with one read grow with their count, and not with its square", () => {
    const small = callsOf("indexOf", () => onceColumns(readOnce(20)));
    const large = callsOf("indexOf", () => onceColumns(readOnce(80)));
    expect(small).toBeGreaterThan(0);
    expect(large).toBeLessThanOrEqual(small * 5);
    expect(onceColumns(readOnce(80))).toStrictEqual(numbers(80).flatMap(() => overTargets("    use(G(f(j2)));")));
  });

  it("COMPILE.MODULE.COST: the pass executes few different patterns, and their count does not grow with the count of the columns", () => {
    // The pattern of the declarations and the pattern of `binderOf` for the one name of the targets of the columns.
    expect(patternsOf(() => onceColumns(readOnce(2)))).toBeLessThanOrEqual(2);
    expect(patternsOf(() => onceColumns(readOnce(40)))).toBe(patternsOf(() => onceColumns(readOnce(2))));
    // One pattern finds each kind of constant.
    expect(patternsOf(() => deadConstants([...unread(4), ...cell("c1", "1"), "  let PK1;", "  const c2 = [];"]))).toBe(1);
    expect(patternsOf(() => onceCells([...cell("c1", "f(x)"), "  if (t) {", "    use(G(c1()));", "  }"]))).toBe(1);
    // The pattern of a store and the pattern of a move.
    expect(patternsOf(() => stores([...choice("t1", "  let t1;"), "  l2 = t1;"]))).toBeLessThanOrEqual(2);
  });

  it("COMPILE.MODULE.COST: the pass finds a name by a search of the text, and not by a list of all its words", () => {
    const decls = new Map([["A", "const A = B;"], ["B", "const B = 1;"], ["AB", "const AB = 1;"]]);
    const text = numbers(200).map((i) => `  use(x${String(i)}, BA, xA, A$, _A);`).join("\n");
    expect(executionsOf(() => liveDecls(decls, text))).toStrictEqual([]);
    expect([...liveDecls(decls, text).keys()]).toStrictEqual([]);
    expect([...liveDecls(decls, `${text}\nA`).keys()]).toStrictEqual(["A", "B"]);
    // The writes to the name of an alias: only a line with that name needs the pattern.
    const lines = (count: number): readonly string[] => ["  let a1 = f();", ...numbers(count).map((i) => `  use(x${String(i)}++);`), "  const b1 = a1;", "  use(b1);"];
    const more = (count: number): number => executionsOf(() => aliases(lines(count))).length;
    // The pattern of an alias reads each line one time.
    expect(more(40) - more(10)).toBe(30);
  });

  it("COMPILE.MODULE.COST: a print at a read starts no new walk from the first line", () => {
    const cells = (count: number): readonly string[] => numbers(count).flatMap((i) => [...cell(`c${String(i)}`, "f(x)"), `  use(G(c${String(i)}()));`]);
    for (const [pass, lines] of [[onceColumns, readOnce], [onceCells, cells]] as const) {
      const small = executionsOf(() => pass(lines(20))).length;
      expect(small).toBeGreaterThan(0);
      expect(executionsOf(() => pass(lines(80))).length).toBeLessThanOrEqual(small * 5);
    }
    expect(onceCells(cells(80))).toStrictEqual(numbers(80).map(() => "  use(G(f(x)));"));
    // A column that stays at first goes after a later change, because its read gets a place.
    expect(onceColumns([...oneReturn("col1", "f(j1)"), ...oneReturn("col2", "G(col1(j1))"), "  for (const o of K) {", "    use(G(col2(j1)));", "  }", ...oneReturn("col3", "g(j1)"), ...overTargets("    use(G(col3(j2)));")])).toStrictEqual([...oneReturn("col2", "G(f(j1))"), "  for (const o of K) {", "    use(G(col2(j1)));", "  }", ...overTargets("    use(G(g(j2)));")]);
  });

  it("V-104 COMPILE.MODULE.COST: a column that stays costs no new search after each column that goes", () => {
    const steps = (count: number): number => executionsOf(() => onceColumns(stayAndGo(count))).length + callsOf("indexOf", () => onceColumns(stayAndGo(count)));
    const small = steps(20);
    expect(small).toBeGreaterThan(0);
    expect(steps(80)).toBeLessThanOrEqual(small * 5);
    const lines = stayAndGo(80);
    expect(onceColumns(lines)).toStrictEqual([...lines.slice(0, 80 * 8), ...numbers(80).flatMap(() => overTargets("    use(G(g(j2)));"))]);
  });

  it("V-104 COMPILE.MODULE.COST: a print walks each part of a deep loop a fixed number of times", async () => {
    // The setup of the tests puts the gate of the keys around each print, and that gate walks the program too. So this test takes the module itself.
    const actual = await vi.importActual<typeof Module>("./module.ts");
    /** This function gives the count of each read of the form of a node in a print of a chain of bindings in a loop. */
    const readsOf = (levels: number): number => {
      let reads = 0;
      const seen = (e: Expr): Expr =>
        new Proxy(e, {
          get(target, key, receiver): unknown {
            if (key === "tag") reads++;
            return Reflect.get(target, key, receiver) as unknown;
          },
        });
      let e = seen(ref("n"));
      for (const i of numbers(levels)) {
        const name = `x${String(i)}`;
        e = seen(let_({ [name]: seen(ref("n")) }, seen(op("add", e, seen(v(name))))));
      }
      expect(actual.emitModule(seen(op("sum", seen(each(axes.all, e)))), { domains: [NumDomain], schema: { fields: { n: "number" } } }).ok).toBe(true);
      return reads;
    };
    // Two times the levels give two times the reads. A walk of all the parts below each part gives four times the reads.
    expect(readsOf(160) / readsOf(80)).toBeLessThan(2.2);
  });

  it("COMPILE.MODULE.COST: a run with no statement of a rule starts no rule", () => {
    // The statements of a small sheet: a loop with a value for each key, and a `catch` for each value.
    const small = ["  const H = CH(P);", "  const D = a + b;", "  const K0 = KO(H, RT, false, false);", "  for (const o of K0) {", "    try {", '      D[2][o] = k_number(R[o]["ps"] * v0);', "    } catch {", "      D[2][o] = E;", "    }", "  }", "  return DO(D[2]);"];
    const parts = { decls: new Map([["E", "const E = {};"]]), lines: small, kept: "", globals: new Set<string>() };
    expect(executionsOf(() => tidy(parts))).toStrictEqual([]);
    expect(tidy(parts).lines).toBe(small);
    // The search for the declarations runs one time, because no rule removes one. The walk of the lines has one search for each `const`.
    expect(callsOf("indexOf", () => tidy(parts, "throw"))).toBe(callsOf("indexOf", () => liveDecls(parts.decls, [parts.kept, ...small].join("\n"))) + 3);
    // Each kind of statement starts its rule. The pattern of the rule then reads the lines.
    for (const line of ["  const z1 = G(o1);", "  const j1 = x1[q1];", "  const x1 = x2;", "  const c1 = [];", "  let c1;", "  let PK1;", "  const c1 = L(() => {", "    const col1 = Q((j1) => {", "  const x1 = 5;", "  l1 = t1;", "      b1 = f();"]) {
      expect([line, executionsOf(() => tidyLines([...small, line, "    } catch {"])).length > 0]).toStrictEqual([line, true]);
    }
  });

  it("COMPILE.MODULE.COST: a rule also reads the statements that a rule before it makes", () => {
    // These lines have no store at first. The rule of the aliases makes one.
    expect(tidyLines(["  const t1 = f();", "  const x1 = t1;", "  l2 = x1;"])).toStrictEqual(["  l2 = f();"]);
  });

  const name = fc.constantFrom("a1", "b1", "b2", "c1", "c2", "t1", "t2", "j1", "j2", "l1", "o");
  const value = fc.oneof(name, fc.constantFrom("true", "7", "[]"), name.map((x) => `f(${x})`), name.map((x) => `G(${x})`), name.map((x) => `G(${x}())`), name.map((x) => `G(col1(${x}))`));
  const { block } = fc.letrec<{ readonly block: readonly string[]; readonly blocks: readonly string[] }>((tie) => ({
    blocks: fc.array(tie("block"), { maxLength: 4 }).map((xs) => xs.flat()),
    block: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      fc.oneof(
        fc.tuple(name, value).map(([x, code]) => [`const ${x} = ${code};`]),
        fc.tuple(name, value).map(([x, code]) => [`${x} = ${code};`]),
        fc.constantFrom("let c1;", "let PK1;", "let t1;", "let b1;").map((x) => [x]),
        value.map((x) => [`use(${x});`]),
        value.map((x) => [`const c1 = T(() => ${x});`]),
        fc.tuple(fc.constantFrom("c1", "c2"), value).map(([x, code]) => blockOf(`const ${x} = L(() => {`, [`return ${code};`], "});")),
        fc.tuple(fc.constantFrom("j1", "o"), value).map(([x, code]) => blockOf(`const col1 = Q((${x}) => {`, [`return ${code};`], "});")),
        fc.tuple(value, value).map(([x, code]) => ["let b1;", "try {", `  b1 = ${x};`, "} catch {", "  b1 = E;", "}", `l1 = ${code};`]),
        value.map((x) => ["const o1 = [];", "const o2 = [];", `o2.push(${x});`, "const z1 = G(o2);", "for (let i = 0; i < z1.length; i++) o1.push(z1[i]);", "use(o1);"]),
        fc.tuple(value, value).map(([x, code]) => ["let t1;", "if (x) {", `  t1 = ${x};`, "} else {", `  t1 = ${code};`, "}", "l1 = t1;"]),
      ),
      tie("blocks").map((xs) => blockOf("for (let q1 = 0; q1 < l1.length; q1++) {", ["const j1 = l1[q1][0];", ...xs])),
      fc.tuple(name, tie("blocks")).map(([x, xs]) => blockOf(`for (let ${x} = 0; ${x} < n; ${x}++) {`, xs)),
      fc.tuple(tie("blocks"), tie("blocks")).map(([xs, ys]) => [...blockOf("if (x) {", xs).slice(0, -1), ...blockOf("} else {", ys)]),
    ),
  }));
  const run = fc.array(block, { maxLength: 8 }).map((xs) => xs.flat().map((x) => `  ${x}`));

  it("COMPILE.MODULE.COST: a rule that the pass leaves out changes no line", async () => {
    let changed = 0;
    await fc.assert(fc.property(run, (lines) => {
      const out = tidyLines(lines);
      expect(out).toStrictEqual(eachRule(lines));
      if (out.length < lines.length) changed++;
    }), { numRuns: 1000 });
    // Most of the runs have a statement that a rule changes.
    expect(changed).toBeGreaterThan(300);
  });

  it("COMPILE.MODULE.COST: a line with only plain texts needs no tokens, and its code is the same", () => {
    const plain = '  const x1 = f("a b", r["x"]) ?? "" + "it: {";';
    expect(callsOf("charCodeAt", () => codeOf(plain))).toBe(0);
    expect(callsOf("charCodeAt", () => codeOf(`${plain}''`))).toBeGreaterThan(0);
    expect(codeOf(plain)).toBe("  const x1 = f(     , r[   ]) ??    +        ;");
    expect(codeOf("const x1 = 'a' + `b` + /c/;")).toBe("const x1 =     + ` ` +    ;");
    // An escaped quote does not end a text.
    expect(codeOf(String.raw`f("a\"b", c)`)).toBe("f(      , c)");
  });

  it("V-104 COMPILE.MODULE.COST: after the rule of the columns, no column is left that the rule can print at its read", async () => {
    let changed = 0;
    let kept = 0;
    await fc.assert(fc.property(columnRuns, (lines) => {
      const out = onceColumns(lines);
      expect(onceColumns(out)).toBe(out);
      if (out !== lines) changed++;
      if (out.some((x) => x.includes(" = Q("))) kept++;
    }), { numRuns: 1000 });
    expect(changed).toBeGreaterThan(300);
    expect(kept).toBeGreaterThan(300);
  });

  it("V-104 COMPILE.MODULE.COST: a column that stays goes later, when a move takes its fault away", () => {
    // The read of col1 is at j2, and it gets a loop over j2 when col2 goes.
    expect(onceColumns([...oneReturn("col1", "f(j1)"), ...oneReturn("col2", "G(col1(j2))"), ...overTargets("    use(G(col2(j2)));")])).toStrictEqual(overTargets("    use(G(G(f(j2))));"));
    // The column col2 in the body of col1 binds j1 again. When col2 goes, no line of the body binds j1.
    const around = ["  const col1 = Q((j1) => {", ...oneReturn("col2", "f(j1)", "    "), "    return G(col2(j1));", "  });"];
    expect(onceColumns([...around, ...overTargets("    use(G(col1(j2)));")])).toStrictEqual(overTargets("    use(G(G(f(j2))));"));
  });

  it("V-104 COMPILE.MODULE.SIZE.COLUMN: the read of a column is not the read of a column with a longer name", () => {
    const longer = [...oneReturn("col12", "g(j1)"), "  use(col12);"];
    expect(onceColumns([...oneReturn("col1", "f(j1)"), ...longer, ...overTargets("    use(G(col1(j2)));")])).toStrictEqual([...longer, ...overTargets("    use(G(f(j2)));")]);
  });

  const text = fc.constantFrom('"a"', '""', '"x: {"', '"f(c1)"', "c1", "G(c1)", " + ", "[", "]", "(", ")", " ", ";", "1");
  it("COMPILE.MODULE.COST: the code of a line with plain texts is the code that the tokens give", async () => {
    // The text `''` at the end makes the function read the tokens of the same line.
    await fc.assert(fc.property(fc.array(text, { maxLength: 12 }).map((xs) => xs.join(" ")), (line) => {
      expect(`${codeOf(line)}  `).toBe(codeOf(`${line}''`));
    }));
  });

  it("COMPILE.MODULE.SIZE.DEAD: the pass keeps a constant with a read before it, a name with two declarations and a block with no end", () => {
    const kept: readonly (readonly string[])[] = [
      ["  use(c1);", "  const c1 = [];"],
      ["  const f1 = () => {", "    let PK1;", "  };", "  const f2 = () => {", "    let PK1;", "  };"],
      ["  const c1 = L(() => {", "    return 1;"],
    ];
    for (const lines of kept) expect(deadConstants(lines)).toStrictEqual(lines);
  });

  it("COMPILE.MODULE.SIZE.DEAD: the lines that stay are the lines that a use reads, for each graph of constants", async () => {
    const COUNT = 6;
    // A constant can read each constant after it.
    const reads = fc.array(fc.subarray([...numbers(COUNT)]), { minLength: COUNT, maxLength: COUNT });
    await fc.assert(fc.property(reads, fc.subarray([...numbers(COUNT)]), (graph, used) => {
      const of = graph.map((to, i) => to.filter((k) => k > i));
      const live = new Set(used);
      for (const i of numbers(COUNT)) if (live.has(i)) for (const k of of[i] ?? []) live.add(k);
      const lines = of.map((to, i) => `  const c${String(i)} = T(() => f(${constants(to)}));`);
      const use = `  use(${constants(used)});`;
      expect(deadConstants([...lines, use])).toStrictEqual([...lines.filter((_, i) => live.has(i)), use]);
      expect(deadConstants([use, ...lines.toReversed()])).toStrictEqual([use, ...lines.filter((_, i) => live.has(i)).toReversed()]);
    }));
  });
});

/** This function gives the result of `inlineOps` for one declaration of `op_1`, one line and the other text `kept`. */
function inlined(decl: string, line: string, kept = ""): { readonly left: boolean; readonly line: string } {
  const { decls, lines } = inlineOps({ decls: new Map([["op_1", decl]]), lines: [line], kept, globals: new Set(["Math", "Number", "undefined"]) });
  return { left: decls.has("op_1"), line: lines.join(" ") };
}

/** This function compares a program with the interpreter, and gives its text in the form that a build prints. */
function inlineText(e: Expr): string {
  expectSame(e, SPANS, SPAN_RECORDS);
  return sourceOf(emitModule(e, { ...SPANS, faults: "value" }));
}

describe("COMPILE.MODULE.SIZE.INLINE: an op with one call", () => {
  it("COMPILE.MODULE.SIZE.INLINE: a call with names prints the body of the op, and each other call keeps the op", () => {
    const named = let_({ s: ref("iv") }, op("size", v("s")));
    const source = inlineText(named);
    expect(source).not.toContain("op_");
    expect(source).toMatch(/\(\w+\.hi-\w+\.lo\)|\(\w+\.hi - \w+\.lo\)/);
    // A second read of a parameter reads the name.
    expect(inlineText(let_({ s: ref("iv") }, op("twice", v("s"))))).not.toContain("op_");
    // Two calls keep the op, and so does a call with an argument that is not a name.
    expect(inlineText(let_({ s: ref("iv") }, op("add", op("size", v("s")), op("size", op("grown", v("s"), lit(1))))))).toContain("op_");
    expect(inlineText(op("size", op("grown", ref("iv"), n)))).toContain("op_");
    // An op that fails keeps its check, with the error of the interpreter.
    expect(inlineText(let_({ s: ref("iv") }, op("ifError", op("fails", v("s")), lit(7))))).toContain("k_number");
  });

  it("COMPILE.MODULE.SIZE.INLINE: the pass writes a call as the body, with each parameter as its argument", () => {
    expect(inlined("const op_1 = (a,b)=>a+b*a;", "  use(op_1(y1, y2));")).toStrictEqual({ left: false, line: "  use((y1+y2*y1));" });
    expect(inlined("const op_1 = a=>a.a;", "  use(op_1(y1));")).toStrictEqual({ left: false, line: "  use((y1.a));" });
    expect(inlined("const op_1 = (a, b) => ({ from: a, b, a: 1, c: [a, b], d: b });", "  use(op_1(y1, y2));").line).toBe("  use((({ from: y1, b:y2, a: 1, c: [y1, y2], d: y2 })));");
    expect(inlined('const op_1 = a=>a === "a";', "  use(op_1(y1));").line).toBe('  use((y1 === "a"));');
    expect(inlined("const op_1 = a=>a === 'a';", "  use(op_1(y1));").line).toBe("  use((y1 === 'a'));");
    expect(inlined("const op_1 = a=>Math.max(a, 1)/a/2;", "  use(op_1(y1));").line).toBe("  use((Math.max(y1, 1)/y1/2));");
    expect(inlined("const op_1 = a=>typeof a===\"number\"?true:null;", "  use(op_1(y1));").line).toBe('  use((typeof y1==="number"?true:null));');
    expect(inlined("const op_1 = a=>({ a });", "  use(op_1(y1));").line).toBe("  use((({ a:y1 })));");
    expect(inlined("const op_1 = a=>[1.5e3, .5, a[0]/2];", "  use(op_1(y1));").line).toBe("  use(([1.5e3, .5, y1[0]/2]));");
    expect(inlined("const op_1 = a=>({ Math, x: void a, y: NaN, z: Infinity, u: false });", "  use(op_1(y1));").line).toBe("  use((({ Math, x: void y1, y: NaN, z: Infinity, u: false })));");
    expect(inlined("const op_1 = a=>(\n  a\n);", "  use(op_1(y1));").line).toBe("  use((( y1 )));");
    // The check of a domain holds the body of its one check.
    const { decls } = inlineOps({ decls: new Map([["v_1", "const v_1 = b=>b.x>0;"], ["k_d", "const k_d = (x) => (v_1(x) ? x : F());"]]), lines: [], kept: "", globals: new Set() });
    expect([...decls]).toStrictEqual([["k_d", "const k_d = (x) => ((x.x>0) ? x : F());"]]);
    // A call in a text is not a call.
    expect(inlined("const op_1 = a=>a;", '  use("op_1(y1)", op_1(y2));', "")).toStrictEqual({ left: true, line: '  use("op_1(y1)", op_1(y2));' });
  });

  it("COMPILE.MODULE.SIZE.INLINE: a call stays when the op has a second read, or its arguments are not names", () => {
    const op1 = "const op_1 = a=>a+1;";
    expect(inlined(op1, "  use(op_1(y1), op_1(y2));").left).toBe(true);
    expect(inlined(op1, "  use(op_1(y1));", "use(op_1)").left).toBe(true);
    expect(inlined(op1, "  use(op_1(y1 + 1));").left).toBe(true);
    expect(inlined(op1, "  use(op_1(f(y1)));").left).toBe(true);
    expect(inlined(op1, "  use(op_1(1));").left).toBe(true);
    expect(inlined(op1, "  use(op_1());").left).toBe(true);
    expect(inlined(op1, "  use(op_1(y1, y2));").left).toBe(true);
    expect(inlined(op1, "  use(xop_1(y1));").left).toBe(true);
    expect(inlined(op1, "  use(a.op_1(y1));").left).toBe(true);
    expect(inlined(op1, "  use(1);").left).toBe(true);
  });

  it("COMPILE.MODULE.SIZE.INLINE: a body that a site cannot hold keeps its function", () => {
    const refused = [
      "const op_1 = ()=>1;",
      "const op_1 = (a=1)=>a;",
      "const op_1 = (...a)=>a;",
      "const op_1 = ({a})=>a;",
      "const op_1 = function (a) { return a; };",
      "const op_1 = async a=>a;",
      "const op_1 = a=>{ return a; };",
      "const op_1 = a=>{};",
      "const op_1 = a=>b=>a;",
      "const op_1 = a=>a=1;",
      "const op_1 = a=>a+=1;",
      "const op_1 = a=>a++;",
      "const op_1 = a=>--a;",
      "const op_1 = a=>`${a}`;",
      "const op_1 = a=>/a/.test(a);",
      "const op_1 = a=>typeof /a/;",
      "const op_1 = a=>a // a\n;",
      "const op_1 = a=>outer(a);",
      "const op_1 = a=>this.x;",
      "const op_1 = a=>arguments[0];",
      "const op_1 = a=>new Foo(a);",
      "const op_1 = a=>a in b;",
      "const op_1 = a=>({ f(x) { return x; } });",
      "const op_1 = a=>({ get x() { return a; } });",
      "const op_1 = a=>({ other });",
      "const op_1 = a=>'a\nb';",
      "const op_1 = a=>a;\nconst op_2 = 1, x = 2",
    ];
    for (const decl of refused) expect([decl, inlined(decl, "  use(op_1(y1));").left]).toStrictEqual([decl, true]);
  });
});

describe("COMPILE.MODULE.SIZE.FLAT: list helpers with no depth", () => {
  const nested = { fields: { xs: { list: "number" }, ys: { list: { list: "number" } } } } as const;

  it("COMPILE.MODULE.SIZE.FLAT: a module with depth 0 prints no depth, also with plain lists", () => {
    const e = op("sum", ref("xs"));
    const source = expectSame(e);
    expect(source).toContain("function LI(x, t) {");
    expect(source).toMatch(/LI\(r\["xs"\], \w+\)/);
    expect(source).not.toContain("h - 1");
    const plain = sourceOf(emitModule(e, { ...OPTIONS, lists: "plain" }));
    expect(plain).toContain("function LA(x, t) {");
    expect(plain).toMatch(/LA\(r\["xs"\], \w+\)/);
    expect(plain).not.toContain("h - 1");
    const m = make(plain);
    expect(m.run([{ n: 1, w: 1, b: true, xs: [1, 2] }], VARS)).toStrictEqual([3]);
    expect(() => m.run([{ n: 1, w: 1, b: true, xs: ["a"] }], VARS)).toThrow("does not keep the schema");
  });

  it("COMPILE.MODULE.SIZE.FLAT: a module with another depth and fuse false keep the depth", () => {
    const e = op("sum", ref("xs"));
    const deep = sourceOf(emitModule(e, { domains: [NumDomain], schema: nested }));
    expect(deep).toContain("function LI(x, h, t) {");
    expect(deep).toMatch(/LI\(r\["xs"\], 0, \w+\)/);
    expect(deep).toMatch(/LI\(r\["ys"\], 1, \w+\)/);
    const deepPlain = sourceOf(emitModule(e, { domains: [NumDomain], schema: nested, lists: "plain" }));
    expect(deepPlain).toContain("function LA(x, h, t) {");
    expect(sourceOf(emitModule(e, { ...OPTIONS, fuse: false }))).toContain("function LI(x, h, t) {");
    const list = { kind: "vex.list", items: [{ key: "0", result: { ok: true, value: input(1) } }] };
    expect(make(deep).run([{ xs: input(4), ys: list }], {})).toStrictEqual([4]);
    expect(() => make(deep).run([{ xs: input(4), ys: input(1) }], {})).toThrow("does not keep the schema");
  });
});

describe("COMPILE.MODULE.SIZE: the pass and P17", { timeout: propertyTimeout(60_000) }, () => {
  it("COMPILE.MODULE.SIZE: the pass keeps a module with no such code", () => {
    const parts = { decls: new Map([["F", "function F() { throw E; }"]]), lines: ["  const out = F();", "  return out;"], kept: "export function run() {", globals: new Set<string>() };
    expect(tidy(parts)).toStrictEqual({ decls: parts.decls, lines: parts.lines });
  });

  it("COMPILE.MODULE.SIZE: the option fuse decides the pass, also in a sheet", () => {
    const columns = new Map<string, Expr>([["A", op("count", NOTHING)]]);
    const sheet = { domains: [NumDomain], schema: { fields: { n: "number" } }, kinds: { A: "number" } } as const;
    expect(sourceOf(emitSheetModule(columns, sheet))).not.toContain("FI(");
    expect(sourceOf(emitSheetModule(columns, { ...sheet, fuse: false }))).toContain("FI(");
  });

  const lists = fc.constantFrom<Expr>(NOTHING, FAILS, FAILS_AT_KEY, EMPTY, one, op("fill", lit(0), n), op("fill", lit(2), n), each(axes.all, n), each(axes.window(-1, 1), op("divide", n, w)), ref("xs"));
  const branch = fc.tuple(lists, lists).map(([a, b]) => op("if", ref("b"), a, b));
  const others = fc.constantFrom<Expr>(NOTHING, FAILS, EMPTY, op("fill", lit(0), y), op("fill", lit(0), op("divide", lit(1), y)));
  const part = fc.oneof(lists, branch, fc.tuple(others, fc.boolean()).map(([no, s]) => branches(op("fill", lit(1), y), no, ...(s ? [lit({ strict: true })] : []))), fc.tuple(lists, lists).map(([a, b]) => op("append", a, b)), fc.tuple(branch, fc.boolean()).map(([b, s]) => op("flat", each(axes.all, b), ...(s ? [lit({ strict: true })] : []))));
  const chain = fc.tuple(part, part).map(([a, b]) => op("append", a, b));
  const uses: fc.Arbitrary<(l: Expr) => Expr> = fc.constantFrom(
    (l: Expr) => l,
    (l: Expr) => op("count", l),
    (l: Expr) => op("ifError", op("sum", l), lit(-1)),
    (l: Expr) => let_({ ys: l }, op("add", op("count", v("ys")), op("count", op("append", one, v("ys"))))),
    (l: Expr) => fold(axes.all, { ys: l }, { ys: op("append", v("ys"), one) }, op("count", v("ys"))),
    (l: Expr) => fold(axes.list(l), { s: lit(0) }, { s: op("add", v("s"), lit(1)) }, v("s")),
    (l: Expr) => fold(axes.all, { ys: EMPTY, s: lit(0) }, { ys: fold(axes.list(v("ys")), { a: l }, { a: v("a") }, v("a")), s: op("count", v("ys")) }, v("s")),
    (l: Expr) => rec({ s: lit("o1"), c: op("count", l) }),
  );

  it("COMPILE.MODULE.SIZE P17: a random program with these forms gives the value of the interpreter at each key", async () => {
    await fc.assert(
      fc.property(fc.oneof(part, chain), uses, (l, use) => {
        const e = use(l);
        const small = emitModule(e, OPTIONS);
        expect(small.ok).toBe(emitModule(e, { ...OPTIONS, fuse: false }).ok);
        fc.pre(small.ok);
        expectSame(e);
      }),
    );
  });
});

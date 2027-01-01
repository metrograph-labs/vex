import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, compilerVersion, dataOf, DEFAULT_DOMAINS, domainsOf, evaluateAll, explainAt, jsonOf, moduleOf, programOf, slopeProgram, spaceOf, tableOf, ToolError } from "./tools.ts";
import { Vec2 } from "@mark1russell7/vex-domains";

/** The text of the compiler of this repository: a working copy. */
const WORKING_COPY = `${(JSON.parse(readFileSync(new URL("../../compiler/package.json", import.meta.url), "utf8")) as { readonly version: string }).version} (working copy)`;

const vec = (x: number, y: number): unknown => ({ $vex: "domain", domain: "Vec2", value: [x, y] });
const ref = (field: string): unknown => ({ tag: "ref", path: [field] });
const app = (op: string, ...args: unknown[]): unknown => ({ tag: "app", op, args });
const lit = (value: unknown): unknown => ({ tag: "lit", value });
const x = (i: number): unknown => ({ tag: "var", name: `x${String(i)}` });
const all = (body: unknown): unknown => ({ tag: "each", axis: { t: "all" }, body });

/** A small program whose list doubles at each `let`: `levels` levels give 2 ** levels items. */
const doubled = (levels: number): unknown => {
  let e = app("count", x(levels));
  for (let i = levels; i > 0; i--) e = { tag: "let", bind: { [`x${String(i)}`]: app("append", x(i - 1), x(i - 1)) }, body: e };
  return { tag: "let", bind: { x0: app("fill", lit(1), lit(0)) }, body: e };
};

/** A small program whose text doubles at each level. The first text has 64 code units, so 40 levels give 2 ** 46. */
const doubledText = (levels: number): unknown => {
  let e = app("length", x(levels));
  for (let i = levels; i > 0; i--) e = { tag: "let", bind: { [`x${String(i)}`]: app("concat", x(i - 1), x(i - 1)) }, body: e };
  return { tag: "let", bind: { x0: lit("x".repeat(64)) }, body: e };
};

describe("the inputs of the tools", () => {
  it("names the domains by their import name or their own name, in the order of the input", () => {
    expect(domainsOf(undefined)).toBe(DEFAULT_DOMAINS);
    expect(domainsOf(["Vec2Domain", "Num"]).map((d) => d.name)).toEqual(["Vec2", "Num"]);
    expect(() => domainsOf(["Nope"])).toThrow(ToolError);
    expect(() => domainsOf(["Nope"])).toThrow(/no domain has the name "Nope"/);
  });

  it("reads a program as JSON data or as JSON text, and gives the reason for a program that is not valid", () => {
    expect(programOf(app("add", ref("n"), lit(1)), DEFAULT_DOMAINS)).toEqual({ tag: "app", op: "add", args: [{ tag: "ref", path: ["n"] }, { tag: "lit", value: 1 }] });
    expect(programOf('{"tag":"lit","value":2}', DEFAULT_DOMAINS)).toEqual({ tag: "lit", value: 2 });
    expect(() => programOf({ tag: "loop" }, DEFAULT_DOMAINS)).toThrow('the program is not valid: the JSON is not a valid Vex expression. the expression has a node with the tag "loop", and this version of Vex does not know it');
    expect(() => programOf("not json", DEFAULT_DOMAINS)).toThrow("the program is not valid: the text is not JSON.");
  });

  it("LOOP.SIZE: vex_check refuses a step of a loop that appends a list to itself, and accepts a step that appends one item", () => {
    const fold = (next: unknown): unknown => ({ tag: "fold", axis: { t: "all" }, init: { xs: lit({ kind: "vex.list", items: [] }) }, step: { xs: next }, result: app("count", { tag: "var", name: "xs" }) });
    const xs = { tag: "var", name: "xs" };
    expect(() => check({ program: fold(app("append", xs, xs)) })).toThrow(
      'the program is not valid: the expression has a node "fold" whose step gives the name "xs" a value that uses the lists of the loop more than one time in its size, at the op "append" (LOOP.SIZE).',
    );
    expect(check({ program: fold(app("append", xs, app("fill", lit(1), ref("n")))) })).toMatchObject({ ok: true });
  });

  it("DOC.ENTRY: reads a program as a document, as JSON data or as JSON text, and gives the location of a part that is not valid", () => {
    const document = { type: ["ops", "add"], value: [{ type: "ref", value: ["self", "n"] }, 1] };
    expect(programOf(document, DEFAULT_DOMAINS)).toEqual(app("add", ref("n"), lit(1)));
    expect(programOf(JSON.stringify(document), DEFAULT_DOMAINS)).toEqual(app("add", ref("n"), lit(1)));
    expect(() => programOf({ type: ["ops", "add"], value: [{ type: "ref", value: ["world", "n"] }] }, DEFAULT_DOMAINS)).toThrow(
      new ToolError('the program is not valid: the document is not valid at "/value/0/value/0": The root world is not open here. The open roots are self, names.'),
    );
  });

  it("reads the values of domains in data, and gives the JSON form of a value", () => {
    expect(dataOf({ size: vec(1, 2) }, DEFAULT_DOMAINS)).toEqual({ size: new Vec2(1, 2) });
    expect(() => dataOf({ $vex: "domain", domain: "Nope", value: 1 }, DEFAULT_DOMAINS)).toThrow('the data is not valid: no domain "Nope" decodes a literal');
    expect(jsonOf(new Vec2(1, 2), DEFAULT_DOMAINS)).toEqual(vec(1, 2));
    expect(jsonOf(3, DEFAULT_DOMAINS)).toBe(3);
    // A value without a JSON form gives its text.
    expect(jsonOf(new Vec2(1, 2), [])).toEqual({ text: "(1, 2)" });
    expect(jsonOf(() => 1, DEFAULT_DOMAINS)).toEqual({ text: "() => 1" });
  });

  it("makes each kind of space, and gives the reason for records of the wrong shape", () => {
    expect(spaceOf({ kind: "array", records: [{ n: 1 }, { n: 2 }] }, DEFAULT_DOMAINS).keys).toEqual(["0", "1"]);
    expect(spaceOf({ kind: "record", records: { A: { n: 1 } } }, DEFAULT_DOMAINS).keys).toEqual(["A"]);
    expect(spaceOf({ kind: "grid", records: [[{ n: 1 }, { n: 2 }]] }, DEFAULT_DOMAINS).keys).toEqual(["0,0", "0,1"]);
    expect(spaceOf({ kind: "tree", records: { r: {}, c: {} }, parents: { c: "r" } }, DEFAULT_DOMAINS).keys).toEqual(["r", "c"]);
    expect(spaceOf({ kind: "graph", records: { a: {}, b: {} }, edges: { a: ["b"] } }, DEFAULT_DOMAINS).keys).toEqual(["a", "b"]);
    expect(spaceOf({ kind: "tree", records: { r: {} } }, DEFAULT_DOMAINS).keys).toEqual(["r"]);
    expect(spaceOf({ kind: "graph", records: { a: {} } }, DEFAULT_DOMAINS).keys).toEqual(["a"]);
    expect(() => spaceOf({ kind: "array", records: {} }, DEFAULT_DOMAINS)).toThrow("a space of the kind array needs a list of records");
    expect(() => spaceOf({ kind: "grid", records: [1] }, DEFAULT_DOMAINS)).toThrow("a space of the kind grid needs a list of rows of records");
    expect(() => spaceOf({ kind: "record", records: [] }, DEFAULT_DOMAINS)).toThrow("a space of the kind record needs an object of records by key");
    expect(() => spaceOf({ kind: "tree", records: null }, DEFAULT_DOMAINS)).toThrow("a space of the kind tree needs an object of records by key");
  });
});

describe("the tools", () => {
  it("vex_check gives the step, the size, the nesting, the reads and the tier of a program", () => {
    expect(check({ program: app("add", ref("n"), app("sum", all(ref("w")))) })).toEqual({
      ok: true,
      step: "A",
      stepReason: "each construct of the program is of step A",
      nodes: 5,
      nesting: 4,
      reads: [
        { path: "n", at: [], axes: [] },
        { path: "w", at: [], axes: ["all"] },
      ],
      tier2: "the compiler gives generated code",
    });
    // A program nested deeper than 500 levels has no generated code.
    let deep: unknown = lit(1);
    for (let i = 0; i < 501; i++) deep = app("add", deep, lit(1));
    expect(check({ program: deep })).toMatchObject({ tier2: "tier 1 only: the expression is nested 502 levels deep, and the limit is 500" });
  });

  it("vex_evaluate gives the value or the error at each key: the cell of a grid as one vector", () => {
    // The component-wise maximum of the sizes, at least 1 by 1.
    const cell = app("max", app("reduce", all(ref("size")), lit("max")), lit(1));
    const space = { kind: "array" as const, records: [{ size: vec(10, 20) }, { size: vec(30, 5) }] };
    expect(evaluateAll({ program: cell, space })).toEqual([
      { key: "0", ok: true, value: vec(30, 20) },
      { key: "1", ok: true, value: vec(30, 20) },
    ]);
    // An error has its code, its kind, its message and the path of its node. A variable can hold a value of a domain.
    expect(evaluateAll({ program: app("add", ref("missing"), lit(1)), space, origins: ["1"] })).toEqual([
      { key: "1", ok: false, error: { code: "#N/A", kind: "missing-field", message: expect.any(String) as unknown, path: [0] } },
    ]);
    expect(evaluateAll({ program: app("add", ref("size"), { tag: "var", name: "d" }), space, vars: { d: vec(1, 1) }, domains: ["Vec2Domain"] })).toEqual([
      { key: "0", ok: true, value: vec(11, 21) },
      { key: "1", ok: true, value: vec(31, 6) },
    ]);
    // A list gives each item with its key.
    expect(evaluateAll({ program: all(ref("size")), space, origins: ["0"] })).toEqual([
      { key: "0", ok: true, value: { list: [{ key: "0", ok: true, value: vec(10, 20) }, { key: "1", ok: true, value: vec(30, 5) }] } },
    ]);
  });

  it("STEP.TOOLS STEP.MAX ITERATE.LIMIT.DATA: vex_check gives step B for a data limit, and maxStep A refuses it", () => {
    const program = { type: "iterate", value: { limit: { type: "size", value: { axis: { type: ["axes", "all"], value: {} } } }, init: {}, step: {}, result: 1 } };
    const reason = 'the node "iterate.size" at the root needs step B';
    expect(check({ program })).toMatchObject({ ok: true, step: "B", stepReason: reason });
    expect(() => check({ program, maxStep: "A" })).toThrow(`up to A: ${reason} (STEP.MAX)`);
  });

  it("STEP.TOOLS STEP.MAX FIX.MONOTONE: vex_check gives step B for a column, and it gives the reason of a step without a proof", () => {
    const up = { tag: "last", name: "x" };
    const column = (step: unknown): unknown => ({ tag: "fix", name: "x", join: "or", init: lit(false), step });
    const program = column(app("or", up, lit(false)));
    const reason = 'the node "fix" at the root needs step B';
    expect(check({ program })).toMatchObject({ ok: true, step: "B", stepReason: reason });
    expect(() => check({ program, maxStep: "A" })).toThrow(`up to A: ${reason} (STEP.MAX)`);
    expect(() => check({ program: column(app("not", up)) })).toThrow('the step of the "fix" "x" does not move one way: it moves against the last round');
    expect(() => check({ program: column(app("eq", up, lit(true))) })).toThrow('the op "eq" has no rule of direction');
  });

  it("STEP.TOOLS FIX.TRACE: vex_explain gives each round of a column", () => {
    const program = { tag: "fix", name: "x", join: "max", init: lit(1), step: app("clamp", app("add", { tag: "last", name: "x" }, lit(1)), lit(0), lit(3)) };
    const space = { kind: "array", records: [{}, {}, {}] } as const;
    const text = explainAt({ program, space, origin: "0" });
    expect(text.split("\n")[0]).toBe('step B: the node "fix" at the root needs step B');
    expect(text).toContain("fix x max: round 0, 3 rows changed");
    expect(text).toContain("fix x max: round 2, 3 rows changed");
    expect(text).toContain("fix x max: round 3, 0 rows changed");
    expect(text).not.toContain("round 4");
  });

  it("STEP.TOOLS: vex_check gives the step and the reason, and vex_explain gives the step on its first line", () => {
    const program = app("add", ref("n"), lit(1));
    const space = { kind: "array", records: [{ n: 2 }] } as const;
    for (const maxStep of ["A", "B", "C"] as const) expect(check({ program, maxStep })).toMatchObject({ ok: true, step: "A", stepReason: "each construct of the program is of step A" });
    expect(explainAt({ program, space, origin: "0" }).split("\n")[0]).toBe("step A: each construct of the program is of step A");
    // STEP.MAX: a value of maxStep that is not a step makes the program not valid in each tool.
    const bad = { program, maxStep: "D" as "A" };
    const reason = 'the option maxStep "D" is not a step of Vex. The steps are A, B, C (STEP.MAX)';
    expect(() => check(bad)).toThrow(reason);
    expect(() => evaluateAll({ ...bad, space })).toThrow(reason);
    expect(() => explainAt({ ...bad, space, origin: "0" })).toThrow(reason);
    expect(() => moduleOf({ ...bad, schema: { fields: { n: "number" } } })).toThrow(reason);
    expect(() => programOf(program, [], "D" as "A")).toThrow(reason);
  });

  it("vex_explain gives the trace at one key", () => {
    const text = explainAt({ program: app("add", ref("n"), lit(1)), space: { kind: "array", records: [{ n: 2 }] }, origin: "0" });
    expect(text).toContain("add");
    expect(text).toContain("3");
  });

  it("WORK.LIMIT: vex_evaluate and vex_explain stop a small program whose list doubles at each let", () => {
    const space = { kind: "array" as const, records: [{}, {}] };
    const stopped = { ok: false, error: { code: "#WORK!", kind: "work", path: [] } };
    expect(evaluateAll({ program: doubled(22), space })).toMatchObject([{ key: "0", ...stopped }, { key: "1", ...stopped }]);
    expect(evaluateAll({ program: doubled(10), space, origins: ["0"] })).toEqual([{ key: "0", ok: true, value: 1024 }]);
    expect(explainAt({ program: doubled(18), space, origin: "0" })).toContain("#WORK!");
  });

  it("WORK.LIMIT WORK.TEXT V-105: vex_evaluate and vex_explain stop a small program whose text doubles at each let [WORK.TEXT]", () => {
    const space = { kind: "array" as const, records: [{}] };
    expect(evaluateAll({ program: doubledText(40), space })).toMatchObject([{ key: "0", ok: false, error: { code: "#WORK!", kind: "work", path: [] } }]);
    expect(evaluateAll({ program: doubledText(10), space })).toEqual([{ key: "0", ok: true, value: 65_536 }]);
    expect(explainAt({ program: doubledText(40), space, origin: "0" })).toContain("#WORK!");
  });

  it("SLOPE.TOOLS: vex_slope gives the program of the slope, or the reason", () => {
    const d = { tag: "var", name: "d" };
    const area = app("multiply", d, app("multiply", d, ref("w")));
    const made = slopeProgram({ program: area, vars: { d: 1 } }) as { readonly ok: boolean; readonly program: unknown };
    expect(made.ok).toBe(true);
    const space = { kind: "array", records: [{ w: 5 }] } as const;
    expect(evaluateAll({ program: made.program, space, vars: { d: 3 } })).toEqual([{ key: "0", ok: true, value: 30 }]);
    const byField = slopeProgram({ program: area, fields: { w: 2 } }) as { readonly program: unknown };
    expect(evaluateAll({ program: byField.program, space, vars: { d: 3 } })).toEqual([{ key: "0", ok: true, value: 18 }]);
    expect(slopeProgram({ program: app("nothing", d), vars: { d: 1 } })).toEqual({ ok: false, reason: 'the op "nothing" has no slope' });
  });

  it("vex_module names the version of its compiler in each result", () => {
    expect(compilerVersion({ version: "1.2.3", main: "./build/index.js" })).toBe("1.2.3");
    expect(compilerVersion({ version: "1.2.3", main: "./src/index.ts" })).toBe("1.2.3 (working copy)");
    expect(moduleOf({ program: app("add", ref("n"), lit(1)), domains: ["NumDomain"], schema: { fields: { n: "number" } } })).toMatchObject({ ok: true, compiler: WORKING_COPY });
  });

  it("vex_module gives the source of a module, or the reason that the program cannot be one", () => {
    const m = moduleOf({ program: app("add", ref("n"), lit(1)), domains: ["NumDomain"], schema: { fields: { n: "number" } }, name: "plusOne" }) as { readonly ok: boolean; readonly source: string };
    expect(m.ok).toBe(true);
    expect(m.source).toContain("export function plusOne(");
    expect(moduleOf({ program: { tag: "ext", kind: "note", data: null }, schema: {} })).toEqual({ ok: false, reason: 'the extension "note"', compiler: WORKING_COPY });
    // COMPILE.MODULE.TREE: the module of a tree space takes the parents.
    const children = { tag: "each", axis: { t: "children" }, body: ref("n") };
    const tree = moduleOf({ program: app("count", children), schema: { fields: { n: "number" } }, space: "tree" }) as { readonly ok: boolean; readonly source: string };
    expect(tree.source).toContain("export function run(records, vars, parents) {");
    // COMPILE.MODULE.GRAPH: the module of a graph space takes the edges.
    const successors = { tag: "each", axis: { t: "successors" }, body: ref("n") };
    const graph = moduleOf({ program: app("count", successors), schema: { fields: { n: "number" } }, space: "graph" }) as { readonly ok: boolean; readonly source: string };
    expect(graph.source).toContain("export function run(records, vars, edges) {");
  });

  it("COMPILE.MODULE.NAMED COMPILE.MODULE.OPTIONAL: vex_module takes named records and optional fields, and gives the types", () => {
    const program = app("gt", { tag: "ref", path: ["hours"], at: [{ t: "key", key: "power.grid" }] }, lit(24));
    const schema = { fields: { hours: "number" }, optional: ["hours"] } as const;
    const m = moduleOf({ program, schema, space: "record" }) as { readonly ok: boolean; readonly source: string; readonly types: string };
    expect(m.ok).toBe(true);
    // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
    const { run, VEX_ERROR } = new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as { readonly run: (records: unknown, vars: unknown) => unknown; readonly VEX_ERROR: unknown };
    expect(run({ "power.grid": { hours: 30 }, water: {} }, {})).toEqual({ "power.grid": true, water: true });
    expect(run({ "power.grid": {} }, {})).toEqual({ "power.grid": VEX_ERROR });
    expect(m.types).toContain("  readonly hours?: number | null | undefined;");
    expect(moduleOf({ program, schema: { fields: {}, optional: ["hours"] }, space: "record" })).toEqual({ ok: false, reason: 'the schema names the field "hours" as optional, and it gives no kind for the field', compiler: WORKING_COPY });
  });
});

/** This function gives a call of `vex_table` with no row, for the columns that the tool refuses. */
const refusal = (...columns: Parameters<typeof tableOf>[0]["columns"]) => () => tableOf({ columns, rows: [] });

describe("vex_table", () => {
  const cost = app("multiply", ref("price"), ref("count"));
  const columns = [
    { name: "price", type: "number" },
    { name: "count", type: "number" },
    { name: "cost", type: "formula", program: cost },
    { name: "each", type: "formula", result: "number", program: app("divide", ref("cost"), ref("count")) },
    { name: "large", type: "formula", result: "boolean", program: app("gt", ref("cost"), lit(100)) },
  ] as const;

  it("TABLE.ENTRY: gives the cells, the count of the errors and the totals of a table", () => {
    expect(tableOf({ columns, rows: [{ price: 2, count: 10 }, { price: 5, count: 30 }, { price: 7 }] })).toMatchObject({
      rows: [{ cost: { value: 20 }, each: { value: 2 }, large: { value: false } }, { cost: { value: 150 }, each: { value: 5 }, large: { value: true } }, { cost: { error: { code: "#N/A" } } }],
      errors: 3,
      // The price of one part over the rows is 170 ÷ 40, and not the mean of 2 and 5.
      totals: { price: { kind: "sum", value: 14 }, count: { kind: "sum", value: 40 }, cost: { kind: "sum", value: 170, skipped: 1 }, each: { kind: "rate", value: 4.25, skipped: 1 } },
    });
  });

  it("refuses two columns with one name, a formula with no program and a program that is not valid, by the name of the column", () => {
    expect(refusal({ name: "a", type: "number" }, { name: "a", type: "text" })).toThrow(new ToolError("two columns of the table have the same name"));
    expect(refusal({ name: "a", type: "formula" })).toThrow(new ToolError('the formula column "a" has no program'));
    expect(refusal({ name: "a", type: "formula", program: { tag: "loop" } })).toThrow(/^in the column "a", the program is not valid: .*does not know it/);
    expect(() => tableOf({ columns, rows: [], domains: ["Nope"] })).toThrow('no domain has the name "Nope"');
  });

  it("TABLE.PROGRAM: gives the error of a program that is not a formula of a table in its cells", () => {
    expect(tableOf({ columns: [{ name: "x", type: "formula", program: app("sum", all(ref("a"))) }], rows: [{ a: 1 }] })).toMatchObject({ rows: [{ x: { error: { code: "#VALUE!" } } }], errors: 1, totals: {} });
  });
});

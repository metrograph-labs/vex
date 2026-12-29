/**
 * A standalone module over named records (COMPILE.MODULE.NAMED), and the fields that a record can be without
 * (COMPILE.MODULE.OPTIONAL). The interpreter over `space.record` is the reference. The seeds of the random programs and
 * of the random records come from `@mark1russell7/rigor-generators`, so each failure names a seed that replays it.
 */
import { deriveSeed, random, seedOf, type Random } from "@mark1russell7/rigor-generators";
import { app, axes, type Axis, cell, each, evaluate, fold, index, isVexList, key, let_, lit, offset, origin, other, parent, rec, ref, SheetRun, space, v, vexList, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DispatchModuleOptions, emitModule, emitSheetModule, type ModuleOptions } from "./module.ts";
import { tiered } from "./tiers.ts";
import { propertyTimeout } from "../../testkit/src/fc-timeout.ts";

/** The records of a run by key. */
type Records = Readonly<Record<string, unknown>>;

interface Loaded {
  readonly run: (...args: readonly unknown[]) => Readonly<Record<string, unknown>>;
  readonly VEX_ERROR: unknown;
  readonly VexContractError: new () => Error;
}

const DOMAINS = [NumDomain, BoolDomain, TextDomain];
const SCHEMA = {
  fields: { n: "number", id: "string", hours: "number", stopped: "boolean", note: "string", tags: { list: "number" } },
  optional: ["hours", "stopped", "note", "tags"],
} as const;
const OPTIONS: ModuleOptions = { domains: DOMAINS, schema: SCHEMA, space: "record" };
const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
const ifError = (e: Expr, fallback: Expr): Expr => op("ifError", e, fallback);
const tags = (...values: readonly number[]): unknown => vexList(values.map((value, i) => ({ key: String(i), result: { ok: true, value } })));

const RECORDS: Records = {
  "power.grid": { n: 1, id: "water", hours: 30, stopped: true, note: "a", tags: tags(1, 2) },
  water: { n: 2, id: "power.grid" },
  "7": { n: 3, id: "missing", hours: null, stopped: undefined, note: "b", tags: tags() },
};

/** A condition over a named record, as a page of steps has it. */
const LONG_STOP = op("and", ref("stopped", [key("power.grid")]), op("gt", ref("hours", [key("power.grid")]), lit(24)));
const HOURS = each(axes.all, ref("hours"));

/** This function makes the module of a source with `new Function`, as a build loads it. */
function make(source: string, name = "run"): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run: ${name}, VEX_ERROR, VexContractError };`)() as Loaded;
}

/** This function gives the source of a program, and fails the test for a program that cannot be a module. */
function sourceOf(e: Expr, options: ModuleOptions | DispatchModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function gives the reason that a program cannot be a module, or "" for a module. */
function reasonOf(e: Expr, options: ModuleOptions | DispatchModuleOptions = OPTIONS): string {
  const m = emitModule(e, options);
  return m.ok ? "" : m.reason;
}

/** This function gives a value of the interpreter in the form of a module, also in the fields of a record. */
function asModule(value: unknown, error: unknown): unknown {
  if (isVexList(value)) return { kind: "vex.list", items: value.items.map((x) => ({ key: x.key, result: x.result.ok ? { ok: true, value: asModule(x.result.value, error) } : { ok: false, error } })) };
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, asModule(x, error)]));
}

/** This function gives the value of the interpreter at each key, in the form of a module. */
function expected(e: Expr, records: Records, error: unknown): Readonly<Record<string, unknown>> {
  const s = space.record(records);
  return Object.fromEntries(s.keys.map((at) => {
    const r = evaluate(e, { space: s, origin: at, domains: DOMAINS });
    return [at, r.ok ? asModule(r.value, error) : error];
  }));
}

/** The forms of a module that give the same values: with and without fusion, a checked input and a trusted one. */
const FORMS: readonly Partial<ModuleOptions>[] = [{}, { fuse: false }, { input: "trust" }, { input: "trust", fuse: false }];

/** This function compares each form of a module with the interpreter at each key (P17). A fault of the code leaves the run. */
function expectSame(e: Expr, records: Records = RECORDS): void {
  for (const form of FORMS) {
    const m = make(sourceOf(e, { ...OPTIONS, faults: "throw", ...form }));
    const out = m.run(structuredClone(records), {});
    expect(out).toStrictEqual(expected(e, records, m.VEX_ERROR));
    expect(Object.keys(out)).toStrictEqual(Object.keys(records));
  }
}

describe("COMPILE.MODULE.NAMED: a module over named records", () => {
  it("COMPILE.MODULE.NAMED: a run takes an object of records by key, and gives an object with the value of each key", () => {
    const m = make(sourceOf(ref("n")));
    expect(m.run(RECORDS, {})).toStrictEqual({ "7": 3, "power.grid": 1, water: 2 });
    expect(Object.keys(m.run(RECORDS, {}))).toStrictEqual(["7", "power.grid", "water"]);
    expect(m.run({}, {})).toStrictEqual({});
    expect(sourceOf(LONG_STOP)).toContain("export function run(records, vars) {");
    expect(make(sourceOf(LONG_STOP)).run(RECORDS, {})).toStrictEqual({ "7": true, "power.grid": true, water: true });
  });

  it("COMPILE.MODULE.NAMED: the move key reads the record of the name, and a name with no record gives the error", () => {
    expectSame(LONG_STOP);
    expectSame(ref("n", [key("water")]));
    expectSame(ref("n", [key("0")]));
    expectSame(ref("n", [key("missing")]));
    expectSame(ref("n", [key(ref("id"))]));
    expectSame(ref("n", [key("water"), index(0)]));
    expectSame(ref("n", [index(1)]));
    expectSame(ref("n", [origin]));
    expectSame(LONG_STOP, { "power.grid": RECORDS["power.grid"] });
  });

  it("COMPILE.MODULE.NAMED: the move other reads the second record of a pair, and the axis other is in no module", () => {
    const pair = { a: { n: 1, id: "b" }, b: { n: 2, id: "a", hours: 4 } };
    expectSame(ref("n", [other]), pair);
    expectSame(ref("hours", [other]), pair);
    expectSame(ref("n", [other]));
    expect(reasonOf(op("sum", each(axes.other, ref("n"))))).toBe('the axis "other"');
  });

  it("COMPILE.MODULE.NAMED: a list has the names of its records, and get and without compare them", () => {
    expectSame(each(axes.all, ref("n")));
    expectSame(each(axes.others, ref("n")));
    expectSame(each(axes.reverse(axes.all), ref("n")));
    expectSame(op("get", each(axes.all, ref("n")), lit("water")));
    expectSame(op("get", each(axes.all, ref("n")), lit("1")));
    expectSame(op("without", each(axes.all, ref("n")), each(axes.where(axes.all, op("gt", ref("n"), lit(1))), ref("n"))));
    expectSame(rec({ all: each(axes.all, ref("n")), n: ref("n") }));
    expectSame(each(axes.list(op("sortBy", each(axes.all, ref("n")))), ref("id")));
    expectSame(fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), ref("n")) }, v("s")));
    expect(make(sourceOf(each(axes.all, ref("n")))).run(RECORDS, {})["water"]).toMatchObject({ items: [{ key: "7" }, { key: "power.grid" }, { key: "water" }] });
  });

  it("COMPILE.MODULE.NAMED: a plain list has the names of its records for get, without, axes.list and the move key", () => {
    const records: Records = { "power.grid": { n: 1, id: "water" }, water: { n: 2, id: "power.grid" }, "7": { n: 3, id: "missing" } };
    const all = each(axes.all, ref("n"));
    const programs: readonly Expr[] = [
      op("get", all, lit("water")),
      ifError(op("get", all, lit("1")), lit(-1)),
      op("sum", op("without", all, each(axes.where(axes.all, op("gt", ref("n"), lit(1))), ref("n")))),
      op("get", each(axes.list(op("sortBy", all)), ref("id")), lit("water")),
      ifError(ref("n", [key(ref("id"))]), lit(-1)),
    ];
    for (const e of programs) {
      for (const form of FORMS) {
        const m = make(sourceOf(e, { ...OPTIONS, faults: "throw", lists: "plain", ...form }));
        expect(m.run(records, {})).toStrictEqual(expected(e, records, m.VEX_ERROR));
      }
    }
    expect(expected(op("get", all, lit("water")), records, "error")).toStrictEqual({ "7": 2, "power.grid": 2, water: 2 });
    expect(make(sourceOf(all, { ...OPTIONS, lists: "plain" })).run(records, {})["water"]).toStrictEqual([3, 1, 2]);
  });

  it("COMPILE.MODULE.NAMED: a program that reads no name prints no map of the names", () => {
    expect(sourceOf(op("sum", each(axes.all, ref("n"))))).not.toContain("KM");
    // The pairs of this list hold the names, and no code finds a record by its name.
    expect(sourceOf(each(axes.all, ref("n")))).toContain("keys[");
    expect(sourceOf(each(axes.all, ref("n")))).not.toContain("KM");
    expect(sourceOf(each(axes.list(op("sortBy", each(axes.all, ref("n")))), ref("id")))).toContain("const KM = new Map(");
    expect(sourceOf(ref("n", [key("water")]))).toContain("const KM = new Map(");
    expect(sourceOf(ref("n", [key("water")]))).not.toContain("function KC");
  });

  it("COMPILE.MODULE.NAMED: a name of the prototype of an object is a name as each other name", () => {
    const records = JSON.parse('{"__proto__":{"n":1,"id":"constructor"},"constructor":{"n":2,"id":"__proto__"}}') as Records;
    expectSame(ref("n"), records);
    expectSame(ref("n", [key(ref("id"))]), records);
    expectSame(ref("n", [key("toString")]), records);
    expect(Object.keys(make(sourceOf(ref("n"))).run(records, {}))).toStrictEqual(["__proto__", "constructor"]);
  });

  it("COMPILE.MODULE.NAMED: a space of named records has no offsets and no tree", () => {
    expectSame(ref("n", [offset(1)]));
    expectSame(ifError(ref("n", [offset(0)]), lit(-1)));
    expect(reasonOf(op("sum", each(axes.window(-1, 1), ref("n"))))).toBe('the axis "window" in a space of named records');
    for (const e of [ref("n", [parent]), op("sum", each(axes.children, ref("n"))), op("sum", each(axes.successors, ref("n")))]) {
      expect(reasonOf(e)).toBe(reasonOf(e, { ...OPTIONS, space: "array" }));
    }
  });

  it("COMPILE.MODULE.NAMED: an input that is not an object of records is against the contract", () => {
    const m = make(sourceOf(ref("n")));
    for (const bad of [undefined, null, "abc", [{ n: 1, id: "a" }]]) {
      expect(() => m.run(bad, {})).toThrow(m.VexContractError);
      expect(() => m.run(bad, {})).toThrow("the records are not an object of records by key");
    }
    expect(() => m.run({ "a.b": { n: 1, id: "a" }, c: { n: "1", id: "a" } }, {})).toThrow('the record "c" does not keep the schema');
    expect(() => m.run({ "a.b": null }, {})).toThrow('the record "a.b" does not keep the schema');
    expect(() => m.run({}, null)).toThrow("the variables do not keep the schema");
  });

  it("COMPILE.MODULE.NAMED: the space has a reason with the options that it does not take", () => {
    expect(reasonOf(ref("n"), { ...OPTIONS, space: "records" as never })).toBe('the space "records" is not "array", "tree", "graph" or "record"');
    expect(reasonOf(ref("n"), { ...OPTIONS, keys: true })).toBe('the option "keys" with the space "record", whose keys are the names of the records');
    expect(reasonOf(ref("n"), { ...OPTIONS, keys: false })).toBe("");
    expect(reasonOf(ref("n"), { domains: DOMAINS, schema: SCHEMA, space: "record", dispatch: "run" })).toBe('the space "record" with the option "dispatch" at "run"');
    expect(emitSheetModule(new Map([["c", ref("n")]]), OPTIONS)).toStrictEqual({ ok: false, reason: 'the space "record" in a module of a sheet' });
  });

  it.each(["keys", "records", "R", "KM", "out"])("COMPILE.MODULE.NAMED: a run with the name %s hides no name of the code", (name) => {
    const e = ref("n", [key(ref("id"))]);
    const m = make(sourceOf(e, { ...OPTIONS, name }).replace(/^export \{ (\S+) as \S+ \};$/m, "const named = $1;"), "named");
    expect(m.run(RECORDS, {})).toStrictEqual(expected(e, RECORDS, m.VEX_ERROR));
  });
});

/** This function gives the options with a list of the optional fields, which can be a bad value. */
const withList = (optional: unknown): ModuleOptions => ({ ...OPTIONS, schema: { fields: SCHEMA.fields, optional: optional as readonly string[] } });
/** This function gives the reason for the name of an optional field that has no kind. */
const noKind = (name: string): string => `the schema names the field "${name}" as optional, and it gives no kind for the field`;

describe("COMPILE.MODULE.OPTIONAL: a field that a record can be without", () => {
  it("COMPILE.MODULE.OPTIONAL: without the list, a record with an absent field is against the contract", () => {
    const strict = make(sourceOf(LONG_STOP, { ...OPTIONS, schema: { fields: SCHEMA.fields } }));
    expect(evaluate(LONG_STOP, { space: space.record({ "power.grid": { stopped: true } }), origin: "power.grid", domains: DOMAINS })).toMatchObject({ ok: false, error: { kind: "missing-field" } });
    expect(() => strict.run(RECORDS, {})).toThrow('the record "7" does not keep the schema');
    const open = make(sourceOf(LONG_STOP));
    expect(open.run({ "power.grid": { n: 1, id: "a", stopped: true } }, {})).toStrictEqual({ "power.grid": open.VEX_ERROR });
  });

  it("COMPILE.MODULE.OPTIONAL: a read of an absent field gives the error, and ifError gives its fallback", () => {
    for (const f of SCHEMA.optional) {
      expectSame(ref(f));
      expectSame(ref(f, [origin]));
      expectSame(ref(f, [key("water")]));
    }
    expectSame(ifError(ref("hours"), lit(-1)));
    expectSame(ifError(ref("note"), lit("none")));
    expectSame(ifError(op("sum", ref("tags")), lit(-1)));
    expectSame(op("if", ref("stopped"), ref("hours"), ref("n")));
    expectSame(op("and", op("gt", ref("n"), lit(9)), ref("stopped")));
    expectSame(let_({ h: ref("hours") }, op("if", op("gt", ref("n"), lit(1)), ref("n"), op("add", v("h"), v("h")))));
    expect(make(sourceOf(ifError(ref("hours"), lit(-1)))).run(RECORDS, {})).toStrictEqual({ "7": -1, "power.grid": 30, water: -1 });
  });

  it.each(["sum", "mean", "min", "max", "count", "first"])("COMPILE.MODULE.OPTIONAL: %s of the items of an absent field has the errors of the interpreter", (name) => {
    expectSame(op(name, HOURS));
    expectSame(ifError(op(name, HOURS), lit(-1)));
    expectSame(op(name, each(axes.all, ifError(ref("hours"), lit(0)))));
    expectSame(op(name, each(axes.where(axes.all, ifError(ref("stopped"), lit(false))), ref("hours"))));
    expectSame(op(name, HOURS), { a: RECORDS["power.grid"], b: RECORDS["power.grid"] });
    expectSame(op(name, HOURS), {});
  });

  it("COMPILE.MODULE.OPTIONAL: a list keeps an error item for a record without the field", () => {
    expectSame(HOURS);
    expectSame(op("any", each(axes.all, ref("stopped"))));
    expectSame(op("all", each(axes.all, ref("stopped"))));
    expectSame(op("get", HOURS, lit("water")));
    expectSame(op("sortBy", each(axes.all, ifError(ref("hours"), ref("n")))));
    expectSame(rec({ hours: HOURS, note: ifError(ref("note"), lit("")) }));
    expectSame(fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), ifError(ref("hours"), lit(1))) }, v("s")));
    expectSame(fold(axes.all, { s: lit(0) }, { s: op("add", v("s"), ref("hours")) }, v("s")));
  });

  it("COMPILE.MODULE.OPTIONAL: a present value of another kind is against the contract", () => {
    const m = make(sourceOf(ref("n")));
    const base = { n: 1, id: "a" };
    for (const bad of [{ hours: "30" }, { stopped: 1 }, { note: 4 }, { tags: [1] }]) {
      expect(() => m.run({ a: { ...base, ...bad } }, {})).toThrow('the record "a" does not keep the schema');
    }
    expect(m.run({ a: { ...base, hours: null, stopped: undefined } }, {})).toStrictEqual({ a: 1 });
    expect(() => m.run({ a: { n: 1 } }, {})).toThrow('the record "a" does not keep the schema');
  });

  it("COMPILE.MODULE.OPTIONAL: each other space takes the list too", () => {
    const records = Object.values(RECORDS);
    for (const [name, s, more] of [
      ["array", space.array(records), []],
      ["tree", space.tree({ "0": records[0], "1": records[1], "2": records[2] }, { "1": "0", "2": "0" }), [[-1, 0, 0]]],
      ["graph", space.graph({ "0": records[0], "1": records[1], "2": records[2] }, { "0": ["1"] }), [[[1], [], []]]],
    ] as const) {
      for (const e of [ref("hours"), ifError(ref("hours"), lit(-1)), op("sum", HOURS), HOURS, ref("tags")]) {
        const m = make(sourceOf(e, { ...OPTIONS, space: name, faults: "throw" }));
        const want = s.keys.map((at) => {
          const r = evaluate(e, { space: s, origin: at, domains: DOMAINS });
          return r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR;
        });
        expect(m.run(records, {}, ...more)).toStrictEqual(want);
      }
    }
  });

  it("COMPILE.MODULE.OPTIONAL: a plain list of an optional field can be absent", () => {
    const e = ifError(op("sum", ref("tags")), lit(-1));
    for (const input of ["check", "trust"] as const) {
      const m = make(sourceOf(e, { ...OPTIONS, lists: "plain", input }));
      expect(m.run({ a: { n: 1, id: "a", tags: [2, 3] }, b: { n: 1, id: "b" }, c: { n: 1, id: "c", tags: null } }, {})).toStrictEqual({ a: 5, b: -1, c: -1 });
    }
    const checked = make(sourceOf(e, { ...OPTIONS, lists: "plain" }));
    expect(() => checked.run({ a: { n: 1, id: "a", tags: ["2"] } }, {})).toThrow('the record "a" does not keep the schema');
  });

  it("COMPILE.MODULE.OPTIONAL: a module that finds its domains in the run takes the list", () => {
    const records = Object.values(RECORDS);
    const options: DispatchModuleOptions = { domains: DOMAINS, dispatch: "run", schema: { ...SCHEMA, fields: { ...SCHEMA.fields, open: "any" } } };
    const s = space.array(records);
    for (const e of [ref("hours"), ifError(ref("hours"), lit(-1)), op("add", ref("hours"), ref("n")), op("sum", HOURS), ref("open")]) {
      const m = make(sourceOf(e, options));
      expect(m.run(records, {})).toStrictEqual(s.keys.map((at) => {
        const r = evaluate(e, { space: s, origin: at, domains: DOMAINS });
        return r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR;
      }));
    }
    const m = make(sourceOf(ref("hours"), options));
    expect(() => m.run([{ n: 1, id: "a", hours: "30" }], {})).toThrow("the record 0 does not keep the schema");
    expect(() => m.run([{ id: "a" }], {})).toThrow("the record 0 does not keep the schema");
  });

  it("COMPILE.MODULE.OPTIONAL: the columns of a sheet have the errors of SheetRun", () => {
    const columns = new Map<string, Expr>([["h", ref("hours")], ["most", op("max", each(axes.all, ref("hours")))], ["safe", ifError(op("add", cell("h"), ref("n")), lit(-1))], ["rest", op("if", ref("stopped"), cell("h"), cell("most"))]]);
    const records = Object.values(RECORDS);
    const s = space.array(records);
    const run = new SheetRun(columns, { space: s, domains: DOMAINS });
    for (const fuse of [true, false]) {
      const sheet = emitSheetModule(columns, { domains: DOMAINS, schema: SCHEMA, faults: "throw", fuse });
      if (!sheet.ok) throw new Error(sheet.reason);
      const m = make(sheet.source);
      const want = Object.fromEntries([...columns.keys()].map((c) => [c, s.keys.map((k) => {
        const r = run.cell(c, k);
        return r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR;
      })]));
      expect(m.run(records, {})).toStrictEqual(want);
      expect(want["safe"]).toContain(-1);
    }
  });

  it("COMPILE.MODULE.OPTIONAL: a list with a name that is not a field gives a reason", () => {
    expect(reasonOf(ref("n"), withList(["hours", "hour"]))).toBe(noKind("hour"));
    expect(reasonOf(ref("n"), withList(["toString"]))).toBe(noKind("toString"));
    expect(reasonOf(ref("n"), withList([undefined]))).toBe(noKind("undefined"));
    expect(reasonOf(ref("n"), withList("hours"))).toBe('the list "optional" of the schema is not an array of names');
    expect(reasonOf(ref("n"), withList([]))).toBe("");
  });

  it("COMPILE.MODULE.OPTIONAL: an empty list and an optional field that no part reads keep the text of the loop", () => {
    const required = { ...OPTIONS, schema: { fields: SCHEMA.fields } };
    expect(sourceOf(ref("n"), { ...required, schema: { fields: SCHEMA.fields, optional: [] } })).toBe(sourceOf(ref("n"), required));
    expect(sourceOf(ref("n"))).not.toContain("function OF");
    expect(sourceOf(ref("n"), { ...OPTIONS, input: "trust" })).toBe(sourceOf(ref("n"), { ...required, input: "trust" }));
  });

  it("COMPILE.MODULE.OPTIONAL: tier 2 does not read the list, and gives the results of the interpreter with it and without it", () => {
    const s = space.record(RECORDS);
    for (const e of [ref("hours"), ifError(ref("hours"), lit(-1)), LONG_STOP, op("sum", HOURS)]) {
      for (const schema of [SCHEMA, { fields: SCHEMA.fields }]) {
        const program = tiered(e, { domains: DOMAINS, schema });
        for (const at of s.keys) expect(program.run({ space: s, origin: at })).toEqual(evaluate(e, { space: s, origin: at, domains: DOMAINS }));
      }
    }
  });
});

/** The names of the random records. The name `7` comes first in an object, and the name `0` is the text of a position. */
const NAMES = ["power.grid", "water", "7", "0", "a b", "zz"] as const;

/** This function gives the random records of a seed. Each optional field is present, absent, `undefined` or `null`. */
function recordsOf(seed: number): Records {
  const r = random(seed);
  const names = r.sample(NAMES, r.int(0, 4));
  return Object.fromEntries(names.map((name) => {
    const record: Record<string, unknown> = { n: r.int(-3, 9), id: r.pick(NAMES) };
    const maybe = (field: string, value: unknown): void => {
      const how = r.weighted([6, 2, 1, 1]);
      if (how === 0) record[field] = value;
      else if (how > 1) record[field] = how === 2 ? undefined : null;
    };
    maybe("hours", r.pick([0, 1, 30, -2.5, 24]));
    maybe("stopped", r.chance(0.5));
    maybe("note", r.pick(["", "a", "water"]));
    maybe("tags", tags(...Array.from({ length: r.int(0, 3) }, () => r.int(-2, 5))));
    return [name, record];
  }));
}

/** The random programs: one function for each kind of value, each with a limit for its depth. */
const PROGRAMS = {
  move: (r: Random): readonly ReturnType<typeof key>[] => r.pick([[], [], [], [origin], [key(r.pick(NAMES))], [key(ref("id"))], [index(r.int(0, 3))]] as never),
  axis(r: Random, d: number): Axis {
    const base = r.pick([axes.all, axes.all, axes.others, axes.reverse(axes.all)]);
    return d > 0 && r.chance(0.4) ? axes.where(base, this.bool(r, d - 1)) : base;
  },
  num(r: Random, d: number): Expr {
    const how = d <= 0 ? r.below(3) : r.below(10);
    if (how === 0) return ref("hours", this.move(r));
    if (how === 1) return ref("n", this.move(r));
    if (how === 2) return lit(r.int(-2, 30));
    if (how === 3) return op("if", this.bool(r, d - 1), this.num(r, d - 1), this.num(r, d - 1));
    if (how === 4) return ifError(this.num(r, d - 1), this.num(r, d - 1));
    if (how === 5) return op(r.pick(["sum", "mean", "min", "max", "count", "first"]), this.list(r, d - 1));
    if (how === 6) return op("get", this.list(r, d - 1), lit(r.pick(NAMES)));
    if (how === 7) return let_({ x: this.num(r, d - 1) }, op("add", v("x"), this.num(r, d - 1)));
    if (how === 8) return fold(this.axis(r, d - 1), { s: lit(0) }, { s: op("add", v("s"), this.num(r, d - 1)) }, v("s"));
    return op(r.pick(["add", "sub", "mul"]), this.num(r, d - 1), this.num(r, d - 1));
  },
  bool(r: Random, d: number): Expr {
    const how = d <= 0 ? 0 : r.below(6);
    if (how === 0) return ref("stopped", this.move(r));
    if (how === 1) return op(r.pick(["and", "or"]), this.bool(r, d - 1), this.bool(r, d - 1));
    if (how === 2) return ifError(this.bool(r, d - 1), lit(r.chance(0.5)));
    if (how === 3) return op(r.pick(["any", "all"]), each(this.axis(r, d - 1), this.bool(r, d - 1)));
    return op(r.pick(["gt", "lt", "eq"]), this.num(r, d - 1), this.num(r, d - 1));
  },
  list(r: Random, d: number): Expr {
    const how = d <= 0 ? r.below(2) : r.below(5);
    if (how === 0) return ref("tags", this.move(r));
    if (how === 1) return each(this.axis(r, d), ref("hours"));
    if (how === 2) return op("sortBy", this.list(r, d - 1));
    if (how === 3) return op("take", this.list(r, d - 1), lit(r.int(0, 3)));
    return each(this.axis(r, d - 1), this.num(r, d - 1));
  },
  any(r: Random, d: number): Expr {
    const how = r.below(5);
    if (how === 0) return this.bool(r, d);
    if (how === 1) return this.list(r, d);
    if (how === 2) return rec({ a: this.num(r, d - 1), note: ref("note", this.move(r)) });
    return how === 3 ? ifError(ref("note", this.move(r)), lit("none")) : this.num(r, d);
  },
} as const;

/** The count of the random programs of the fixed set, and the count of the sets of records of each program. */
const RUNS = 300;
const SETS = 6;

/** The counts of a comparison: the printed programs, the fields of the records, and the values and the errors of the keys. */
interface Seen {
  programs: number;
  present: number;
  absent: number;
  values: number;
  errors: number;
}

/** This function compares the module of the program of a seed with the interpreter over the records of the seed. */
function compareSeed(seed: number, form: Partial<ModuleOptions>, seen: Seen): void {
  const e = PROGRAMS.any(random(seed), 3);
  const m = emitModule(e, { ...OPTIONS, faults: "throw", ...form });
  if (!m.ok) return;
  seen.programs += 1;
  const loaded = make(m.source);
  for (let k = 0; k < SETS; k++) {
    const records = recordsOf(deriveSeed(seed, `records ${String(k)}`));
    const want = expected(e, records, loaded.VEX_ERROR);
    expect(loaded.run(records, {}), `the seed ${String(seed)}, the set ${String(k)}: ${JSON.stringify(e)}`).toStrictEqual(want);
    const there = Object.values(records).flatMap((x) => SCHEMA.optional.map((f) => ((x as Records)[f] ?? undefined) !== undefined));
    const errors = Object.values(want).filter((x) => x === loaded.VEX_ERROR).length;
    seen.present += there.filter(Boolean).length;
    seen.absent += there.filter((x) => !x).length;
    seen.errors += errors;
    seen.values += Object.values(want).length - errors;
  }
}

describe("COMPILE.MODULE.OPTIONAL: random programs over random records", () => {
  it("P17 COMPILE.MODULE.OPTIONAL: a fixed set of seeds gives the results of the interpreter with and without each optional field", { timeout: propertyTimeout(60_000) }, () => {
    const seen: Seen = { programs: 0, present: 0, absent: 0, values: 0, errors: 0 };
    for (let i = 0; i < RUNS; i++) compareSeed(deriveSeed(seedOf("module-record"), String(i)), FORMS[i % FORMS.length] ?? {}, seen);
    // The set is a proof only when most programs print and when values, errors, present fields and absent fields occur.
    expect(seen.programs).toBeGreaterThan(0.8 * RUNS);
    for (const count of [seen.present, seen.absent, seen.values, seen.errors]) expect(count).toBeGreaterThan(RUNS);
  });

  it("P17 COMPILE.MODULE.OPTIONAL: each seed gives the results of the interpreter", { timeout: propertyTimeout(60_000) }, async () => {
    const seen: Seen = { programs: 0, present: 0, absent: 0, values: 0, errors: 0 };
    await fc.assert(fc.property(fc.integer({ min: 0, max: 0xff_ff_ff_ff }), fc.constantFrom(...FORMS), (seed, form) => compareSeed(seed, form, seen)));
    expect(seen.programs).toBeGreaterThan(0);
  });
});

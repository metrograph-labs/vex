/**
 * The chains of list ops as one loop (docs/COMPILER.md §7.6, COMPILE.MODULE.FUSE.PIPE). A filter, a map, an append and
 * a sort print one loop, and no step keeps a list for the next step. Property P17 compares the module of `fuse` true
 * and the module of `fuse` false with the interpreter, also for items that fail and for a value that is undefined.
 */
import * as fc from "fast-check";
import { app, axes, cell, defineDomain, each, evaluate, isVexList, iterate, let_, lit, offset, ref, SheetRun, space, v, vexList, type AnyDomain, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { emitModule, emitSheetModule, type Emitted, type ModuleOptions } from "./module.ts";

/** The ops that fail in the other ways: `gone` gives undefined, `lost` gives NaN, and `fails` throws. */
const EdgeDomain = defineDomain({
  name: "Edge",
  is: (u: unknown): u is number => typeof u === "number",
  primitive: "number",
  ops: {
    gone: { fn: (a: number): unknown => (a > 2 ? undefined : a), returns: "number" },
    lost: { fn: (a: number): number => (a > 2 ? Number.NaN : a), returns: "number" },
    fails: { fn: (a: number): number => (a > 2 ? a.toFixed(-1).length : a), returns: "number" },
  },
});
const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, EdgeDomain];
const OPTIONS: ModuleOptions = { domains: DOMAINS, schema: { fields: { n: "number", w: "number", xs: { list: "number" } } } };

const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);
/**
 * The two numbers of the record at the key. A `let` around the program binds them, because `ref` in the body of a loop
 * over a list reads the record at the key of the item.
 */
const n = v("n0");
const w = v("w0");
const bound = (e: Expr): Expr => let_({ n0: ref("n"), w0: ref("w") }, e);
const x = v("x");
const xs = ref("xs");
const NONE = lit(vexList([]));
const STRICT = lit({ strict: true });

/** The filter of Vex: `flat` of an each that gives one item or no item. */
const filter = (list: Expr, test: Expr, ...options: Expr[]): Expr => op("flat", each(axes.list(list), op("if", test, op("fill", lit(1), x), NONE), undefined, ["x"]), ...options);
const map = (list: Expr, body: Expr): Expr => each(axes.list(list), body, undefined, ["x"]);
const above = (limit: number): Expr => op("gt", x, lit(limit));

type Run = (records: unknown, vars: unknown) => readonly unknown[];
interface Loaded {
  readonly run: Run;
  readonly VEX_ERROR: unknown;
}

function sourceOf(m: Emitted): string {
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}
const printed = (e: Expr, fuse = true, options: ModuleOptions = OPTIONS): string => sourceOf(emitModule(bound(e), { ...options, fuse }));
/** This function gives the statements of a run, with no helper and no check of the input. */
const runOf = (e: Expr, fuse = true): string => {
  const source = printed(e, fuse);
  return source.slice(source.indexOf("const out = new Array(n);"));
};

/** This function makes the module of a source with `new Function`, as a build loads it. */
function make(source: string): Loaded {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
  return new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as Loaded;
}

/** This function gives a value of the interpreter in the form of a module: an error item has the error `VEX_ERROR`. */
function asModule(value: unknown, error: unknown): unknown {
  if (!isVexList(value)) return value;
  return { kind: "vex.list", items: value.items.map((i) => ({ key: i.key, result: i.result.ok ? { ok: true, value: asModule(i.result.value, error) } : { ok: false, error } })) };
}

/** This function gives a list of the input. An item with the value `undefined` is an error item. */
const input = (values: readonly (number | undefined)[]): object => ({
  kind: "vex.list",
  items: values.map((value, i) => ({ key: `k${String(i)}`, result: value === undefined ? { ok: false, error: { code: "#N/A", kind: "missing-field", message: "no value", path: [] } } : { ok: true, value } })),
});
const RECORDS = [
  { n: 3, w: 1, xs: input([3, 0, 1, 2, -1]) },
  { n: -1, w: 0, xs: input([5, undefined, -1, 4]) },
  { n: 0, w: 2, xs: input([]) },
  { n: 2, w: -2, xs: input([undefined, 2, 2]) },
];

/** This function compares the modules of `fuse` true and of `fuse` false with the interpreter at each record (P17). */
function expectSame(e: Expr, records: readonly unknown[] = RECORDS): void {
  const s = space.array(records);
  const results = s.keys.map((origin) => evaluate(bound(e), { space: s, origin, vars: {}, domains: DOMAINS }));
  for (const fuse of [true, false]) {
    const m = make(printed(e, fuse));
    const copy = structuredClone(records);
    expect(m.run(copy, {})).toStrictEqual(results.map((r) => (r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR)));
    // A module does not write to the lists of its host.
    expect(copy).toStrictEqual(records);
  }
}

/** This function gives the count of the arrays that a run makes for the lists of a chain. */
const arrays = (source: string): number => source.match(/ = \[\];$|\.concat\(|\bAPC?\(|\bFLC?\(|\bSBC?\(|\bSKC?\(/gm)?.length ?? 0;
/** This function gives the count of the loops of a run, without the loop over the keys. */
const loops = (source: string): number => (source.match(/\bfor \(/g)?.length ?? 0) - 1;

describe("COMPILE.MODULE.FUSE.PIPE: a chain of list ops is one loop", () => {
  const more = op("fill", lit(1), n);
  const mapped = map(filter(xs, above(0)), op("multiply", x, w));

  it("COMPILE.MODULE.FUSE.PIPE: a filter, a map, an append and a sort have one loop and one array", () => {
    for (const options of [[], [STRICT], [lit({ by: "negate" })]]) {
      const chain = op("sortBy", op("append", mapped, more), ...options);
      const source = runOf(chain);
      // The steps have one loop. With the option `by`, the sort has a loop for its sort values (COMPILE.MODULE.SORT.KEYS).
      const values = source.match(/\bconst k\d+ = new Array\(o\d+\.length\);\n\s+for \(/g)?.length ?? 0;
      expect({ loops: loops(source) - values, arrays: arrays(source), values }).toStrictEqual({ loops: 1, arrays: 1, values: options.some((o) => o !== STRICT) ? 1 : 0 });
      // The sort takes the array of the loop, so it makes no copy.
      expect(source).toMatch(/\b(?:SBI|SKN|SKI)\(o\d+/);
      // Without fusion, each step has its own array.
      expect(arrays(runOf(chain, false))).toBeGreaterThan(3);
      expectSame(chain);
    }
  });

  it("COMPILE.MODULE.FUSE.PIPE: a map over a map, a filter over a map and an aggregate make no list between the steps", () => {
    const twice = map(map(xs, op("add", x, w)), op("multiply", x, x));
    const after = filter(map(xs, op("add", x, w)), above(1));
    // The sum of a filter reads the output of the filter, so it has a second loop.
    const programs = [
      { e: op("sortBy", twice), loops: 1, arrays: 1 },
      { e: op("sortBy", after), loops: 1, arrays: 1 },
      { e: op("count", op("append", more, twice)), loops: 1, arrays: 1 },
      { e: op("sum", twice), loops: 1, arrays: 0 },
      { e: op("sum", mapped), loops: 1, arrays: 0 },
      { e: op("sum", after), loops: 2, arrays: 1 },
    ];
    for (const { e, ...counts } of programs) {
      const source = runOf(e);
      expect({ loops: loops(source), arrays: arrays(source) }).toStrictEqual(counts);
      expectSame(e);
    }
  });

  it("COMPILE.MODULE.FUSE.PIPE: a chain that reads no key has one loop and one array, and a step that reads the key keeps the list before it", () => {
    const all = each(axes.all, ref("n"));
    const chain = (factor: Expr): Expr => op("sortBy", op("append", map(filter(all, above(0)), op("multiply", x, factor)), op("fill", lit(1), lit(1))));
    const constant = printed(chain(lit(2)));
    const body = constant.slice(constant.indexOf("export function run"));
    expect(arrays(body)).toBe(1);
    // The filter gives one list for the run. In the loop over the keys, each key would make that list again.
    const source = printed(chain(w));
    const run = source.slice(source.indexOf("export function run"));
    expect(arrays(run)).toBe(2);
    expect(arrays(run.slice(run.indexOf("const out = new Array(n);")))).toBe(1);
    for (const e of [chain(lit(2)), chain(w), chain(n)]) expectSame(e);
  });

  it("COMPILE.MODULE.FUSE.PIPE: an append of an each and an array copies the array in one call, and the same append in a sort pushes the array", () => {
    const joined = op("append", mapped, xs);
    expect(runOf(joined)).toMatch(/\bAP\(L/);
    expect(runOf(op("append", each(axes.window(-1, 1), ref("w")), op("sortBy", xs)))).toContain(".concat(");
    expect(arrays(runOf(op("sortBy", joined)))).toBe(1);
    expect({ loops: loops(runOf(op("append", mapped, map(xs, op("add", x, w))))), arrays: arrays(runOf(op("append", mapped, map(xs, op("add", x, w))))) }).toStrictEqual({ loops: 2, arrays: 1 });
    for (const e of [joined, op("append", xs, mapped), op("sortBy", joined), op("sortBy", op("append", xs, joined)), op("append", joined, more)]) expectSame(e);
  });

  it("COMPILE.MODULE.FUSE.PIPE: a list that a second part reads, and the list of a reversed axis, keep their arrays", () => {
    const shared = let_({ ys: mapped }, op("add", op("sum", map(v("ys"), op("add", x, lit(1)))), op("count", v("ys"))));
    const reversed = op("sortBy", each(axes.reverse(axes.list(mapped)), op("add", x, lit(1)), undefined, ["x"]));
    for (const e of [shared, reversed]) {
      expect(loops(runOf(e))).toBeGreaterThan(1);
      expectSame(e);
    }
  });

  it("COMPILE.MODULE.FUSE.PIPE COMPILE.MODULE.FUSE.ITEM: a value that an item does not read still fails, and the item is not in the chain", () => {
    // The map gives 7 for each item, but the item before it fails for an x of 0. The interpreter reads that error item.
    for (const inner of [op("divide", lit(1), x), op("gone", x), op("lost", x), op("fails", x)]) {
      const sevens = map(map(xs, inner), lit(7));
      for (const e of [sevens, op("sortBy", sevens), op("count", sevens), op("sum", sevens), op("append", sevens, more), op("ifError", op("sortBy", sevens, STRICT), NONE), op("ifError", op("append", sevens, more, STRICT), NONE)]) expectSame(e);
    }
  });

  it("COMPILE.MODULE.FUSE.PIPE COMPILE.MODULE.FUSE.ADOPT: a step that fails after a push leaves the list of the loop as it was", () => {
    const acc = v("acc");
    // The strict append pushes the first items, and then an item fails. The next step reads the list of the step before it.
    const step = op("ifError", op("append", acc, map(xs, op("divide", lit(1), x)), STRICT), acc);
    for (const init of [op("append", more, xs), op("sortBy", map(xs, op("add", x, w)))]) {
      const grown = iterate(3, { acc: init }, { acc: step }, acc);
      for (const e of [grown, op("sum", grown), iterate(3, { acc: init }, { acc: op("append", acc, mapped) }, acc)]) expectSame(e);
    }
  });

  it("COMPILE.MODULE.FUSE.PIPE SHEET.CELL: a chain over the cells of a sheet gives the results of SheetRun, with and without a search", () => {
    const kinds = { a: "number", next: "number", l: { list: "number", texts: true } } as const;
    const chain = (c: string): Expr => op("sortBy", op("append", map(filter(each(axes.all, cell(c)), above(0)), op("add", x, lit(1))), op("fill", lit(1), ref("n"))));
    const strict = (c: string): Expr => op("ifError", op("sortBy", each(axes.all, op("add", cell(c), lit(1))), STRICT), op("fill", lit(1), lit(0)));
    const a = op("divide", lit(1), ref("v"));
    const records = [{ v: 1, n: 2 }, { v: 0, n: 1 }, { v: 2, n: 0 }];
    const s = space.array(records);
    for (const of of [chain, strict]) {
      const direct = new Map<string, Expr>([["a", a], ["l", of("a")]]);
      const search = new Map<string, Expr>([["a", a], ["next", op("ifError", cell("next", [offset(1)]), ref("v"))], ["l", of("next")]]);
      for (const columns of [direct, search]) {
        const run = new SheetRun(columns, { space: s, domains: DOMAINS });
        for (const fuse of [true, false]) {
          const m = make(sourceOf(emitSheetModule(columns, { domains: DOMAINS, schema: { fields: { v: "number", n: "number" } }, kinds, fuse })));
          const results = (c: string): unknown[] => s.keys.map((k) => {
            const r = run.cell(c, k);
            return r.ok ? asModule(r.value, m.VEX_ERROR) : m.VEX_ERROR;
          });
          expect(m.run(structuredClone(records), {})).toStrictEqual(Object.fromEntries([...columns.keys()].map((c) => [c, results(c)])));
        }
      }
    }
  });
});

/** A number of an item, with the values that make the ops of the chains fail. */
const number = fc.constantFrom(-2, -1, 0, 1, 2, 3, 4);
/** The body of a step over the item `x`. Some bodies fail or give undefined, and one body does not read the item. */
const body: fc.Arbitrary<Expr> = fc.oneof(
  fc.constantFrom(x, op("add", x, w), op("multiply", x, lit(2)), op("divide", lit(1), x), op("divide", n, w), lit(7)),
  fc.constantFrom("gone", "lost", "fails", "negate").map((name) => op(name, x)),
);
const test: fc.Arbitrary<Expr> = fc.tuple(fc.constantFrom("gt", "lte", "eq"), body, number).map(([name, a, limit]) => op(name, a, lit(limit)));
/** The options of a step: none, or `strict`. */
const mode: fc.Arbitrary<readonly Expr[]> = fc.constantFrom([], [], [STRICT]);
const source: fc.Arbitrary<Expr> = fc.oneof(
  fc.constantFrom(xs, xs, op("fill", lit(2), n), op("fill", lit(1), op("divide", n, w)), NONE, map(xs, op("add", x, n))),
  fc.constantFrom(ref("w"), op("divide", lit(1), ref("w")), op("gone", ref("w"))).map((e) => each(axes.window(-1, 1), e)),
  // A list that reads no key is a constant of the run.
  fc.constantFrom(ref("n"), op("divide", lit(1), ref("w"))).map((e) => each(axes.all, e)),
);
/** One step of a chain: a filter, a map, an append on one of the two sides, or a sort. */
const step: fc.Arbitrary<(list: Expr) => Expr> = fc.oneof(
  fc.tuple(test, mode).map(([t, options]) => (list: Expr) => filter(list, t, ...options)),
  body.map((e) => (list: Expr) => map(list, e)),
  fc.tuple(source, fc.boolean(), mode).map(([other, first, options]) => (list: Expr) => (first ? op("append", other, list, ...options) : op("append", list, other, ...options))),
  fc.constantFrom<Expr[]>([], [STRICT], [lit({ by: "negate" })], [lit({ by: "gone" })], [lit({ by: "fails", strict: true })]).map((options) => (list: Expr) => op("sortBy", list, ...options)),
);
/** The reader of the chain. A reader with `ifError` shows that an error of the chain comes at the same place. */
const reader: fc.Arbitrary<(list: Expr) => Expr> = fc.constantFrom<((list: Expr) => Expr)[]>(
  (list) => list,
  (list) => op("count", list),
  (list) => op("sum", list),
  (list) => op("ifError", list, op("fill", lit(1), lit(-9))),
  (list) => op("ifError", op("sum", list, STRICT), lit(-9)),
  (list) => op("sum", each(axes.window(0, 1), op("count", list))),
);
const chain: fc.Arbitrary<Expr> = fc.tuple(source, fc.array(step, { minLength: 1, maxLength: 5 }), reader).map(([list, steps, read]) => read(steps.reduce((l, f) => f(l), list)));
const records = fc.array(
  fc.tuple(number, number, fc.array(fc.option(number, { nil: undefined }), { maxLength: 6 })).map(([a, b, list]) => ({ n: a, w: b, xs: input(list) })),
  { minLength: 1, maxLength: 4 },
);

describe("P17: a chain of filter, map, append and sortBy gives the results of the interpreter", () => {
  it("P17 COMPILE.MODULE.FUSE.PIPE COMPILE.MODULE.FUSE.OFF: a random chain gives equal results with fuse on and off, also for errors and for undefined", async () => {
    let modules = 0;
    let programs = 0;
    await fc.assert(
      fc.property(chain, records, (e, rows) => {
        programs += 1;
        // The kinds of some programs are not known, for example of an empty list. Both forms then give one reason.
        const [on, off] = [true, false].map((fuse) => {
          const m = emitModule(bound(e), { ...OPTIONS, fuse });
          return m.ok ? "a module" : m.reason;
        });
        expect(on).toBe(off);
        if (on !== "a module") return;
        modules += 1;
        expectSame(e, rows);
      }),
      { numRuns: 400 },
    );
    expect(modules / programs).toBeGreaterThan(0.7);
  });

  it("P17 COMPILE.MODULE.FUSE.PIPE: with plain arrays, a random chain gives the values of the interpreter with fuse on and off", async () => {
    // A plain array holds no error item, so each item of the input has a value.
    const plain = fc.array(fc.tuple(number, number, fc.array(number, { maxLength: 6 })).map(([a, b, list]) => ({ n: a, w: b, xs: list })), { minLength: 1, maxLength: 4 });
    const read = fc.tuple(source, fc.array(step, { minLength: 1, maxLength: 5 })).map(([list, steps]) => op("ifError", op("sum", steps.reduce((l, f) => f(l), list), STRICT), lit(-9)));
    await fc.assert(
      fc.property(read, plain, (e, rows) => {
        if (!emitModule(bound(e), { ...OPTIONS, lists: "plain" }).ok) return;
        const s = space.array(rows);
        const results = s.keys.map((origin) => evaluate(bound(e), { space: s, origin, vars: {}, domains: DOMAINS }));
        for (const fuse of [true, false]) {
          const m = make(printed(e, fuse, { ...OPTIONS, lists: "plain" }));
          expect(m.run(structuredClone(rows), {})).toStrictEqual(results.map((r) => (r.ok ? r.value : m.VEX_ERROR)));
        }
      }),
      { numRuns: 200 },
    );
  });
});

/**
 * The gates over all the domains of the package: the entries, the kinds of the results, the JSON forms, the names of the
 * ops, the rule of each op and the growth of the work. Each list of exceptions gives its reason.
 */
import { readFileSync } from "node:fs";
import { app, domainOrderFaults, evaluate, lit, parse, serialize, space, vexList, type AnyDomain, type OpSpec } from "@mark1russell7/vex";
import { isPlainObject } from "@mark1russell7/optional/read";
import { describe, expect, it } from "vitest";
import * as index from "./index.ts";
import * as quantity from "./quantity.ts";
import * as structure from "./structure.ts";

const isDomain = (x: unknown): x is AnyDomain => (x as { kind?: unknown } | null)?.kind === "vex.domain";
/** The exported name and the domain of each domain of an entry. */
const domainsOf = (entry: object): readonly (readonly [string, AnyDomain])[] => Object.entries(entry).filter((e): e is [string, AnyDomain] => isDomain(e[1]));
const EXPORTED = [...domainsOf(index), ...domainsOf(quantity)];
const DOMAINS: readonly AnyDomain[] = EXPORTED.map(([, d]) => d);
/** The name `Domain.op` of each op with a fact. */
const opsWith = (test: (spec: OpSpec<unknown>, name: string, d: AnyDomain) => boolean): readonly string[] =>
  DOMAINS.flatMap((d) => Object.entries(d.ops).flatMap(([name, spec]) => (test(spec as OpSpec<unknown>, name, d) ? [`${d.name}.${name}`] : []))).toSorted();
const fileOf = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

const { Angle, Color, Fn, LocalDate, Maybe, NDVector, Vec2 } = index;
const wide = new NDVector<string>(JSON.parse('{"__proto__":2,"b":-1.5}') as Record<string, number>);
/** Some values of each domain. A new domain without a row fails the first gate. */
const VALUES: Readonly<Record<string, readonly unknown[]>> = {
  Angle: [new Angle(0), new Angle(-2.5)],
  Bool: [true, false],
  Color: [new Color(1, 2.5, 300), new Color(0, 0, 0, 0)],
  Date: [LocalDate.of(2026, 10, 27), new LocalDate(-index.MAX_DAYS), new LocalDate(index.MAX_DAYS)],
  Digraph: [{ nodes: 2, froms: [0], tos: [1] }, { nodes: 1, froms: [], tos: [], costs: [] }],
  Fn: [new Fn(() => 1)],
  Insets: [{ startX: 1, startY: 2, endX: 3, endY: -4 }],
  Json: [[1, "a", null], { a: { b: true } }, {}],
  Maybe: [Maybe.top(1), Maybe.bottom()],
  NDVector: [wide, NDVector.zero()],
  "NDVector(lifted)": [wide, NDVector.zero()],
  Num: [0, -2.5],
  NumRecord: [{ a: 1 }, {}],
  Quantity: [{ value: 155, unit: "mm" }],
  Text: ["", "abc"],
  Vec2: [new Vec2(1, -2.5)],
  XY: [{ x: 1, y: -2.5 }],
};

/** This function gives the names of the domains that have an op. */
const withOp = (op: string): readonly string[] => DOMAINS.filter((d) => Object.hasOwn(d.ops, op)).map((d) => d.name).toSorted();

describe("the gates over all the domains", () => {
  it("DOMAIN.OPS: the gates read each domain of each entry of the package, and each domain has values", () => {
    const { exports } = JSON.parse(fileOf("../package.json")) as { readonly exports: Readonly<Record<string, string>> };
    expect(Object.keys(exports)).toEqual([".", "./quantity", "./structure", "./package.json"]);
    expect(domainsOf(structure)).toEqual([]);
    expect(Object.keys(VALUES).toSorted()).toEqual(DOMAINS.map((d) => d.name).toSorted());
    for (const d of DOMAINS) for (const value of VALUES[d.name] ?? []) expect([d.name, d.is(value), d.valid?.(value) ?? true]).toEqual([d.name, true, true]);
  });

  it("DOMAIN.OPS: each op of each domain is in exactly one row of the table of the specification, and the rule of the row exists", () => {
    const spec = fileOf("../../../spec/README.md");
    const table = spec.slice(spec.indexOf("### 7.9 "), spec.indexOf("\n## 8."));
    const rows = [...table.matchAll(/^\| `([^`]+)` \| ([A-Z0-9.-]+) \| (.+) \|$/gm)].map(([, domain, rule, ops]) => ({ domain, rule, ops: [...(ops ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]) }));
    expect(rows.flatMap((row) => row.ops.map((op) => `${row.domain ?? ""}.${op ?? ""}`)).toSorted()).toEqual(opsWith(() => true));
    expect(rows.filter((row) => !spec.includes(`**[${row.rule ?? ""}]**`)).map((row) => row.rule)).toEqual([]);
  });

  it("KIND.RETURNS: each op states the kind of its result, or it has a reason", () => {
    expect(opsWith((spec) => spec.returns === undefined)).toEqual([
      // The result is a number or a date: the argument decides it.
      "Date.subtract",
      // The ops of the two examples give a value of any kind.
      "Fn.invoke",
      // The results are arrays, and the list ops read them (LIST.ARRAY). No kind tells that a value is an array.
      "Json.fields", "Json.kinds", "Json.leaves",
      "Maybe.chain", "Maybe.isBottom", "Maybe.isTop", "Maybe.map", "Maybe.valueOr",
    ]);
  });

  it("V-112 DOMAIN.JSON: a value of each domain goes through the JSON form of a program, or the domain has a reason", () => {
    const none: string[] = [];
    for (const d of DOMAINS) {
      for (const value of VALUES[d.name] ?? []) {
        const text = serialize(lit(value), [d]);
        if (!text.ok) {
          none.push(d.name);
          continue;
        }
        const back = parse(text.value, [d]);
        if (!back.ok) throw new Error(`${d.name}: ${back.error.message}`);
        expect([d.name, back.value, serialize(back.value, [d])]).toEqual([d.name, lit(value), text]);
      }
    }
    // A function has no JSON form, and the value in a `Maybe` can be a value of each domain.
    expect([...new Set(none)].toSorted()).toEqual(["Fn", "Maybe"]);
  });

  it("DOMAIN.JSON: decode of a foreign value throws, or it gives a value that is not valid", () => {
    const foreign: readonly unknown[] = [undefined, null, true, "", "text", [], [1], ["1", "2"], [1, 2, 3, 4, 5], { a: "1" }, [[1, 2]]];
    for (const d of DOMAINS) {
      if (d.decode === undefined) continue;
      for (const json of foreign) {
        let good = false;
        try {
          good = d.valid?.(d.decode(json)) ?? true;
        } catch {
          // The reader of a program gives an error for an exception.
        }
        expect([d.name, json, good]).toEqual([d.name, json, false]);
      }
    }
  });

  it("DOMAIN.PLAIN: the test of each domain of plain data agrees with isPlainObject of the package optional for each prototype", () => {
    class Held {
      readonly part = 1;
    }
    const protos: readonly (object | null)[] = [Object.prototype, null, Held.prototype, {}, Object.create(null) as object, Array.prototype, Map.prototype];
    const form = Vec2DomainForm();
    const tests: readonly (readonly [string, (u: unknown) => boolean, unknown])[] = [
      ...["XY", "Digraph", "Insets", "NumRecord", "Quantity", "Json"].map((name) => [name, (DOMAINS.find((d) => d.name === name) as AnyDomain).is, name === "Json" ? { a: 1 } : VALUES[name]?.[0]] as const),
      ["the form of Vec2", form, { x: 1, y: 2 }],
    ];
    for (const [name, is, value] of tests) {
      const seen = protos.map((proto) => Object.assign(Object.create(proto) as object, value));
      expect([name, seen.map((u) => is(u))]).toEqual([name, seen.map((u) => isPlainObject(u))]);
      expect([name, seen.filter((u) => is(u)).length]).toEqual([name, 2]);
    }
  });

  it("EQ.NAME: the equality of two values has the name eq in each domain, and includes finds a value of each class", () => {
    // The earlier name stays in these domains until version 0.30.0, next to `eq`.
    expect(withOp("equals")).toEqual(["Color", "NDVector", "NDVector(lifted)", "Vec2", "XY"]);
    expect(withOp("eq")).toEqual(["Bool", "Color", "Date", "NDVector", "NDVector(lifted)", "Num", "Quantity", "Text", "Vec2", "XY"]);
    for (const d of DOMAINS) {
      if (!Object.hasOwn(d.ops, "eq")) continue;
      const [value] = VALUES[d.name] ?? [];
      const at = { space: space.array([{}]), origin: "0", domains: [...new Set([d, index.BoolDomain])] };
      const list = vexList([{ key: "0", result: { ok: true as const, value } }]);
      expect([d.name, evaluate(app("includes", lit(list), lit(value)), at)]).toEqual([d.name, { ok: true, value: true }]);
      const names = ["eq", "equals"].filter((op) => Object.hasOwn(d.ops, op));
      expect([d.name, names.map((op) => evaluate(app(op, lit(value), lit(value)), at))]).toEqual([d.name, names.map(() => ({ ok: true, value: true }))]);
    }
  });

  it("DOMAIN.ORDER: the order of the README has no fault, and a wrong order has one", () => {
    const { NumDomain, BoolDomain, TextDomain, Vec2Domain, XYDomain, InsetsDomain, DigraphDomain, ColorDomain, AngleDomain, DateDomain, NDVectorDomain, NumRecordDomain, JsonDomain } = index;
    const { QuantityDomain } = quantity;
    expect(domainOrderFaults([NumDomain, BoolDomain, TextDomain, Vec2Domain, XYDomain, InsetsDomain, QuantityDomain, DigraphDomain, ColorDomain, AngleDomain, DateDomain, NDVectorDomain, NumRecordDomain, JsonDomain])).toEqual([]);
    expect(domainOrderFaults([NumDomain, JsonDomain, QuantityDomain])).toEqual([{ earlier: "Json", later: "Quantity", ops: ["kind"] }]);
  });

  it("DOMAIN.OPS: each exported domain has a row in the table of the README", () => {
    const rows = fileOf("../README.md").split("\n").filter((line) => line.startsWith("| `"));
    const named = new Set(rows.flatMap((line) => [...(line.split("|")[1] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1])));
    expect(EXPORTED.map(([name]) => name).filter((name) => !named.has(name))).toEqual([]);
  });
});

/** The test of a value of `Vec2` in a module. */
function Vec2DomainForm(): (u: unknown) => boolean {
  const is = index.Vec2Domain.moduleForm?.is;
  if (is === undefined) throw new Error("the form has no test");
  return is;
}

/** A chain of `n` nodes with a short side path at each node. */
const chain = (n: number): index.Digraph => {
  const at = Array.from({ length: n - 2 }, (_, i) => i);
  return { nodes: n, froms: at.flatMap((i) => [i, i, i + 1]), tos: at.flatMap((i) => [i + 1, i + 2, i]), costs: at.flatMap(() => [1, 3, 1]) };
};
const named = (n: number): Record<string, number> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${String(i)}`, i]));
const timeOf = (run: () => unknown): number => {
  const start = performance.now();
  run();
  return performance.now() - start;
};

describe("the growth of the ops", () => {
  const { leaves, kinds, fields } = index.JsonDomain.ops;
  const { depthFirst, aStar } = index.DigraphDomain.ops;
  /** Each op with its input of the size `n`. */
  const CASES: Readonly<Record<string, (n: number) => () => unknown>> = {
    "leaves of a wide object": (n) => ((o) => () => leaves.fn(o, 3))(named(n)),
    "leaves of objects in an object": (n) => ((o) => () => leaves.fn(o, 3))(Object.fromEntries(Array.from({ length: n / 10 }, (_, i) => [`o${String(i)}`, named(10)]))),
    "fields and kinds": (n) => ((o) => () => [fields.fn(o), kinds.fn(o)])(named(n)),
    depthFirst: (n) => ((g) => () => depthFirst.fn(g, "finished"))(chain(n)),
    aStar: (n) => ((g, zeros) => () => aStar.fn(g, 0, n - 1, zeros))(chain(n), Array.from({ length: n }, () => 0)),
    "concat of a list": (n) => ((xs) => () => index.TextDomain.ops.concat.fn("", xs))(Array.from({ length: n }, (_, i) => i)),
    "add of named vectors": (n) => ((a) => () => a.add(a))(new NDVector(named(n))),
  };

  it("WORK.GROWTH: ten times the input takes less than 40 times the time, for each op that reads a list, an object or a graph", () => {
    for (const [name, make] of Object.entries(CASES)) {
      const [small, large] = [make(3000), make(30_000)];
      let [fast, slow] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
      // The two sizes alternate, so the load of the computer is the same for both. The least time has the least load in it.
      for (let i = 0; i < 12; i++) {
        fast = Math.min(fast, timeOf(small));
        slow = Math.min(slow, timeOf(large));
      }
      // Linear work gives a ratio of approximately 10, and work that grows with the square gives 100.
      expect(slow / fast, `the op ${name}`).toBeLessThan(40);
    }
  });
});

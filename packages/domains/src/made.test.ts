/**
 * The sizes that the ops state for the limit of the work (WORK.OP). Each test compares a stated size with the real size
 * of the result. The programs of V-105 stop at their limit, and the ops do not start.
 */
import { app, evaluate, let_, lit, v, space, vexList, type AnyDomain, type Expr, type MadeSize } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { DigraphDomain } from "./digraph.ts";
import { JsonDomain, type JsonLeaf } from "./json.ts";
import { jsonUnits, joinUnits, leavesSize } from "./made.ts";
import { LiftedNDVectorDomain, NDVector, NDVectorDomain, NumRecordDomain } from "./ndvector.ts";
import { BoolDomain, NumDomain } from "./scalars.ts";
import { TextDomain } from "./text.ts";
import { Vec2 } from "./vec2.ts";

const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, DigraphDomain, JsonDomain];
const at = { space: space.array([{}]), origin: "0", domains: DOMAINS };

/** This function gives the size that an op states for a call. */
function stated(d: AnyDomain, op: string, self: unknown, ...args: readonly unknown[]): MadeSize {
  const makes = d.ops[op]?.makes as ((self: unknown, ...args: readonly unknown[]) => MadeSize) | undefined;
  if (typeof makes !== "function") throw new Error(`the op ${op} states no size`);
  return makes(self, ...args);
}

/** A program with `levels` names of `let`. Each name uses the name before it two times. */
function doubled(levels: number, first: unknown, grow: (x: Expr) => Expr, last: (x: Expr) => Expr): Expr {
  let e = last(v(`x${String(levels)}`));
  for (let i = levels; i > 0; i--) e = let_({ [`x${String(i)}`]: grow(v(`x${String(i - 1)}`)) }, e);
  return let_({ x0: lit(first) }, e);
}

/** An object that holds one object two times at each of `levels` levels. */
function shared(levels: number, last: unknown): Record<string, unknown> {
  let o: Record<string, unknown> = { v: last };
  for (let i = 0; i < levels; i++) o = { a: o, b: o };
  return o;
}

describe("V-105: a formula that makes a long list or text stops at its limit", () => {
  const stopped = { ok: false, error: { code: "#WORK!" }, work: 1_000_000 };

  it("stops a text that doubles, before a list of its characters [WORK.TEXT] [WORK.LIMIT]", () => {
    const text = doubled(60, "ab", (x) => app("concat", x, x), (x) => app("count", app("codePoints", x)));
    expect(evaluate(text, { ...at, maxWork: 1_000_000 })).toMatchObject(stopped);
    // 2 ** 16 code units and as many items: the texts cost a small part of the points.
    const good = doubled(15, "ab", (x) => app("concat", x, x), (x) => app("count", app("codePoints", x)));
    const r = evaluate(good, { ...at, maxWork: 1_000_000 });
    expect(r).toMatchObject({ ok: true, value: 65_536 });
    expect(r.work).toBeLessThan(65_536 * 1.05);
  });

  it("stops a walk of an object that is in many places, and its text [WORK.OP] [WORK.TEXT]", () => {
    const vars = { o: shared(60, 1) };
    for (const e of [app("leaves", v("o"), lit(100)), app("concat", lit(""), v("o")), app("concat", lit(""), v("list"))]) {
      expect(evaluate(e, { ...at, vars: { ...vars, list: sharedList(60) }, maxWork: 1_000_000 })).toMatchObject(stopped);
    }
  });

  it("stops the search of a graph whose number of nodes is above the limit [WORK.OP]", () => {
    const g = { nodes: 1_000_000, froms: [], tos: [] };
    expect(evaluate(app("depthFirst", lit(g), lit("order")), { ...at, maxWork: 999_999 })).toMatchObject({ ok: false, error: { code: "#WORK!" } });
    // A graph that is too large for the op keeps the error of the op.
    expect(evaluate(app("depthFirst", lit({ ...g, nodes: 1_000_001 }), lit("order")), { ...at, maxWork: 9 })).toMatchObject({ ok: false, error: { code: "#CALC!" }, work: 0 });
  });
});

/** An array that holds one array two times at each of `levels` levels. */
function sharedList(levels: number): readonly unknown[] {
  let xs: readonly unknown[] = [1];
  for (let i = 0; i < levels; i++) xs = [xs, xs];
  return xs;
}

describe("the stated sizes of the texts", () => {
  it("upper and lower: no character gives more than three code units [WORK.TEXT]", () => {
    let longest = 0;
    for (let c = 0; c <= 0x10ffff; c++) {
      const ch = String.fromCodePoint(c);
      longest = Math.max(longest, ch.toUpperCase().length / ch.length, ch.toLowerCase().length / ch.length);
    }
    expect(longest).toBe(3);
    expect(stated(TextDomain, "upper", "\u0390")).toEqual({ text: 3 });
    expect(stated(TextDomain, "lower", "ab")).toEqual({ text: 6 });
    expect(stated(TextDomain, "trim", " ab ")).toEqual({ text: 4 });
  });

  it("slice: the size is the real length for each pair of positions [WORK.TEXT]", () => {
    const text = "abcdef";
    const places = [undefined, Number.NaN, -0.5, 0, 0.9, 2, 3.7, 6, 9, -1, -4.2, -6, -9, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const from of places) for (const to of places) expect([from, to, stated(TextDomain, "slice", text, from, to)]).toEqual([from, to, { text: text.slice(from, to).length }]);
  });

  it("concat: the text of a record, an array and an object is not longer than its stated size [WORK.TEXT]", () => {
    const one = { k: 1 };
    const values: readonly unknown[] = [
      "x", 1e21, -0.1, Number.NaN, true, null, undefined, 12n, [], [[1, [2, "x"]], null, undefined, Number.NaN], [one, one], new Vec2(1, 2), new NDVector({ a: 1 }),
      {}, { "": Number.NaN }, { a: null, b: undefined, "\u0000\n\"": "\u0001\\\"" }, { a: [Number.NaN, Number.NaN, null, undefined] }, { a: one, b: [one, one, { c: one }] },
      { at: new Date(0), v: new Vec2(1, 2) }, { toJSON: () => "x".repeat(50) }, Object.assign(Object.create(null) as object, { a: "bcd" }), vexList([one, "ab", null, 12].map((value, i) => ({ key: String(i), result: { ok: true, value } }))), shared(6, "abc"), { l: sharedList(6) }, sharedList(6),
    ];
    for (const b of values) {
      const { text = 0 } = stated(TextDomain, "concat", "ab", b);
      const made = TextDomain.ops.concat.fn("ab", b);
      expect([made, text >= made.length]).toEqual([made, true]);
    }
    expect(stated(TextDomain, "concat", "ab", "cde")).toEqual({ text: 5 });
    // Eight numbers, and one code unit for each item of each array.
    expect(stated(TextDomain, "concat", "ab", sharedList(3))).toEqual({ text: 2 + 8 + (2 + 4 + 8 + 8) });
  });

  it("measures a deep value and a value that holds itself [WORK.TEXT]", () => {
    let deep: unknown = "x";
    for (let i = 0; i < 50_000; i++) deep = i % 2 === 0 ? [deep] : { a: deep };
    expect(jsonUnits(deep)).toBeGreaterThan(50_000 * 2);
    const loop: unknown[] = [1];
    loop.push(loop, { loop });
    expect(Number.isFinite(jsonUnits(loop))).toBe(true);
    expect(Number.isFinite(joinUnits(loop))).toBe(true);
    // The op gives its own error for such a record.
    const knot: Record<string, unknown> = {};
    knot["knot"] = knot;
    expect(evaluate(app("concat", lit(""), v("knot")), { ...at, vars: { knot }, maxWork: 9 })).toMatchObject({ ok: false, error: { code: "#CALC!" } });
    // A value without a text has the size 0, and the op gives its error.
    class Held {
      readonly part = 1;
    }
    for (const bad of [new Held(), () => 1]) expect([joinUnits(bad), evaluate(app("concat", lit(""), v("bad")), { ...at, vars: { bad } }).ok]).toEqual([0, false]);
  });
});

describe("the stated sizes of the lists", () => {
  it("codePoints, kinds and fields: the size is at least the number of the items [WORK.OP]", () => {
    expect(stated(TextDomain, "codePoints", "a\u{1f600}")).toEqual({ items: 3 });
    expect(stated(JsonDomain, "kinds", [1, null, "x"])).toEqual({ items: 3 });
    expect(stated(JsonDomain, "kinds", { a: 1, b: 2 })).toEqual({ items: 2 });
    expect(stated(JsonDomain, "fields", { a: 1, b: 2 })).toEqual({ items: 2 });
    expect(stated(JsonDomain, "kinds", "text")).toEqual({ items: 0 });
    expect(JsonDomain.ops.field.makes).toBe("none");
  });

  it("leaves: the size is the number of the leaves and of the code units of their paths, at each depth [WORK.OP]", () => {
    const one = { x: 1, yy: { z: [1], e: {} } };
    const values = [{}, one, { a: one, bb: one, c: { d: one } }, shared(5, "v"), { a: { b: null }, "": 2 }];
    for (const o of values) {
      for (const depth of [1, 2, 3, 4, 100]) {
        const leaves: readonly JsonLeaf[] = JsonDomain.ops.leaves.fn(o, depth);
        const real = { items: leaves.length, text: leaves.reduce((n, l) => n + l.path.length, 0) };
        const size = stated(JsonDomain, "leaves", o, depth) as Required<MadeSize>;
        expect(size.items).toBe(real.items);
        expect(size.text).toBeGreaterThanOrEqual(real.text);
        // Only a key with no letters has a path with no point after it.
        const over = Object.hasOwn(o, "") ? 1 : 0;
        expect(size.text - real.text).toBeLessThanOrEqual(over);
      }
    }
    expect(leavesSize(shared(40, 1), 100).items).toBe(2 ** 40);
    for (const [bad, depth] of [["x", 1], [[1], 1], [one, 0], [one, 101], [one, 1.5], [one, Number.NaN]]) expect(stated(JsonDomain, "leaves", bad, depth)).toEqual({});
  });

  it("depthFirst and aStar: the size counts the nodes and the arcs [WORK.OP]", () => {
    const g = { nodes: 3, froms: [0, 1], tos: [1, 2] };
    for (const op of ["depthFirst", "aStar"]) {
      expect(stated(DigraphDomain, op, g)).toEqual({ items: 5 });
      expect(stated(DigraphDomain, op, { ...g, nodes: 1_000_001 })).toEqual({ items: 0 });
    }
  });

  it("the ops of named vectors: the size is at least the number of the components [WORK.OP]", () => {
    const p = new NDVector({ x: 1, y: 2 });
    const q = new NDVector({ y: 3, z: 4, w: 5 });
    for (const d of [NDVectorDomain, LiftedNDVectorDomain]) {
      for (const op of ["add", "subtract", "multiply", "min", "max", "mergePreferNonZero"]) expect([op, stated(d, op, p, q)]).toEqual([op, { items: 5 }]);
      for (const op of ["scale", "clamp"]) expect([op, stated(d, op, q)]).toEqual([op, { items: 3 }]);
      expect(stated(d, "set", p, "k", 1)).toEqual({ items: 3 });
      expect(stated(d, "withKeys", p, ["y", "z"])).toEqual({ items: 4 });
      const names = vexList(["y", "z"].map((value, i) => ({ key: String(i), result: { ok: true, value } })));
      expect([stated(d, "withKeys", p, names), stated(d, "pick", q, names)]).toEqual([{ items: 4 }, { items: 2 }]);
      expect(stated(d, "pick", q, ["y"])).toEqual({ items: 1 });
      expect(stated(d, "pick", q, undefined)).toEqual({ items: 0 });
      // The op gives an error for another value, so the size has no names.
      expect([stated(d, "pick", q, "y"), stated(d, "withKeys", q, 5)]).toEqual([{ items: 0 }, { items: 3 }]);
    }
    expect(stated(NumRecordDomain, "toNDVector", { a: 1, b: 2 })).toEqual({ items: 2 });
  });
});

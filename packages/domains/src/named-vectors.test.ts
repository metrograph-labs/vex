/** The named vectors: their names, their lengths, and the order of the two domains that accept them. */
import { app, evaluate, lit, serialize, parse, space, type AnyDomain, type VexList } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { LiftedNDVectorDomain, NDVector, NDVectorDomain } from "./ndvector.ts";
import { NumDomain } from "./scalars.ts";

const run = (domains: readonly AnyDomain[], self: unknown, op: string, ...args: readonly unknown[]): unknown => {
  const r = evaluate(app(op, lit(self), ...args.map((a) => lit(a))), { space: space.record({ A: {} }), origin: "A", domains });
  return r.ok ? r.value : `${r.error.code} ${r.error.thrown instanceof Error ? r.error.thrown.message : r.error.message}`;
};
/** This function gives the JSON text of a program with one value. */
const written = (value: unknown, d: AnyDomain): string => {
  const r = serialize(lit(value), [d]);
  if (!r.ok) throw new Error(`${r.error.code} ${r.error.message}`);
  return r.value;
};
const list = (...items: readonly unknown[]): VexList => ({ kind: "vex.list", items: items.map((value, i) => ({ key: String(i), result: { ok: true, value } })) });
/** A record with an own field `__proto__`, as `JSON.parse` makes it. */
const PROTO = JSON.parse('{"__proto__":3,"a":1}') as Record<string, number>;

const names = (v: NDVector): readonly string[] => [...v.keys()].toSorted();

describe("the names of the components", () => {
  it("V-109 NDVEC.NAMES: each op keeps a component with the name __proto__", () => {
    const a = new NDVector<string>(PROTO);
    const same = [a.add(a), a.subtract(NDVector.zero()), a.multiply(a), a.min(a), a.max(a), a.mergePreferNonZero(a), a.scale(2), a.clamp(0, 9), a.withKeys(["a"]), NDVector.of([["__proto__", 3], ["a", 1]])];
    for (const v of same) expect(names(v)).toEqual(["__proto__", "a"]);
    expect(a.add(a).get("__proto__")).toBe(6);
    expect(a.pick(["__proto__"]).get("__proto__")).toBe(3);
    expect(NDVector.zero<string>().set("__proto__", 4).get("__proto__")).toBe(4);
    // The vector with no component has none, also not the prototype.
    expect(NDVector.zero<string>().get("__proto__")).toBe(0);
  });

  it("V-110 NDVEC.NAMES: pick and withKeys take an array or a list of texts, and refuse each other value", () => {
    const a = new NDVector<string>({ ab: 1, a: 2, b: 3 });
    for (const two of [["a", "b"], list("a", "b")]) {
      expect((run([NDVectorDomain], a, "pick", two) as NDVector).toJSON()).toEqual({ a: 2, b: 3 });
      expect((run([NDVectorDomain], NDVector.zero(), "withKeys", two) as NDVector).toJSON()).toEqual({ a: 0, b: 0 });
    }
    expect((run([NDVectorDomain], a, "pick", []) as NDVector).keys()).toEqual([]);
    const failed: VexList = { kind: "vex.list", items: [{ key: "0", result: { ok: false, error: { code: "#CALC!", message: "no" } } }] } as unknown as VexList;
    for (const bad of ["ab", 5, null, undefined, { a: 1 }, ["a", 1], list("a", 1), failed]) {
      for (const op of ["pick", "withKeys"]) expect(run([NDVectorDomain], a, op, bad), `${op} ${JSON.stringify(bad)}`).toBe(`#CALC! "${op}" needs a list of names, and each name is a text`);
    }
  });
});

describe("the length", () => {
  it("V-111 NDVEC.LENGTH: the length of very large and very small components is right", () => {
    expect(run([NDVectorDomain], new NDVector({ a: 3e200, b: 4e200 }), "length")).toBeCloseTo(5e200, -188);
    expect((run([NDVectorDomain], new NDVector({ a: 3e-200, b: -4e-200 }), "length") as number) / 5e-200).toBeCloseTo(1, 14);
    expect(run([NDVectorDomain], new NDVector({ a: Number.MIN_VALUE }), "length")).toBe(Number.MIN_VALUE);
    expect(run([NDVectorDomain], new NDVector({ a: 3, b: 4 }), "length")).toBe(5);
    expect(new NDVector({}).length()).toBe(0);
    expect(new NDVector({ a: 0, b: -0 }).length()).toBe(0);
    expect(new NDVector({ a: Number.NEGATIVE_INFINITY, b: 1 }).length()).toBe(Number.POSITIVE_INFINITY);
    expect(new NDVector({ a: Number.NaN, b: 1 }).length()).toBeNaN();
    // The length is too large for a double.
    expect(new NDVector({ a: Number.MAX_VALUE, b: Number.MAX_VALUE }).length()).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("the ops of a named vector", () => {
  const a = new NDVector<string>({ x: 1, y: -2 });
  const b = new NDVector<string>({ y: 3, z: 4 });
  const json = (op: string, ...args: readonly unknown[]): unknown => (run([NDVectorDomain], a, op, ...args) as NDVector).toJSON();
  it("NDVEC.ARITH: an op of two vectors has the names of both, and a component that is not there counts as 0", () => {
    expect([json("add", b), json("subtract", b), json("multiply", b)]).toEqual([{ x: 1, y: 1, z: 4 }, { x: 1, y: -5, z: -4 }, { x: 0, y: -6, z: 0 }]);
    expect([json("min", b), json("max", b), json("mergePreferNonZero", b)]).toEqual([{ x: 0, y: -2, z: 0 }, { x: 1, y: 3, z: 4 }, { x: 1, y: -2, z: 4 }]);
    expect([json("scale", -2), json("clamp", -1, 0)]).toEqual([{ x: -2, y: 4 }, { x: 0, y: -1 }]);
  });
  it("NDVEC.PARTS: dot, norm1, normInf, get and set read and write components, and toNDVector makes a vector", () => {
    expect([run([NDVectorDomain], a, "dot", b), run([NDVectorDomain], a, "norm1"), run([NDVectorDomain], a, "normInf"), run([NDVectorDomain], a, "get", "y"), run([NDVectorDomain], a, "get", "no")]).toEqual([-6, 3, 2, -2, 0]);
    expect((run([NDVectorDomain], a, "set", "x", 7) as NDVector).toJSON()).toEqual({ x: 7, y: -2 });
  });
});

describe("the two domains of one class", () => {
  it("DOMAIN.ORDER: the first domain of the list takes the value, and only the lifted one takes a number", () => {
    const a = new NDVector({ x: 1 });
    expect((run([LiftedNDVectorDomain, NDVectorDomain, NumDomain], a, "add", 2) as NDVector).toJSON()).toEqual({ x: 1, scalar: 2 });
    expect(run([NDVectorDomain, LiftedNDVectorDomain, NumDomain], a, "add", 2)).toMatch(/^#VALUE! /);
  });
  it("V-112 DOMAIN.JSON: a program of the lifted domain goes through JSON", () => {
    for (const d of [NDVectorDomain, LiftedNDVectorDomain]) {
      const back = parse(written(new NDVector({ x: 1 }), d), [d]);
      if (!back.ok) throw new Error(`${back.error.code} ${back.error.message}`);
      expect(back.value).toEqual(lit(new NDVector({ x: 1 })));
    }
  });
});

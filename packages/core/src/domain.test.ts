import { describe, expect, it } from "vitest";
import { vex } from "./builder.ts";
import { type AnyDomain, defineDomain, domainOf, domainOrderFaults, findMethod, liftsAt, type OpSpec, type OpTable, resolveOp } from "./domain.ts";

class Thing {
  readonly n: number;
  constructor(n: number) {
    this.n = n;
  }
  twice(): Thing {
    return new Thing(this.n * 2);
  }
}

describe("domains (DOMAIN.*)", () => {
  it("DOMAIN.OWNED: defineDomain does not change the class, and the domain is frozen (V-003)", () => {
    const names = Object.getOwnPropertyNames(Thing.prototype);
    const symbols = Object.getOwnPropertySymbols(Thing.prototype);
    const d = defineDomain<"Thing", Thing, OpTable<Thing, "twice">>({
      name: "Thing",
      is: (u: unknown): u is Thing => u instanceof Thing,
      ops: { twice: { laws: [] } },
    });
    expect(Object.getOwnPropertyNames(Thing.prototype)).toEqual(names);
    expect(Object.getOwnPropertySymbols(Thing.prototype)).toEqual(symbols);
    expect(Object.isFrozen(d)).toBe(true);
    expect(resolveOp(d, new Thing(2), "twice")?.call([])).toEqual(new Thing(4));
  });

  it("DOMAIN.OWNED: methods: all makes each method an op, but not inherited members (V-008)", () => {
    const d = defineDomain<"Thing", Thing, Readonly<Record<string, never>>>({
      name: "Thing",
      is: (u: unknown): u is Thing => u instanceof Thing,
      ops: {},
      methods: "all",
    });
    expect(resolveOp(d, new Thing(1), "twice")).toBeDefined();
    expect(resolveOp(d, new Thing(1), "toString")).toBeUndefined();
    expect(resolveOp(d, new Thing(1), "constructor")).toBeUndefined();
    expect(findMethod(new Thing(1), "n")).toBeUndefined();
  });
});

describe("the edges of op lookup", () => {
  it("findMethod gives nothing for values without methods and for prototype names", () => {
    expect(findMethod(null, "twice")).toBeUndefined();
    expect(findMethod(undefined, "twice")).toBeUndefined();
    expect(findMethod(3, "toFixed")).toBeUndefined();
    expect(findMethod(new Thing(1), "__proto__")).toBeUndefined();
    expect(findMethod(new Thing(1), "")).toBeUndefined();
    expect(findMethod(new Thing(1), "twice")).toBeTypeOf("function");
  });

  it("domainOf gives the first domain that accepts a value, and liftsAt reads a flag list", () => {
    const d = defineDomain({ name: "Thing", is: (u: unknown): u is Thing => u instanceof Thing, ops: {} });
    expect(domainOf([d], new Thing(1))).toBe(d);
    expect(domainOf([d], 1)).toBeUndefined();
    expect(liftsAt(true, 3)).toBe(true);
    expect(liftsAt([false, true], 1)).toBe(true);
    expect(liftsAt([false, true], 0)).toBe(false);
    expect(liftsAt(undefined, 0)).toBe(false);
  });
});

describe("the order of the domains (DOMAIN.ORDER)", () => {
  interface Pair {
    readonly a: number;
    readonly b?: number;
  }
  const sizeOf = { params: [], returns: "number", fn: (p: Pair): number => p.a } as const;
  /** A domain of the objects with the fields `names`. `samples` are its examples. */
  const fields = (name: string, names: readonly string[], ops: Readonly<Record<string, OpSpec<Pair>>>, samples?: readonly Pair[]): AnyDomain =>
    defineDomain<string, Pair, Readonly<Record<string, OpSpec<Pair>>>>({
      name,
      is: (u: unknown): u is Pair => typeof u === "object" && u !== null && names.every((field) => field in u),
      ops,
      ...(samples === undefined ? {} : { samples: () => samples }),
    });
  const wide = fields("Wide", ["a"], { size: { ...sizeOf }, other: { ...sizeOf } }, [{ a: 1 }, { a: 1, b: 2 }]);
  const narrow = fields("Narrow", ["a", "b"], { size: { ...sizeOf }, own: { ...sizeOf } }, [{ a: 1, b: 2 }]);

  it("V-129 DOMAIN.ORDER: a general domain before a special one with the same op is a fault, and vex throws for it", () => {
    expect(domainOrderFaults([wide, narrow])).toEqual([{ earlier: "Wide", later: "Narrow", ops: ["size"] }]);
    expect(domainOrderFaults([narrow, wide])).toEqual([]);
    expect(() => vex(wide, narrow)).toThrow(new TypeError("the domain Narrow must come before the domain Wide, which hides its ops size"));
    expect(vex(narrow, wide).domains).toEqual([narrow, wide]);
  });

  it("DOMAIN.ORDER: no fault for a domain without samples, without a shared op, or with the same values or ops", () => {
    const silent = fields("Silent", ["a", "b"], { size: { ...sizeOf } });
    const empty = fields("Empty", ["a", "b"], { size: { ...sizeOf } }, []);
    const apart = fields("Apart", ["a", "b"], { own: { ...sizeOf } }, [{ a: 1, b: 2 }]);
    const twin = fields("Twin", ["a"], { size: { ...sizeOf } }, [{ a: 3 }]);
    const sharing = fields("Sharing", ["a", "b"], { size: wide.ops["size"] as OpSpec<Pair> }, [{ a: 1, b: 2 }]);
    const partly = fields("Partly", [], { size: { ...sizeOf } }, [{ a: 1 }, {} as Pair]);
    for (const later of [silent, empty, apart, twin, sharing, partly]) expect([later.name, domainOrderFaults([wide, later])]).toEqual([later.name, []]);
    // The samples of the earlier domain must show that it accepts more values.
    for (const first of [fields("Silent", ["a"], { size: { ...sizeOf } }), fields("Empty", ["a"], { size: { ...sizeOf } }, [])]) expect([first.name, domainOrderFaults([first, narrow])]).toEqual([first.name, []]);
  });
});

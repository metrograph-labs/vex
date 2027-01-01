import { defineDomain, vexList, type OpTable } from "@mark1russell7/vex";
import { Angle, AngleDomain, BoolDomain, Color, ColorDomain, DateDomain, DigraphDomain, InsetsDomain, JsonDomain, LocalDate, NDVector, NDVectorDomain, NumDomain, TextDomain, Vec2, Vec2Domain, XYDomain } from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertLaws, checkLaws, structuralEqual, unstatedOps } from "./laws.ts";

const small = fc.integer({ min: -20, max: 20 });

/** This function gives the names of the checks of the op xy of NumDomain. */
const xyChecks = async (opts: Parameters<typeof checkLaws>[1]): Promise<readonly string[]> => (await checkLaws(NumDomain, opts)).map((r) => r.name).filter((n) => n.startsWith("Num.xy"));

type Pair = { readonly a: number; readonly b: number };
const PAIR: fc.Arbitrary<Pair> = fc.tuple(small, small).map(([a, b]) => ({ a, b }));

/** This function tells if a value is a plain object with the two number fields of `Pair`. */
const isPair = (u: unknown): u is Pair => typeof u === "object" && u !== null && Object.getPrototypeOf(u) === Object.prototype && Object.keys(u).length === 2 && typeof (u as Pair).a === "number" && typeof (u as Pair).b === "number";

/** This function accepts only a value with one more field. */
const hasMore = (u: unknown): u is Pair => typeof u === "object" && u !== null && Object.hasOwn(u, "more");

/** This function accepts only a value with an inherited field. */
const hasInherited = (u: unknown): u is Pair => typeof u === "object" && u !== null && "inherited" in u;

/** This function accepts only an object without a prototype. */
const noProto = (u: unknown): u is Pair => typeof u === "object" && u !== null && Object.getPrototypeOf(u) === null;

/** This function makes a domain that declares field names, with the test `is`. */
const pairDomain = (fields: readonly string[], is: (u: unknown) => u is Pair) => defineDomain({ name: "Pair", fields, is, ops: {} });

/** This function tells if the check of the fields of a domain holds for the values of `arb`. */
const fieldsHold = async (d: Parameters<typeof checkLaws>[0], arb: fc.Arbitrary<unknown>): Promise<boolean | undefined> => (await checkLaws(d, { arb }))[0]?.ok;

/** This function gives a list of `count` numbers. */
const listOf = (count: number): unknown => vexList(Array.from({ length: count }, (_x, i) => ({ key: String(i), result: { ok: true as const, value: i } })));
/** This function gives a record of `count` fields. */
const fieldsUpTo = (count: number): unknown => Object.fromEntries(Array.from({ length: count }, (_x, i) => [`k${String(i)}`, i]));
/** This function gives the names of the size claims of ops of the domain `Sizes`. */
const sized = (ops: readonly string[]): readonly string[] => ops.map((op) => `Sizes.${op} makes at most its stated size`);
const isNumber = (u: unknown): u is number => typeof u === "number";

describe("P4 DOMAIN.LAWS: each declared law of each domain holds", () => {
  it("Vec2", async () => {
    expect((await checkLaws(Vec2Domain, { arb: fc.tuple(small, small).map(([x, y]) => new Vec2(x, y)) })).filter((r) => !r.ok)).toEqual([]);
  });
  it("Insets", async () => {
    const arb = fc.tuple(small, small, small, small).map(([startX, startY, endX, endY]) => ({ startX, startY, endX, endY }));
    const r = await checkLaws(InsetsDomain, { arb, domains: [XYDomain, Vec2Domain] });
    expect(r.filter((x) => !x.ok)).toEqual([]);
    expect(r.map((x) => x.name)).toEqual(expect.arrayContaining(["Insets fields startX startY endX endY", "Insets.add commutative", "Insets.add associative", "Insets.add identity"]));
    expect((await checkLaws(XYDomain, { arb: fc.tuple(small, small).map(([x, y]) => ({ x, y })) })).filter((x) => !x.ok)).toEqual([]);
    expect((await checkLaws(NumDomain, { arb: small, domains: [InsetsDomain] })).filter((x) => !x.ok)).toEqual([]);
  });
  it("Quantity", async () => {
    const arb = fc.tuple(small, fc.constantFrom("mm", "cm", "m", "km")).map(([value, unit]) => ({ value, unit }));
    const r = await checkLaws(QuantityDomain, { arb });
    expect(r.filter((x) => !x.ok)).toEqual([]);
    expect(r.map((x) => x.name)).toEqual(expect.arrayContaining(["Quantity fields value unit", "Quantity.lte returns boolean", "Quantity.add returns domain"]));
  });
  it("Digraph", async () => {
    const node = fc.integer({ min: 0, max: 3 });
    const arb = fc.array(fc.tuple(node, node), { maxLength: 6 }).map((arcs) => ({ nodes: 4, froms: arcs.map((a) => a[0]), tos: arcs.map((a) => a[1]) }));
    const r = await checkLaws(DigraphDomain, { arb });
    expect(r.filter((x) => !x.ok)).toEqual([]);
    expect(r.map((x) => x.name)).toEqual(expect.arrayContaining(["Digraph.cost returns number", "Digraph.depthFirst returns list:number"]));
  });
  it("NDVector", async () => {
    const arb = fc.record({ x: small, y: small, z: small }, { requiredKeys: [] }).map((c) => new NDVector(c as Readonly<Record<string, number>>));
    expect((await checkLaws(NDVectorDomain, { arb })).filter((r) => !r.ok)).toEqual([]);
  });
  it("Color", async () => {
    const arb = fc.tuple(small, small, small, fc.constantFrom(0, 0.5, 1)).map(([r, g, b, a]) => new Color(r, g, b, a));
    expect((await checkLaws(ColorDomain, { arb })).filter((r) => !r.ok)).toEqual([]);
  });
  it("Angle", async () => {
    expect((await checkLaws(AngleDomain, { arb: small.map((r) => new Angle(r)) })).filter((r) => !r.ok)).toEqual([]);
  });
  it("Date", async () => {
    expect((await checkLaws(DateDomain, { arb: fc.integer({ min: -1000, max: 1000 }).map((n) => new LocalDate(n)) })).filter((r) => !r.ok)).toEqual([]);
  });
  it("XY", async () => {
    expect((await checkLaws(XYDomain, { arb: fc.tuple(small, small).map(([x, y]) => ({ x, y })) })).filter((r) => !r.ok)).toEqual([]);
  });
  it("Json: kind gives a text, and field gives a value", async () => {
    const arb = fc.oneof(fc.string({ maxLength: 4 }), small, fc.boolean(), fc.array(small, { maxLength: 3 }), fc.dictionary(fc.string({ maxLength: 2 }), small, { maxKeys: 3 }));
    const results = await checkLaws(JsonDomain, { arb, numRuns: 50 });
    const made = ["kinds", "fields", "leaves"].map((op) => `Json.${op} makes at most its stated size`);
    expect(results.map((r) => r.name).toSorted()).toEqual(["Json.kind returns string", "Json.field returns any", ...made].toSorted());
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });
  it("KIND.RETURNS: a result of the kind domain:Name is a value of the domain Name of the option domains", async () => {
    // With the domain XY, the checker checks the op xy of NumDomain. Without it, the checker cannot check that op.
    expect(await xyChecks({ arb: small, numRuns: 5, domains: [XYDomain] })).toEqual(["Num.xy returns domain:XY"]);
    expect(await xyChecks({ arb: small, numRuns: 5 })).toEqual([]);
    // A false claim fails: Vec2 is not the domain of the result of xy.
    const wrong = defineDomain({ name: "W", is: (u: unknown): u is number => typeof u === "number", ops: { pair: { fn: (a: number): unknown => ({ x: a, y: a }), params: [], returns: "domain:Vec2" } } });
    expect((await checkLaws(wrong, { arb: small, numRuns: 5, domains: [Vec2Domain] })).filter((r) => !r.ok).map((r) => r.name)).toEqual(["W.pair returns domain:Vec2"]);
  });
  it("KIND.RETURNS KIND.RETURNS.LIST: a result of a list kind is a list with items of that kind, and an error item does not count", async () => {
    const failed = vexList([{ key: "e", result: { ok: false, error: { code: "#N/A", kind: "not-finite", message: "no", path: [] } } }]);
    const Lists = defineDomain({
      name: "Lists",
      is: (u: unknown): u is number => typeof u === "number",
      ops: {
        good: { fn: (a: number): unknown => vexList([{ key: "0", result: { ok: true, value: a } }]), params: [], returns: "list:number" },
        failed: { fn: (): unknown => failed, params: [], returns: "list:number" },
        texts: { fn: (a: number): unknown => vexList([{ key: "0", result: { ok: true, value: a } }]), params: [], returns: "list:string" },
        array: { fn: (a: number): unknown => [a], params: [], returns: "list:number" },
      },
    });
    expect((await checkLaws(Lists, { arb: small, numRuns: 5 })).filter((r) => !r.ok).map((r) => r.name)).toEqual(["Lists.texts returns list:string", "Lists.array returns list:number"]);
  });
  it("Num and Bool", async () => {
    expect((await checkLaws(NumDomain, { arb: small, domains: [XYDomain] })).filter((r) => !r.ok)).toEqual([]);
    expect((await checkLaws(BoolDomain, { arb: fc.boolean() })).filter((r) => !r.ok)).toEqual([]);
    expect((await checkLaws(TextDomain, { arb: fc.string({ maxLength: 6 }) })).filter((r) => !r.ok)).toEqual([]);
  });
});

describe("the law checker finds a false claim (V-016)", () => {
  /** The old Color: `add` keeps the alpha of the receiver, but the old adapter said `commutative`. */
  class OldColor {
    readonly r: number;
    readonly a: number;
    constructor(r: number, a: number) {
      this.r = r;
      this.a = a;
    }
    add(o: OldColor): OldColor {
      return new OldColor(this.r + o.r, this.a);
    }
  }
  const OldColorDomain = defineDomain<"OldColor", OldColor, OpTable<OldColor, "add">>({
    name: "OldColor",
    is: (u: unknown): u is OldColor => u instanceof OldColor,
    ops: { add: { laws: ["commutative", "associative"] } },
  });

  it("structuralEqual compares primitives with Object.is and objects by their fields", () => {
    expect(structuralEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(structuralEqual(1, "1")).toBe(false);
    expect(structuralEqual(null, {})).toBe(false);
    expect(structuralEqual(new Vec2(1, 2), { x: 1, y: 2 })).toBe(false);
    expect(structuralEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(structuralEqual({ a: 1, c: 2 }, { a: 1, b: 2 })).toBe(false);
    expect(structuralEqual({ a: { b: [1, 2] } }, { a: { b: [1, 2] } })).toBe(true);
  });

  it("KIND.FIELDS: a true declaration of the fields holds, in each order of the names", async () => {
    expect(await checkLaws(pairDomain(["a", "b"], isPair), { arb: PAIR })).toEqual([{ name: "Pair fields a b", ok: true }]);
    expect(await checkLaws(pairDomain(["b", "a"], isPair), { arb: PAIR })).toEqual([{ name: "Pair fields b a", ok: true }]);
    const nullProto = PAIR.map((a) => Object.assign(Object.create(null) as object, a));
    expect(await fieldsHold(pairDomain(["a", "b"], noProto), nullProto)).toBe(true);
  });

  it("KIND.FIELDS: a declaration fails for other names, for fewer names, and for a value that is not a plain object", async () => {
    expect(await fieldsHold(pairDomain(["a", "c"], isPair), PAIR)).toBe(false);
    expect(await fieldsHold(pairDomain(["a"], isPair), PAIR)).toBe(false);
    expect(await fieldsHold(pairDomain(["a", "b", "c"], isPair), PAIR)).toBe(false);
    class Box {
      readonly a = 1;
      readonly b = 2;
    }
    expect(await fieldsHold(pairDomain(["a", "b"], (u): u is Pair => u instanceof Box), fc.constant(new Box()))).toBe(false);
    // A primitive value is not a plain object, and neither is null.
    expect(await fieldsHold(pairDomain(["a", "b"], (u): u is Pair => u === 1), fc.constant(1))).toBe(false);
    expect(await fieldsHold(pairDomain(["a", "b"], (u): u is Pair => u === null), fc.constant(null))).toBe(false);
  });

  it("KIND.FIELDS: the check gives each domain the near misses of its values", async () => {
    expect(await fieldsHold(pairDomain(["a", "b"], hasMore), PAIR)).toBe(false);
    expect(await fieldsHold(pairDomain(["a", "b"], hasInherited), PAIR)).toBe(false);
  });

  it("KIND.PRIMITIVE KIND.RETURNS: a false primitive type and a false kind of a result fail, and true ones hold", async () => {
    // The domain accepts only the integers, so it does not accept each number.
    const Ints = defineDomain({
      name: "Ints",
      is: (u: unknown): u is number => Number.isInteger(u),
      primitive: "number",
      ops: {
        half: { fn: (a: number): number => a / 2, returns: "domain" },
        twice: { fn: (a: number): number => a * 2, returns: "domain" },
        name: { fn: (a: number): string => String(a), returns: "number" },
        same: { fn: (_a: number, b: unknown): unknown => b, params: ["any"], returns: "any" },
        none: { fn: (): undefined => undefined, returns: "boolean" },
        boom: { fn: (): never => {
          throw new Error("boom");
        }, returns: "string" },
        flag: { fn: (a: number, b: boolean, c: string): boolean => b && c.length > a, params: ["boolean", "string"], returns: "boolean" },
        // Without params, each argument is a value of the domain.
        plus: { fn: (a: number, b: number): number => a + b, returns: "domain" },
        scale: { fn: (a: number, k: number): number => a * k, params: ["number"], returns: "number" },
      },
    });
    const results = await checkLaws(Ints, { arb: fc.integer({ min: -9, max: 9 }), numRuns: 100 });
    expect(results.filter((r) => !r.ok).map((r) => r.name)).toEqual(["Ints primitive number", "Ints.half returns domain", "Ints.name returns number"]);
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(["Ints.flag returns boolean", "Ints.plus returns domain", "Ints.scale returns number"]));
  });

  it("WORK.OP: an op that makes more than its stated size fails, for a list, a text and a record [WORK.OP]", async () => {
    const Sizes = defineDomain({
      name: "Sizes",
      is: (u: unknown): u is number => typeof u === "number",
      ops: {
        list: { fn: listOf, makes: (n: number) => ({ items: n }) },
        array: { fn: (n: number): unknown => Array.from({ length: n }), makes: (n: number) => ({ items: n }) },
        text: { fn: (n: number): string => "x".repeat(n), makes: (n: number) => ({ text: n }) },
        record: { fn: fieldsUpTo, makes: (n: number) => ({ items: n }) },
        twice: { fn: (n: number, m: number): string => "x".repeat(n * m), params: ["number"], makes: (n: number, m: number) => ({ text: Math.abs(n * m) }) },
        noNumber: { fn: (n: number): string => "x".repeat(n), makes: () => ({ text: Number.NaN }) },
        shortList: { fn: listOf, makes: (n: number) => ({ items: n - 1, text: 9 }) },
        shortArray: { fn: (n: number): unknown => Array.from({ length: n }), makes: () => ({ text: 9 }) },
        shortText: { fn: (n: number): string => "x".repeat(n), makes: (n: number) => ({ items: 9, text: n - 1 }) },
        shortRecord: { fn: fieldsUpTo, makes: (n: number) => ({ items: n - 1 }) },
        same: { fn: (n: number): unknown => [n], makes: "none" },
      },
    });
    const results = await checkLaws(Sizes, { arb: fc.integer({ min: 1, max: 8 }), numRuns: 2000 });
    expect(results.filter((r) => !r.ok).map((r) => r.name)).toEqual(sized(["noNumber", "shortList", "shortArray", "shortText", "shortRecord"]));
    expect(results.filter((r) => r.ok).map((r) => r.name)).toEqual(sized(["list", "array", "text", "record", "twice"]));
  });

  it("WORK.OP: the size of an object of a class is the number of the parts of its largest field [WORK.OP]", async () => {
    const arb = fc.dictionary(fc.constantFrom("x", "y", "z"), fc.integer({ min: 1, max: 9 }), { minKeys: 1 }).map((c) => new NDVector(c));
    const Vectors = defineDomain({
      name: "Vectors",
      is: (u: unknown): u is NDVector => u instanceof NDVector,
      ops: {
        same: { fn: (a: NDVector): NDVector => a.scale(2), makes: (a: NDVector) => ({ items: a.keys().length }) },
        short: { fn: (a: NDVector): NDVector => a.scale(2), makes: () => ({ items: 0 }) },
      },
    });
    const results = await checkLaws(Vectors, { arb, numRuns: 20 });
    expect(results.map((r) => [r.name, r.ok])).toEqual([["Vectors.same makes at most its stated size", true], ["Vectors.short makes at most its stated size", false]]);
  });

  it("WORK.OP: unstatedOps names each op that has no fixed result and no stated size [WORK.OP]", () => {
    const Band = defineDomain({ name: "Band", is: isNumber, size: "fixed", ops: {} });
    const Ops = defineDomain({
      name: "Ops",
      is: isNumber,
      ops: {
        list: { fn: (n: number): unknown => [n] },
        text: { fn: String, returns: "string" },
        number: { fn: (n: number): number => n, returns: "number" },
        band: { fn: (n: number): unknown => n, returns: "domain:Band" },
        stated: { fn: String, returns: "string", makes: () => ({ text: 25 }) },
        same: { fn: (n: number): unknown => n, makes: "none" },
      },
    });
    expect(unstatedOps([Ops, Band])).toEqual(["Ops.list", "Ops.text"]);
    // Without the domain of its result, an op has no fixed result.
    expect(unstatedOps([Ops])).toEqual(["Ops.list", "Ops.text", "Ops.band"]);
    expect(unstatedOps([])).toEqual([]);
    // Each method of a value is an op of this domain, and no method states a size.
    const Methods = defineDomain({ name: "Methods", is: (u: unknown): u is NDVector => u instanceof NDVector, methods: "all", ops: { keys: { makes: "none" } } });
    expect(unstatedOps([Methods, Band])).toEqual(["Methods.*"]);
  });

  it("a law of an op that the values do not have fails", async () => {
    const NoMethod = defineDomain({ name: "NoMethod", is: (u: unknown): u is number => typeof u === "number", ops: { join: { laws: ["commutative"] } } });
    const [result] = await checkLaws(NoMethod, { arb: fc.integer(), numRuns: 5 });
    expect(result?.ok).toBe(false);
    expect(result?.message).toContain("Property failed");
  });

  it("assertLaws throws an error that names each failed law", async () => {
    const Bad = defineDomain({
      name: "Bad",
      is: (u: unknown): u is number => typeof u === "number",
      ops: { minus: { fn: (a: number, b: number): number => a - b, laws: ["commutative"] } },
    });
    await expect(() => assertLaws(Bad, { arb: fc.integer({ min: -9, max: 9 }), numRuns: 50 })).rejects.toThrow(/minus commutative/);
    await assertLaws(NumDomain, { arb: fc.integer({ min: -9, max: 9 }), numRuns: 20, domains: [XYDomain] });
  });

  it("commutative fails with a counterexample, and associative holds", async () => {
    const results = await checkLaws(OldColorDomain, { arb: fc.tuple(small, fc.constantFrom(0, 1)).map(([r, a]) => new OldColor(r, a)) });
    expect(results.find((r) => r.name === "OldColor.add commutative")?.ok).toBe(false);
    expect(results.find((r) => r.name === "OldColor.add associative")?.ok).toBe(true);
    expect(results.find((r) => !r.ok)?.message).toContain("Counterexample");
  });
});

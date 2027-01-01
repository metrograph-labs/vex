/** The extremes of the 2D vectors, in the class, in plain data and in the form of a module. */
import { describe, expect, it } from "vitest";
import { Vec2, Vec2Domain } from "./vec2.ts";
import { XYDomain, type XY } from "./xy.ts";

type Op = (a: XY, ...args: readonly unknown[]) => unknown;
const plain = (u: unknown): unknown => (u instanceof Vec2 ? u.toJSON() : u);
const form = Vec2Domain.moduleForm?.ops ?? {};
/** The results of an op of `Vec2` and of the form of it in a module. */
const both = (op: string, a: XY, ...args: readonly unknown[]): readonly [unknown, unknown] => {
  const v = new Vec2(a.x, a.y) as unknown as Readonly<Record<string, unknown>>;
  const lifted = args.map((x) => (typeof x === "object" && x !== null ? new Vec2((x as XY).x, (x as XY).y) : x));
  const member: unknown = v[op];
  // The form has no op for the fields x and y, which a module reads as fields.
  const own = form[op]?.fn as unknown as Op | undefined;
  return [plain(typeof member === "function" ? (member as (...args: readonly unknown[]) => unknown).apply(v, lifted) : member), own?.(a, ...args)];
};

describe("the extremes of a 2D vector", () => {
  it("V-113 VEC2.NORMALIZE: a very large and a very small vector have a unit vector", () => {
    for (const k of [1e-320, 1e-300, 1e-200, 1, 1e200, 1e300, 4e307]) {
      for (const u of both("normalize", { x: 3 * k, y: -4 * k }) as readonly XY[]) {
        expect(Math.hypot(u.x, u.y), `k = ${String(k)}`).toBeCloseTo(1, 12);
        expect(u.x, `k = ${String(k)}`).toBeCloseTo(0.6, 3);
        expect(u.y, `k = ${String(k)}`).toBeCloseTo(-0.8, 3);
      }
    }
    expect(both("normalize", { x: 0, y: 0 })).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
    expect(both("normalize", { x: Number.MAX_VALUE, y: 0 })).toEqual([{ x: 1, y: 0 }, { x: 1, y: 0 }]);
  });

  it("V-114 VEC2.LERP: the weight 0 gives the first vector, and the weight 1 gives the second one exactly", () => {
    const [a, b] = [{ x: 0.1, y: 1e300 }, { x: 0.7, y: -1e-5 }];
    expect(both("lerp", a, b, 0)).toEqual([a, a]);
    expect(both("lerp", a, b, 1)).toEqual([b, b]);
    expect(both("lerp", { x: 0, y: 2 }, { x: 4, y: 0 }, 0.25)).toEqual([{ x: 1, y: 1.5 }, { x: 1, y: 1.5 }]);
    expect(both("lerp", { x: 0, y: 2 }, { x: 4, y: 0 }, 2)).toEqual([{ x: 8, y: -2 }, { x: 8, y: -2 }]);
  });

  it("V-115 VEC2.ANGLE: a component -0 counts as 0, so the angle of the negative x axis is π", () => {
    for (const y of [0, -0]) {
      expect(both("angle", { x: -1, y })).toEqual([Math.PI, Math.PI]);
      expect(both("angle", { x: 1, y })).toEqual([0, 0]);
    }
    for (const x of [0, -0]) for (const y of [0, -0]) expect(both("angle", { x, y })).toEqual([0, 0]);
    expect(both("angle", { x: 0, y: -1 })).toEqual([-Math.PI / 2, -Math.PI / 2]);
  });

  it("COMPILE.MODULE.FORM: the form accepts a 2D vector of each copy of the package, and it refuses another object", () => {
    const is = Vec2Domain.moduleForm?.is;
    if (is === undefined) throw new Error("the form has no test");
    class Point {
      x = 1;
      y = 2;
    }
    expect([{ x: 1, y: 2 }, Object.assign(Object.create(null) as object, { x: 1, y: 2 }), new Vec2(1, 2)].map(is)).toEqual([true, true, true]);
    expect([new Point(), { x: 1, y: 2, z: 3 }, { x: 1 }, { x: 1, z: 2 }, { x: "1", y: 2 }, { x: 1, y: "2" }, [1, 2], null, undefined, 5, "xy"].map(is)).toEqual(Array.from({ length: 11 }, () => false));
  });

  it("VEC.DECODE: the decoder of Vec2 reads the JSON of a vector in each of its two forms", () => {
    expect(Vec2Domain.decode?.([1, 2])).toEqual(new Vec2(1, 2));
    expect(Vec2Domain.decode?.(JSON.parse(JSON.stringify(new Vec2(1, 2))))).toEqual(new Vec2(1, 2));
  });
});

/** This function gives the declarations of each op, as one text for each op. */
const facts = (ops: object): ReadonlyMap<string, string> =>
  new Map(Object.entries(ops as Record<string, { params?: unknown; optional?: unknown; laws?: unknown; returns?: unknown; identity?: () => unknown }>).map(([name, op]) => [name, JSON.stringify([op.params, op.optional, op.laws, op.returns, plain(op.identity?.())])]));

describe("the parity of Vec2Domain and XYDomain", () => {
  it("XY.PARITY: each op of the two domains has the same parameters, kinds, laws and identity", () => {
    const [vec, xy] = [facts(Vec2Domain.ops), facts(XYDomain.ops)];
    const shared = [...xy.keys()].filter((name) => vec.has(name));
    expect(shared).toHaveLength(xy.size);
    expect(shared.filter((name) => vec.get(name) !== xy.get(name)).map((name) => `${name}: ${String(vec.get(name))} and ${String(xy.get(name))}`)).toEqual([]);
  });

  it("XY.PARITY: each op of plain data gives the components of the method with its name", () => {
    const values = [-2, -0, 0.5, 3].flatMap((x) => [-1.5, 0, 4].map((y) => ({ x, y })));
    const wrong: string[] = [];
    for (const [name, op] of Object.entries(XYDomain.ops)) {
      const fn = op.fn as unknown as Op;
      const args = (op.params ?? []).map((kind, i): unknown => (kind === "domain" ? { x: 1.5 - i, y: -2 } : 0.5));
      for (const a of values) {
        const [expected] = both(name, a, ...args);
        if (JSON.stringify(fn(a, ...args)) !== JSON.stringify(expected)) wrong.push(`${name} of ${JSON.stringify(a)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

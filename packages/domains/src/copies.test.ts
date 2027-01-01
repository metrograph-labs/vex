/**
 * Two copies of this package in one program (DOMAIN.COPIES). A bundle and a package of npm can each have a copy, and each
 * copy has its own classes. The test loads the modules two times, so `instanceof` refuses the values of the other copy.
 */
import { app, evaluate, lit, space, type AnyDomain } from "@mark1russell7/vex";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type * as first from "./index.ts";

type Copy = typeof first;

/** The class values of one copy: the domain, a value, and a second value for the ops of two values. */
const rowsOf = (c: Copy): readonly (readonly [domain: AnyDomain, value: object, other: object])[] => [
  [c.Vec2Domain, new c.Vec2(3, -4), new c.Vec2(1, 2)],
  [c.ColorDomain, new c.Color(10, 20, 30), new c.Color(200, 0, 7, 0.5)],
  [c.AngleDomain, new c.Angle(1), new c.Angle(0.25)],
  [c.DateDomain, c.LocalDate.of(2026, 12, 31), c.LocalDate.of(2024, 2, 29)],
  [c.NDVectorDomain, new c.NDVector({ a: 1, b: 2 }), new c.NDVector({ b: 5, c: 1 })],
  [c.LiftedNDVectorDomain, new c.NDVector({ a: 1, b: 2 }), new c.NDVector({ b: 5, c: 1 })],
  [c.FnDomain, new c.Fn(() => 1), new c.Fn(() => 2)],
  [c.MaybeDomain, c.Maybe.top(1), c.Maybe.bottom()],
];

/** The text of a result. The same value of two copies has one text. */
const encodedJson = (d: AnyDomain, value: unknown): string => JSON.stringify(d.is(value) && d.encode !== undefined ? d.encode(value) : value);

let one: Copy;
let two: Copy;
beforeAll(async () => {
  one = await import("./index.ts");
  vi.resetModules();
  two = await import("./index.ts");
});

describe("two copies of the package", () => {
  it("DOMAIN.COPIES: each copy has its own classes, and it accepts the values of the other copy", () => {
    expect(one.Vec2).not.toBe(two.Vec2);
    expect(new one.Color(1, 2, 3)).not.toBeInstanceOf(two.Color);
    for (const [mine, theirs] of [[one, two], [two, one]] as const) {
      const values = rowsOf(theirs);
      for (const [i, [domain, own]] of rowsOf(mine).entries()) {
        expect([domain.name, domain.is(own), domain.is(values[i]?.[1])]).toEqual([domain.name, true, true]);
      }
    }
  });

  it("DOMAIN.COPIES: an op of two values takes one value of each copy, and the result is the same", () => {
    let ops = 0;
    const theirs = rowsOf(two);
    for (const [i, [domain, own, other]] of rowsOf(one).entries()) {
      const foreign = theirs[i]?.[2];
      for (const [op, spec] of Object.entries(domain.ops)) {
        const params = (spec as { readonly params?: readonly string[] }).params ?? [];
        if (params[0] !== "domain" && !(domain.name === "Date" && op === "subtract")) continue;
        const rest = params.slice(1).map((kind) => (kind === "number" ? 0.5 : kind === "string" ? "oklab" : own));
        const run = (self: unknown, arg: unknown): string => {
          const r = evaluate(app(op, lit(self), lit(arg), ...rest.map((x) => lit(x))), { space: space.record({ A: {} }), origin: "A", domains: [domain, one.NumDomain, one.BoolDomain] });
          if (!r.ok) throw new Error(`${domain.name}.${op}: ${r.error.message}`);
          return encodedJson(domain, r.value);
        };
        expect([domain.name, op, run(own, foreign)]).toEqual([domain.name, op, run(own, other)]);
        expect([domain.name, op, run(foreign, own)]).toEqual([domain.name, op, run(other, own)]);
        ops++;
      }
    }
    // Each class with an op of two values has a row.
    expect(ops).toBeGreaterThan(40);
  });

  it("DOMAIN.COPIES: a module of the compiler gets the plain form of a vector of the other copy", () => {
    expect(one.Vec2Domain.moduleForm?.literal?.(new two.Vec2(3, 4))).toEqual({ x: 3, y: 4 });
    expect(one.Vec2Domain.moduleForm?.literal?.(new two.Color(3, 4, 5))).toBeUndefined();
  });

  it("DOMAIN.COPIES: a domain refuses the values of the other classes, and plain data with the same fields", () => {
    const rows = rowsOf(two);
    for (const [domain] of rowsOf(one)) {
      const accepted = rows.filter(([, value]) => domain.is(value)).map(([d]) => d.name.replace("(lifted)", ""));
      expect(new Set(accepted)).toEqual(new Set([domain.name.replace("(lifted)", "")]));
      for (const u of [null, undefined, 5, "text", true, [], {}, () => 1, { x: 1, y: 2 }, { r: 1, g: 2, b: 3, a: 1 }, { radians: 1 }, { days: 1 }]) expect([domain.name, u, domain.is(u)]).toEqual([domain.name, u, false]);
    }
  });
});

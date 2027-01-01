/** The basic rules of the ops of numbers, texts and 2D vectors. Each row is a program and its result. */
import { app, evaluate, lit, space, type AnyDomain } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { LocalDate, DateDomain } from "./date.ts";
import { InsetsDomain } from "./insets.ts";
import { BoolDomain, NumDomain } from "./scalars.ts";
import { TextDomain } from "./text.ts";
import { Vec2, Vec2Domain } from "./vec2.ts";
import { XYDomain } from "./xy.ts";

const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, Vec2Domain, XYDomain, InsetsDomain, DateDomain];
/** The value of an op, or the code of its error. */
const run = (self: unknown, op: string, ...args: readonly unknown[]): unknown => {
  const r = evaluate(app(op, lit(self), ...args.map((a) => lit(a))), { space: space.array([{}]), origin: "0", domains: DOMAINS });
  return r.ok ? r.value : r.error.code;
};
const v = (x: number, y: number): Vec2 => new Vec2(x, y);

describe("the basic rules", () => {
  it("NUM.ORDER: min, max and clamp, also with the limits in the wrong order", () => {
    expect([run(2, "min", 3), run(2, "max", 3), run(5, "clamp", 0, 3), run(-5, "clamp", 0, 3), run(2, "clamp", 0, 3), run(2, "clamp", 4, 1)]).toEqual([2, 3, 3, 0, 2, 1]);
  });

  it("NUM.MAKE: vec2, xy, insets and date make a value of another domain", () => {
    expect([run(1, "vec2", 2), run(1, "xy", 2), run(1, "insets", 2, 3, 4), run(2026, "date", 12, 31)]).toEqual([v(1, 2), { x: 1, y: 2 }, { startX: 1, startY: 2, endX: 3, endY: 4 }, LocalDate.of(2026, 12, 31)]);
  });

  it("TEXT.BASIC: length, upper, lower, trim, contains and eq", () => {
    expect([run("a\u{1f600}", "length"), run("aß", "upper"), run("AB", "lower"), run(" \ta b\n", "trim"), run("abc", "contains", "bc"), run("abc", "contains", "cb"), run("a", "eq", "a"), run("a", "eq", "A")]).toEqual([3, "ASS", "ab", "a b", true, false, true, false]);
  });

  it("VEC2.ARITH: an op works on each component, and a number is a vector with that number twice", () => {
    const [a, b] = [v(6, -8), v(3, 2)];
    expect(["add", "subtract", "multiply", "divide", "min", "max"].map((op) => run(a, op, b))).toEqual([v(9, -6), v(3, -10), v(18, -16), v(2, -4), v(3, -8), v(6, 2)]);
    expect(["add", "subtract", "multiply", "divide", "min", "max"].map((op) => run(a, op, 2))).toEqual([v(8, -6), v(4, -10), v(12, -16), v(3, -4), v(2, -8), v(6, 2)]);
    expect([run(a, "negate"), run(a, "abs"), run(a, "halve"), run(a, "scale", 2), run(a, "clamp", 0, 1)]).toEqual([v(-6, 8), v(6, 8), v(3, -4), v(12, -16), v(1, 0)]);
    expect([run(v(0, 1), "eq", v(-0, 1)), run(a, "eq", b), run(a, "divide", v(1, 0))]).toEqual([true, false, "#NUM!"]);
  });

  it("VEC2.MEASURE: the numbers of a vector", () => {
    const a = v(3, -4);
    expect(["x", "y", "length", "lengthSq", "area", "sum", "minComponent", "maxComponent"].map((op) => run(a, op))).toEqual([3, -4, 5, 25, -12, -1, -4, 3]);
    expect([run(a, "dot", v(2, 1)), run(a, "cross", v(2, 1)), run(a, "distance", v(0, 0))]).toEqual([2, 11, 5]);
  });
});

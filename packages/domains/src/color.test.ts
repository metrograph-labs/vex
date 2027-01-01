/** The colors: a valid alpha, the JSON form, the hex text, the mix and the luminance. */
import { app, evaluate, lit, parse, serialize, space, type AnyDomain } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { Color, ColorDomain } from "./color.ts";

const run = (self: unknown, op: string, ...args: readonly unknown[]): unknown => {
  const r = evaluate(app(op, lit(self), ...args.map((a) => lit(a))), { space: space.record({ A: {} }), origin: "A", domains: [ColorDomain] });
  return r.ok ? r.value : r.error.code;
};
/** This function gives the JSON text of a program with one value. */
const written = (value: unknown, d: AnyDomain): string => {
  const r = serialize(lit(value), [d]);
  if (!r.ok) throw new Error(`${r.error.code} ${r.error.message}`);
  return r.value;
};
const decode = (u: unknown): Color => {
  if (ColorDomain.decode === undefined) throw new Error("ColorDomain has no decode");
  return ColorDomain.decode(u);
};
const valid = (c: Color): boolean => ColorDomain.valid?.(c) === true;

describe("the values of ColorDomain", () => {
  it("V-116 COLOR.VALID: the alpha is from 0 to 1, and a channel has no range", () => {
    expect([0, 0.5, 1].map((a) => valid(new Color(-5, 300, 0, a)))).toEqual([true, true, true]);
    expect([-1e-9, 1.0001, 5, Number.NaN].map((a) => valid(new Color(1, 2, 3, a)))).toEqual([false, false, false, false]);
    expect([new Color(Number.NaN, 0, 0), new Color(0, Number.POSITIVE_INFINITY, 0), new Color(0, 0, Number.NaN)].map(valid)).toEqual([false, false, false]);
    // A weight outside the range from 0 to 1 can give such an alpha.
    expect(run(new Color(1, 2, 3, 0), "mix", new Color(1, 2, 9, 1), 2)).toBe("#NUM!");
  });

  it("V-117 COLOR.DECODE: a list of three numbers has the alpha 1, and a wrong list is not a color", () => {
    expect(decode([1, 2, 3])).toEqual(new Color(1, 2, 3, 1));
    expect(decode([1, 2, 3, 0.5])).toEqual(new Color(1, 2, 3, 0.5));
    for (const bad of [[1, 2, 3, null], [1, 2, 3, "1"], [1, "2", 3], [null, 2, 3], [1, 2, true], [1, 2], [1, 2, 3, 1, 1], [], "#fff", null, { r: 1 }]) expect(valid(decode(bad)), `the list ${JSON.stringify(bad)}`).toBe(false);
  });

  it("DOMAIN.JSON: a color with an alpha that is not a number does not come back as an opaque color", () => {
    const back = parse(written(new Color(1, 2, 3, Number.NaN), ColorDomain), [ColorDomain]);
    if (!back.ok) throw new Error(back.error.message);
    expect(run((back.value as { value: unknown }).value, "multiply", 1)).toBe("#NUM!");
  });

  it("COLOR.ARITH: no op lifts a number to a color", () => {
    expect(ColorDomain.fromScalar).toBeUndefined();
    expect(run(new Color(1, 2, 3), "add", 5)).toBe("#VALUE!");
    expect(run(new Color(1, 2, 3, 0.2), "add", new Color(4, 5, 6, 0.9))).toEqual(new Color(5, 7, 9, 0.9));
    expect(run(new Color(1, 2, 3, 0.2), "multiply", 2)).toEqual(new Color(2, 4, 6, 0.2));
    expect(run(new Color(-1, 2, 300, 0.2), "clamp")).toEqual(new Color(0, 2, 255, 0.2));
  });
});

describe("the texts and the light of a color", () => {
  it("V-118 COLOR.HEX: a channel NaN has no hex text, and the error names the channel", () => {
    expect(() => new Color(Number.NaN, 0, 0).toHex()).toThrow(new RangeError("the channel r is NaN"));
    expect(() => new Color(0, Number.NaN, 0).toHex()).toThrow(new RangeError("the channel g is NaN"));
    expect(() => new Color(0, 0, Number.NaN).toHex()).toThrow(new RangeError("the channel b is NaN"));
    expect(new Color(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 15.5).toHex()).toBe("#ff0010");
  });

  it("COLOR.MIX: the weights 0 and 1 give the two colors exactly in each space", () => {
    const [a, b] = [new Color(10, 200, 3, 0.1), new Color(255, 1, 77, 0.7)];
    for (const mixSpace of ["srgb", "srgb-linear", "oklab"]) expect([run(a, "mix", b, 0, mixSpace), run(a, "mix", b, 1, mixSpace), run(a, "mix", a, 0.3, mixSpace)]).toEqual([a, b, a]);
    expect(run(new Color(0, 0, 0, 0), "mix", new Color(100, 50, 20), 0.5)).toEqual(new Color(50, 25, 10, 0.5));
    expect(run(a, "mix", b, 0.5, "cmyk")).toBe("#CALC!");
  });

  it("COLOR.LUMINANCE: contrast and the two luminances do not read the alpha, so both colors must be opaque", () => {
    const white = new Color(255, 255, 255);
    for (const alpha of [0, 0.5, 1]) {
      expect(run(new Color(0, 0, 0, alpha), "contrast", white)).toBeCloseTo(21, 10);
      expect(run(new Color(255, 255, 255, alpha), "relativeLuminance")).toBeCloseTo(1, 10);
      expect(run(new Color(100, 100, 100, alpha), "luminance")).toBeCloseTo(100, 10);
    }
  });
});

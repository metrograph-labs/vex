import { app, evaluate, lit, ref, space, type Expr } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { Color, ColorDomain } from "./color.ts";

const gray = (n: number): Color => new Color(n, n, n);

describe("the WCAG 2.1 ops of ColorDomain", () => {
  it("relativeLuminance: 0 for black, 1 for white, and the sRGB transfer function between them", () => {
    expect(gray(0).relativeLuminance()).toBe(0);
    expect(gray(255).relativeLuminance()).toBe(1);
    expect(new Color(255, 0, 0).relativeLuminance()).toBeCloseTo(0.2126, 12);
    // The linear part of the transfer function: 10 / 255 / 12.92.
    expect(gray(10).relativeLuminance()).toBeCloseTo(10 / 255 / 12.92, 12);
    // The power part: ((128 / 255 + 0.055) / 1.055) ^ 2.4.
    expect(gray(128).relativeLuminance()).toBeCloseTo(((128 / 255 + 0.055) / 1.055) ** 2.4, 12);
    // A channel outside 0 to 255 counts as the nearest end.
    expect(new Color(300, -5, 0).relativeLuminance()).toBeCloseTo(0.2126, 12);
  });

  it("contrast: 21 for black and white, 1 for one color, and the same in both directions", () => {
    expect(gray(0).contrast(gray(255))).toBeCloseTo(21, 12);
    expect(gray(255).contrast(gray(0))).toBeCloseTo(21, 12);
    expect(gray(77).contrast(gray(77))).toBe(1);
    // The known pair: #777777 on white is 4.48:1 and fails AA. #767676 on white is 4.54:1 and passes.
    expect(gray(0x77).contrast(gray(255))).toBeCloseTo(4.478, 3);
    expect(gray(0x76).contrast(gray(255))).toBeCloseTo(4.542, 3);
  });

  it("the interpreter applies both ops to Color values", () => {
    const s = space.record({ A: { c: gray(0x76), d: gray(255) } });
    const run = (e: Expr): unknown => {
      const r = evaluate(e, { space: s, origin: "A", domains: [ColorDomain] });
      return r.ok ? r.value : r.error.code;
    };
    expect(run(app("contrast", ref("c"), ref("d")))).toBeCloseTo(4.542, 3);
    expect(run(app("relativeLuminance", ref("d")))).toBe(1);
    expect(run(app("contrast", ref("c"), lit("white")))).toBe("#VALUE!");
  });
});

describe("the hex text and the readable color of Color", () => {
  it("fromHex reads #rgb and #rrggbb in any case and refuses other text", () => {
    expect(Color.fromHex("#ff0000")?.toArray()).toEqual([255, 0, 0, 1]);
    expect(Color.fromHex(" #ABC ")?.toArray()).toEqual([170, 187, 204, 1]);
    for (const bad of ["red", "#12", "#1234", "#12345g", "rgb(1, 2, 3)", "", "ff0000"]) {
      expect(Color.fromHex(bad)).toBeUndefined();
    }
  });

  it("toHex rounds and limits each channel, and fromHex reads it back", () => {
    expect(new Color(255, 0, 128).toHex()).toBe("#ff0080");
    expect(new Color(300, -5, 127.6).toHex()).toBe("#ff0080");
    for (const text of ["#000000", "#ffffff", "#123456", "#abcdef"]) expect(Color.fromHex(text)?.toHex()).toBe(text);
  });

  it("readableOn gives the candidate with the highest contrast, and the first one in a tie", () => {
    const red = Color.fromHex("#c2301f") as Color;
    const white = Color.fromHex("#ffffff") as Color;
    const ink = Color.fromHex("#151c2e") as Color;
    expect(red.readableOn([white, ink]).toHex()).toBe("#ffffff");
    expect((Color.fromHex("#ff7b6b") as Color).readableOn([white, Color.fromHex("#0e1220") as Color]).toHex()).toBe("#0e1220");
  });

  it("readableOn keeps the first of two candidates with the same contrast, and gives black for no candidate", () => {
    const first = gray(10);
    const second = gray(10);
    expect(gray(255).readableOn([first, second])).toBe(first);
    expect(gray(255).readableOn([]).toArray()).toEqual([0, 0, 0, 1]);
  });
});

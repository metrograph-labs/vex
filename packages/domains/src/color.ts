import { defineDomain, type Domain, type OpTable } from "@mark1russell7/vex";
import { markOf } from "./mark.ts";

/** The number of the range from `lo` to `hi` that is nearest to `channel`. */
const within = (channel: number, lo = 0, hi = 255): number => Math.min(hi, Math.max(lo, channel));

/** The two hex digits of a color channel. The channel is rounded and limited to the range from 0 to 255. `NaN` has no digits (COLOR.HEX). */
const hexPart = (channel: number, name: string): string => {
  if (Number.isNaN(channel)) throw new RangeError(`the channel ${name} is NaN`);
  return within(Math.round(channel)).toString(16).padStart(2, "0");
};

/** This function gives an odd function from its part for the numbers from 0. The value of `-n` is the opposite of the value of `n`. */
const mirrored = (f: (n: number) => number) => (n: number): number => Math.sign(n) * f(Math.abs(n));

/** The linear value of an sRGB channel. The channel 255 gives 1. A channel below 0 gives the value below 0 of its opposite. */
const toLinear = mirrored((channel) => {
  const s = channel / 255;
  // For integer channels, the sRGB threshold 0.04045 and the WCAG threshold 0.03928 give the same result.
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/** The sRGB channel of a linear value: the inverse of `toLinear`. */
const fromLinear = mirrored((s) => 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055));

/** The linear value of a channel in the range from 0 to 255, for the luminance of WCAG 2.1. */
const linear = (channel: number): number => toLinear(within(channel));

/** The sum of three channels with the Rec. 709 weights. */
const weigh = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The three color channels. An alpha after them has no effect. */
type Triple = readonly [number, number, number, number?];

/** The product of a matrix, as its three rows, and three numbers. */
const times = (rows: readonly [Triple, Triple, Triple], [x, y, z]: Triple): Triple => rows.map(([a, b, c]) => a * x + b * y + c * z) as [number, number, number];

const mapThree = ([x, y, z]: Triple, f: (n: number) => number): Triple => [f(x), f(y), f(z)];

/** The three channels as amounts of light. */
const lightOf = (c: Triple): Triple => mapThree(c, toLinear);
/** The three channels of the amounts of light: the inverse of `lightOf`. */
const channelsOf = (c: Triple): Triple => mapThree(c, fromLinear);

/**
 * A color space of `mix`, with its CSS name. `srgb` mixes the channels as they are. `srgb-linear` mixes the amounts of
 * light. `oklab` mixes in OKLab, where equal steps look equal.
 */
export type ColorSpace = "srgb" | "srgb-linear" | "oklab";

/** The way of the three channels into each color space, and the way back. */
const SPACES: Readonly<Record<ColorSpace, readonly [(c: Triple) => Triple, (c: Triple) => Triple]>> = {
  srgb: [(c) => c, (c) => c],
  "srgb-linear": [lightOf, channelsOf],
  // OKLab is a linear map of the cube roots of the cone responses, so a linear mix of the roots is the mix in OKLab.
  oklab: [
    (c) => mapThree(times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], lightOf(c)), Math.cbrt),
    (c) => channelsOf(times([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]], mapThree(c, (n) => n ** 3))),
  ],
};

/**
 * An immutable RGBA color. The channels have no fixed range: use `clamp` to limit them. `add` adds the color
 * channels and keeps the larger alpha, so `add` is commutative and associative.
 */
export class Color {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;

  constructor(r: number, g: number, b: number, a = 1) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
  }

  /** This function makes a gray color with the value `n` in each channel. */
  static gray(n: number): Color {
    return new Color(n, n, n, 1);
  }
  /** The black color with alpha 0: the identity of `add`. */
  static readonly none: Color = new Color(0, 0, 0, 0);
  /**
   * This function reads a hex color of the form `#rgb` or `#rrggbb`, in upper or lower case. It ignores spaces at the
   * ends. The alpha is 1. It gives `undefined` for any other text.
   */
  static fromHex(text: string): Color | undefined {
    const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
    if (match === null) return undefined;
    const digits = match[1] as string;
    const hex = digits.length === 3 ? digits.replace(/./g, "$&$&") : digits;
    const part = (i: number): number => Number.parseInt(hex.slice(i, i + 2), 16);
    return new Color(part(0), part(2), part(4), 1);
  }

  /** The channel sum. The alpha is the larger alpha. */
  add(o: Color): Color {
    return new Color(this.r + o.r, this.g + o.g, this.b + o.b, Math.max(this.a, o.a));
  }
  /** Each color channel times `factor`. The alpha does not change. */
  multiply(factor: number): Color {
    return withChannels(this, (x) => x * factor);
  }
  /** Each color channel in the range from `lo` to `hi`. */
  clamp(lo = 0, hi = 255): Color {
    return withChannels(this, (x) => within(x, lo, hi));
  }
  /**
   * The linear mix from this color to `o` in the color space `space`. The weight 0 gives this color, and the weight 1
   * gives `o`. A mix of a color with itself gives the same color. The alpha has a linear mix in each space.
   */
  mix(o: Color, t: number, space: ColorSpace = "srgb"): Color {
    if (!Object.hasOwn(SPACES, space)) throw new RangeError(`"mix" has no color space "${space}"`);
    // The way into a space and back rounds, and so does the mix. These results are exact, so they do not go that way.
    if (t === 0 || this.eq(o)) return this;
    if (t === 1) return o;
    const [into, back] = SPACES[space];
    const m = (x: number, y: number): number => x + (y - x) * t;
    const x = into(this.toArray());
    const y = into(o.toArray());
    const [r, g, b] = back([m(x[0], y[0]), m(x[1], y[1]), m(x[2], y[2])]);
    return new Color(r, g, b, m(this.a, o.a));
  }
  /** The relative luminance (Rec. 709 weights) of the color channels. */
  luminance(): number {
    return weigh(this.r, this.g, this.b);
  }
  /**
   * The relative luminance of WCAG 2.1, from 0 (black) to 1 (white). Each channel from 0 to 255 becomes a linear
   * value with the sRGB transfer function. A channel outside the range counts as the nearest end of the range.
   */
  relativeLuminance(): number {
    return weigh(linear(this.r), linear(this.g), linear(this.b));
  }
  /**
   * The contrast ratio of WCAG 2.1 between this color and `o`: 1 for equal luminance, 21 for black and white. The two
   * colors must be opaque: the alpha has no effect. For a color with an alpha below 1, first `mix` it over its
   * background.
   */
  contrast(o: Color): number {
    const a = this.relativeLuminance();
    const b = o.relativeLuminance();
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }
  /**
   * The candidate with the highest WCAG 2.1 contrast on this color, for text on a colored fill. The first candidate
   * wins a tie. An empty list gives opaque black. Each color must be opaque, as for `contrast`.
   */
  readableOn(candidates: readonly Color[]): Color {
    let best = candidates[0] ?? new Color(0, 0, 0);
    for (const candidate of candidates) if (candidate.contrast(this) > best.contrast(this)) best = candidate;
    return best;
  }
  /**
   * The opaque hex text `#rrggbb` of the color. Each channel is rounded and limited to the range from 0 to 255. The
   * alpha is not in the text. A channel `NaN` throws a `RangeError` that names the channel.
   */
  toHex(): string {
    return `#${hexPart(this.r, "r")}${hexPart(this.g, "g")}${hexPart(this.b, "b")}`;
  }
  /** True if the three channels and the alpha are equal. */
  eq(o: Color): boolean {
    return this.r === o.r && this.g === o.g && this.b === o.b && this.a === o.a;
  }
  /** @deprecated since 0.28.0. Use `eq`. Version 0.30.0 removes `equals` (EQ.NAME). */
  equals(o: Color): boolean {
    return this.eq(o);
  }
  toArray(): readonly [number, number, number, number] {
    return [this.r, this.g, this.b, this.a];
  }
  toString(): string {
    return `rgba(${this.toArray().join(", ")})`;
  }
}

/** This function gives the color with `f` of each color channel. The alpha does not change. */
const withChannels = (c: Color, f: (channel: number) => number): Color => new Color(f(c.r), f(c.g), f(c.b), c.a);

/** The test for the values of `Color`, also of another copy of this package (DOMAIN.COPIES). */
const isColor = markOf(Color, "Color");

/** The ops of `ColorDomain`. */
export type ColorOps = OpTable<Color, "add" | "multiply" | "clamp" | "mix" | "luminance" | "relativeLuminance" | "contrast" | "eq" | "equals">;

/** An op of two colors, in each order. */
const SYMMETRIC = { laws: ["commutative"], params: ["domain"], returns: "boolean" } as const;

/** The domain of colors. A channel has no range, and the alpha is from 0 to 1 (COLOR.VALID). No op lifts a number. */
export const ColorDomain: Domain<"Color", Color, ColorOps> = defineDomain<"Color", Color, ColorOps>({
  name: "Color",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  is: isColor,
  valid: (c: Color): boolean => c.toArray().every(Number.isFinite) && c.a >= 0 && c.a <= 1,
  show: (c: Color): string => c.toString(),
  encode: (c: Color): readonly number[] => c.toArray(),
  decode: (u: unknown): Color => {
    // COLOR.DECODE: only a list of three items has the alpha 1. An item that is not a number gives NaN, so the color is not valid.
    const list: readonly unknown[] = Array.isArray(u) && (u.length === 3 || u.length === 4) ? u : [];
    const [r, g, b, a] = [0, 1, 2, 3].map((i) => (typeof list[i] === "number" ? list[i] : Number.NaN)) as [number, number, number, number];
    return new Color(r, g, b, list.length === 3 ? 1 : a);
  },
  ops: {
    add: { laws: ["commutative", "associative"], identity: (): Color => Color.none, params: ["domain"], returns: "domain" },
    multiply: { params: ["number"], returns: "domain" },
    clamp: { params: ["number", "number"], returns: "domain", optional: 2 },
    mix: { params: ["domain", "number", "string"], optional: 1, returns: "domain" },
    luminance: { params: [], returns: "number" },
    relativeLuminance: { params: [], returns: "number" },
    contrast: { ...SYMMETRIC, returns: "number" },
    eq: SYMMETRIC,
    // EQ.NAME: the earlier name of `eq`.
    equals: SYMMETRIC,
  },
});

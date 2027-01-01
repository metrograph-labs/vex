import { defineDomain, type Domain, type FnOp } from "@mark1russell7/vex";
import { PLANE, planeSamples, type XY } from "./plane.ts";

export type { XY } from "./plane.ts";

type XYFn2 = (a: XY, b: XY) => XY;
type XYFn1 = (a: XY) => XY;
type XYNum1 = (a: XY) => number;

/** The ops of `XYDomain`. */
export type XYOps = {
  readonly x: FnOp<XY, XYNum1>;
  readonly y: FnOp<XY, XYNum1>;
  readonly add: FnOp<XY, XYFn2>;
  readonly subtract: FnOp<XY, XYFn2>;
  readonly multiply: FnOp<XY, XYFn2>;
  readonly divide: FnOp<XY, XYFn2>;
  readonly min: FnOp<XY, XYFn2>;
  readonly max: FnOp<XY, XYFn2>;
  readonly scale: FnOp<XY, (a: XY, k: number) => XY>;
  readonly negate: FnOp<XY, XYFn1>;
  readonly abs: FnOp<XY, XYFn1>;
  readonly sign: FnOp<XY, XYFn1>;
  readonly minAxis: FnOp<XY, XYFn1>;
  readonly swap: FnOp<XY, XYFn1>;
  readonly compose: FnOp<XY, (a: XY, main: number, cross: number) => XY>;
  readonly select: FnOp<XY, (mask: XY, a: XY, b: XY) => XY>;
  readonly floor: FnOp<XY, XYFn1>;
  readonly ceil: FnOp<XY, XYFn1>;
  readonly round: FnOp<XY, XYFn1>;
  readonly dot: FnOp<XY, (a: XY, b: XY) => number>;
  readonly along: FnOp<XY, (a: XY, dir: XY) => number>;
  readonly across: FnOp<XY, (a: XY, dir: XY) => number>;
  readonly length: FnOp<XY, XYNum1>;
  readonly distance: FnOp<XY, (a: XY, b: XY) => number>;
  readonly area: FnOp<XY, XYNum1>;
  readonly sum: FnOp<XY, XYNum1>;
  readonly eq: FnOp<XY, (a: XY, b: XY) => boolean>;
  /** @deprecated since 0.28.0. Use `eq`. Version 0.30.0 removes `equals` (EQ.NAME). */
  readonly equals: FnOp<XY, (a: XY, b: XY) => boolean>;
  readonly roundHalfAway: FnOp<XY, XYFn1>;
};

/**
 * The domain of 2D vectors as plain data: an object with the two number fields `x` and `y` and no other field. The op
 * `xy` of `NumDomain` makes one. No op lifts a number, so each op has a static site in a module. Put `XYDomain` before
 * `NumRecordDomain`, because a record of numbers accepts the same objects.
 */
export const XYDomain: Domain<"XY", XY, XYOps> = defineDomain<"XY", XY, XYOps>({
  name: "XY",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  fields: ["x", "y"],
  // A plain object: its prototype is Object.prototype or null, so an instance of a class such as Vec2 is not an XY.
  is: (u: unknown): u is XY => typeof u === "object" && u !== null && [Object.prototype, null].includes(Object.getPrototypeOf(u) as object | null) && Object.keys(u).length === 2 && typeof (u as XY).x === "number" && typeof (u as XY).y === "number",
  valid: (v: XY): boolean => Number.isFinite(v.x) && Number.isFinite(v.y),
  show: (v: XY): string => `(${v.x}, ${v.y})`,
  samples: planeSamples,
  // Each op is in the table of the plane, which Vec2Domain has too.
  ops: {
    x: { fn: (a: XY): number => a.x, params: [], returns: "number" },
    y: { fn: (a: XY): number => a.y, params: [], returns: "number" },
    add: PLANE.add,
    subtract: PLANE.subtract,
    multiply: PLANE.multiply,
    divide: PLANE.divide,
    min: PLANE.min,
    max: PLANE.max,
    scale: PLANE.scale,
    negate: PLANE.negate,
    abs: PLANE.abs,
    sign: PLANE.sign,
    // The rules of minAxis of Vec2 (VEC2.MINAXIS). NaN components fail the check of the result, so `NaN` gives #NUM!.
    minAxis: PLANE.minAxis,
    // The axes of a layout, with the rules of Vec2 (VEC2.ALONG, VEC2.COMPOSE, VEC2.SELECT). No op lifts a number (XY.AXES).
    swap: PLANE.swap,
    compose: PLANE.compose,
    select: PLANE.select,
    floor: PLANE.floor,
    ceil: PLANE.ceil,
    round: PLANE.round,
    dot: PLANE.dot,
    along: PLANE.along,
    across: PLANE.across,
    length: PLANE.length,
    distance: PLANE.distance,
    area: PLANE.area,
    sum: PLANE.sum,
    eq: PLANE.eq,
    // EQ.NAME: the earlier name of `eq`.
    equals: PLANE.equals,
    roundHalfAway: PLANE.roundHalfAway,
  },
});

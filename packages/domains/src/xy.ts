import { defineDomain, type Domain, type FnOp } from "@mark1russell7/vex";
import { PLANE, PLANE_IDENTITIES, planeSamples, type XY } from "./plane.ts";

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
  // Each function is in the table of the arithmetic of the plane, which the form of Vec2Domain in a module has too.
  ops: {
    x: { fn: (a: XY): number => a.x, params: [], returns: "number" },
    y: { fn: (a: XY): number => a.y, params: [], returns: "number" },
    add: { fn: PLANE.add, laws: ["commutative", "associative"], identity: PLANE_IDENTITIES.add, params: ["domain"], returns: "domain" },
    subtract: { fn: PLANE.subtract, params: ["domain"], returns: "domain" },
    multiply: { fn: PLANE.multiply, laws: ["commutative", "associative"], identity: PLANE_IDENTITIES.multiply, params: ["domain"], returns: "domain" },
    divide: { fn: PLANE.divide, params: ["domain"], returns: "domain" },
    min: { fn: PLANE.min, laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
    max: { fn: PLANE.max, laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
    scale: { fn: PLANE.scale, params: ["number"], returns: "domain" },
    negate: { fn: PLANE.negate, params: [], returns: "domain" },
    abs: { fn: PLANE.abs, params: [], returns: "domain" },
    sign: { fn: PLANE.sign, params: [], returns: "domain" },
    // The rules of minAxis of Vec2 (VEC2.MINAXIS). NaN components fail the check of the result, so `NaN` gives #NUM!.
    minAxis: { fn: PLANE.minAxis, params: [], returns: "domain" },
    // The axes of a layout, with the rules of Vec2 (VEC2.ALONG, VEC2.COMPOSE, VEC2.SELECT). No op lifts a number (XY.AXES).
    swap: { fn: PLANE.swap, params: [], returns: "domain" },
    compose: { fn: PLANE.compose, params: ["number", "number"], returns: "domain" },
    select: { fn: PLANE.select, params: ["domain", "domain"], returns: "domain" },
    floor: { fn: PLANE.floor, params: [], returns: "domain" },
    ceil: { fn: PLANE.ceil, params: [], returns: "domain" },
    round: { fn: PLANE.round, params: [], returns: "domain" },
    dot: { fn: PLANE.dot, laws: ["commutative"], params: ["domain"], returns: "number" },
    along: { fn: PLANE.along, params: ["domain"], returns: "number" },
    across: { fn: PLANE.across, params: ["domain"], returns: "number" },
    length: { fn: PLANE.length, params: [], returns: "number" },
    distance: { fn: PLANE.distance, laws: ["commutative"], params: ["domain"], returns: "number" },
    area: { fn: PLANE.area, params: [], returns: "number" },
    sum: { fn: PLANE.sum, params: [], returns: "number" },
    eq: { fn: PLANE.eq, laws: ["commutative"], params: ["domain"], returns: "boolean" },
    // EQ.NAME: the earlier name of `eq`.
    equals: { fn: PLANE.eq, laws: ["commutative"], params: ["domain"], returns: "boolean" },
    roundHalfAway: { fn: PLANE.roundHalfAway, params: [], returns: "domain" },
  },
});

/**
 * The ops of 2D vectors, each one time: the function over plain data, the laws, the identity and the kinds. `XYDomain`,
 * `Vec2Domain`, the methods of `Vec2` and the form of `Vec2Domain` in a module all take their ops from this table.
 *
 * Each function reads no name outside itself, so a standalone module can copy its text.
 */

/**
 * A 2D vector as plain data. `XYDomain` has the component-wise ops and the ops of the axes of `Vec2Domain`, but each op is
 * a function of plain data. Thus a standalone module of `@mark1russell7/vex-compiler` can copy the domain, and a 2D
 * program can be a module.
 */
export interface XY {
  readonly x: number;
  readonly y: number;
}

/** The values for the check of a copy in a module. */
export const planeSamples = (): readonly XY[] => [{ x: 0, y: 0 }, { x: 1.5, y: -2 }, { x: 3, y: 4 }];

/** The op `eq`. The deprecated name `equals` has the same op. */
const EQ = { fn: (a: XY, b: XY): boolean => a.x === b.x && a.y === b.y, laws: ["commutative"], params: ["domain"], returns: "boolean" } as const;

/** The ops of the plane, by their names. */
export const PLANE = {
  add: { fn: (a: XY, b: XY): XY => ({ x: a.x + b.x, y: a.y + b.y }), laws: ["commutative", "associative"], identity: (): XY => ({ x: 0, y: 0 }), params: ["domain"], returns: "domain" },
  subtract: { fn: (a: XY, b: XY): XY => ({ x: a.x - b.x, y: a.y - b.y }), params: ["domain"], returns: "domain" },
  multiply: { fn: (a: XY, b: XY): XY => ({ x: a.x * b.x, y: a.y * b.y }), laws: ["commutative", "associative"], identity: (): XY => ({ x: 1, y: 1 }), params: ["domain"], returns: "domain" },
  divide: { fn: (a: XY, b: XY): XY => ({ x: a.x / b.x, y: a.y / b.y }), params: ["domain"], returns: "domain" },
  min: { fn: (a: XY, b: XY): XY => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }), laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
  max: { fn: (a: XY, b: XY): XY => ({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }), laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
  scale: { fn: (a: XY, k: number): XY => ({ x: a.x * k, y: a.y * k }), params: ["number"], returns: "domain" },
  negate: { fn: (a: XY): XY => ({ x: -a.x, y: -a.y }), params: [], returns: "domain" },
  halve: { fn: (a: XY): XY => ({ x: a.x * 0.5, y: a.y * 0.5 }), params: [], returns: "domain" },
  abs: { fn: (a: XY): XY => ({ x: Math.abs(a.x), y: Math.abs(a.y) }), params: [], returns: "domain" },
  sign: { fn: (a: XY): XY => ({ x: Math.sign(a.x), y: Math.sign(a.y) }), params: [], returns: "domain" },
  round: { fn: (a: XY): XY => ({ x: Math.round(a.x), y: Math.round(a.y) }), params: [], returns: "domain" },
  floor: { fn: (a: XY): XY => ({ x: Math.floor(a.x), y: Math.floor(a.y) }), params: [], returns: "domain" },
  ceil: { fn: (a: XY): XY => ({ x: Math.ceil(a.x), y: Math.ceil(a.y) }), params: [], returns: "domain" },
  clamp: { fn: (a: XY, lo: number, hi: number): XY => ({ x: Math.min(hi, Math.max(lo, a.x)), y: Math.min(hi, Math.max(lo, a.y)) }), params: ["number", "number"], returns: "domain" },
  swap: { fn: (a: XY): XY => ({ x: a.y, y: a.x }), params: [], returns: "domain" },
  compose: { fn: (a: XY, main: number, cross: number): XY => ({ x: a.x * main + a.y * cross, y: a.y * main + a.x * cross }), params: ["number", "number"], returns: "domain" },
  select: { fn: (mask: XY, a: XY, b: XY): XY => ({ x: mask.x !== 0 ? a.x : b.x, y: mask.y !== 0 ? a.y : b.y }), params: ["domain", "domain"], returns: "domain" },
  rotate: {
    fn: (a: XY, radians: number): XY => {
      const c = Math.cos(radians);
      const s = Math.sin(radians);
      return { x: c * a.x - s * a.y, y: s * a.x + c * a.y };
    },
    params: ["number"],
    returns: "domain",
  },
  // VEC2.NORMALIZE: a length near an end of the range of a double, or its inverse, is not exact. Then the larger component first becomes 1 or -1.
  normalize: {
    fn: (a: XY): XY => {
      const len = Math.hypot(a.x, a.y);
      if (len === 0 || (len > 1e-300 && len < 1e300)) return len === 0 ? { x: a.x, y: a.y } : { x: a.x * (1 / len), y: a.y * (1 / len) };
      const top = Math.max(Math.abs(a.x), Math.abs(a.y));
      const x = a.x / top;
      const y = a.y / top;
      const part = Math.hypot(x, y);
      return { x: x * (1 / part), y: y * (1 / part) };
    },
    params: [],
    returns: "domain",
  },
  // The rules of VEC2.MINAXIS. NaN components fail the check of the result, so `NaN` gives #NUM!.
  minAxis: { fn: (a: XY): XY => (Number.isNaN(a.x) || Number.isNaN(a.y) ? { x: Number.NaN, y: Number.NaN } : a.x <= a.y ? { x: 1, y: 0 } : { x: 0, y: 1 }), params: [], returns: "domain" },
  // VEC2.LERP: the weights 0 and 1 give one of the two vectors with no rounding.
  lerp: { fn: (a: XY, b: XY, t: number): XY => (t === 0 ? { x: a.x, y: a.y } : t === 1 ? { x: b.x, y: b.y } : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), params: ["domain", "number"], returns: "domain" },
  length: { fn: (a: XY): number => Math.hypot(a.x, a.y), params: [], returns: "number" },
  lengthSq: { fn: (a: XY): number => a.x * a.x + a.y * a.y, params: [], returns: "number" },
  distance: { fn: (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y), laws: ["commutative"], params: ["domain"], returns: "number" },
  dot: { fn: (a: XY, b: XY): number => a.x * b.x + a.y * b.y, laws: ["commutative"], params: ["domain"], returns: "number" },
  // The axes of a layout (VEC2.ALONG, VEC2.COMPOSE, VEC2.SELECT, XY.AXES).
  along: { fn: (a: XY, dir: XY): number => a.x * dir.x + a.y * dir.y, params: ["domain"], returns: "number" },
  across: { fn: (a: XY, dir: XY): number => a.x * dir.y + a.y * dir.x, params: ["domain"], returns: "number" },
  cross: { fn: (a: XY, o: XY): number => a.x * o.y - a.y * o.x, params: ["domain"], returns: "number" },
  // VEC2.ANGLE: the sum with 0 turns -0 into 0.
  angle: { fn: (a: XY): number => Math.atan2(a.y + 0, a.x + 0), params: [], returns: "number" },
  area: { fn: (a: XY): number => a.x * a.y, params: [], returns: "number" },
  sum: { fn: (a: XY): number => a.x + a.y, params: [], returns: "number" },
  minComponent: { fn: (a: XY): number => Math.min(a.x, a.y), params: [], returns: "number" },
  maxComponent: { fn: (a: XY): number => Math.max(a.x, a.y), params: [], returns: "number" },
  // oxlint-disable typescript/no-unnecessary-type-assertion -- `isolatedDeclarations` reads the type of a name only from an assertion.
  eq: EQ as typeof EQ,
  // EQ.NAME: the earlier name of `eq`.
  equals: EQ as typeof EQ,
  // oxlint-enable typescript/no-unnecessary-type-assertion
  anyNonPositive: { fn: (a: XY): boolean => a.x <= 0 || a.y <= 0, params: [], returns: "boolean" },
  allPositive: { fn: (a: XY): boolean => a.x > 0 && a.y > 0, params: [], returns: "boolean" },
  anyNegative: { fn: (a: XY): boolean => a.x < 0 || a.y < 0, params: [], returns: "boolean" },
  allNonNegative: { fn: (a: XY): boolean => a.x >= 0 && a.y >= 0, params: [], returns: "boolean" },
  anyZero: { fn: (a: XY): boolean => a.x === 0 || a.y === 0, params: [], returns: "boolean" },
  allZero: { fn: (a: XY): boolean => a.x === 0 && a.y === 0, params: [], returns: "boolean" },
  anyLessThan: { fn: (a: XY, n: number): boolean => a.x < n || a.y < n, params: ["number"], returns: "boolean" },
  allLessThan: { fn: (a: XY, n: number): boolean => a.x < n && a.y < n, params: ["number"], returns: "boolean" },
  anyGreaterThan: { fn: (a: XY, n: number): boolean => a.x > n || a.y > n, params: ["number"], returns: "boolean" },
  allGreaterThan: { fn: (a: XY, n: number): boolean => a.x > n && a.y > n, params: ["number"], returns: "boolean" },
  roundHalfAway: { fn: (a: XY): XY => ({ x: Math.sign(a.x) * Math.round(Math.abs(a.x)), y: Math.sign(a.y) * Math.round(Math.abs(a.y)) }), params: [], returns: "domain" },
} as const;

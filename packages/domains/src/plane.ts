/**
 * The arithmetic of 2D vectors as plain data, one time. `XYDomain` and the form of `Vec2Domain` in a module take their ops
 * from this table, so an op of the two has one text. The methods of `Vec2` have the same arithmetic, and a test compares
 * their bits with the form.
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

/** The identity of `add` and the identity of `multiply`. */
export const PLANE_IDENTITIES = { add: (): XY => ({ x: 0, y: 0 }), multiply: (): XY => ({ x: 1, y: 1 }) } as const;

/** The functions of the ops, by their names. */
export const PLANE = {
  add: (a: XY, b: XY): XY => ({ x: a.x + b.x, y: a.y + b.y }),
  subtract: (a: XY, b: XY): XY => ({ x: a.x - b.x, y: a.y - b.y }),
  multiply: (a: XY, b: XY): XY => ({ x: a.x * b.x, y: a.y * b.y }),
  divide: (a: XY, b: XY): XY => ({ x: a.x / b.x, y: a.y / b.y }),
  min: (a: XY, b: XY): XY => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }),
  max: (a: XY, b: XY): XY => ({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }),
  scale: (a: XY, k: number): XY => ({ x: a.x * k, y: a.y * k }),
  negate: (a: XY): XY => ({ x: -a.x, y: -a.y }),
  halve: (a: XY): XY => ({ x: a.x * 0.5, y: a.y * 0.5 }),
  abs: (a: XY): XY => ({ x: Math.abs(a.x), y: Math.abs(a.y) }),
  sign: (a: XY): XY => ({ x: Math.sign(a.x), y: Math.sign(a.y) }),
  round: (a: XY): XY => ({ x: Math.round(a.x), y: Math.round(a.y) }),
  floor: (a: XY): XY => ({ x: Math.floor(a.x), y: Math.floor(a.y) }),
  ceil: (a: XY): XY => ({ x: Math.ceil(a.x), y: Math.ceil(a.y) }),
  clamp: (a: XY, lo: number, hi: number): XY => ({ x: Math.min(hi, Math.max(lo, a.x)), y: Math.min(hi, Math.max(lo, a.y)) }),
  swap: (a: XY): XY => ({ x: a.y, y: a.x }),
  compose: (a: XY, main: number, cross: number): XY => ({ x: a.x * main + a.y * cross, y: a.y * main + a.x * cross }),
  select: (mask: XY, a: XY, b: XY): XY => ({ x: mask.x !== 0 ? a.x : b.x, y: mask.y !== 0 ? a.y : b.y }),
  rotate: (a: XY, radians: number): XY => {
    const c = Math.cos(radians);
    const s = Math.sin(radians);
    return { x: c * a.x - s * a.y, y: s * a.x + c * a.y };
  },
  // VEC2.NORMALIZE: a length near an end of the range of a double, or its inverse, is not exact. Then the larger component first becomes 1 or -1.
  normalize: (a: XY): XY => {
    const len = Math.hypot(a.x, a.y);
    if (len === 0 || (len > 1e-300 && len < 1e300)) return len === 0 ? { x: a.x, y: a.y } : { x: a.x * (1 / len), y: a.y * (1 / len) };
    const top = Math.max(Math.abs(a.x), Math.abs(a.y));
    const x = a.x / top;
    const y = a.y / top;
    const part = Math.hypot(x, y);
    return { x: x * (1 / part), y: y * (1 / part) };
  },
  // The rules of VEC2.MINAXIS. NaN components fail the check of the result, so `NaN` gives #NUM!.
  minAxis: (a: XY): XY => (Number.isNaN(a.x) || Number.isNaN(a.y) ? { x: Number.NaN, y: Number.NaN } : a.x <= a.y ? { x: 1, y: 0 } : { x: 0, y: 1 }),
  // VEC2.LERP: the weights 0 and 1 give one of the two vectors with no rounding.
  lerp: (a: XY, b: XY, t: number): XY => (t === 0 ? { x: a.x, y: a.y } : t === 1 ? { x: b.x, y: b.y } : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
  length: (a: XY): number => Math.hypot(a.x, a.y),
  lengthSq: (a: XY): number => a.x * a.x + a.y * a.y,
  distance: (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y),
  dot: (a: XY, b: XY): number => a.x * b.x + a.y * b.y,
  // The axes of a layout (VEC2.ALONG, VEC2.COMPOSE, VEC2.SELECT, XY.AXES).
  along: (a: XY, dir: XY): number => a.x * dir.x + a.y * dir.y,
  across: (a: XY, dir: XY): number => a.x * dir.y + a.y * dir.x,
  cross: (a: XY, o: XY): number => a.x * o.y - a.y * o.x,
  // VEC2.ANGLE: the sum with 0 turns -0 into 0.
  angle: (a: XY): number => Math.atan2(a.y + 0, a.x + 0),
  area: (a: XY): number => a.x * a.y,
  sum: (a: XY): number => a.x + a.y,
  minComponent: (a: XY): number => Math.min(a.x, a.y),
  maxComponent: (a: XY): number => Math.max(a.x, a.y),
  anyNonPositive: (a: XY): boolean => a.x <= 0 || a.y <= 0,
  allPositive: (a: XY): boolean => a.x > 0 && a.y > 0,
  anyNegative: (a: XY): boolean => a.x < 0 || a.y < 0,
  allNonNegative: (a: XY): boolean => a.x >= 0 && a.y >= 0,
  anyZero: (a: XY): boolean => a.x === 0 || a.y === 0,
  allZero: (a: XY): boolean => a.x === 0 && a.y === 0,
  anyLessThan: (a: XY, n: number): boolean => a.x < n || a.y < n,
  allLessThan: (a: XY, n: number): boolean => a.x < n && a.y < n,
  anyGreaterThan: (a: XY, n: number): boolean => a.x > n || a.y > n,
  allGreaterThan: (a: XY, n: number): boolean => a.x > n && a.y > n,
  roundHalfAway: (a: XY): XY => ({ x: Math.sign(a.x) * Math.round(Math.abs(a.x)), y: Math.sign(a.y) * Math.round(Math.abs(a.y)) }),
  eq: (a: XY, b: XY): boolean => a.x === b.x && a.y === b.y,
} as const;

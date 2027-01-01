import { defineDomain, type Domain, type FnOp, type OpTable } from "@mark1russell7/vex";
import { isPlainObject } from "@mark1russell7/optional/read";
import { markOf } from "./mark.ts";
import { VEC2_FORM } from "./vec2-form.ts";

/**
 * An immutable 2D vector. The methods live on the prototype, so a vector costs two numbers. Division is real
 * division: a division by zero gives an infinite component, and the domain check turns it into `#NUM!`.
 */
export class Vec2 {
  readonly x: number;
  readonly y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  /** This function makes a vector. */
  static of(x: number, y: number): Vec2 {
    return new Vec2(x, y);
  }
  /** This function makes a vector with the same value in both components. */
  static scalar(n: number): Vec2 {
    return new Vec2(n, n);
  }
  /** The zero vector. */
  static readonly zero: Vec2 = new Vec2(0, 0);
  /** The vector of ones. */
  static readonly one: Vec2 = new Vec2(1, 1);

  add(o: Vec2): Vec2 {
    return new Vec2(this.x + o.x, this.y + o.y);
  }
  subtract(o: Vec2): Vec2 {
    return new Vec2(this.x - o.x, this.y - o.y);
  }
  /** The component-wise product. */
  multiply(o: Vec2): Vec2 {
    return new Vec2(this.x * o.x, this.y * o.y);
  }
  /** The component-wise quotient. A zero component of `o` gives an infinite component. */
  divide(o: Vec2): Vec2 {
    return new Vec2(this.x / o.x, this.y / o.y);
  }
  /** The component-wise minimum. */
  min(o: Vec2): Vec2 {
    return new Vec2(Math.min(this.x, o.x), Math.min(this.y, o.y));
  }
  /** The component-wise maximum. */
  max(o: Vec2): Vec2 {
    return new Vec2(Math.max(this.x, o.x), Math.max(this.y, o.y));
  }
  scale(k: number): Vec2 {
    return new Vec2(this.x * k, this.y * k);
  }
  negate(): Vec2 {
    return new Vec2(-this.x, -this.y);
  }
  halve(): Vec2 {
    return this.scale(0.5);
  }
  abs(): Vec2 {
    return new Vec2(Math.abs(this.x), Math.abs(this.y));
  }
  /** The component-wise sign, as `Math.sign` gives it. A component `NaN` stays `NaN`, and the domain check gives `#NUM!`. */
  sign(): Vec2 {
    return new Vec2(Math.sign(this.x), Math.sign(this.y));
  }
  /** The component-wise rounding to a whole number. A half goes up, so -2.5 gives -2. */
  round(): Vec2 {
    return new Vec2(Math.round(this.x), Math.round(this.y));
  }
  floor(): Vec2 {
    return new Vec2(Math.floor(this.x), Math.floor(this.y));
  }
  ceil(): Vec2 {
    return new Vec2(Math.ceil(this.x), Math.ceil(this.y));
  }
  clamp(lo: number, hi: number): Vec2 {
    return new Vec2(Math.min(hi, Math.max(lo, this.x)), Math.min(hi, Math.max(lo, this.y)));
  }
  swap(): Vec2 {
    return new Vec2(this.y, this.x);
  }
  /**
   * The vector with `main` along the unit axis of this vector and `cross` on the other axis: `this * main + swap(this) *
   * cross`. For the axis (1, 0) it is (main, cross), and for the axis (0, 1) it is (cross, main).
   */
  compose(main: number, cross: number): Vec2 {
    return new Vec2(this.x * main + this.y * cross, this.y * main + this.x * cross);
  }
  /**
   * The component-wise choice: a component of `a` where this mask has a component that is not 0, else the component
   * of `b`. Thus `hi.select(v.min(hi), v)` bounds each component of `v` by `hi`, and a 0 in `hi` sets no bound.
   */
  select(a: Vec2, b: Vec2): Vec2 {
    return new Vec2(this.x !== 0 ? a.x : b.x, this.y !== 0 ? a.y : b.y);
  }
  /** The vector turned by `radians`, counterclockwise. */
  rotate(radians: number): Vec2 {
    const c = Math.cos(radians);
    const s = Math.sin(radians);
    return new Vec2(c * this.x - s * this.y, s * this.x + c * this.y);
  }
  /**
   * The vector with length 1. The zero vector stays zero. The length of a very large or a very small vector, or its
   * inverse, leaves the range of a double. Such a vector first becomes a vector whose larger component is 1 or -1, so each
   * vector with finite components has a direction (VEC2.NORMALIZE).
   */
  normalize(): Vec2 {
    const len = this.length();
    if (len === 0 || (len > 1e-300 && len < 1e300)) return len === 0 ? this : this.scale(1 / len);
    const top = Math.max(Math.abs(this.x), Math.abs(this.y));
    const [x, y] = [this.x / top, this.y / top];
    return new Vec2(x, y).scale(1 / Math.hypot(x, y));
  }
  /**
   * The unit vector of the smaller component: (1, 0) if `x <= y`, else (0, 1). The comparison uses the signed values, so
   * `v.abs().minAxis()` compares sizes. A tie gives (1, 0). A component `NaN` gives `NaN` components, thus `#NUM!`.
   */
  minAxis(): Vec2 {
    if (Number.isNaN(this.x) || Number.isNaN(this.y)) return new Vec2(Number.NaN, Number.NaN);
    return this.x <= this.y ? new Vec2(1, 0) : new Vec2(0, 1);
  }
  /** The linear interpolation from this vector to `o`. The weight 0 gives this vector, and the weight 1 gives `o`, with no rounding (VEC2.LERP). */
  lerp(o: Vec2, t: number): Vec2 {
    if (t === 0 || t === 1) return t === 0 ? this : o;
    return new Vec2(this.x + (o.x - this.x) * t, this.y + (o.y - this.y) * t);
  }
  length(): number {
    return Math.hypot(this.x, this.y);
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y;
  }
  distance(o: Vec2): number {
    return Math.hypot(this.x - o.x, this.y - o.y);
  }
  dot(o: Vec2): number {
    return this.x * o.x + this.y * o.y;
  }
  /** The component along the unit axis `dir`: `dot(this, dir)`. For the axis (1, 0) it is x, and for (0, 1) it is y. */
  along(dir: Vec2): number {
    return this.x * dir.x + this.y * dir.y;
  }
  /** The component on the other axis of the unit axis `dir`: `dot(this, swap(dir))`. For the axis (1, 0) it is y. */
  across(dir: Vec2): number {
    return this.x * dir.y + this.y * dir.x;
  }
  /** The z component of the 3D cross product. */
  cross(o: Vec2): number {
    return this.x * o.y - this.y * o.x;
  }
  /** The angle of the vector, in radians, from the x axis. A component -0 counts as 0, so (-1, -0) gives π and not -π (VEC2.ANGLE). */
  angle(): number {
    return Math.atan2(this.y + 0, this.x + 0);
  }
  /** The product of the components: the area of a size vector. */
  area(): number {
    return this.x * this.y;
  }
  /** The sum of the components. */
  sum(): number {
    return this.x + this.y;
  }
  minComponent(): number {
    return Math.min(this.x, this.y);
  }
  maxComponent(): number {
    return Math.max(this.x, this.y);
  }
  /** True if the two components are equal. */
  eq(o: Vec2): boolean {
    return this.x === o.x && this.y === o.y;
  }
  /** @deprecated since 0.28.0. Use `eq`. Version 0.30.0 removes `equals` (EQ.NAME). */
  equals(o: Vec2): boolean {
    return this.eq(o);
  }
  anyNonPositive(): boolean {
    return this.x <= 0 || this.y <= 0;
  }
  allPositive(): boolean {
    return this.x > 0 && this.y > 0;
  }
  anyNegative(): boolean {
    return this.x < 0 || this.y < 0;
  }
  allNonNegative(): boolean {
    return this.x >= 0 && this.y >= 0;
  }
  anyZero(): boolean {
    return this.x === 0 || this.y === 0;
  }
  allZero(): boolean {
    return this.x === 0 && this.y === 0;
  }
  anyLessThan(n: number): boolean {
    return this.x < n || this.y < n;
  }
  allLessThan(n: number): boolean {
    return this.x < n && this.y < n;
  }
  anyGreaterThan(n: number): boolean {
    return this.x > n || this.y > n;
  }
  allGreaterThan(n: number): boolean {
    return this.x > n && this.y > n;
  }
  /** The component-wise rounding to a whole number. A half goes away from zero, so -2.5 gives -3. */
  roundHalfAway(): Vec2 {
    return new Vec2(Math.sign(this.x) * Math.round(Math.abs(this.x)), Math.sign(this.y) * Math.round(Math.abs(this.y)));
  }
  toJSON(): { readonly x: number; readonly y: number } {
    return { x: this.x, y: this.y };
  }
  toString(): string {
    return `(${this.x}, ${this.y})`;
  }
}

/** The test for the values of `Vec2`, also of another copy of this package (DOMAIN.COPIES). */
const isVec2 = markOf(Vec2, "Vec2");

type Vec2OpNames =
  | "add" | "subtract" | "multiply" | "divide" | "min" | "max" | "scale" | "negate" | "halve" | "abs" | "sign" | "round"
  | "floor" | "ceil" | "clamp" | "swap" | "compose" | "select" | "rotate" | "normalize" | "minAxis" | "lerp" | "length"
  | "lengthSq" | "distance" | "dot" | "along" | "across" | "cross" | "angle" | "area" | "sum" | "minComponent"
  | "maxComponent" | "eq" | "equals" | "anyNonPositive" | "allPositive" | "anyNegative" | "allNonNegative" | "anyZero"
  | "allZero" | "anyLessThan" | "allLessThan" | "anyGreaterThan" | "allGreaterThan" | "roundHalfAway";

/** The ops of `Vec2Domain`. The ops `x` and `y` give a component. */
export type Vec2Ops = OpTable<Vec2, Vec2OpNames, "add" | "subtract" | "multiply" | "divide" | "min" | "max" | "select"> & {
  readonly x: FnOp<Vec2, (v: Vec2) => number>;
  readonly y: FnOp<Vec2, (v: Vec2) => number>;
};

/** The domain of 2D vectors. A number argument of a component-wise op lifts to a vector with that value twice. */
export const Vec2Domain: Domain<"Vec2", Vec2, Vec2Ops> = defineDomain<"Vec2", Vec2, Vec2Ops>({
  name: "Vec2",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  is: isVec2,
  fromScalar: (n: number): Vec2 => Vec2.scalar(n),
  valid: (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y),
  show: (v: Vec2): string => v.toString(),
  encode: (v: Vec2): readonly [number, number] => [v.x, v.y],
  decode: (u: unknown): Vec2 => {
    // VEC.DECODE: a list with one number or with three numbers is not a vector. `toJSON` of a vector writes { x, y }.
    const parts: unknown = isPlainObject(u) && Object.keys(u).length === 2 ? [u["x"], u["y"]] : u;
    if (!Array.isArray(parts) || parts.length !== 2 || !parts.every((n) => Number.isFinite(n))) throw new TypeError("a 2D vector is a list of two finite numbers, or an object with the finite numbers x and y");
    return new Vec2(parts[0] as number, parts[1] as number);
  },
  // COMPILE.MODULE.FORM: a module cannot hold this class, so a vector in a module is plain data.
  moduleForm: { ...VEC2_FORM, literal: (u: unknown): { readonly x: number; readonly y: number } | undefined => (isVec2(u) ? u.toJSON() : undefined) },
  ops: {
    // The components are fields of a vector, not methods, so these two ops are functions.
    x: { fn: (v: Vec2): number => v.x, params: [], returns: "number" },
    y: { fn: (v: Vec2): number => v.y, params: [], returns: "number" },
    add: { laws: ["commutative", "associative"], identity: () => Vec2.zero, liftScalar: true, params: ["domain"], returns: "domain" },
    subtract: { liftScalar: true, params: ["domain"], returns: "domain" },
    multiply: { laws: ["commutative", "associative"], identity: () => Vec2.one, liftScalar: true, params: ["domain"], returns: "domain" },
    divide: { liftScalar: true, params: ["domain"], returns: "domain" },
    min: { laws: ["commutative", "associative", "idempotent"], liftScalar: true, params: ["domain"], returns: "domain" },
    max: { laws: ["commutative", "associative", "idempotent"], liftScalar: true, params: ["domain"], returns: "domain" },
    scale: { params: ["number"], returns: "domain" },
    negate: { params: [], returns: "domain" },
    halve: { params: [], returns: "domain" },
    abs: { params: [], returns: "domain" },
    sign: { params: [], returns: "domain" },
    round: { params: [], returns: "domain" },
    floor: { params: [], returns: "domain" },
    ceil: { params: [], returns: "domain" },
    clamp: { params: ["number", "number"], returns: "domain" },
    swap: { params: [], returns: "domain" },
    compose: { params: ["number", "number"], returns: "domain" },
    select: { liftScalar: true, params: ["domain", "domain"], returns: "domain" },
    rotate: { params: ["number"], returns: "domain" },
    normalize: { params: [], returns: "domain" },
    minAxis: { params: [], returns: "domain" },
    lerp: { params: ["domain", "number"], returns: "domain" },
    length: { params: [], returns: "number" },
    lengthSq: { params: [], returns: "number" },
    distance: { laws: ["commutative"], params: ["domain"], returns: "number" },
    dot: { laws: ["commutative"], params: ["domain"], returns: "number" },
    along: { params: ["domain"], returns: "number" },
    across: { params: ["domain"], returns: "number" },
    cross: { params: ["domain"], returns: "number" },
    angle: { params: [], returns: "number" },
    area: { params: [], returns: "number" },
    sum: { params: [], returns: "number" },
    minComponent: { params: [], returns: "number" },
    maxComponent: { params: [], returns: "number" },
    eq: { laws: ["commutative"], params: ["domain"], returns: "boolean" },
    // EQ.NAME: the earlier name of `eq`.
    equals: { laws: ["commutative"], params: ["domain"], returns: "boolean" },
    anyNonPositive: { params: [], returns: "boolean" },
    allPositive: { params: [], returns: "boolean" },
    anyNegative: { params: [], returns: "boolean" },
    allNonNegative: { params: [], returns: "boolean" },
    anyZero: { params: [], returns: "boolean" },
    allZero: { params: [], returns: "boolean" },
    anyLessThan: { params: ["number"], returns: "boolean" },
    allLessThan: { params: ["number"], returns: "boolean" },
    anyGreaterThan: { params: ["number"], returns: "boolean" },
    allGreaterThan: { params: ["number"], returns: "boolean" },
    roundHalfAway: { params: [], returns: "domain" },
  },
});

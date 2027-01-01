import { defineDomain, type Domain, type FnOp, type LiftedOp, type OpSpec, type OpTable } from "@mark1russell7/vex";
import { isPlainObject } from "@mark1russell7/optional/read";
import { markOf } from "./mark.ts";
import { PLANE, type XY } from "./plane.ts";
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
    return vec(PLANE.add.fn(this, o));
  }
  subtract(o: Vec2): Vec2 {
    return vec(PLANE.subtract.fn(this, o));
  }
  /** The component-wise product. */
  multiply(o: Vec2): Vec2 {
    return vec(PLANE.multiply.fn(this, o));
  }
  /** The component-wise quotient. A zero component of `o` gives an infinite component. */
  divide(o: Vec2): Vec2 {
    return vec(PLANE.divide.fn(this, o));
  }
  /** The component-wise minimum. */
  min(o: Vec2): Vec2 {
    return vec(PLANE.min.fn(this, o));
  }
  /** The component-wise maximum. */
  max(o: Vec2): Vec2 {
    return vec(PLANE.max.fn(this, o));
  }
  scale(k: number): Vec2 {
    return vec(PLANE.scale.fn(this, k));
  }
  negate(): Vec2 {
    return vec(PLANE.negate.fn(this));
  }
  halve(): Vec2 {
    return vec(PLANE.halve.fn(this));
  }
  abs(): Vec2 {
    return vec(PLANE.abs.fn(this));
  }
  /** The component-wise sign, as `Math.sign` gives it. A component `NaN` stays `NaN`, and the domain check gives `#NUM!`. */
  sign(): Vec2 {
    return vec(PLANE.sign.fn(this));
  }
  /** The component-wise rounding to a whole number. A half goes up, so -2.5 gives -2. */
  round(): Vec2 {
    return vec(PLANE.round.fn(this));
  }
  floor(): Vec2 {
    return vec(PLANE.floor.fn(this));
  }
  ceil(): Vec2 {
    return vec(PLANE.ceil.fn(this));
  }
  clamp(lo: number, hi: number): Vec2 {
    return vec(PLANE.clamp.fn(this, lo, hi));
  }
  swap(): Vec2 {
    return vec(PLANE.swap.fn(this));
  }
  /**
   * The vector with `main` along the unit axis of this vector and `cross` on the other axis: `this * main + swap(this) *
   * cross`. For the axis (1, 0) it is (main, cross), and for the axis (0, 1) it is (cross, main).
   */
  compose(main: number, cross: number): Vec2 {
    return vec(PLANE.compose.fn(this, main, cross));
  }
  /**
   * The component-wise choice: a component of `a` where this mask has a component that is not 0, else the component
   * of `b`. Thus `hi.select(v.min(hi), v)` bounds each component of `v` by `hi`, and a 0 in `hi` sets no bound.
   */
  select(a: Vec2, b: Vec2): Vec2 {
    return vec(PLANE.select.fn(this, a, b));
  }
  /** The vector turned by `radians`, counterclockwise. */
  rotate(radians: number): Vec2 {
    return vec(PLANE.rotate.fn(this, radians));
  }
  /**
   * The vector with length 1. The zero vector stays zero. The length of a very large or a very small vector, or its
   * inverse, leaves the range of a double. Such a vector first becomes a vector whose larger component is 1 or -1, so each
   * vector with finite components has a direction (VEC2.NORMALIZE).
   */
  normalize(): Vec2 {
    return vec(PLANE.normalize.fn(this));
  }
  /**
   * The unit vector of the smaller component: (1, 0) if `x <= y`, else (0, 1). The comparison uses the signed values, so
   * `v.abs().minAxis()` compares sizes. A tie gives (1, 0). A component `NaN` gives `NaN` components, thus `#NUM!`.
   */
  minAxis(): Vec2 {
    return vec(PLANE.minAxis.fn(this));
  }
  /** The linear interpolation from this vector to `o`. The weight 0 gives this vector, and the weight 1 gives `o`, with no rounding (VEC2.LERP). */
  lerp(o: Vec2, t: number): Vec2 {
    return vec(PLANE.lerp.fn(this, o, t));
  }
  length(): number {
    return PLANE.length.fn(this);
  }
  lengthSq(): number {
    return PLANE.lengthSq.fn(this);
  }
  distance(o: Vec2): number {
    return PLANE.distance.fn(this, o);
  }
  dot(o: Vec2): number {
    return PLANE.dot.fn(this, o);
  }
  /** The component along the unit axis `dir`: `dot(this, dir)`. For the axis (1, 0) it is x, and for (0, 1) it is y. */
  along(dir: Vec2): number {
    return PLANE.along.fn(this, dir);
  }
  /** The component on the other axis of the unit axis `dir`: `dot(this, swap(dir))`. For the axis (1, 0) it is y. */
  across(dir: Vec2): number {
    return PLANE.across.fn(this, dir);
  }
  /** The z component of the 3D cross product. */
  cross(o: Vec2): number {
    return PLANE.cross.fn(this, o);
  }
  /** The angle of the vector, in radians, from the x axis. A component -0 counts as 0, so (-1, -0) gives π and not -π (VEC2.ANGLE). */
  angle(): number {
    return PLANE.angle.fn(this);
  }
  /** The product of the components: the area of a size vector. */
  area(): number {
    return PLANE.area.fn(this);
  }
  /** The sum of the components. */
  sum(): number {
    return PLANE.sum.fn(this);
  }
  minComponent(): number {
    return PLANE.minComponent.fn(this);
  }
  maxComponent(): number {
    return PLANE.maxComponent.fn(this);
  }
  /** True if the two components are equal. */
  eq(o: Vec2): boolean {
    return PLANE.eq.fn(this, o);
  }
  /** @deprecated since 0.28.0. Use `eq`. Version 0.30.0 removes `equals` (EQ.NAME). */
  equals(o: Vec2): boolean {
    return this.eq(o);
  }
  anyNonPositive(): boolean {
    return PLANE.anyNonPositive.fn(this);
  }
  allPositive(): boolean {
    return PLANE.allPositive.fn(this);
  }
  anyNegative(): boolean {
    return PLANE.anyNegative.fn(this);
  }
  allNonNegative(): boolean {
    return PLANE.allNonNegative.fn(this);
  }
  anyZero(): boolean {
    return PLANE.anyZero.fn(this);
  }
  allZero(): boolean {
    return PLANE.allZero.fn(this);
  }
  anyLessThan(n: number): boolean {
    return PLANE.anyLessThan.fn(this, n);
  }
  allLessThan(n: number): boolean {
    return PLANE.allLessThan.fn(this, n);
  }
  anyGreaterThan(n: number): boolean {
    return PLANE.anyGreaterThan.fn(this, n);
  }
  allGreaterThan(n: number): boolean {
    return PLANE.allGreaterThan.fn(this, n);
  }
  /** The component-wise rounding to a whole number. A half goes away from zero, so -2.5 gives -3. */
  roundHalfAway(): Vec2 {
    return vec(PLANE.roundHalfAway.fn(this));
  }
  toJSON(): { readonly x: number; readonly y: number } {
    return { x: this.x, y: this.y };
  }
  toString(): string {
    return `(${this.x}, ${this.y})`;
  }
}

/** This function gives the vector of plain data. */
const vec = ({ x, y }: XY): Vec2 => new Vec2(x, y);

/** The test for the values of `Vec2`, also of another copy of this package (DOMAIN.COPIES). */
const isVec2 = markOf(Vec2, "Vec2");

/**
 * The ops of the plane as methods of `Vec2`: the laws and the kinds of each op, with no function. The interpreter then calls
 * the method with the name of the op.
 */
const METHODS = Object.fromEntries(Object.entries<OpSpec<XY>>(PLANE).map(([name, { fn: _fn, identity: _identity, ...facts }]) => [name, facts])) as OpTable<Vec2, keyof typeof PLANE>;

/** This function gives an op that lifts each number argument to a vector with that value twice. */
const lifted = (op: OpSpec<Vec2>): LiftedOp<Vec2> => ({ ...op, liftScalar: true });

/** The ops of `Vec2Domain`. The ops `x` and `y` give a component. */
export type Vec2Ops = OpTable<Vec2, keyof typeof PLANE, "add" | "subtract" | "multiply" | "divide" | "min" | "max" | "select"> & {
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
    ...METHODS,
    add: lifted({ ...METHODS.add, identity: () => Vec2.zero }),
    subtract: lifted(METHODS.subtract),
    multiply: lifted({ ...METHODS.multiply, identity: () => Vec2.one }),
    divide: lifted(METHODS.divide),
    min: lifted(METHODS.min),
    max: lifted(METHODS.max),
    select: lifted(METHODS.select),
  },
});

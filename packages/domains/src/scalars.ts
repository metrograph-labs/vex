import { app, defineDomain, lit, type Domain, type Expr, type FnOp, type PartialSlope } from "@mark1russell7/vex";
import { LocalDate } from "./date.ts";
import type { Insets } from "./insets.ts";
import { Vec2 } from "./vec2.ts";
import type { XY } from "./xy.ts";

type NumFn1 = (a: number) => number;
type NumFn2 = (a: number, b: number) => number;
type NumFn3 = (a: number, b: number, c: number) => number;
type NumTest = (a: number, b: number) => boolean;

const ZERO: Expr = lit(0);
const ONE: Expr = lit(1);
const neg = (a: Expr): Expr => app("negate", a);
const over = (a: Expr, b: Expr): Expr => app("divide", a, b);
/** The number 1 or 0 from a test. */
const when = (test: Expr): Expr => app("if", test, ONE, ZERO);
const unless = (test: Expr): Expr => app("if", test, ZERO, ONE);

/** The partial derivative of `pow` for the base. The exponent 0 gives 0, also at the base 0. */
const powBase: PartialSlope = (a, b) => {
  if (b.tag !== "lit" || typeof b.value !== "number") return app("if", app("eq", b, ZERO), ZERO, app("multiply", b, app("pow", a, app("subtract", b, ONE))));
  if (b.value === 0) return ZERO;
  if (b.value === 1) return ONE;
  return app("multiply", b, b.value === 2 ? a : app("pow", a, lit(b.value - 1)));
};

/** The partial derivative of `hypot` for one argument. The length has no direction at 0, so the guard value there is 0. */
const hypotOf = (a: Expr, b: Expr, own: Expr): Expr => app("if", app("eq", app("hypot", a, b), ZERO), ZERO, over(own, app("hypot", a, b)));

/**
 * The partial derivatives of the number ops (SLOPE.NUM). A corner has two slopes. `min` and `max` take the slope of the
 * first argument at a tie, and `clamp` takes the slope of the limit at a limit. `abs` has the slope 0 at 0.
 */
const NUM_SLOPES = {
  add: [() => ONE, () => ONE],
  subtract: [() => ONE, () => lit(-1)],
  multiply: [(_, b) => b, (a) => a],
  divide: [(_, b) => over(ONE, b), (a, b) => neg(over(over(a, b), b))],
  mod: [() => ONE, (a, b) => over(app("subtract", app("mod", a, b), a), b)],
  floorMod: [() => ONE, (a, b) => over(app("subtract", app("floorMod", a, b), a), b)],
  pow: [powBase, (a, b) => app("if", app("eq", a, ZERO), ZERO, app("multiply", app("pow", a, b), app("ln", a)))],
  min: [(a, b) => when(app("lte", a, b)), (a, b) => unless(app("lte", a, b))],
  max: [(a, b) => when(app("gte", a, b)), (a, b) => unless(app("gte", a, b))],
  clamp: [
    (a, lo, hi) => when(app("and", app("gt", a, lo), app("lt", a, hi))),
    (a, lo, hi) => when(app("and", app("lte", a, lo), app("lt", lo, hi))),
    (a, lo, hi) => when(app("lte", hi, app("max", lo, a))),
  ],
  abs: [(a) => app("sign", a)],
  negate: [() => lit(-1)],
  step: [() => ZERO],
  sqrt: [(a) => over(lit(0.5), app("sqrt", a))],
  ln: [(a) => over(ONE, a)],
  exp: [(a) => app("exp", a)],
  log10: [(a) => over(lit(Math.LOG10E), a)],
  sin: [(a) => app("cos", a)],
  cos: [(a) => neg(app("sin", a))],
  asin: [(a) => over(ONE, app("sqrt", app("subtract", ONE, app("multiply", a, a))))],
  hypot: [(a, b) => hypotOf(a, b, a), (a, b) => hypotOf(a, b, b)],
} as const satisfies Readonly<Record<string, readonly PartialSlope[]>>;

/** The ops of `NumDomain`. */
export type NumOps = {
  readonly add: FnOp<number, NumFn2>;
  readonly subtract: FnOp<number, NumFn2>;
  readonly multiply: FnOp<number, NumFn2>;
  readonly divide: FnOp<number, NumFn2>;
  readonly mod: FnOp<number, NumFn2>;
  readonly pow: FnOp<number, NumFn2>;
  readonly min: FnOp<number, NumFn2>;
  readonly max: FnOp<number, NumFn2>;
  readonly clamp: FnOp<number, NumFn3>;
  readonly abs: FnOp<number, NumFn1>;
  readonly negate: FnOp<number, NumFn1>;
  readonly sign: FnOp<number, NumFn1>;
  readonly sqrt: FnOp<number, NumFn1>;
  readonly ln: FnOp<number, NumFn1>;
  readonly exp: FnOp<number, NumFn1>;
  readonly log10: FnOp<number, NumFn1>;
  readonly sin: FnOp<number, NumFn1>;
  readonly cos: FnOp<number, NumFn1>;
  readonly asin: FnOp<number, NumFn1>;
  readonly hypot: FnOp<number, NumFn2>;
  readonly date: FnOp<number, (year: number, month: number, day: number) => LocalDate>;
  readonly vec2: FnOp<number, (x: number, y: number) => Vec2>;
  readonly xy: FnOp<number, (x: number, y: number) => XY>;
  readonly insets: FnOp<number, (startX: number, startY: number, endX: number, endY: number) => Insets>;
  readonly floor: FnOp<number, NumFn1>;
  readonly ceil: FnOp<number, NumFn1>;
  readonly round: FnOp<number, NumFn1>;
  readonly gt: FnOp<number, NumTest>;
  readonly gte: FnOp<number, NumTest>;
  readonly lt: FnOp<number, NumTest>;
  readonly lte: FnOp<number, NumTest>;
  readonly eq: FnOp<number, NumTest>;
  readonly floorMod: FnOp<number, NumFn2>;
  readonly roundHalfAway: FnOp<number, NumFn1>;
};

/** The domain of numbers. A result that is not a finite number is the error `#NUM!`. */
export const NumDomain: Domain<"Num", number, NumOps> = defineDomain<"Num", number, NumOps>({
  // COMPILE.MODULE.FORM: a vector in a module is plain data, so `vec2` needs no class there.
  moduleForm: { ops: { vec2: { fn: (x: number, y: number): { readonly x: number; readonly y: number } => ({ x, y }), returns: "domain:Vec2" } } },
  name: "Num",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  is: (u: unknown): u is number => typeof u === "number",
  primitive: "number",
  valid: (n: number): boolean => Number.isFinite(n),
  show: (n: number): string => String(n),
  ops: {
    add: { fn: (a: number, b: number): number => a + b, laws: ["commutative", "associative"], identity: (): number => 0, params: ["number"], returns: "number", monotone: ["up", "up"], slopes: NUM_SLOPES.add },
    subtract: { fn: (a: number, b: number): number => a - b, params: ["number"], returns: "number", monotone: ["up", "down"], slopes: NUM_SLOPES.subtract },
    multiply: { fn: (a: number, b: number): number => a * b, laws: ["commutative", "associative"], identity: (): number => 1, params: ["number"], returns: "number", slopes: NUM_SLOPES.multiply },
    divide: { fn: (a: number, b: number): number => a / b, params: ["number"], returns: "number", slopes: NUM_SLOPES.divide },
    // NUM.MOD: the result has the sign of the first argument. `floorMod` gives the remainder of a spreadsheet.
    mod: { fn: (a: number, b: number): number => a % b, params: ["number"], returns: "number", slopes: NUM_SLOPES.mod },
    pow: { fn: (a: number, b: number): number => a ** b, params: ["number"], returns: "number", slopes: NUM_SLOPES.pow },
    min: { fn: (a: number, b: number): number => Math.min(a, b), laws: ["commutative", "associative", "idempotent"], params: ["number"], returns: "number", monotone: ["up", "up"], slopes: NUM_SLOPES.min },
    max: { fn: (a: number, b: number): number => Math.max(a, b), laws: ["commutative", "associative", "idempotent"], params: ["number"], returns: "number", monotone: ["up", "up"], slopes: NUM_SLOPES.max },
    clamp: { fn: (a: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, a)), params: ["number", "number"], returns: "number", monotone: ["up", "up", "up"], slopes: NUM_SLOPES.clamp },
    abs: { fn: (a: number): number => Math.abs(a), params: [], returns: "number", slopes: NUM_SLOPES.abs },
    negate: { fn: (a: number): number => -a, params: [], returns: "number", monotone: ["down"], slopes: NUM_SLOPES.negate },
    // NUM.SIGN: the check of the result turns NaN into #NUM!, and an infinite number has a sign.
    sign: { fn: (a: number): number => Math.sign(a), params: [], returns: "number", monotone: ["up"], slopes: NUM_SLOPES.step },
    sqrt: { fn: (a: number): number => Math.sqrt(a), params: [], returns: "number", slopes: NUM_SLOPES.sqrt },
    ln: { fn: (a: number): number => Math.log(a), params: [], returns: "number", slopes: NUM_SLOPES.ln },
    exp: { fn: (a: number): number => Math.exp(a), params: [], returns: "number", slopes: NUM_SLOPES.exp },
    log10: { fn: (a: number): number => Math.log10(a), params: [], returns: "number", slopes: NUM_SLOPES.log10 },
    // The angles of sin, cos and asin are in radians.
    sin: { fn: (a: number): number => Math.sin(a), params: [], returns: "number", slopes: NUM_SLOPES.sin },
    cos: { fn: (a: number): number => Math.cos(a), params: [], returns: "number", slopes: NUM_SLOPES.cos },
    asin: { fn: (a: number): number => Math.asin(a), params: [], returns: "number", slopes: NUM_SLOPES.asin },
    hypot: { fn: (a: number, b: number): number => Math.hypot(a, b), laws: ["commutative"], params: ["number"], returns: "number", slopes: NUM_SLOPES.hypot },
    // The year is the receiver: date(year, month, day). The result is a LocalDate, so a chain continues in DateDomain.
    date: { fn: (year: number, month: number, day: number): LocalDate => LocalDate.of(year, month, day), params: ["number", "number"], returns: "domain:Date" },
    // The x component is the receiver: vec2(x, y). The result is a Vec2, so a chain continues in Vec2Domain.
    vec2: { fn: (x: number, y: number): Vec2 => new Vec2(x, y), params: ["number"], returns: "domain:Vec2" },
    // The same as plain data, for a standalone module: xy(x, y). The result is a value of XYDomain.
    xy: { fn: (x: number, y: number): XY => ({ x, y }), params: ["number"], returns: "domain:XY" },
    // The leading sides, then the trailing sides: insets(startX, startY, endX, endY). The result is a value of InsetsDomain.
    insets: { fn: (startX: number, startY: number, endX: number, endY: number): Insets => ({ startX, startY, endX, endY }), params: ["number", "number", "number"], returns: "domain:Insets" },
    floor: { fn: (a: number): number => Math.floor(a), params: [], returns: "number", monotone: ["up"], slopes: NUM_SLOPES.step },
    ceil: { fn: (a: number): number => Math.ceil(a), params: [], returns: "number", monotone: ["up"], slopes: NUM_SLOPES.step },
    // NUM.ROUND: a half goes up, so -2.5 gives -2. `roundHalfAway` gives the rounding of a spreadsheet.
    round: { fn: (a: number): number => Math.round(a), params: [], returns: "number", monotone: ["up"], slopes: NUM_SLOPES.step },
    gt: { fn: (a: number, b: number): boolean => a > b, params: ["number"], returns: "boolean" },
    gte: { fn: (a: number, b: number): boolean => a >= b, params: ["number"], returns: "boolean" },
    lt: { fn: (a: number, b: number): boolean => a < b, params: ["number"], returns: "boolean" },
    lte: { fn: (a: number, b: number): boolean => a <= b, params: ["number"], returns: "boolean" },
    eq: { fn: (a: number, b: number): boolean => a === b, laws: ["commutative"], params: ["number"], returns: "boolean" },
    // NUM.FLOOR-MOD: the remainder has the sign of the divisor.
    floorMod: {
      fn: (a: number, b: number): number => {
        const r = a % b;
        return r !== 0 && r < 0 !== b < 0 ? r + b : r;
      },
      params: ["number"],
      returns: "number",
      slopes: NUM_SLOPES.floorMod,
    },
    // NUM.ROUND-HALF-AWAY: a half goes away from zero, so -2.5 gives -3.
    roundHalfAway: { fn: (a: number): number => Math.sign(a) * Math.round(Math.abs(a)), params: [], returns: "number", monotone: ["up"], slopes: NUM_SLOPES.step },
  },
});

type BoolFn1 = (a: boolean) => boolean;
type BoolFn2 = (a: boolean, b: boolean) => boolean;

/** The ops of `BoolDomain`. */
export type BoolOps = {
  readonly and: FnOp<boolean, BoolFn2>;
  readonly or: FnOp<boolean, BoolFn2>;
  readonly xor: FnOp<boolean, BoolFn2>;
  readonly not: FnOp<boolean, BoolFn1>;
  readonly eq: FnOp<boolean, BoolFn2>;
};

/** The domain of booleans. For lazy logic, use the special forms `and`, `or` and `if` of the IR. */
export const BoolDomain: Domain<"Bool", boolean, BoolOps> = defineDomain<"Bool", boolean, BoolOps>({
  name: "Bool",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  is: (u: unknown): u is boolean => typeof u === "boolean",
  primitive: "boolean",
  show: (b: boolean): string => String(b),
  ops: {
    and: { fn: (a: boolean, b: boolean): boolean => a && b, laws: ["commutative", "associative", "idempotent"], identity: (): boolean => true, params: ["boolean"], returns: "boolean", monotone: ["up", "up"] },
    or: { fn: (a: boolean, b: boolean): boolean => a || b, laws: ["commutative", "associative", "idempotent"], identity: (): boolean => false, params: ["boolean"], returns: "boolean", monotone: ["up", "up"] },
    xor: { fn: (a: boolean, b: boolean): boolean => a !== b, laws: ["commutative", "associative"], identity: (): boolean => false, params: ["boolean"], returns: "boolean" },
    not: { fn: (a: boolean): boolean => !a, params: [], returns: "boolean", monotone: ["down"] },
    eq: { fn: (a: boolean, b: boolean): boolean => a === b, laws: ["commutative"], params: ["boolean"], returns: "boolean" },
  },
});

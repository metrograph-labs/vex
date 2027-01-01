/**
 * The structures of the domains, as data: the entry `@mark1russell7/vex-domains/structure`. For each domain, `TYPES` tells
 * which algebraic structures its ops are, which laws hold, and values that break a law that a reader can expect. `WITHOUT_STRUCTURE` gives each
 * other domain, with the reason.
 *
 * The field `laws` of an op is a different claim. It lets a reduction change its order, and it is a law of real numbers.
 * The float ops `add` and `multiply` round, so their associativity is exact only when no step rounds, for example for
 * small integers. The structures here tell the laws of the floats. The field `tolerances` gives the bound of each law that
 * only the rounding breaks.
 *
 * Each operation starts the op of the domain, as the interpreter does. An op can give a value that is not finite, and Vex
 * then gives `#NUM!`. Thus the carrier of an arithmetic op has these values too, and the op stays in its carrier.
 */
import { resolveOp, type AnyDomain } from "@mark1russell7/vex";
import { convertExact, kindOfQuantity, rationals, valueIn } from "@mark1russell7/quantity";
import type { BoundedLattice, Carrier, Codec, Commutative, CommutativeRing, Constant, Group, Json, Lattice, Lens, Magma, Mapping, Monad, Monoid, Order, Semigroup, Semilattice, UnitalMagma } from "@mark1russell7/structures/catalog";
import { Angle, AngleDomain } from "./angle.ts";
import { Color, ColorDomain, type ColorSpace } from "./color.ts";
import { DateDomain, LocalDate, MAX_DAYS } from "./date.ts";
import { InsetsDomain, type Insets } from "./insets.ts";
import { LiftedNDVectorDomain, NDVector, NDVectorDomain } from "./ndvector.ts";
import { QuantityDomain, type Quantity } from "./quantity.ts";
import { BoolDomain, NumDomain } from "./scalars.ts";
import type { AnyDomainStructures, DomainStructures, Draw, Operation, Tolerance } from "./structure-form.ts";
import { TextDomain } from "./text.ts";
import { Vec2, Vec2Domain } from "./vec2.ts";
import { Maybe, MaybeDomain } from "./wrappers.ts";
import { XYDomain, type XY } from "./xy.ts";

export type * from "./structure-form.ts";

/** The unit roundoff of a double: one step of `+` or `*` has a relative error of at most this number. */
const UNIT_ROUNDOFF = 2 ** -53;

/**
 * The bound of a law with two rounded steps on each side. Each side is within `2u + u²` of the exact result, so the two
 * sides are within `4u + 2u²`. The value `5u` also covers the rounding of the test.
 */
const TWO_STEPS: number = 5 * UNIT_ROUNDOFF;

/** The bound of a law of amounts. An op converts a unit and rounds the result to a decimal text, so it has more steps. */
const AMOUNT_STEPS: number = 2 ** -50;

/** This function gives op `name` of a domain as an operation. It finds the op as the interpreter does. */
function opOf<A, B = A, R = A>(domain: AnyDomain, name: string, symbol: string): Operation<A, B, R> {
  return {
    name,
    symbol,
    arity: 2,
    apply: (a: A, b: B): R => {
      const op = resolveOp(domain, a, name);
      if (op === undefined) throw new Error(`${domain.name} has no op "${name}"`);
      return op.call([b]) as R;
    },
  };
}

/** This function gives the identity that op `name` of a domain declares. */
function identityOf<T>(domain: AnyDomain, name: string, symbol: string): Constant<T> {
  const { identity } = domain.ops[name] as { readonly identity?: () => unknown };
  if (identity === undefined) throw new Error(`${domain.name}.${name} declares no identity`);
  return { name: `identity of ${name}`, symbol, arity: 0, value: identity() as T };
}

/**
 * This function gives a codec with one JSON form for each value. The decoder refuses a value that `read` does not know, a
 * value outside the carrier, and a second form of a value.
 */
function codecOf<T>(carrier: Carrier<T>, encode: (a: T) => Json, read: (json: unknown) => T | undefined, foreign: readonly unknown[]): Codec<T> {
  return {
    level: "codec",
    name: `${carrier.name} as JSON`,
    carrier,
    encode: { name: "encode", symbol: "encode", arity: 1, apply: encode },
    decode: {
      name: "decode",
      symbol: "decode",
      arity: 1,
      apply: (json: unknown) => {
        const value = read(json);
        const good = value !== undefined && carrier.contains(value) && JSON.stringify(encode(value)) === JSON.stringify(json);
        return good ? { tag: "ok", value } : { tag: "err", error: `this JSON is not a value of ${carrier.name}` };
      },
    },
    foreign,
    claims: { encodesToJson: true, decodesBack: true, refusesForeign: true },
  };
}

// ---- floats ----

const EDGES: readonly number[] = [0, -0, 1, -1, 0.1, 0.2, 0.3, Number.EPSILON, Number.MIN_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE];
const NOT_FINITE: readonly number[] = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

/** This function draws a finite float: an edge value, or up to 53 bits times a power of two. */
const drawFinite = (random: Draw): number => (random.chance(0.3) ? random.pick(EDGES) : random.int(-(2 ** 52), 2 ** 52) * 2 ** random.int(-1074, 971));
/** This function draws a float, also `NaN` and the two infinities. */
const drawDouble = (random: Draw): number => (random.chance(0.1) ? random.pick(NOT_FINITE) : drawFinite(random));
/** This function draws 0 or a float with a size from 2^-100 to 2^100. A sum or a product of three has no overflow and no underflow. */
const drawMiddle = (random: Draw): number => (random.chance(0.05) ? 0 : (random.chance(0.5) ? 1 : -1) * (1 + random.int(0, 2 ** 52 - 1) * 2 ** -52) * 2 ** random.int(-100, 99));

/** This function gives the text of a float. The two zeros have one text, because the ops of Vex do not tell them apart. */
const floatText = (n: number): string => String(n);
/** This function gives the JSON form of a float: a number, or a text for a value that JSON does not have. */
const floatJson = (n: number): number | string => (Number.isFinite(n) ? n + 0 : String(n));
/** This function reads the JSON form of a float. */
const readFloat = (json: unknown): number | undefined => {
  if (typeof json === "number") return json;
  return NOT_FINITE.find((n) => String(n) === json);
};

/** The facts of a domain whose values are a fixed list of floats. */
interface FloatParts<T> {
  readonly domain: AnyDomain;
  readonly name: string;
  readonly parts: (a: T) => ReadonlyMap<string, number>;
  readonly of: (parts: readonly number[]) => T;
  readonly count: number;
  readonly encode: (a: T) => Json;
  readonly read: (json: unknown) => T | undefined;
  readonly foreign: readonly unknown[];
}

/** This function gives the parts of a value by their names. */
const partsOf = (names: readonly string[], parts: readonly number[]): ReadonlyMap<string, number> => new Map(names.map((name, i) => [name, parts[i] as number]));

/** This function gives the text of the parts of a value. */
const showParts = (parts: ReadonlyMap<string, number>): string => `(${[...parts.values()].map(floatText).join(", ")})`;

/** This function gives the values that a domain accepts, also with parts that are not finite. */
function floats<T>({ domain, name, parts, of, count }: FloatParts<T>): Carrier<T> {
  const show = (a: T): string => showParts(parts(a));
  return {
    name,
    description: `each value that ${domain.name} accepts, also with a part that is not finite`,
    exact: false,
    equals: (a, b) => show(a) === show(b),
    contains: (a) => domain.is(a),
    sample: (random) => of(Array.from({ length: count }, () => drawDouble(random))),
    show,
  };
}

/** This function gives the values with finite parts: the values that pass the check `valid` of the domain. */
function finite<T>(all: Carrier<T>, { domain, of, count }: FloatParts<T>): Carrier<T> {
  return {
    ...all,
    name: `finite ${all.name}`,
    description: `each value of ${domain.name} with finite parts`,
    contains: (a) => domain.is(a) && domain.valid?.(a) === true,
    sample: (random) => of(Array.from({ length: count }, () => drawFinite(random))),
  };
}

const ROUNDS = "each step rounds";

/** This function gives a float op with an identity. Its refutation has 0.1, 0.2 and 0.3 in each part. */
function rounded<T>(facts: FloatParts<T>, carrier: Carrier<T>, op: string, symbol: string, note: string): Commutative<UnitalMagma<T>> {
  const all = (n: number): T => facts.of(Array.from({ length: facts.count }, () => n));
  return {
    level: "unital-magma",
    name: `${carrier.name} (${symbol})`,
    carrier,
    op: opOf(facts.domain, op, symbol),
    identity: identityOf(facts.domain, op, symbol === "+" ? "0" : "1"),
    claims: { closed: true, commutative: true, leftIdentity: true, rightIdentity: true },
    refuted: [{ law: "associative", arguments: [all(0.1), all(0.2), all(0.3)], note }],
  };
}

const ADD_NOTE = "(0.1 + 0.2) + 0.3 is 0.6000000000000001, and 0.1 + (0.2 + 0.3) is 0.6";
const MULTIPLY_NOTE = "(0.1 × 0.2) × 0.3 is 0.006000000000000001, and 0.1 × (0.2 × 0.3) is 0.006";

/** This function gives the bound of the add of a float domain. */
function addTolerance<T>({ domain, parts, of, count }: FloatParts<T>): Tolerance<T> {
  const sample = (random: Draw): T => of(Array.from({ length: count }, () => drawMiddle(random)));
  return { law: "associative", op: opOf(domain, "add", "+"), tolerance: TWO_STEPS, scale: "sum", parts, sample, note: ROUNDS };
}

/** This function gives the bounds of the multiplication of a float domain: its own law, and its law over the add. */
function multiplyTolerances<T>({ domain, parts, of, count }: FloatParts<T>): readonly Tolerance<T>[] {
  const sample = (random: Draw): T => of(Array.from({ length: count }, () => drawMiddle(random)));
  const common = { op: opOf<T>(domain, "multiply", "×"), tolerance: TWO_STEPS, parts, sample, note: ROUNDS };
  return [
    { ...common, law: "associative", scale: "product" },
    { ...common, law: "leftDistributive", over: opOf<T>(domain, "add", "+"), scale: "products" },
  ];
}

const SEMILATTICE = { closed: true, associative: true, commutative: true, idempotent: true } as const;
const LATTICE = { reflexive: true, antisymmetric: true, transitive: true, meetAgrees: true, joinAgrees: true, meetAbsorbs: true, joinAbsorbs: true, distributive: true } as const;

/** This function gives the lattice of `min` and `max`. A value is below another one when each part is. */
function lattice<T>(domain: AnyDomain, carrier: Carrier<T>, leq: Operation<T, T, boolean>, apart: readonly [T, T] | undefined): Lattice<T> {
  const side = (op: string, symbol: string): Semilattice<Semigroup<T>> => ({ level: "semigroup", name: `${carrier.name} (${op})`, carrier, op: opOf(domain, op, symbol), claims: SEMILATTICE });
  return {
    level: "lattice",
    name: `${carrier.name} (min, max)`,
    carrier,
    leq,
    meet: side("min", "∧"),
    join: side("max", "∨"),
    claims: apart === undefined ? { ...LATTICE, total: true } : LATTICE,
    ...(apart === undefined ? {} : { refuted: [{ law: "total", arguments: apart, note: "each value has one part that is larger" }] }),
  };
}

/** This function gives the order of each part. A part that is not there is 0. */
function eachPart<T>(parts: (a: T) => ReadonlyMap<string, number>): Operation<T, T, boolean> {
  return {
    name: "each part",
    symbol: "≤",
    arity: 2,
    apply: (a, b) => {
      const [low, high] = [parts(a), parts(b)];
      return [...low.keys(), ...high.keys()].every((name) => (low.get(name) ?? 0) <= (high.get(name) ?? 0));
    },
  };
}

/** This function reads a JSON list of `count` floats. */
const readList = (json: unknown, count: number): readonly number[] | undefined => {
  if (!Array.isArray(json) || json.length !== count) return undefined;
  const parts = json.map(readFloat);
  return parts.every((n) => n !== undefined) ? parts : undefined;
};

/** This function reads a JSON object with exactly the float fields `names`. */
const readFields = (json: unknown, names: readonly string[]): readonly number[] | undefined =>
  typeof json === "object" && json !== null && Object.keys(json).length === names.length
    ? readList(
        names.map((name) => (json as Readonly<Record<string, unknown>>)[name]),
        names.length,
      )
    : undefined;

/** This function applies `f` to a value that is present. */
const when = <A, B>(value: A | undefined, f: (a: A) => B): B | undefined => (value === undefined ? undefined : f(value));

// ---- the domains ----

const NUM: FloatParts<number> = {
  domain: NumDomain,
  name: "numbers",
  parts: (a) => partsOf(["value"], [a]),
  of: ([n]) => n as number,
  count: 1,
  encode: floatJson,
  read: readFloat,
  foreign: ["1", "nan", "", null, true, [1]],
};
const NUMBERS: Carrier<number> = floats(NUM);

const num: DomainStructures<number> = {
  name: NumDomain.name,
  domain: NUMBERS,
  codecs: [codecOf(NUMBERS, NUM.encode, NUM.read, NUM.foreign)],
  structures: [
    rounded(NUM, NUMBERS, "add", "+", ADD_NOTE),
    rounded(NUM, NUMBERS, "multiply", "×", MULTIPLY_NOTE),
    // The order is the op `lte` of the domain. NaN is not in the carrier, because it is not below itself.
    lattice(NumDomain, finite(NUMBERS, NUM), opOf<number, number, boolean>(NumDomain, "lte", "≤"), undefined),
  ],
  maps: [],
  tolerances: [addTolerance(NUM), ...multiplyTolerances(NUM)],
};

const BOOLEANS: Carrier<boolean> = {
  name: "booleans",
  description: "false and true",
  exact: true,
  equals: (a, b) => a === b,
  contains: (a) => BoolDomain.is(a),
  sample: (random) => random.chance(0.5),
  show: String,
  elements: [false, true],
};

/** This function gives an op of the booleans that is a commutative monoid. */
const boolMonoid = (op: string, symbol: string, identity: string): Commutative<Monoid<boolean>> => ({
  level: "monoid",
  name: `booleans (${op})`,
  carrier: BOOLEANS,
  op: opOf(BoolDomain, op, symbol),
  identity: identityOf(BoolDomain, op, identity),
  claims: { closed: true, associative: true, commutative: true, leftIdentity: true, rightIdentity: true },
});
/** This function adds the claim of idempotence. */
const settled = (monoid: Commutative<Monoid<boolean>>): Semilattice<Monoid<boolean>> => ({ ...monoid, claims: { ...monoid.claims, idempotent: true } });
const AND: Semilattice<Monoid<boolean>> = settled(boolMonoid("and", "∧", "true"));
const OR: Semilattice<Monoid<boolean>> = settled(boolMonoid("or", "∨", "false"));
const XOR_MONOID: Commutative<Monoid<boolean>> = boolMonoid("xor", "⊕", "false");
const XOR: Commutative<Group<boolean>> = {
  ...XOR_MONOID,
  level: "group",
  claims: { ...XOR_MONOID.claims, inverseClosed: true, leftInverse: true, rightInverse: true },
  inverse: { name: "itself", symbol: "·", arity: 1, apply: (a) => a },
};
const BOOLEAN_RING: CommutativeRing<boolean> = { level: "ring", name: "booleans (xor, and)", carrier: BOOLEANS, additive: XOR, multiplicative: AND, claims: { leftDistributive: true, rightDistributive: true } };
const BOOLEAN_LATTICE: BoundedLattice<boolean> = {
  level: "bounded-lattice",
  name: "booleans (and, or)",
  carrier: BOOLEANS,
  leq: { name: "implies", symbol: "≤", arity: 2, apply: (a, b) => !a || b },
  meet: AND,
  join: OR,
  claims: { ...LATTICE, total: true },
};

const bool: DomainStructures<boolean> = {
  name: BoolDomain.name,
  domain: BOOLEANS,
  codecs: [codecOf(BOOLEANS, (a) => a, (json) => (typeof json === "boolean" ? json : undefined), [0, 1, "true", null])],
  structures: [BOOLEAN_RING, BOOLEAN_LATTICE],
  maps: [],
  tolerances: [],
};

const TEXT_PIECES: readonly string[] = ["", "a", "b", "ab", " ", "é", "\u{1f600}", "\ud83d", "\ude00", "\0", '"', "\\"];
const TEXTS: Carrier<string> = {
  name: "texts",
  description: "each text, as a list of UTF-16 code units",
  exact: true,
  equals: (a, b) => a === b,
  contains: (a) => TextDomain.is(a),
  sample: (random) => Array.from({ length: random.int(0, 4) }, () => random.pick(TEXT_PIECES)).join(""),
  show: (a) => JSON.stringify(a),
};

const TEXT_CONCAT: Monoid<string> = {
  level: "monoid",
  name: "texts (concat)",
  carrier: TEXTS,
  op: opOf(TextDomain, "concat", "+"),
  // The op declares no identity, because `concat` also takes values that are not texts.
  identity: { name: "empty text", symbol: "ε", arity: 0, value: "" },
  claims: { closed: true, associative: true, leftIdentity: true, rightIdentity: true },
  refuted: [{ law: "commutative", arguments: ["a", "b"], note: "a before b is ab, and b before a is ba" }],
};

const text: DomainStructures<string> = {
  name: TextDomain.name,
  domain: TEXTS,
  codecs: [codecOf(TEXTS, (a) => a, (json) => (typeof json === "string" ? json : undefined), [1, null, true, ["a"]])],
  structures: [TEXT_CONCAT],
  maps: [],
  tolerances: [],
};

/** This function gives the structures of a 2D domain. */
function plane<T extends XY>(facts: FloatParts<T>): DomainStructures<T> {
  const all = floats(facts);
  return {
    name: facts.domain.name,
    domain: all,
    codecs: [codecOf(all, facts.encode, facts.read, facts.foreign)],
    structures: [
      rounded(facts, all, "add", "+", ADD_NOTE),
      rounded(facts, all, "multiply", "×", MULTIPLY_NOTE),
      lattice(facts.domain, finite(all, facts), eachPart(facts.parts), [facts.of([0, 1]), facts.of([1, 0])]),
    ],
    maps: [],
    tolerances: [addTolerance(facts), ...multiplyTolerances(facts)],
  };
}

const PLANE = {
  parts: (a: XY): ReadonlyMap<string, number> => partsOf(["x", "y"], [a.x, a.y]),
  count: 2,
  encode: (a: XY): Json => ({ x: floatJson(a.x), y: floatJson(a.y) }),
  foreign: [{ x: 1 }, { x: 1, y: "2" }, { x: 1, y: 2, z: 3 }, { y: 2, x: 1 }, [1, 2], null, 1],
};
const vec2: DomainStructures<Vec2> = plane<Vec2>({ ...PLANE, domain: Vec2Domain, name: "2D vectors", of: ([x, y]) => new Vec2(x as number, y as number), read: (json) => when(readFields(json, ["x", "y"]), ([x, y]) => new Vec2(x as number, y as number)) });
const xyOf = ([x, y]: readonly number[]): XY => ({ x: x as number, y: y as number });
const xy: DomainStructures<XY> = plane<XY>({ ...PLANE, domain: XYDomain, name: "plain 2D vectors", of: xyOf, read: (json) => when(readFields(json, ["x", "y"]), xyOf) });

/** This function gives the structures of a float domain that has only an add. */
function onlyAdd<T>(facts: FloatParts<T>, domain: Carrier<T> = floats(facts)): DomainStructures<T> {
  return {
    name: facts.domain.name,
    domain,
    codecs: [codecOf(domain, facts.encode, facts.read, facts.foreign)],
    structures: [rounded(facts, domain, "add", "+", ADD_NOTE)],
    maps: [],
    tolerances: [addTolerance(facts)],
  };
}

const SIDES = ["startX", "startY", "endX", "endY"] as const;
const insetsOf = ([startX, startY, endX, endY]: readonly number[]): Insets => ({ startX: startX as number, startY: startY as number, endX: endX as number, endY: endY as number });
const insets: DomainStructures<Insets> = onlyAdd({
  domain: InsetsDomain,
  name: "insets",
  parts: (a) => partsOf(SIDES, SIDES.map((side) => a[side])),
  of: insetsOf,
  count: 4,
  encode: (a) => Object.fromEntries(SIDES.map((side) => [side, floatJson(a[side])])),
  read: (json) => when(readFields(json, SIDES), insetsOf),
  foreign: [{ startX: 1 }, { startX: 1, startY: 2, endX: 3, endY: "4" }, [1, 2, 3, 4], null],
});

// ---- angles ----

const ANGLE: FloatParts<Angle> = {
  domain: AngleDomain,
  name: "angles",
  parts: (a) => partsOf(["radians"], [a.radians]),
  of: ([radians]) => new Angle(radians as number),
  count: 1,
  encode: (a) => floatJson(a.radians),
  read: (json) => when(readFloat(json), (radians) => new Angle(radians)),
  foreign: ["1 rad", null, [1]],
};
/** Each angle, also an angle that is not finite. */
export const ANGLES: Carrier<Angle> = floats(ANGLE);
/** The way of an angle to JSON and back: the number of radians. */
export const ANGLE_JSON: Codec<Angle> = codecOf(ANGLES, ANGLE.encode, ANGLE.read, ANGLE.foreign);
/** The add of angles as numbers: a full turn is not the zero angle here. */
export const ANGLE_ADD: Commutative<UnitalMagma<Angle>> = rounded(ANGLE, ANGLES, "add", "+", ADD_NOTE);

const addAngles: Operation<Angle, Angle, Angle> = opOf(AngleDomain, "add", "+");
const normalizeAngle = (a: Angle): Angle => resolveOp(AngleDomain, a, "normalize")?.call([]) as Angle;
/** The add on the circle: the add of two angles, and then the same angle in the range from -π to π. */
const turn: Operation<Angle, Angle, Angle> = { name: "add, then normalize", symbol: "⊕", arity: 2, apply: (a, b) => normalizeAngle(addAngles.apply(a, b)) };
const turnBack: Mapping<Angle, Angle> = { name: "the opposite turn", symbol: "-", arity: 1, apply: (a) => normalizeAngle(new Angle(-a.radians)) };

/** One angle for each point of the circle, in the range from -π (included) to π (not included). */
export const TURNS: Carrier<Angle> = {
  ...ANGLES,
  name: "turns",
  description: "the angles from -π (included) to π (not included): one angle for each point of the circle",
  contains: (a) => AngleDomain.is(a) && a.radians >= -Math.PI && a.radians < Math.PI,
  sample: (random) => new Angle(random.chance(0.2) ? random.pick([0, -Math.PI, Math.PI / 2, -Math.PI / 2, 0.1, 0.2, 0.3]) : (random.int(-(2 ** 52), 2 ** 52 - 1) / 2 ** 52) * Math.PI),
};
/** The add on the circle for floats. It rounds, so it is not associative. `TURN_TOLERANCE` bounds the difference. */
export const TURN_ADD: Commutative<UnitalMagma<Angle>> = {
  level: "unital-magma",
  name: "turns (⊕)",
  carrier: TURNS,
  op: turn,
  identity: identityOf(AngleDomain, "add", "0"),
  claims: { closed: true, commutative: true, leftIdentity: true, rightIdentity: true },
  refuted: [{ law: "associative", arguments: [0.1, 0.2, 0.3].map((n) => new Angle(n)), note: ADD_NOTE }],
};
/**
 * The bound of the associativity on the circle. The parts are the coordinates of the point on the unit circle, so -π and an
 * angle near π are near. Each side has two adds and two normalizations, and each of their steps rounds a number below 16.
 */
export const TURN_TOLERANCE: Tolerance<Angle> = {
  law: "associative",
  op: turn,
  tolerance: 2 ** -45,
  scale: "one",
  parts: (a) => partsOf(["cos", "sin"], [Math.cos(a.radians), Math.sin(a.radians)]),
  sample: TURNS.sample,
  note: ROUNDS,
};

/** The count of the directions of `CIRCLE`. */
const DIRECTIONS: number = 2 ** 16;
/** The number of radians between two directions of `CIRCLE`. */
const STEP: number = (2 * Math.PI) / DIRECTIONS;
/**
 * The tolerance of `CIRCLE` in radians: half the step between two directions. Two angles on the circle count as the same
 * direction when the same direction of `CIRCLE` is the nearest one.
 */
export const CIRCLE_TOLERANCE: number = STEP / 2;
/** This function gives direction `k`, for `k` from `-DIRECTIONS / 2`. */
const direction = (k: number): Angle => new Angle(k * STEP);
/** This function gives the direction nearest to an angle on the circle. An angle near π is near -π. */
const nearest = (a: Angle): Angle => {
  const k = Math.round(a.radians / STEP);
  return direction(k === DIRECTIONS / 2 ? -k : k);
};
/** The directions of `CIRCLE`: 65536 angles with equal steps on the circle. */
export const CIRCLE_DIRECTIONS: Carrier<Angle> = {
  ...TURNS,
  name: "directions",
  description: `${DIRECTIONS} angles with equal steps on the circle, from -π (included) to π (not included)`,
  exact: true,
  contains: (a) => TURNS.contains(a) && nearest(a).radians === a.radians,
  sample: (random) => direction(random.chance(0.2) ? random.pick([0, 1, -1, DIRECTIONS / 4, -DIRECTIONS / 2, DIRECTIONS / 2 - 1]) : random.int(-DIRECTIONS / 2, DIRECTIONS / 2 - 1)),
};
/**
 * The group of the angles on the circle. Its operation is the add on the circle, and then the nearest direction. Thus the
 * laws hold exactly, and `CIRCLE_TOLERANCE` is the largest distance from an angle to its direction.
 */
export const CIRCLE: Commutative<Group<Angle>> = {
  level: "group",
  name: "directions (⊕)",
  carrier: CIRCLE_DIRECTIONS,
  op: { ...turn, name: "add, then normalize, then the nearest direction", apply: (a, b) => nearest(turn.apply(a, b)) },
  identity: identityOf(AngleDomain, "add", "0"),
  inverse: { ...turnBack, apply: (a) => nearest(turnBack.apply(a)) },
  claims: { closed: true, associative: true, commutative: true, leftIdentity: true, rightIdentity: true, inverseClosed: true, leftInverse: true, rightInverse: true },
};

const angle: DomainStructures<Angle> = {
  name: AngleDomain.name,
  domain: ANGLES,
  codecs: [ANGLE_JSON],
  structures: [ANGLE_ADD, TURN_ADD, CIRCLE],
  maps: [],
  tolerances: [addTolerance(ANGLE), TURN_TOLERANCE],
};

// ---- colors ----

/** This function makes a color. It moves the alpha into the range from 0 to 1. */
const colorOf = ([r, g, b, a]: readonly number[]): Color => new Color(r as number, g as number, b as number, Math.min(1, Math.abs(a as number)));
const COLOR: FloatParts<Color> = {
  domain: ColorDomain,
  name: "colors",
  parts: (a) => partsOf(["r", "g", "b", "a"], a.toArray()),
  of: colorOf,
  count: 4,
  encode: (a) => a.toArray().map(floatJson),
  read: (json) => when(readList(json, 4), ([r, g, b, a]) => new Color(r as number, g as number, b as number, a as number)),
  foreign: [[1, 2, 3], [1, 2, 3, 2], [1, 2, 3, -1], "#ffffff", null],
};
const drawAlpha = (random: Draw): number => random.pick([0, 0.25, 0.1, 1]);
/** The colors with an alpha from 0 to 1. A channel has no range. */
export const COLORS: Carrier<Color> = {
  ...floats(COLOR),
  // The add keeps the larger alpha, and its identity has the alpha 0. Thus an alpha below 0 breaks the identity.
  description: "the colors with an alpha from 0 to 1, also with a channel that is not finite",
  contains: (a) => ColorDomain.is(a) && a.a >= 0 && a.a <= 1,
  sample: (random) => new Color(drawDouble(random), drawDouble(random), drawDouble(random), drawAlpha(random)),
};
/** The way of a color to JSON and back: the list of the three channels and the alpha. */
export const COLOR_JSON: Codec<Color> = codecOf(COLORS, COLOR.encode, COLOR.read, COLOR.foreign);
/** The add of colors: the sum of each channel, and the larger alpha. */
export const COLOR_ADD: Commutative<UnitalMagma<Color>> = rounded(COLOR, COLORS, "add", "+", ADD_NOTE);

const inRange = (n: number): boolean => n >= 0 && n <= 255;
const drawChannel = (random: Draw): number => (random.chance(0.5) ? random.int(0, 255) : random.int(0, 2 ** 52) * 2 ** -52 * 255);
/** The colors that a screen can show: each channel is from 0 to 255. */
export const SCREEN_COLORS: Carrier<Color> = {
  ...COLORS,
  name: "screen colors",
  description: "the colors with each channel from 0 to 255 and an alpha from 0 to 1",
  contains: (a) => COLORS.contains(a) && inRange(a.r) && inRange(a.g) && inRange(a.b),
  sample: (random) => new Color(drawChannel(random), drawChannel(random), drawChannel(random), drawAlpha(random)),
};

/** This function gives the op `mix` of the domain with a fixed weight, in a color space. */
function mixAt(weight: number, space: ColorSpace): Operation<Color, Color, Color> {
  const apply = (a: Color, b: Color): Color => resolveOp(ColorDomain, a, "mix")?.call([b, weight, space]) as Color;
  return { name: `mix at ${weight} in ${space}`, symbol: "◐", arity: 2, apply };
}

/** The laws of the mix of two colors in one color space. */
export interface ColorMix {
  /** The mix at the weight 1/4, with each channel kept from 0 to 255. A mix of a color with itself is the same color. */
  readonly quarter: Magma<Color>;
  /** The weight 0 gives the first color. The laws of a lens state it: a color that a mix sets is the color that a read gives. */
  readonly start: Lens<Color, Color>;
  /** The weight 1 gives the second color. The laws of a lens state it in the same way. */
  readonly end: Lens<Color, Color>;
}

/** This function gives the lens whose change is a mix: a read gives the color that the mix sets. */
const mixLens = (op: Operation<Color, Color, Color>, set: (old: Color, next: Color) => Color): Lens<Color, Color> => ({
  level: "lens",
  name: `colors (${op.name})`,
  carrier: COLORS,
  focus: COLORS,
  get: { name: "the color", symbol: "·", arity: 1, apply: (a) => a },
  set: { ...op, apply: set },
  claims: { setClosed: true, getOfSet: true, setOfGet: true, setOfSet: true },
});

/** This function gives the laws of the mix in the color space `space`. */
function mixIn(space: ColorSpace): ColorMix {
  const quarter = mixAt(0.25, space);
  const [start, end] = [mixAt(0, space), mixAt(1, space)];
  const [black, white, red] = [new Color(0, 0, 0), new Color(255, 255, 255), new Color(255, 0, 0)];
  return {
    quarter: {
      level: "magma",
      name: `screen colors (${quarter.name})`,
      carrier: SCREEN_COLORS,
      op: { ...quarter, apply: (a, b) => resolveOp(ColorDomain, quarter.apply(a, b), "clamp")?.call([0, 255]) as Color },
      claims: { closed: true, idempotent: true },
      refuted: [
        { law: "commutative", arguments: [black, white], note: "the first color has the weight 3/4" },
        { law: "associative", arguments: [black, white, red], note: "the last color has the weight 1/4 or 1/16" },
      ],
    },
    start: mixLens(start, (old, next) => start.apply(next, old)),
    end: mixLens(end, (old, next) => end.apply(old, next)),
  };
}

/** The laws of the mix of colors, by the name of the color space. */
export const COLOR_MIXES: Readonly<Record<ColorSpace, ColorMix>> = { srgb: mixIn("srgb"), "srgb-linear": mixIn("srgb-linear"), oklab: mixIn("oklab") };

const color: DomainStructures<Color> = {
  name: ColorDomain.name,
  domain: COLORS,
  codecs: [COLOR_JSON],
  structures: [COLOR_ADD, ...Object.values(COLOR_MIXES).flatMap(({ quarter, start, end }) => [quarter, start, end])],
  maps: [],
  tolerances: [addTolerance(COLOR)],
};

/** The names in the samples. An object inherits `toString`, so this name finds a read that is not of an own field. */
const NAMES: readonly string[] = ["a", "b", "c", "toString"];
/** An op loses a component with this name, because it writes the name of the prototype. So the carrier does not have it. */
const LOST_NAME = "__proto__";
/** This function gives the components that are not 0, in the order of their names. */
const nonZero = (a: NDVector): readonly (readonly [string, number])[] => [...a.keys()].toSorted().flatMap((name) => (a.get(name) === 0 ? [] : [[name, a.get(name)] as const]));
/** This function draws a vector with some of the names. */
const drawVector = (random: Draw, draw: (random: Draw) => number): NDVector => NDVector.of(NAMES.filter(() => random.chance(0.7)).map((name) => [name, draw(random)] as const));

/** This function gives the text of a vector with named components. */
const showVector = (a: NDVector): string => `{${nonZero(a).map(([key, n]) => `${JSON.stringify(key)}: ${floatText(n)}`).join(", ")}}`;

/** This function gives the structures of a domain of vectors with named components. */
function named(domain: AnyDomain, name: string): DomainStructures<NDVector> {
  const all: Carrier<NDVector> = {
    name,
    description: `the vectors with named components, also with a part that is not finite. A component that is not there counts as 0. No component has the name ${LOST_NAME}`,
    exact: false,
    equals: (a, b) => showVector(a) === showVector(b),
    contains: (a) => domain.is(a) && !a.keys().includes(LOST_NAME),
    sample: (random) => drawVector(random, drawDouble),
    show: showVector,
  };
  const facts: FloatParts<NDVector> = {
    domain,
    name,
    parts: (a) => new Map(nonZero(a)),
    of: (parts) => NDVector.of(NAMES.map((key, i) => [key, parts[i] as number] as const)),
    count: NAMES.length,
    encode: (a) => nonZero(a).map(([key, n]) => [key, floatJson(n)]),
    read: (json) => {
      if (!Array.isArray(json)) return undefined;
      const entries = json.map((entry: unknown) => (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" ? when(readFloat(entry[1]), (n) => [entry[0] as string, n] as const) : undefined));
      return entries.every((entry) => entry !== undefined) ? NDVector.of(entries) : undefined;
    },
    foreign: [[[LOST_NAME, 1]], [["a", 0]], [["b", 1], ["a", 1]], [["a", "1"]], [["a"]], { a: 1 }, null],
  };
  const { identity: _identity, ...product } = rounded(facts, all, "add", "+", ADD_NOTE);
  const valid: Carrier<NDVector> = { ...all, name: `finite ${name}`, description: "the vectors with finite components", contains: (a) => all.contains(a) && domain.valid?.(a) === true, sample: (random) => drawVector(random, drawFinite) };
  const firstNonZero: Monoid<NDVector> = {
    level: "monoid",
    name: `${name} (first that is not 0)`,
    carrier: all,
    op: opOf(domain, "mergePreferNonZero", "▷"),
    // The op declares no identity, and the vector with no component is one.
    identity: { name: "no component", symbol: "{}", arity: 0, value: NDVector.zero() },
    claims: { closed: true, associative: true, idempotent: true, leftIdentity: true, rightIdentity: true },
    refuted: [{ law: "commutative", arguments: [NDVector.of([["a", 1]]), NDVector.of([["a", 2]])], note: "the first vector wins" }],
  };
  return {
    name: domain.name,
    domain: all,
    codecs: [codecOf(all, facts.encode, facts.read, facts.foreign)],
    structures: [
      rounded(facts, all, "add", "+", ADD_NOTE),
      // The multiplication has no identity: a vector of ones needs each name.
      { ...product, level: "magma", name: `${name} (×)`, op: opOf(domain, "multiply", "×"), claims: { closed: true, commutative: true }, refuted: [{ law: "associative", arguments: [0.1, 0.2, 0.3].map((n) => facts.of(NAMES.map(() => n))), note: MULTIPLY_NOTE }] },
      lattice(domain, valid, eachPart(facts.parts), [NDVector.of([["a", 1]]), NDVector.of([["b", 1]])]),
      firstNonZero,
    ],
    maps: [],
    tolerances: [addTolerance(facts), ...multiplyTolerances(facts)],
  };
}

const DATES: Carrier<LocalDate> = {
  name: "dates",
  description: "the days within the limit of DateDomain",
  exact: true,
  equals: (a, b) => a.eq(b),
  contains: (a) => DateDomain.is(a) && DateDomain.valid?.(a) === true,
  sample: (random) => new LocalDate(random.chance(0.2) ? random.pick([0, 1, -1, MAX_DAYS, -MAX_DAYS]) : random.int(-MAX_DAYS, MAX_DAYS)),
  show: String,
};
const DATE_ORDER: Order<LocalDate> = {
  level: "order",
  name: "dates (≤)",
  carrier: DATES,
  leq: opOf<LocalDate, LocalDate, boolean>(DateDomain, "lte", "≤"),
  claims: { reflexive: true, antisymmetric: true, transitive: true, total: true },
};
const date: DomainStructures<LocalDate> = {
  name: DateDomain.name,
  domain: DATES,
  codecs: [codecOf(DATES, String, (json) => (typeof json === "string" ? LocalDate.parse(json) : undefined), ["2026-02-30", "2026-1-1", " 2026-01-01", "", 1, null])],
  structures: [DATE_ORDER],
  maps: [],
  tolerances: [],
};

const LENGTH_UNITS: readonly string[] = ["mm", "cm", "m", "km", "in", "ft"];
const drawLength = (random: Draw, draw: (random: Draw) => number): Quantity => ({ value: draw(random), unit: random.pick(LENGTH_UNITS) });
const LENGTHS: Carrier<Quantity> = {
  name: "lengths",
  description: "the finite lengths, each in its unit. Two amounts of different kinds have no order, so one kind is the carrier",
  exact: false,
  equals: opOf<Quantity, Quantity, boolean>(QuantityDomain, "eq", "=").apply,
  contains: (a) => QuantityDomain.is(a) && Number.isFinite(a.value) && kindOfQuantity(a) === "length",
  sample: (random) => drawLength(random, drawFinite),
  // The exact amount in meters: 1 cm and 10 mm have one text.
  show: (a) => `${rationals.toString(convertExact(rationals.fromNumber(a.value), a.unit, "m"))} m`,
};
/** This function gives a law of amounts that holds only within `AMOUNT_STEPS`. */
const lengthTolerance = (law: "associative" | "commutative", op: string, symbol: string, note: string): Tolerance<Quantity> => ({
  law,
  op: opOf(QuantityDomain, op, symbol),
  tolerance: AMOUNT_STEPS,
  scale: "sum",
  parts: (a) => partsOf(["m"], [valueIn(a, "m")]),
  sample: (random) => drawLength(random, drawMiddle),
  note,
});
const LENGTH_ORDER: Order<Quantity> = {
  level: "order",
  name: "lengths (≤)",
  carrier: LENGTHS,
  leq: opOf<Quantity, Quantity, boolean>(QuantityDomain, "lte", "≤"),
  claims: { reflexive: true, antisymmetric: true, transitive: true, total: true },
};
const TO_THE_UNIT = "the result is in the unit of the first amount, and the conversion rounds";
const quantity: DomainStructures<Quantity> = {
  name: QuantityDomain.name,
  domain: LENGTHS,
  codecs: [
    codecOf(
      LENGTHS,
      (a) => ({ value: floatJson(a.value), unit: a.unit }),
      (json) => (QuantityDomain.is(json) ? json : undefined),
      [{ value: 1, unit: "kg" }, { value: 1, unit: "no unit" }, { value: "1", unit: "m" }, { value: 1 }, { unit: "m", value: 1 }, "1 m", 1, null],
    ),
  ],
  structures: [LENGTH_ORDER],
  maps: [],
  tolerances: [
    lengthTolerance("associative", "add", "+", TO_THE_UNIT),
    lengthTolerance("commutative", "add", "+", TO_THE_UNIT),
    ...["min", "max"].flatMap((op) => [lengthTolerance("associative", op, op, TO_THE_UNIT), lengthTolerance("commutative", op, op, TO_THE_UNIT)]),
  ],
};

type MaybeNumber = Maybe<unknown>;
const maybeText = (a: MaybeNumber): string => (a.isTop() ? `top ${floatText(a.valueOr(0) as number)}` : "bottom");
const MAYBE_NUMBERS: Carrier<MaybeNumber> = {
  name: "maybe a number",
  description: "a number that is there, or no value",
  exact: false,
  equals: (a, b) => maybeText(a) === maybeText(b),
  contains: (a) => MaybeDomain.is(a) && (a.isBottom() || typeof a.valueOr(undefined) === "number"),
  sample: (random) => (random.chance(0.2) ? Maybe.bottom() : Maybe.top(drawDouble(random))),
  show: maybeText,
};
const MAYBE_CHAIN: Monad<MaybeNumber, number> = {
  level: "monad",
  name: "maybe a number (chain)",
  carrier: MAYBE_NUMBERS,
  element: NUMBERS,
  map: opOf<MaybeNumber, (n: number) => number, MaybeNumber>(MaybeDomain, "map", "map"),
  of: { name: "top", symbol: "top", arity: 1, apply: (n) => Maybe.top(n) },
  flatMap: opOf<MaybeNumber, (n: number) => MaybeNumber, MaybeNumber>(MaybeDomain, "chain", "≫="),
  functions: [
    { name: "double", symbol: "×2", arity: 1, apply: (n) => n * 2 },
    { name: "sine", symbol: "sin", arity: 1, apply: Math.sin },
  ],
  arrows: [
    { name: "positive only", symbol: "n > 0", arity: 1, apply: (n) => (n > 0 ? Maybe.top(n) : Maybe.bottom()) },
    { name: "the inverse", symbol: "1/n", arity: 1, apply: (n) => (n === 0 ? Maybe.bottom() : Maybe.top(1 / n)) },
  ],
  claims: { mapIdentity: true, mapComposition: true, unitLeft: true, unitRight: true, flatMapAssociative: true, mapAgrees: true },
};
const maybe: DomainStructures<MaybeNumber> = {
  name: MaybeDomain.name,
  domain: MAYBE_NUMBERS,
  codecs: [codecOf(MAYBE_NUMBERS, (a) => (a.isTop() ? { top: floatJson(a.valueOr(0) as number) } : null), (json) => (json === null ? Maybe.bottom() : when(readFields(json, ["top"]), ([n]) => Maybe.top(n))), [1, {}, { top: null }, { top: "1" }, { bottom: 1 }])],
  structures: [MAYBE_CHAIN],
  maps: [],
  tolerances: [],
};

/** The structures of each domain that has one. A test examines each claim, each refutation and each tolerance. */
export const TYPES: readonly AnyDomainStructures[] = [num, bool, text, vec2, xy, insets, angle, color, named(NDVectorDomain, "named vectors"), named(LiftedNDVectorDomain, "lifted named vectors"), date, quantity, maybe];

/** The domains with no structure, each with its reason. */
export const WITHOUT_STRUCTURE: readonly { readonly name: string; readonly reason: string }[] = [
  { name: "NumRecord", reason: "its one op makes an NDVector, and NDVector has the structures" },
  { name: "Digraph", reason: "each op reads one graph, and no op combines two graphs" },
  { name: "Json", reason: "each op reads one value, and no op combines two values" },
  { name: "Fn", reason: "its one op starts a function, and a function has no equality that a test can examine" },
];

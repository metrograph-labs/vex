import { defineDomain, type Domain, type FnOp, type MadeSize, type OpTable, type SizeRule, type VexList } from "@mark1russell7/vex";
import { isPlainObject } from "@mark1russell7/optional/read";
import { markOf } from "./mark.ts";

/**
 * This function makes a vector from the pairs of a name and a number. `Object.fromEntries` defines an own field for each
 * name, and an assignment of the name `__proto__` defines none (NDVEC.NAMES).
 */
const fromPairs = <K extends string>(pairs: Iterable<readonly [K, number]>): NDVector<K> => new NDVector(Object.fromEntries(pairs) as Record<K, number>);

/**
 * This function gives the names in the argument of `pick` or `withKeys`: an array or a list of Vex, whose items are texts
 * (NDVEC.NAMES). A text is not a list of its characters, so it throws, as each other value does.
 */
function namesOf<K extends string>(op: string, names: readonly K[]): readonly K[] {
  const list = names as unknown as VexList | null | undefined;
  const items: readonly unknown[] | undefined = Array.isArray(names) ? names : list?.kind === "vex.list" ? list.items.map((item) => (item.result.ok ? item.result.value : undefined)) : undefined;
  if (items?.every((name) => typeof name === "string") !== true) throw new TypeError(`"${op}" needs a list of names, and each name is a text`);
  return items as readonly K[];
}

/**
 * An immutable vector with named components. The type parameter `K` is the set of component names. Ops that
 * combine two vectors use the union of their names, and a missing component counts as 0. The constructor
 * keeps each number, also a number that is not finite: the domain check reports such a value as `#NUM!`.
 */
export class NDVector<K extends string = string> {
  /** The components: name to number. */
  readonly c: Readonly<Record<K, number>>;

  constructor(c: Readonly<Record<K, number>>) {
    this.c = Object.freeze({ ...c });
  }

  /** This function makes a vector from name and value pairs. */
  static of<K extends string>(entries: readonly (readonly [K, number])[]): NDVector<K> {
    return fromPairs(entries);
  }
  /** This function makes the zero vector over the names `keys`. */
  static zero<K extends string>(keys: readonly K[] = []): NDVector<K> {
    return NDVector.of(keys.map((k) => [k, 0] as const));
  }

  /** The names of the components. */
  keys(): readonly K[] {
    return Object.keys(this.c) as K[];
  }
  /** The value of a component, or 0 if the vector does not have it. */
  get(k: string): number {
    return Object.hasOwn(this.c, k) ? Number((this.c as Readonly<Record<string, number>>)[k]) : 0;
  }
  set<K2 extends string>(k: K2, v: number): NDVector<K | K2> {
    return new NDVector({ ...this.c, [k]: v } as Record<K | K2, number>);
  }
  map(f: (name: K, v: number) => number): NDVector<K> {
    return fromPairs(this.keys().map((k) => [k, f(k, this.get(k))] as const));
  }
  /**
   * The vector with only the names in `keys`, an array or a list of Vex. A zero component is dropped, unless `keepZeros`
   * is true.
   */
  pick<K2 extends K>(keys: readonly K2[], keepZeros = false): NDVector<K2> {
    const pairs = namesOf("pick", keys).map((k) => [k, this.get(k)] as const);
    return fromPairs(keepZeros ? pairs : pairs.filter(([, v]) => v !== 0));
  }
  /** The vector with the names in `keys` added. `keys` is an array or a list of Vex. A new component is 0. */
  withKeys<K2 extends string>(keys: readonly K2[]): NDVector<K | K2> {
    return fromPairs([...new Set<K | K2>([...this.keys(), ...namesOf("withKeys", keys)])].map((k) => [k, this.get(k)] as const));
  }
  #combine<K2 extends string>(o: NDVector<K2>, f: (a: number, b: number) => number): NDVector<K | K2> {
    return fromPairs([...new Set<K | K2>([...this.keys(), ...o.keys()])].map((k) => [k, f(this.get(k), o.get(k))] as const));
  }
  add<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => a + b);
  }
  subtract<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => a - b);
  }
  /** The component-wise product. */
  multiply<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => a * b);
  }
  /** The component-wise minimum. A component that one vector does not have counts as 0. */
  min<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => Math.min(a, b));
  }
  /** The component-wise maximum. A component that one vector does not have counts as 0. */
  max<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => Math.max(a, b));
  }
  /** Of each component, the value of this vector if it is not 0, else the value of `o`. */
  mergePreferNonZero<K2 extends string>(o: NDVector<K2>): NDVector<K | K2> {
    return this.#combine(o, (a, b) => (a !== 0 ? a : b));
  }
  scale(k: number): NDVector<K> {
    return this.map((_n, v) => v * k);
  }
  clamp(lo: number, hi: number): NDVector<K> {
    return this.map((_n, v) => Math.min(hi, Math.max(lo, v)));
  }
  dot(o: NDVector): number {
    let s = 0;
    for (const k of new Set<string>([...this.keys(), ...o.keys()])) s += this.get(k) * o.get(k);
    return s;
  }
  /**
   * The L2 length. The square of a large or a small component leaves the range of a double. Then the sum reads each
   * component as a part of the largest one, so the length is right as `length` of `Vec2` is (NDVEC.LENGTH).
   */
  length(): number {
    const sum = this.keys().reduce((s, k) => s + this.get(k) ** 2, 0);
    if (sum > SQUARES_FROM && sum < Number.POSITIVE_INFINITY) return Math.sqrt(sum);
    const top = this.normInf();
    // The zero vector has no part to read, and a component that is not finite gives a length that is not finite.
    if (top === 0 || !Number.isFinite(top)) return top;
    return top * Math.sqrt(this.keys().reduce((s, k) => s + (this.get(k) / top) ** 2, 0));
  }
  /** The L1 norm. */
  norm1(): number {
    return this.keys().reduce((s, k) => s + Math.abs(this.get(k)), 0);
  }
  /** The largest absolute component. */
  normInf(): number {
    return this.keys().reduce((m, k) => Math.max(m, Math.abs(this.get(k))), 0);
  }
  /** True if the two vectors have the same number at each name. A component that one vector does not have counts as 0. */
  eq(o: NDVector): boolean {
    const keys = new Set<string>([...this.keys(), ...o.keys()]);
    for (const k of keys) if (this.get(k) !== o.get(k)) return false;
    return true;
  }
  /** @deprecated since 0.28.0. Use `eq`. Version 0.30.0 removes `equals` (EQ.NAME). */
  equals(o: NDVector): boolean {
    return this.eq(o);
  }
  /** True if each component is a finite number. */
  isFinite(): boolean {
    return this.keys().every((k) => Number.isFinite(this.get(k)));
  }
  toJSON(): Readonly<Record<K, number>> {
    return { ...this.c };
  }
  toString(): string {
    return `NDVector(${JSON.stringify(this.c)})`;
  }
}

/** A sum of squares above this number has lost no part that counts: a square that became 0 is below 2^-1074. */
const SQUARES_FROM = 1e-280;

type NDOpNames =
  | "add" | "subtract" | "multiply" | "min" | "max" | "mergePreferNonZero" | "scale" | "clamp" | "dot" | "length" | "norm1" | "normInf"
  | "eq" | "equals" | "pick" | "withKeys" | "get" | "set";

/** The ops of `NDVectorDomain`. No op lifts numbers. */
export type NDVectorOps = OpTable<NDVector, NDOpNames>;

/** The ops of `LiftedNDVectorDomain`. */
export type LiftedNDVectorOps = OpTable<NDVector, NDOpNames, "add" | "subtract" | "multiply" | "dot">;

/** The size rule of an op whose result has the keys of both vectors, each key one time (LOOP.SIZE.OPS). */
const KEYS = { size: [1, 1], union: true } as const satisfies SizeRule;

/** The size rule of an op that lifts a number to the vector `{ scalar: n }`: the keys of both, and maybe one key more. */
const LIFTED = { size: [1, 1], union: true, constant: true } as const satisfies SizeRule;

/** The size of a vector with the keys of both vectors (WORK.OP). Each component is an item. */
const bothKeys = (v: NDVector, o: NDVector): MadeSize => ({ items: v.keys().length + o.keys().length });

/** The size of a vector with the keys of one vector (WORK.OP). */
const sameKeys = (v: NDVector): MadeSize => ({ items: v.keys().length });

/** The number of the names in the argument of `pick` and `withKeys` (WORK.OP). Another value makes no vector: the op gives an error. */
const namesIn = (names: unknown): number => (Array.isArray(names) ? names : ((names as VexList | null | undefined)?.items ?? [])).length;

const ndOps = {
  add: { laws: ["commutative", "associative"], identity: (): NDVector => NDVector.zero(), params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  subtract: { params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  multiply: { laws: ["commutative", "associative"], params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  min: { laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  max: { laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  mergePreferNonZero: { laws: ["associative", "idempotent"], params: ["domain"], returns: "domain", size: KEYS, makes: bothKeys },
  scale: { params: ["number"], returns: "domain", size: { size: [1, 0] }, makes: sameKeys },
  clamp: { params: ["number", "number"], returns: "domain", size: { size: [1, 0, 0] }, makes: sameKeys },
  dot: { laws: ["commutative"], params: ["domain"], returns: "number", size: "scalar" },
  length: { params: [], returns: "number", size: "scalar" },
  norm1: { params: [], returns: "number", size: "scalar" },
  normInf: { params: [], returns: "number", size: "scalar" },
  eq: { laws: ["commutative"], params: ["domain"], returns: "boolean", size: "scalar" },
  // EQ.NAME: the earlier name of `eq`.
  equals: { laws: ["commutative"], params: ["domain"], returns: "boolean", size: "scalar" },
  pick: { params: ["any", "boolean"], returns: "domain", optional: 1, size: { size: [1, 1, 0], union: true }, makes: (_v: NDVector, names: readonly string[]): MadeSize => ({ items: namesIn(names) }) },
  withKeys: { params: ["any"], returns: "domain", size: KEYS, makes: (v: NDVector, names: readonly string[]): MadeSize => ({ items: v.keys().length + namesIn(names) }) },
  get: { params: ["string"], returns: "number", size: "scalar" },
  set: { params: ["string", "number"], returns: "domain", size: { size: [1, 1, 0], union: true }, makes: (v: NDVector): MadeSize => ({ items: v.keys().length + 1 }) },
} as const satisfies NDVectorOps;

/** The test for the values of `NDVector`, also of another copy of this package (DOMAIN.COPIES). */
const isNDVector = markOf(NDVector, "NDVector");

/**
 * The parts that the two domains of vectors with names share. Thus a program with a vector as a literal value has a JSON
 * form with each of them.
 */
const ndValues = {
  is: isNDVector,
  valid: (v: NDVector): boolean => v.isFinite(),
  show: (v: NDVector): string => v.toString(),
  encode: (v: NDVector): unknown => v.toJSON(),
  decode: (u: unknown): NDVector => {
    // VEC.DECODE: the class reads each component with `Number`, so null and the text "5" need a check here.
    if (!isNumRecord(u)) throw new TypeError("a vector is an object whose values are finite numbers");
    return new NDVector(u);
  },
};

/** The domain of named-component vectors. A number argument is an error here: use `LiftedNDVectorDomain` to lift. */
export const NDVectorDomain: Domain<"NDVector", NDVector, NDVectorOps> = defineDomain<"NDVector", NDVector, NDVectorOps>({ name: "NDVector", ...ndValues, ops: ndOps });

/**
 * The domain of named-component vectors with scalar lifting. A number argument of `add`, `subtract`,
 * `multiply` or `dot` becomes the vector `{ scalar: n }`. Use this domain or `NDVectorDomain`, and not the two in one
 * program. The two accept the same values, so the first one in the list wins for each op and each codec.
 */
export const LiftedNDVectorDomain: Domain<"NDVector(lifted)", NDVector, LiftedNDVectorOps> = defineDomain<"NDVector(lifted)", NDVector, LiftedNDVectorOps>({
  name: "NDVector(lifted)",
  ...ndValues,
  fromScalar: (n: number): NDVector => new NDVector({ scalar: n }),
  ops: {
    ...ndOps,
    add: { ...ndOps.add, liftScalar: true, size: LIFTED },
    subtract: { ...ndOps.subtract, liftScalar: true, size: LIFTED },
    multiply: { ...ndOps.multiply, liftScalar: true, size: LIFTED },
    dot: { ...ndOps.dot, liftScalar: true },
  },
});

/** A plain record whose values are finite numbers. */
export type NumRecord = Readonly<Record<string, number>>;

/** The ops of `NumRecordDomain`. */
export type NumRecordOps = {
  readonly toNDVector: FnOp<NumRecord, (r: NumRecord) => NDVector>;
};

// Number.isFinite gives false for each value that is not a number.
const isNumRecord = (u: unknown): u is NumRecord => isPlainObject(u) && Object.values(u).every((v) => Number.isFinite(v));

/** The domain of plain number records. Its op `toNDVector` builds a vector from fields, for example from `rec()`. */
export const NumRecordDomain: Domain<"NumRecord", NumRecord, NumRecordOps> = defineDomain<"NumRecord", NumRecord, NumRecordOps>({
  name: "NumRecord",
  is: isNumRecord,
  ops: {
    toNDVector: { fn: (r: NumRecord): NDVector => new NDVector(r), params: [], returns: "domain:NDVector", size: { size: [1] }, makes: (r: NumRecord): MadeSize => ({ items: Object.keys(r).length }) },
  },
});

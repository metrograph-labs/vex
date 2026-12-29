/**
 * The form of the structures of the domains, as types. It is the form of a type library of the package
 * `@mark1russell7/structures`, entry `/catalog`. The fields, the levels and the names of the laws are the same. That
 * package is not on npm, so the types are here, and no test compares the two forms. One field is new: `tolerances`, the laws that hold for floats only within a bound.
 */

/** The seeded source of the samples. `Random` of `@mark1russell7/rigor-generators` has these functions. */
export interface Draw {
  readonly int: (min: number, max: number) => number;
  readonly chance: (p: number) => boolean;
  readonly pick: <T>(items: readonly T[]) => T;
}

/** A set of values: its equality, its members, its seeded samples and the text of a value. */
export interface Carrier<T> {
  readonly name: string;
  readonly description: string;
  /** The equality has no tolerance. */
  readonly exact: true;
  readonly equals: (a: T, b: T) => boolean;
  readonly contains: (a: T) => boolean;
  readonly sample: (random: Draw) => T;
  /** Two values have the same text only when they are equal. */
  readonly show: (a: T) => string;
  /** Each member of a small finite set. */
  readonly elements?: readonly T[];
}

/** One value of a carrier with a name, for example an identity. */
export interface Constant<T> {
  readonly name: string;
  readonly symbol: string;
  readonly arity: 0;
  readonly value: T;
}

/** A function of one value. */
export interface Mapping<A, B> {
  readonly name: string;
  readonly symbol: string;
  readonly arity: 1;
  readonly apply: (a: A) => B;
}

/** A function of two values. The `name` of an operation is the name of the op of the domain. */
export interface Binary<A, B, R> {
  readonly name: string;
  readonly symbol: string;
  readonly arity: 2;
  readonly apply: (a: A, b: B) => R;
}

/** The laws of one operation. */
export type OperationLaw = "closed" | "associative" | "commutative" | "idempotent" | "leftIdentity" | "rightIdentity" | "inverseClosed" | "leftInverse" | "rightInverse";
/** The laws of a ring. */
export type RingLaw = "leftDistributive" | "rightDistributive";
/** The laws of an order and of a lattice. */
export type OrderLaw = "reflexive" | "antisymmetric" | "transitive" | "total" | "meetAgrees" | "joinAgrees" | "meetAbsorbs" | "joinAbsorbs" | "distributive";
/** The laws of a monad. */
export type MonadLaw = "mapIdentity" | "mapComposition" | "unitLeft" | "unitRight" | "flatMapAssociative" | "mapAgrees";
/** The laws of a codec. */
export type CodecLaw = "encodesToJson" | "decodesBack" | "refusesForeign";

/** The laws that a structure claims. A law that does not hold is not a claim. */
export type Claims<L extends string> = { readonly [K in L]?: true };

/** A law that does not hold, with the values that break it. A law with no claim and no refutation tells nothing. */
export interface Refutation<T, L extends string> {
  readonly law: L;
  readonly arguments: readonly T[];
  readonly note: string;
}

/** One operation of a domain and its laws. */
export interface OperationStructure<T> {
  readonly level: "magma" | "unital-magma" | "semigroup" | "monoid" | "group";
  readonly name: string;
  readonly carrier: Carrier<T>;
  readonly op: Binary<T, T, T>;
  readonly identity?: Constant<T>;
  readonly inverse?: Mapping<T, T>;
  readonly claims: Claims<OperationLaw>;
  readonly refuted?: readonly Refutation<T, OperationLaw>[];
}

/** Two operations of a domain that are a ring. */
export interface RingStructure<T> {
  readonly level: "ring";
  readonly name: string;
  readonly carrier: Carrier<T>;
  readonly additive: OperationStructure<T>;
  readonly multiplicative: OperationStructure<T>;
  readonly claims: Claims<RingLaw>;
}

/** An order of the values. A lattice also has a meet and a join. */
export interface OrderStructure<T> {
  readonly level: "order" | "lattice" | "bounded-lattice";
  readonly name: string;
  readonly carrier: Carrier<T>;
  readonly leq: Binary<T, T, boolean>;
  readonly meet?: OperationStructure<T>;
  readonly join?: OperationStructure<T>;
  readonly claims: Claims<OrderLaw>;
  readonly refuted?: readonly Refutation<T, OrderLaw>[];
}

/** A container of one value with `map`, `of` and `flatMap`. */
export interface MonadStructure<C, A> {
  readonly level: "monad";
  readonly name: string;
  readonly carrier: Carrier<C>;
  readonly element: Carrier<A>;
  readonly map: Binary<C, (a: A) => A, C>;
  readonly of: Mapping<A, C>;
  readonly flatMap: Binary<C, (a: A) => C, C>;
  /** The functions of the law tests. */
  readonly functions: readonly Mapping<A, A>[];
  readonly arrows: readonly Mapping<A, C>[];
  readonly claims: Claims<MonadLaw>;
}

/** The result of a decoder. */
export type Decoded<T> = { readonly tag: "ok"; readonly value: T } | { readonly tag: "err"; readonly error: string };

/** The way of a value to JSON and back. */
export interface CodecStructure<T> {
  readonly level: "codec";
  readonly name: string;
  readonly carrier: Carrier<T>;
  readonly encode: Mapping<T, unknown>;
  readonly decode: Mapping<unknown, Decoded<T>>;
  /** Values that the decoder refuses. */
  readonly foreign: readonly unknown[];
  readonly claims: Claims<CodecLaw>;
}

/** A structure of a domain. */
export type Structure<T> = OperationStructure<T> | RingStructure<T> | OrderStructure<T> | MonadStructure<T, number>;

/**
 * A law that holds only within a bound, because each step rounds. The bound is relative. For each part of the two results,
 * the difference is at most `tolerance` times the scale of that part of the arguments.
 */
export interface Tolerance<T> {
  readonly law: "associative" | "commutative" | "leftDistributive";
  readonly op: Binary<T, T, T>;
  /** The add of the law `leftDistributive`: `op` is the multiplication. */
  readonly over?: Binary<T, T, T>;
  readonly tolerance: number;
  /**
   * The scale of a part: the sum of the absolute values of the arguments, the absolute value of their product, or
   * `|a * b| + |a * c|`.
   */
  readonly scale: "sum" | "product" | "products";
  /** The numbers of a value, by the name of the part. A part that is not there is 0. Each part has the bound. */
  readonly parts: (a: T) => ReadonlyMap<string, number>;
  /** The values that the claim covers: no step overflows, and no product underflows. */
  readonly sample: (random: Draw) => T;
  readonly note: string;
}

/** The structures of one domain. `name` is the name of the domain. */
export interface DomainStructures<T> {
  readonly name: string;
  readonly domain: Carrier<T>;
  readonly codecs: readonly CodecStructure<T>[];
  readonly structures: readonly Structure<T>[];
  readonly maps: readonly [];
  readonly tolerances: readonly Tolerance<T>[];
}

/** The structures of a domain with any value type. */
// oxlint-disable-next-line typescript/no-explicit-any -- a list of domains with different value types needs `any`: an operation is contravariant in the value type.
export type AnyDomainStructures = DomainStructures<any>;

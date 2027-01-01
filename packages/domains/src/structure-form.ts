/**
 * The form of the structures of the domains, as types. It is the form of a type library of `@mark1russell7/structures`,
 * entry `/catalog`, and the types come from that package. One field is new: `tolerances`, the laws that hold for floats
 * only within a bound.
 */
import type { Carrier, TypeForm } from "@mark1russell7/structures/catalog";

/** The seeded source of the samples. */
export type Draw = Parameters<Carrier<unknown>["sample"]>[0];

/** A function of two values. The `name` of an operation is the name of the op of the domain. */
export interface Operation<A, B, R> {
  readonly name: string;
  readonly symbol: string;
  readonly arity: 2;
  readonly apply: (a: A, b: B) => R;
}

/**
 * A law that holds only within a bound, because each step rounds. For each part of the two results, the difference is at
 * most `tolerance` times the scale of that part of the arguments.
 */
export interface Tolerance<T> {
  readonly law: "associative" | "commutative" | "leftDistributive";
  readonly op: Operation<T, T, T>;
  /** The add of the law `leftDistributive`: `op` is the multiplication. */
  readonly over?: Operation<T, T, T>;
  readonly tolerance: number;
  /**
   * The scale of a part: the sum of the absolute values of the arguments, the absolute value of their product, or
   * `|a * b| + |a * c|`. The scale `one` is the number 1, so the bound does not change with the arguments.
   */
  readonly scale: "sum" | "product" | "products" | "one";
  /** The numbers of a value, by the name of the part. A part that is not there is 0. Each part has the bound. */
  readonly parts: (a: T) => ReadonlyMap<string, number>;
  /** The values that the claim covers: no step overflows, and no product underflows. */
  readonly sample: (random: Draw) => T;
  readonly note: string;
}

/** The structures of one domain. `name` is the name of the domain. */
export interface DomainStructures<T> extends TypeForm<T> {
  readonly tolerances: readonly Tolerance<T>[];
}

/** The structures of a domain with any value type. */
// oxlint-disable-next-line typescript/no-explicit-any -- a list of domains with different value types needs `any`: an operation is contravariant in the value type.
export type AnyDomainStructures = DomainStructures<any>;

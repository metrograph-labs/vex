import { defineDomain, type Domain, type OpTable } from "@mark1russell7/vex";
import { markOf } from "./mark.ts";

/**
 * A wrapper around a function. Its op `invoke` calls the function. It shows how a domain can hold behavior.
 *
 * @deprecated since 0.28.0. It is an example, and no program of the package uses it. Version 0.30.0 removes it. Define a
 * domain of your own with `defineDomain`.
 */
export class Fn {
  readonly fn: (...args: never[]) => unknown;

  constructor(fn: (...args: never[]) => unknown) {
    this.fn = fn;
  }
  invoke(...args: readonly unknown[]): unknown {
    return (this.fn as (...a: readonly unknown[]) => unknown)(...args);
  }
}

/** The test for the values of `Fn`, also of another copy of this package (DOMAIN.COPIES). */
const isFn = markOf(Fn, "Fn");

/**
 * The ops of `FnDomain`.
 *
 * @deprecated since 0.28.0. Version 0.30.0 removes it with `Fn`.
 */
export type FnOps = OpTable<Fn, "invoke">;

/**
 * The domain of function wrappers.
 *
 * @deprecated since 0.28.0. Version 0.30.0 removes it with `Fn`.
 */
export const FnDomain: Domain<"Fn", Fn, FnOps> = defineDomain<"Fn", Fn, FnOps>({
  name: "Fn",
  is: isFn,
  // LOOP.SIZE.OPS: `invoke` calls a function of the value, so it has no size rule. CALL.COUNT: the function can take each number of arguments, so the op
  // declares no parameters.
  ops: { invoke: {} },
});

/**
 * A value that is there (`top`) or not there (`bottom`). It shows a domain whose ops take functions. A Vex
 * program can also hold this state in its own errors, so most programs do not need this domain.
 *
 * @deprecated since 0.28.0. Use `Optional` of `@mark1russell7/optional`, the home of optional values. Version 0.30.0
 * removes `Maybe`.
 */
export class Maybe<T> {
  readonly #has: boolean;
  readonly #value: T | undefined;

  private constructor(has: boolean, value: T | undefined) {
    this.#has = has;
    this.#value = value;
  }
  static top<T>(value: T): Maybe<T> {
    return new Maybe<T>(true, value);
  }
  static bottom<T = never>(): Maybe<T> {
    return new Maybe<T>(false, undefined);
  }
  isTop(): boolean {
    return this.#has;
  }
  isBottom(): boolean {
    return !this.#has;
  }
  map<U>(f: (value: T) => U): Maybe<U> {
    return this.#has ? Maybe.top(f(this.#value as T)) : Maybe.bottom<U>();
  }
  chain<U>(f: (value: T) => Maybe<U>): Maybe<U> {
    return this.#has ? f(this.#value as T) : Maybe.bottom<U>();
  }
  valueOr<U>(fallback: U): T | U {
    return this.#has ? (this.#value as T) : fallback;
  }
}

/** The test for the values of `Maybe`, also of another copy of this package (DOMAIN.COPIES). */
const isMaybe = markOf(Maybe, "Maybe");

/**
 * The ops of `MaybeDomain`.
 *
 * @deprecated since 0.28.0. Version 0.30.0 removes it with `Maybe`.
 */
export type MaybeOps = OpTable<Maybe<unknown>, "isTop" | "isBottom" | "map" | "chain" | "valueOr">;

/**
 * The domain of `Maybe` values.
 *
 * @deprecated since 0.28.0. Version 0.30.0 removes it with `Maybe`.
 */
export const MaybeDomain: Domain<"Maybe", Maybe<unknown>, MaybeOps> = defineDomain<"Maybe", Maybe<unknown>, MaybeOps>({
  name: "Maybe",
  is: isMaybe,
  // LOOP.SIZE.OPS: `map` and `chain` call a function of the value, so they have no size rule. WORK.OP: `valueOr` gives a
  // value that is there already.
  ops: { isTop: { params: [], size: "scalar" }, isBottom: { params: [], size: "scalar" }, map: { params: ["any"] }, chain: { params: ["any"] }, valueOr: { params: ["any"], size: { size: [1, 1] }, makes: "none" } },
});

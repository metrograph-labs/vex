import type { Monoid as FamilyMonoid } from "@mark1russell7/structures";
import type { AnyDomain } from "./domain.ts";
import { vexError, type VexError } from "./errors.ts";
import { evaluateExpr, type FreeFn } from "./evaluate.ts";
import { app, lit, v } from "./ir.ts";
import { vexList, type ListItem } from "./list.ts";
import { fail, none, ok, toOptional, type Optional, type Result } from "./result.ts";
import { space as spaces, type Space } from "./space.ts";

/**
 * A monoid: an associative `combine` with an identity element `empty`. It is the `Monoid` of the family
 * (`@mark1russell7/structures`), so `fold` takes each monoid of that package. The import is a type import only: the
 * build copies the type into the declarations, so the package has no runtime dependency.
 */
export type Monoid<M> = FamilyMonoid<M>;

/**
 * A monoid with the earlier name of its function, `concat`.
 *
 * @deprecated since 0.22.0. Use {@link Monoid}, which has the name `combine`. `fold` accepts the two forms. Version 0.30.0
 * removes this form, and the name `concat` of each entry of `monoids`.
 */
export interface ConcatMonoid<M> {
  readonly empty: M;
  readonly concat: (a: M, b: M) => M;
}

/** This function gives a monoid with its function under the two names, so a reader of `concat` keeps its result. */
const both = <M>(empty: M, combine: (a: M, b: M) => M): Monoid<M> & ConcatMonoid<M> => ({ empty, combine, concat: combine });

/** Standard monoids. Each one has its function as `combine`, and as `concat` for code that uses the earlier name. */
export const monoids: {
  readonly sum: Monoid<number> & ConcatMonoid<number>;
  readonly product: Monoid<number> & ConcatMonoid<number>;
  readonly all: Monoid<boolean> & ConcatMonoid<boolean>;
  readonly any: Monoid<boolean> & ConcatMonoid<boolean>;
} = {
  sum: both(0, (a, b) => a + b),
  product: both(1, (a, b) => a * b),
  all: both(true, (a, b) => a && b),
  any: both(false, (a, b) => a || b),
};

/** One item of a traversal: the start key and the result there. */
export interface TraversalItem<K extends string, T> {
  readonly key: K;
  readonly result: Result<T>;
}

/**
 * A traversal: the results of one program at each start key. The reductions skip error items by default.
 * After `strict()`, an error item makes the reduction that error.
 */
export interface Traversal<K extends string, T> {
  readonly items: readonly TraversalItem<K, T>[];
  /** This method gives a traversal whose reductions fail on the first error item. */
  strict(): Traversal<K, T>;
  /** This method gives the result at one key. */
  get(k: K): Optional<T>;
  /** The values of the items without errors. */
  values(): readonly T[];
  /** The keys of the items without errors. */
  keys(): readonly K[];
  /** The errors of the items with errors. */
  errors(): readonly VexError[];
  count(): Optional<number>;
  sum(this: Traversal<K, number>): Optional<number>;
  mean(this: Traversal<K, number>): Optional<number>;
  min(this: Traversal<K, number>): Optional<number>;
  max(this: Traversal<K, number>): Optional<number>;
  any(this: Traversal<K, boolean>): Optional<boolean>;
  all(this: Traversal<K, boolean>): Optional<boolean>;
  none(this: Traversal<K, boolean>): Optional<boolean>;
  /** This method folds the values with a domain op, from the left. */
  reduce(op: string): Optional<T>;
  /** This method gives the result of a reduction, with its error. */
  reduceResult(op: "count" | "sum" | "mean" | "min" | "max" | "any" | "all" | "none" | "reduce", reduceOp?: string): Result<unknown>;
  /** This method maps each value with `f`. If `f` throws, the item has the error `#CALC!`. */
  map<U>(f: (value: T, key: K) => U): Traversal<K, U>;
  /** This method folds the values with a monoid, from the left. */
  fold<M>(monoid: Monoid<M> | ConcatMonoid<M>, f: (value: T) => M): M;
}

interface TraversalEnv {
  readonly domains: readonly AnyDomain[];
  readonly options?: { readonly fns?: Readonly<Record<string, FreeFn>> };
}

const EMPTY_SPACE: Space = spaces.record({ $: {} });

const opt = <U>(r: Result<unknown>): Optional<U> => toOptional(r as Result<U>);

/** This function makes a traversal from items. */
export function traversal<K extends string, T>(items: readonly TraversalItem<K, T>[], env: TraversalEnv, isStrict = false): Traversal<K, T> {
  const reduce = (op: string, reduceOp?: string): Result<unknown> => {
    const list = vexList(items as readonly ListItem[]);
    const args = [v("$list"), ...(reduceOp === undefined ? [] : [lit(reduceOp)]), ...(isStrict ? [lit({ strict: true })] : [])];
    return evaluateExpr(app(op, ...args), {
      space: EMPTY_SPACE,
      origin: "$",
      domains: env.domains,
      vars: { $list: list },
    });
  };
  const t: Traversal<K, T> = {
    items,
    strict: () => traversal(items, env, true),
    get: (k) => {
      const item = items.find((it) => it.key === k);
      return item === undefined ? none() : toOptional(item.result);
    },
    values: () => items.flatMap((it) => (it.result.ok ? [it.result.value] : [])),
    keys: () => items.flatMap((it) => (it.result.ok ? [it.key] : [])),
    errors: () => items.flatMap((it) => (it.result.ok ? [] : [it.result.error])),
    count: () => opt(reduce("count")),
    sum: () => opt(reduce("sum")),
    mean: () => opt(reduce("mean")),
    min: () => opt(reduce("min")),
    max: () => opt(reduce("max")),
    any: () => opt(reduce("any")),
    all: () => opt(reduce("all")),
    none: () => opt(reduce("none")),
    reduce: (op) => opt(reduce("reduce", op)),
    reduceResult: (op, reduceOp) => reduce(op, reduceOp),
    map: <U>(f: (value: T, key: K) => U): Traversal<K, U> =>
      traversal(
        items.map((it): TraversalItem<K, U> => {
          if (!it.result.ok) return { key: it.key, result: it.result };
          try {
            return { key: it.key, result: ok(f(it.result.value, it.key)) };
          } catch (thrown) {
            return { key: it.key, result: fail(vexError("threw", "the map function threw an exception", { thrown, focus: it.key })) };
          }
        }),
        env,
        isStrict,
      ),
    fold: <M>(monoid: Monoid<M> | ConcatMonoid<M>, f: (value: T) => M): M =>
      t.values().reduce((acc, x) => ("combine" in monoid ? monoid.combine(acc, f(x)) : monoid.concat(acc, f(x))), monoid.empty),
  };
  return t;
}

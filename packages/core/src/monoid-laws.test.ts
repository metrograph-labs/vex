/**
 * The monoid laws of each aggregation of the core, with `checkMonoid` of `@mark1russell7/structures`. An aggregation is
 * an entry of `monoids`, or a reduction of a traversal. To combine two values, a reduction reads a traversal with these
 * two items. Its identity is the result for a traversal with no items.
 */
import type { Monoid as FamilyMonoid } from "@mark1russell7/structures";
import { allMonoid, anyMonoid, maxMonoid, minMonoid, productMonoid, stringMonoid, sumMonoid } from "@mark1russell7/structures";
import { checkMonoid, type Arbitrary, type LawReport } from "@mark1russell7/structures/laws";
import { describe, expect, expectTypeOf, it } from "vitest";
import { vexError } from "./errors.ts";
import { fail, none, ok, some, type Optional } from "./result.ts";
import { monoids, traversal, type ConcatMonoid, type Monoid, type Traversal, type TraversalItem } from "./traversal.ts";

/** Small integers. Their sums and products are exact, so the associativity of the doubles holds with no tolerance. */
const INTEGERS: Arbitrary<number> = { sample: (random) => random.int(-1000, 1000) };
const BOOLEANS: Arbitrary<boolean> = { sample: (random) => random.int(0, 1) === 1, elements: [true, false] };

/** The values of `of`, and the empty optional. */
const optionalOf = <T>(of: Arbitrary<T>): Arbitrary<Optional<T>> => ({
  sample: (random) => (random.int(0, 4) === 0 ? none() : some(of.sample(random))),
  ...(of.elements === undefined ? {} : { elements: [none<T>(), ...of.elements.map((x) => some(x))] }),
});
/** The values of `of`, each in an optional. */
const someOf = <T>(of: Arbitrary<T>): Arbitrary<Optional<T>> => ({
  sample: (random) => some(of.sample(random)),
  ...(of.elements === undefined ? {} : { elements: of.elements.map((x) => some(x)) }),
});

/** This function makes the traversal of the values. An empty optional is an error item, and the reductions skip it. */
const over = <T>(...values: readonly Optional<T>[]): Traversal<string, T> =>
  traversal(
    values.map((x, i): TraversalItem<string, T> => ({ key: String(i), result: x.tag === "some" ? ok(x.value) : fail(vexError("missing-field", "no value")) })),
    { domains: [] },
  );

/** This function gives the monoid of a reduction. */
const monoidOf = <T>(reduce: (t: Traversal<string, T>) => Optional<T>): Monoid<Optional<T>> => ({ empty: reduce(over<T>()), combine: (a, b) => reduce(over(a, b)) });

describe("the monoid of the family", () => {
  it("is the type Monoid of the core, in the two directions", () => {
    expectTypeOf<Monoid<number>>().toEqualTypeOf<FamilyMonoid<number>>();
    expectTypeOf<ConcatMonoid<number>>().not.toExtend<FamilyMonoid<number>>();
  });

  it("is an input of fold", () => {
    const numbers = over(some(2), none<number>(), some(5));
    expect([sumMonoid, productMonoid, minMonoid, maxMonoid].map((monoid) => numbers.fold(monoid, (x) => x))).toEqual([7, 10, 2, 5]);
    expect([allMonoid, anyMonoid].map((monoid) => numbers.fold(monoid, (x) => x > 2))).toEqual([false, true]);
    expect(numbers.fold(stringMonoid, String)).toBe("25");
  });
});

/** This function gives each law that fails, with the name of the aggregation and the first values that break it. */
const broken = (reports: readonly LawReport[]): readonly string[] => reports.flatMap((r) => (r.failure === null ? [] : [`${r.path} ${r.law}: ${r.failure.join(", ")}`]));

/** This function gives the names of the laws that a monoid of optional numbers breaks. */
const brokenLaws = (monoid: Monoid<Optional<number>>): readonly string[] => checkMonoid(monoid, someOf(INTEGERS)).flatMap((r) => (r.failure === null ? [] : [r.law]));

// The type needs a row for each entry of `monoids`, so a new monoid with no law check is a type error.
const STANDARD: { readonly [K in keyof typeof monoids]: readonly LawReport[] } = {
  sum: checkMonoid(monoids.sum, INTEGERS, { name: "sum", commutative: true }),
  product: checkMonoid(monoids.product, { sample: (random) => random.int(-100, 100) }, { name: "product", commutative: true }),
  all: checkMonoid(monoids.all, BOOLEANS, { name: "all", commutative: true, idempotent: true }),
  any: checkMonoid(monoids.any, BOOLEANS, { name: "any", commutative: true, idempotent: true }),
};

describe("the monoid laws of each aggregation", () => {
  it.each(Object.entries(STANDARD))("monoids.%s", (_name, reports) => {
    expect(broken(reports)).toEqual([]);
  });

  // A sum of no items is 0, and a minimum of no items is the empty optional. Thus only `min` and `max` have that value.
  it.each([
    ["sum", checkMonoid(monoidOf<number>((t) => t.sum()), someOf(INTEGERS), { name: "sum", commutative: true })],
    ["min", checkMonoid(monoidOf<number>((t) => t.min()), optionalOf(INTEGERS), { name: "min", commutative: true, idempotent: true })],
    ["max", checkMonoid(monoidOf<number>((t) => t.max()), optionalOf(INTEGERS), { name: "max", commutative: true, idempotent: true })],
    ["all", checkMonoid(monoidOf<boolean>((t) => t.all()), someOf(BOOLEANS), { name: "all", commutative: true, idempotent: true })],
    ["any", checkMonoid(monoidOf<boolean>((t) => t.any()), someOf(BOOLEANS), { name: "any", commutative: true, idempotent: true })],
  ] as const)("the reduction %s of a traversal", (_name, reports) => {
    expect(broken(reports)).toEqual([]);
  });

  it("the check finds an aggregation that is not a monoid", () => {
    // The mean of two means is not the mean of all values, and a mean of no items has no value.
    expect(brokenLaws(monoidOf<number>((t) => t.mean()))).toEqual(["associative"]);
    expect(brokenLaws({ ...monoidOf<number>((t) => t.sum()), empty: some(1) })).toEqual(["leftIdentity", "rightIdentity"]);
  });
});

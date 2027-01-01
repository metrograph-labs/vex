/**
 * The monoid laws of each aggregation of the core, with `checkMonoid` of `@mark1russell7/structures`. An aggregation is
 * an entry of `monoids`, or a reduction of a traversal. To combine two values, a reduction reads a traversal with these
 * two items. Its identity is the result for a traversal with no items.
 */
import type { Monoid as FamilyMonoid } from "@mark1russell7/structures";
import { allMonoid, anyMonoid, maxMonoid, minMonoid, productMonoid, stringMonoid, sumMonoid } from "@mark1russell7/structures";
import { checkMonoid, type Arbitrary, type LawReport } from "@mark1russell7/structures/laws";
import type { LawName } from "@mark1russell7/structures/catalog";
import { describe, expect, expectTypeOf, it } from "vitest";
import { vexError } from "./errors.ts";
import { fail, none, ok, some, type Optional } from "./result.ts";
import { Pt, PtDomain } from "./test-support.ts";
import { monoids, traversal, type ConcatMonoid, type Monoid, type Traversal, type TraversalItem } from "./traversal.ts";

/** Small integers. Their sums and products are exact, so the associativity of the doubles holds with no tolerance. */
const INTEGERS: Arbitrary<number> = { sample: (random) => random.int(-1000, 1000) };
const BOOLEANS: Arbitrary<boolean> = { sample: (random) => random.int(0, 1) === 1, elements: [true, false] };

/** Points with small integer coordinates: the values of a domain op with an identity. */
const POINTS: Arbitrary<Pt> = { sample: (random) => new Pt(random.int(-1000, 1000), random.int(-1000, 1000)), equals: (a, b) => a.x === b.x && a.y === b.y };

/** The values of `of`, and the empty optional. */
const optionalOf = <T>(of: Arbitrary<T>): Arbitrary<Optional<T>> => ({
  sample: (random) => (random.int(0, 4) === 0 ? none() : some(of.sample(random))),
  ...(of.elements === undefined ? {} : { elements: [none<T>(), ...of.elements.map((x) => some(x))] }),
});
/** The values of `of`, each in an optional. */
const someOf = <T>(of: Arbitrary<T>): Arbitrary<Optional<T>> => ({
  sample: (random) => some(of.sample(random)),
  ...(of.equals === undefined ? {} : { equals: (a: Optional<T>, b: Optional<T>) => a.tag === "some" && b.tag === "some" && of.equals?.(a.value, b.value) === true }),
  ...(of.elements === undefined ? {} : { elements: of.elements.map((x) => some(x)) }),
});

/** This function makes the traversal of the values. An empty optional is an error item, and the reductions skip it. */
const over = <T>(...values: readonly Optional<T>[]): Traversal<string, T> =>
  traversal(
    values.map((x, i): TraversalItem<string, T> => ({ key: String(i), result: x.tag === "some" ? ok(x.value) : fail(vexError("missing-field", "no value")) })),
    { domains: [PtDomain] },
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

/**
 * The reductions of a traversal: each method that gives one optional value of all items. `get` reads one item, and `fold`
 * takes the monoid of its caller, so they have no row.
 */
type Reduction = Exclude<{ [K in keyof Traversal<string, unknown>]: Traversal<string, unknown>[K] extends (...args: never[]) => Optional<unknown> ? K : never }[keyof Traversal<string, unknown>], "get" | "fold">;

/** A law check, and the laws that the aggregation breaks. An aggregation that is a monoid breaks no law. */
interface Row {
  readonly check: () => readonly LawReport[];
  readonly breaks: readonly LawName[];
}

const COMMUTES = { commutative: true };
const SETTLES = { commutative: true, idempotent: true };

// The types of the two tables need a row for each aggregation, so a new one with no law check is a type error. Each check
// is a function that the test starts, so the mutation lane sees which test runs the code.
const STANDARD: { readonly [K in keyof typeof monoids]: Row } = {
  sum: { check: () => checkMonoid(monoids.sum, INTEGERS, COMMUTES), breaks: [] },
  product: { check: () => checkMonoid(monoids.product, { sample: (random) => random.int(-100, 100) }, COMMUTES), breaks: [] },
  all: { check: () => checkMonoid(monoids.all, BOOLEANS, SETTLES), breaks: [] },
  any: { check: () => checkMonoid(monoids.any, BOOLEANS, SETTLES), breaks: [] },
};

// A sum of no items is 0, and a minimum of no items is the empty optional. Thus only `min` and `max` have that value.
const REDUCTIONS: { readonly [K in Reduction]: Row } = {
  sum: { check: () => checkMonoid(monoidOf<number>((t) => t.sum()), someOf(INTEGERS), COMMUTES), breaks: [] },
  min: { check: () => checkMonoid(monoidOf<number>((t) => t.min()), optionalOf(INTEGERS), SETTLES), breaks: [] },
  max: { check: () => checkMonoid(monoidOf<number>((t) => t.max()), optionalOf(INTEGERS), SETTLES), breaks: [] },
  all: { check: () => checkMonoid(monoidOf<boolean>((t) => t.all()), someOf(BOOLEANS), SETTLES), breaks: [] },
  any: { check: () => checkMonoid(monoidOf<boolean>((t) => t.any()), someOf(BOOLEANS), SETTLES), breaks: [] },
  reduce: { check: () => checkMonoid(monoidOf<Pt>((t) => t.reduce("add")), someOf(POINTS), COMMUTES), breaks: [] },
  // These three are not monoids. The mean of two means is not the mean of all values. A count of two counts is 2. The
  // reduction `none` is true when each value is false, so it changes a value that it combines with no items.
  mean: { check: () => checkMonoid(monoidOf<number>((t) => t.mean()), someOf(INTEGERS), COMMUTES), breaks: ["associative"] },
  count: { check: () => checkMonoid(monoidOf<number>((t) => t.count()), someOf(INTEGERS), COMMUTES), breaks: ["leftIdentity", "rightIdentity"] },
  none: { check: () => checkMonoid(monoidOf<boolean>((t) => t.none()), someOf(BOOLEANS), COMMUTES), breaks: ["associative", "leftIdentity", "rightIdentity"] },
};

/** This function gives each law that fails. */
const brokenLaws = (reports: readonly LawReport[]): readonly LawName[] => reports.flatMap((r) => (r.failure === null ? [] : [r.law]));

describe("the monoid laws of each aggregation", () => {
  it.each(Object.entries(STANDARD))("monoids.%s", (_name, row) => {
    expect(brokenLaws(row.check())).toEqual(row.breaks);
  });

  it.each(Object.entries(REDUCTIONS))("the reduction %s of a traversal", (_name, row) => {
    expect(brokenLaws(row.check())).toEqual(row.breaks);
  });
});

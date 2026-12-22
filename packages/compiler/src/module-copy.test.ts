/** The check of the copy of a function of a domain (`copied`): its calls on the samples, and its comparison of two results. */
import { afterEach, describe, expect, it } from "vitest";
import { copied } from "./module-copy.ts";

/** A place on the global object. A function and its copy can both read it, because the copy has the global names only. */
interface Shared {
  copyTest: { readonly calls: unknown[][]; readonly results: unknown[] };
}
const shared = globalThis as unknown as Shared;

/** This function records its arguments, and it gives the next result of the shared place. */
const probe = (...a: unknown[]): unknown => {
  (globalThis as unknown as Shared).copyTest.calls.push(a);
  return (globalThis as unknown as Shared).copyTest.results.shift();
};

/** This function gives the reason that `copied` refuses a copy with the result `second` for the result `first`, or `undefined`. */
function refusal(first: unknown, second: unknown): string | undefined {
  shared.copyTest = { calls: [], results: [first, second] };
  try {
    copied(probe, [], "the op");
    return undefined;
  } catch (thrown) {
    return (thrown as Error).message;
  }
}

/** A function that always throws. */
const throws = (): never => {
  throw new Error("no value");
};

const REFUSED = "the op reads a name outside itself, so a module cannot copy it";

/** A record of the class of a domain. */
class Point {
  readonly x: number;
  constructor(x: number) {
    this.x = x;
  }
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "copyTest");
});

describe("COMPILE.MODULE.TEXT: the check of the copy of a function", () => {
  it("calls the function and its copy one time for each list of samples, with the last parameter first", () => {
    shared.copyTest = { calls: [], results: [] };
    copied(probe, [[1, 2], ["a", "b", "c"], [true]], "the op");
    const lists = [1, 2].flatMap((n) => ["a", "b", "c"].map((t) => [n, t, true]));
    expect(shared.copyTest.calls).toEqual(lists.flatMap((xs) => [xs, xs]));
  });

  it("calls a function without parameters one time, and a function with no sample of a parameter never", () => {
    shared.copyTest = { calls: [], results: [] };
    copied(probe, [], "the op");
    expect(shared.copyTest.calls).toEqual([[], []]);
    copied(probe, [[1], []], "the op");
    expect(shared.copyTest.calls).toHaveLength(2);
  });

  it("refuses a copy that differs only for the last list of samples", () => {
    const outside = 7;
    const last = (a: number, b: number): number => (a === 2 && b === 2 ? outside : 0);
    expect(() => copied(last, [[1, 2], [1, 2]], "the op")).toThrow(REFUSED);
    expect(() => copied(last, [[1, 2], [1]], "the op")).not.toThrow();
  });

  it("accepts two exceptions, and refuses one exception", () => {
    const missing = 1;
    const one = (): number => missing;
    expect(() => copied(throws, [], "the op")).not.toThrow();
    expect(() => copied(one, [], "the op")).toThrow(REFUSED);
  });

  it("accepts records with the same fields, also with parts", () => {
    const pairs: readonly (readonly [unknown, unknown])[] = [
      [{ x: 1, y: -0 }, { x: 1, y: -0 }],
      [{ x: Number.NaN, t: "a", u: undefined }, { x: Number.NaN, t: "a", u: undefined }],
      [{}, {}],
      [{ at: { x: 1 }, list: [1, 2] }, { at: { x: 1 }, list: [1, 2] }],
      [new Point(1), new Point(1)],
    ];
    for (const [a, b] of pairs) expect(refusal(a, b)).toBeUndefined();
  });

  it("refuses records with another value, field, order of the fields or prototype", () => {
    const pairs: readonly (readonly [unknown, unknown])[] = [
      [{ x: 0 }, { x: -0 }],
      [{ x: 1 }, { x: 2 }],
      [{ x: 1 }, { y: 1 }],
      [{ x: 1 }, { x: 1, y: undefined }],
      [{ x: 1, y: undefined }, { x: 1 }],
      [{ x: 1, y: 2 }, { y: 2, x: 1 }],
      [{ at: { x: 1 } }, { at: { x: 2 } }],
      [{ x: 1 }, new Point(1)],
      [new Point(1), { x: 1 }],
      [new Point(1), new Point(2)],
      // The JSON text reads a function with the name toJSON, so the two records differ in their text.
      [{ x: 1, toJSON: () => 1 }, { x: 1, toJSON: () => 2 }],
      [{ x: 1 }, 1],
      [{ f: () => 1 }, { f: () => 1 }],
    ];
    for (const [a, b] of pairs) expect(refusal(a, b)).toBe(REFUSED);
  });
});

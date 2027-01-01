/**
 * The growth of the work of an op (WORK.GROWTH), as the count of the reads of its input. The count does not depend on the
 * clock or on the computer. `growth-time.test.ts` reads the time too, because an op can also repeat work on its own data.
 */
import { describe, expect, it } from "vitest";
import { DigraphDomain, JsonDomain, NDVector, TextDomain, type Digraph, type JsonValue } from "./index.ts";

let reads = 0;
/** This function gives a value that counts each read of a field, of a list of names and of a descriptor, at each depth. */
const counted = <T extends object>(value: T): T =>
  new Proxy(value, {
    get: (o, name, self): unknown => {
      reads++;
      const part: unknown = Reflect.get(o, name, self);
      return typeof part === "object" && part !== null ? counted(part) : part;
    },
    ownKeys: (o) => {
      const names = Reflect.ownKeys(o);
      reads += names.length;
      return names;
    },
  });
/** A named vector that counts each read of a component. */
class CountedVector extends NDVector {
  override get(name: string): number {
    reads++;
    return super.get(name);
  }
}
const named = (n: number): Record<string, number> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${String(i)}`, i]));
const numbers = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
/** A chain of `n` nodes with a short side path at each node. */
const chain = (n: number): Digraph => {
  const at = numbers(n - 2);
  return { nodes: n, froms: at.flatMap((i) => [i, i, i + 1]), tos: at.flatMap((i) => [i + 1, i + 2, i]), costs: at.flatMap(() => [1, 3, 1]) };
};
const { leaves, kinds, fields } = JsonDomain.ops;
const { depthFirst, aStar } = DigraphDomain.ops;
/** Each op over an input of the size `n`. */
const CASES: Readonly<Record<string, (n: number) => unknown>> = {
  "leaves of a wide object": (n) => leaves.fn(counted<JsonValue & object>(named(n)), 3),
  "leaves of objects in an object": (n) => leaves.fn(counted<JsonValue & object>(Object.fromEntries(numbers(n / 10).map((i) => [`o${String(i)}`, named(10)]))), 3),
  fields: (n) => fields.fn(counted<JsonValue & object>(named(n))),
  kinds: (n) => kinds.fn(counted<JsonValue & object>(named(n))),
  depthFirst: (n) => depthFirst.fn(counted(chain(n)), "finished"),
  aStar: (n) => aStar.fn(counted(chain(n)), 0, n - 1, counted(numbers(n).fill(0))),
  "concat of an array": (n) => TextDomain.ops.concat.fn("", counted(numbers(n))),
  "add of named vectors": (n) => new CountedVector(named(n)).add(new CountedVector(named(n))),
};

/** This function gives the reads for 3000 items, divided by the reads for 300 items. */
const growth = (op: (n: number) => unknown): number => {
  const [small, large] = [300, 3000].map((n) => {
    reads = 0;
    op(n);
    return reads;
  }) as [number, number];
  expect(small).toBeGreaterThanOrEqual(300);
  return large / small;
};

describe("the growth of the ops", () => {
  it("WORK.GROWTH: ten times the input gives at most 11 times the reads, for each op that reads a list, an object or a graph", () => {
    expect(Object.entries(CASES).flatMap(([name, op]) => (growth(op) <= 11 ? [] : [name]))).toEqual([]);
  });

  it("WORK.GROWTH: the count finds an op that reads its input again for each item", () => {
    expect(growth((n) => ((xs) => xs.map(() => xs.reduce((a, b) => a + b, 0)))(counted(numbers(n))))).toBeGreaterThan(50);
  });
});

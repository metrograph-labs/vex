/**
 * The growth of the time of an op (WORK.GROWTH), by the growth verdict of `@mark1russell7/rigor-bench`. The load of a
 * shared computer changes a time, so the test of the ops starts in CI only. `growth.test.ts` counts the reads, and it starts always.
 */
import { growthVerdict } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { DigraphDomain, JsonDomain, NDVector, TextDomain, type Digraph } from "./index.ts";

const numbers = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const named = (n: number): Record<string, number> => Object.fromEntries(numbers(n).map((i) => [`k${String(i)}`, i]));
const chain = (n: number): Digraph => {
  const at = numbers(n - 2);
  return { nodes: n, froms: at.flatMap((i) => [i, i, i + 1]), tos: at.flatMap((i) => [i + 1, i + 2, i]), costs: at.flatMap(() => [1, 3, 1]) };
};
/** Each op with its input of the size `n`. */
const CASES: Readonly<Record<string, (n: number) => () => unknown>> = {
  leaves: (n) => ((o) => () => JsonDomain.ops.leaves.fn(o, 3))(named(n)),
  depthFirst: (n) => ((g) => () => DigraphDomain.ops.depthFirst.fn(g, "finished"))(chain(n)),
  aStar: (n) => ((g, zeros) => () => DigraphDomain.ops.aStar.fn(g, 0, n - 1, zeros))(chain(n), numbers(n).fill(0)),
  concat: (n) => ((xs) => () => TextDomain.ops.concat.fn("", xs))(numbers(n)),
  "add of named vectors": (n) => ((a) => () => a.add(a))(new NDVector(named(n))),
};
const time = (run: () => unknown): number => {
  const start = performance.now();
  run();
  return Math.max(performance.now() - start, 1e-4);
};
/** The verdict of 8 rounds. Each round takes the least of 3 reads of the clock for each size, and the sizes alternate. */
const verdict = (make: (n: number) => () => unknown, from: number, clock = time): string => {
  const sizes = [from, 10 * from].map((size) => ({ size, run: make(size) }));
  // The first calls of a function are slower, so they do not count.
  for (let i = 0; i < 20; i++) sizes[0]?.run();
  const rounds = numbers(8).flatMap((round) => sizes.map(({ size, run }) => ({ job: `round ${String(round)}`, size, value: Math.min(clock(run), clock(run), clock(run)) })));
  return growthVerdict(rounds, { maxGrowth: 40 }).outcome;
};

// The counters of a coverage run make each call slower, so the limit of a test is 60 s.
describe.runIf(process.env["CI"] !== undefined)("the growth of the time of the ops", { timeout: 60_000 }, () => {
  it("WORK.GROWTH: no op that reads a list, an object or a graph has a time that grows with the square of its size", () => {
    expect(Object.entries(CASES).flatMap(([name, make]) => (verdict(make, 3000) === "beyond" ? [name] : []))).toEqual([]);
  });
});

/** A clock that reads the count of steps that the work gives, so the verdict is the same on each computer. */
const steps = (run: () => unknown): number => Number(run());

it("WORK.GROWTH: the verdict finds work that grows with the square, and it accepts work that grows with the size", () => {
  expect(verdict((n) => () => n * n, 300, steps)).toBe("beyond");
  expect(verdict((n) => () => n * Math.log2(n), 300, steps)).toBe("within");
});

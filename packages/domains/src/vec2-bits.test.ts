/**
 * The bits of the ops of `Vec2` at edge inputs, as fixed values. The methods, `XYDomain` and the module form all call one
 * table, so a comparison between them cannot show a change of the table. These values can.
 */
import { resolveOp, type AnyDomain } from "@mark1russell7/vex";
import { expect, it } from "vitest";
import { Vec2, Vec2Domain } from "./vec2.ts";

type Pair = readonly [number, number];
type Value = Pair | number | boolean;

const TINY = Number.MIN_VALUE;
const HUGE = Number.MAX_VALUE;

/** Each op with its receiver, its arguments and its result. A pair is a vector. */
const BITS: readonly (readonly [op: string, args: readonly [Pair, ...(Pair | number)[]], result: Value])[] = [
  ["rotate", [[1, 2], 0.5], [-0.08126851531803325, 2.2345906623849485]],
  ["rotate", [[-0, 3], 2], [-2.727892280477045, -1.2484405096414273]],
  ["rotate", [[1, 0], Math.PI], [-1, 1.2246467991473532e-16]],
  ["rotate", [[0.1, 0.7], -100], [-0.2682240615480627, 0.6542597747123545]],
  ["normalize", [[3, 4]], [0.6000000000000001, 0.8]],
  ["normalize", [[1, 3]], [0.31622776601683794, 0.9486832980505138]],
  ["normalize", [[-0, 0]], [-0, 0]],
  ["normalize", [[TINY, -TINY]], [0.7071067811865475, -0.7071067811865475]],
  ["normalize", [[HUGE, HUGE]], [0.7071067811865475, 0.7071067811865475]],
  ["normalize", [[1e-310, 3e-310]], [0.3162277660168379, 0.9486832980505138]],
  ["normalize", [[Number.NaN, 1]], [Number.NaN, Number.NaN]],
  ["lerp", [[0.1, -0], [0.3, 5], 0], [0.1, -0]],
  ["lerp", [[0.1, 7], [0.3, -0], 1], [0.3, -0]],
  ["lerp", [[0.1, 7], [0.3, -2], 0.7], [0.24, 0.7000000000000002]],
  ["lerp", [[1e16, 1], [1, 1e16], 0.1], [9e15, 1000000000000001]],
  ["angle", [[-0, -0]], 0],
  ["angle", [[-1, -0]], Math.PI],
  ["angle", [[1, 3]], 1.2490457723982544],
  ["angle", [[-2, -7]], -1.849095985800008],
  ["minAxis", [[2, 2]], [1, 0]],
  ["minAxis", [[3, 2]], [0, 1]],
  ["minAxis", [[-0, 0]], [1, 0]],
  ["minAxis", [[Number.NaN, 2]], [Number.NaN, Number.NaN]],
  ["length", [[1, 3]], 3.1622776601683795],
  ["length", [[HUGE, HUGE]], Infinity],
  ["length", [[TINY, TINY]], TINY],
  ["distance", [[0.1, 0.2], [0.7, -0.3]], 0.7810249675906655],
  ["lengthSq", [[0.1, 0.7]], 0.49999999999999994],
  ["dot", [[0.1, 0.2], [0.3, 0.7]], 0.16999999999999998],
  ["cross", [[0.1, 0.2], [0.3, 0.7]], 0.009999999999999995],
  ["along", [[0.1, 0.2], [0.3, 0.7]], 0.16999999999999998],
  ["across", [[0.1, 0.2], [0.3, 0.7]], 0.13],
  ["compose", [[0.1, 0.2], 0.3, 0.7], [0.16999999999999998, 0.13]],
  ["select", [[-0, Number.NaN], [1, 2], [3, 4]], [3, 2]],
  ["clamp", [[-5, Number.NaN], 0, 1], [0, Number.NaN]],
  ["clamp", [[5, 0.5], 3, 1], [1, 1]],
  ["round", [[-0.5, 2.5]], [-0, 3]],
  ["roundHalfAway", [[-0.5, 2.5]], [-1, 3]],
  ["roundHalfAway", [[-0.2, 0.49999999999999994]], [-0, 0]],
  ["floor", [[-0, -0.5]], [-0, -1]],
  ["ceil", [[-0.5, 0.5]], [-0, 1]],
  ["sign", [[-0, -3]], [-0, -1]],
  ["negate", [[0, -0]], [-0, 0]],
  ["abs", [[-0, -3]], [0, 3]],
  ["min", [[0, Number.NaN], [-0, 1]], [-0, Number.NaN]],
  ["max", [[-0, 1], [0, Number.NaN]], [0, Number.NaN]],
  ["add", [[0.1, -0], [0.2, -0]], [0.30000000000000004, -0]],
  ["subtract", [[0.3, -0], [0.1, 0]], [0.19999999999999998, -0]],
  ["multiply", [[0.1, -0], [3, 2]], [0.30000000000000004, -0]],
  ["divide", [[1, 0], [3, 0]], [0.3333333333333333, Number.NaN]],
  ["divide", [[1, -1], [0, 0]], [Infinity, -Infinity]],
  ["scale", [[0.1, 0], 3], [0.30000000000000004, 0]],
  ["scale", [[Infinity, 0], -1], [-Infinity, -0]],
  ["halve", [[TINY, 0.3]], [0, 0.15]],
  ["swap", [[-0, 1]], [1, -0]],
  ["area", [[0.1, 0.7]], 0.06999999999999999],
  ["sum", [[0.1, 0.2]], 0.30000000000000004],
  ["minComponent", [[0, -0]], -0],
  ["maxComponent", [[-0, 0]], 0],
  ["eq", [[-0, 1], [0, 1]], true],
  ["eq", [[Number.NaN, 1], [Number.NaN, 1]], false],
  ["anyNonPositive", [[Number.NaN, 1]], false],
  ["allNonNegative", [[-0, Number.NaN]], false],
  ["anyZero", [[-0, 1]], true],
  ["allPositive", [[TINY, 1]], true],
  ["anyNegative", [[-0, 1]], false],
];

const domain: AnyDomain = Vec2Domain;
const valueOf = (x: Value): unknown => (typeof x === "object" ? new Vec2(...x) : x);
const pairOf = (x: unknown): unknown => (x instanceof Vec2 ? [x.x, x.y] : x);

// `toStrictEqual` reads -0 and 0 as different numbers, and `NaN` as equal to `NaN`.
it.each(BITS)("%s of %j gives its fixed bits", (op, [self, ...args], result) => {
  expect(pairOf(resolveOp(domain, valueOf(self), op)?.call(args.map(valueOf)))).toStrictEqual(result);
});

/**
 * The hunt of the law arena. The old `Color.add` claimed commutativity. But it kept the alpha of the receiver.
 * fast-check finds a counterexample, and the hunt gives each step of the shrinking.
 */
import { defineDomain, resolveOp, type OpTable } from "@mark1russell7/vex";
import { structuralEqual } from "@mark1russell7/vex-testkit";
import * as fc from "fast-check";

/** The old color: `add` keeps the alpha of the receiver. */
class OldColor {
  readonly r: number;
  readonly a: number;
  constructor(r: number, a: number) {
    this.r = r;
    this.a = a;
  }
  add(o: OldColor): OldColor {
    return new OldColor(this.r + o.r, this.a);
  }
  toString(): string {
    return `OldColor(r ${this.r}, a ${this.a})`;
  }
}

/** The domain of the old color. A test of the site holds its op table (WORK.OP). */
export const OldColorDomain = defineDomain<"OldColor", OldColor, OpTable<OldColor, "add">>({
  name: "OldColor",
  is: (u: unknown): u is OldColor => u instanceof OldColor,
  size: "fixed",
  ops: { add: { laws: ["commutative"] } },
});

/** This function adds two old colors with the op of the domain. */
const add = (x: OldColor, y: OldColor): unknown => resolveOp(OldColorDomain, x, "add")?.call([y]);

/** This function runs the commutativity property of the old color with shrinking, and gives each failure. */
export async function hunt(seed: number): Promise<readonly string[]> {
  const arb = fc.tuple(fc.integer({ min: -50, max: 50 }), fc.constantFrom(0, 0.25, 0.5, 1)).map(([r, a]) => new OldColor(r, a));
  const steps: string[] = [];
  const keep: fc.Plugin<[OldColor, OldColor]> = () => ({
    onAllRunsComplete: (details) => {
      for (const [x, y] of details.failures) steps.push(`a = ${x.toString()}, b = ${y.toString()}`);
    },
  });
  // The property is false. The steps are the result, so the default reporter, which throws, does not run.
  await fc.assert(
    fc.property(arb, arb, (x, y) => structuralEqual(add(x, y), add(y, x))),
    // fast-check keeps the failures only at this level or above it.
    { seed, verbose: fc.VerbosityLevel.Verbose, noDefaultPlugins: true, plugins: [keep] },
  );
  return steps;
}

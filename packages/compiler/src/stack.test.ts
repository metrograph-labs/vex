/**
 * The compiler on a small call stack (COMPILE.STACK). The tests fill a part of the stack first, and then they start the
 * compiler. The size of a frame is not the same in each engine, so the tests read many depths and not one depth.
 */
import { app, evaluate, lit, ref, space, type Expr } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emitModule, emitSheetModule, type Emitted } from "./module.ts";
import { LOAD_STACK, LOWERING_STACK } from "./stack.ts";
import { generate, tiered, type Generated } from "./tiers.ts";

const OPTIONS = { domains: [NumDomain], schema: { fields: { n: "number" } } } as const;
const RUN = { space: space.record({ A: { n: 1 } }), origin: "A" };

/** An expression at the limit of the nesting: the deepest program that the interpreter accepts. */
const deep = Array.from({ length: 499 }).reduce<Expr>((e) => app("add", e, lit(1)), ref("n"));

/** This function starts `run` after `frames` calls of itself, so `run` has less of the call stack. */
function under<T>(frames: number, run: () => T): T {
  if (frames === 0) return run();
  const [result] = [under(frames - 1, run)];
  return result;
}

/** This function gives the results of `run` from a full stack down to a small one. It stops where `run` itself throws. */
function fromEachStack<T>(run: () => T): readonly T[] {
  const out: T[] = [];
  // Each loop leaves less of the stack, and the loop ends when `under` or `run` throws, so it always ends.
  for (let frames = 0; ; frames += 100) {
    try {
      out.push(under(frames, run));
    } catch {
      return out;
    }
  }
}

const reasonOf = (r: Generated | Emitted): string => (r.ok ? "code" : r.reason);

describe("the compiler on a small call stack", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("COMPILE.STACK V-092: generate and tiered name a call stack that is too small as the reason [COMPILE.STACK]", () => {
    // The two results: code from a large stack, and the reason from a small stack.
    expect(new Set(fromEachStack(() => reasonOf(generate(deep, OPTIONS))))).toEqual(new Set(["code", LOWERING_STACK]));
    const programs = fromEachStack(() => tiered(deep, OPTIONS));
    expect(new Set(programs.map((p) => p.reason))).toEqual(new Set([undefined, LOWERING_STACK]));
    for (const p of programs) {
      expect(p.tier).toBe(p.reason === undefined ? 2 : 1);
      expect(p.run(RUN)).toEqual(evaluate(deep, { ...OPTIONS, ...RUN }));
    }
  });

  it("COMPILE.STACK V-092: a printer of a module gives the reason and does not throw [COMPILE.STACK]", () => {
    for (const print of [(): Emitted => emitModule(deep, OPTIONS), (): Emitted => emitSheetModule(new Map([["a", deep]]), OPTIONS)]) {
      const printed = fromEachStack(print);
      expect(new Set(printed.map(reasonOf))).toEqual(new Set(["code", LOWERING_STACK]));
      // A small stack changes only the reason. It does not change the text of a module.
      expect(new Set(printed.flatMap((m) => (m.ok ? [m.source] : []))).size).toBe(1);
    }
  });

  it("COMPILE.STACK V-092: a load that fills the call stack has its own reason, not the reason of the page [COMPILE.STACK]", () => {
    vi.stubGlobal("Function", function Full() {
      throw new RangeError("Maximum call stack size exceeded");
    });
    const p = tiered(ref("n"), OPTIONS);
    vi.unstubAllGlobals();
    expect([p.tier, p.reason]).toEqual([1, LOAD_STACK]);
    expect(p.run(RUN)).toEqual({ ok: true, value: 1 });
  });

  it("COMPILE.STACK: a printer throws each exception that is not a full call stack [COMPILE.STACK]", () => {
    const broken = Object.defineProperty({ ...NumDomain }, "ops", {
      get: () => {
        throw new Error("the op table is not ready");
      },
    });
    expect(() => emitModule(deep, { ...OPTIONS, domains: [broken] })).toThrow("the op table is not ready");
  });
});

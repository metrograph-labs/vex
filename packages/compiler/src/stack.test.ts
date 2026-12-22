/**
 * The compiler on a small call stack (COMPILE.STACK). The tests fill the stack, and then they start the
 * compiler on the way back. The size of a frame is not the same in each engine, so the tests read many depths.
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

/**
 * This function gives the results of `run` from a small stack up to a full one. It fills the stack one time, and it
 * starts `run` at each 100th frame on the way back. Thus it reads each size of the stack, also when the engine compiles
 * `fill` again with frames of another size. The results do not include a stack that is too small for the start of `run`.
 */
function fromEachStack<T>(run: () => T): readonly T[] {
  const out: T[] = [];
  let frames = 0;
  const fill = (): void => {
    try {
      fill();
    } catch {
      // The stack is full here, so the way back starts.
    }
    if (frames++ % 100 !== 0) return;
    try {
      out.push(run());
    } catch {
      // This stack is too small for the start of `run`.
    }
  };
  fill();
  return out;
}

const reasonOf = (r: Generated | Emitted): string => (r.ok ? "code" : r.reason);

describe("the compiler on a small call stack", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("COMPILE.STACK V-092: generate and tiered name a call stack that is too small as the reason [COMPILE.STACK]", () => {
    // The two results: the reason from a small stack, and code from a large stack.
    expect(new Set(fromEachStack(() => reasonOf(generate(deep, OPTIONS))))).toEqual(new Set(["code", LOWERING_STACK]));
    const programs = fromEachStack(() => tiered(deep, OPTIONS));
    expect(new Set(programs.map((p) => p.reason))).toEqual(new Set([undefined, LOWERING_STACK]));
    for (const p of programs) {
      expect(p.tier).toBe(p.reason === undefined ? 2 : 1);
      expect(p.run(RUN)).toEqual(evaluate(deep, { ...OPTIONS, ...RUN }));
    }
  });

  it("COMPILE.STACK COMPILE.ADAPT: an adaptive program that loads on a small call stack has the reason, and tells it [COMPILE.STACK]", () => {
    const told: (string | undefined)[] = [];
    const programs = fromEachStack(() => {
      const p = tiered(deep, { ...OPTIONS, after: 0, onTier: (x) => told.push(x.reason) });
      p.run(RUN);
      return p;
    });
    expect(new Set(programs.map((p) => p.reason))).toEqual(new Set([undefined, LOWERING_STACK]));
    expect(new Set(told)).toEqual(new Set([undefined, LOWERING_STACK]));
    for (const p of programs) {
      expect(p.tier).toBe(p.reason === undefined ? 2 : 1);
      expect(p.run(RUN)).toEqual(evaluate(deep, { ...OPTIONS, ...RUN }));
    }
  });

  it("COMPILE.STACK V-092: a printer of a module gives the reason and does not throw [COMPILE.STACK]", () => {
    for (const print of [(): Emitted => emitModule(deep, OPTIONS), (): Emitted => emitModule(deep, { ...OPTIONS, dispatch: "run" }), (): Emitted => emitSheetModule(new Map([["a", deep]]), OPTIONS)]) {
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
    const programs = [tiered(ref("n"), OPTIONS), tiered(ref("n"), { ...OPTIONS, after: 0 })];
    // The adaptive program loads at its first run.
    for (const p of programs) expect(p.run(RUN)).toEqual({ ok: true, value: 1 });
    vi.unstubAllGlobals();
    expect(programs.map((p) => [p.tier, p.reason])).toEqual([[1, LOAD_STACK], [1, LOAD_STACK]]);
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

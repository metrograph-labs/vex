/**
 * The compiler on a small call stack (COMPILE.STACK). The tests fill the stack, and then they start the
 * compiler on the way back. The size of a frame is not the same in each engine, so the tests read many depths.
 */
import { app, evaluate, lit, ref, space, type Expr } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emitModule, emitSheetModule, type Emitted } from "./module.ts";
import { LOAD_STACK, LOWERING_STACK } from "./stack.ts";
import { generate, tiered, type Generated, type GenerateOptions, type TieredProgram } from "./tiers.ts";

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

/** This function calls itself until the call stack is full, so the engine itself throws the exception. */
const fillStack = (): NonNullable<GenerateOptions["schema"]> => {
  const [schema] = [fillStack()];
  return schema;
};

/** Options that fill the call stack in the lowering, on each engine. Only the lowering reads the schema. */
const FULL_IN_LOWERING: GenerateOptions = {
  domains: [NumDomain],
  get schema() {
    return fillStack();
  },
};

const reasonOf = (r: Generated | Emitted): string => (r.ok ? "code" : r.reason);

describe("the compiler on a small call stack", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("COMPILE.STACK V-092: generate and tiered name a call stack that is too small as the reason [COMPILE.STACK]", () => {
    // The two results: the reason from a small stack, and code from a large stack.
    expect(new Set(fromEachStack(() => reasonOf(generate(deep, OPTIONS))))).toEqual(new Set(["code", LOWERING_STACK]));
    // `tiered` compiles tier 1 first, on the same stack. When tier 1 needs more of the stack than the lowering, each
    // small stack stops tier 1, and no size of the stack gives the reason. So the options fill the stack in the lowering.
    const full = tiered(deep, FULL_IN_LOWERING);
    expect([full.tier, full.reason]).toEqual([1, LOWERING_STACK]);
    expect(full.run(RUN)).toEqual(evaluate(deep, { ...OPTIONS, ...RUN }));
  });

  it("COMPILE.STACK V-092: a tiered program from each size of the call stack has code or a reason of the stack [COMPILE.STACK]", () => {
    const programs = fromEachStack(() => tiered(deep, OPTIONS));
    expect(programs.map((p) => p.reason)).toContain(undefined);
    for (const p of programs) {
      expect([undefined, LOWERING_STACK, LOAD_STACK]).toContain(p.reason);
      expect(p.tier).toBe(p.reason === undefined ? 2 : 1);
      expect(p.run(RUN)).toEqual(evaluate(deep, { ...OPTIONS, ...RUN }));
    }
  });

  it("COMPILE.STACK COMPILE.ADAPT: an adaptive program that loads on a small call stack has the reason, and tells it [COMPILE.STACK]", () => {
    const told = new Map<TieredProgram, string | undefined>();
    const adaptive = (): TieredProgram => tiered(deep, { ...OPTIONS, after: 0, onTier: (x) => told.set(x, x.reason) });
    // Tier 1 comes from the full stack, so only the load is on a small stack. The smallest stacks get these programs.
    const waiting = Array.from({ length: 30 }, adaptive);
    const loaded = fromEachStack(() => {
      const p = waiting.pop();
      p?.run(RUN);
      return p;
    }).filter((p) => p !== undefined);
    expect(loaded.map((p) => p.reason)).toContain(LOWERING_STACK);
    const large = adaptive();
    large.run(RUN);
    expect(large.tier).toBe(2);
    for (const p of [...loaded, large]) {
      expect(told.has(p)).toBe(true);
      expect(told.get(p)).toBe(p.reason);
      expect([undefined, LOWERING_STACK, LOAD_STACK]).toContain(p.reason);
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

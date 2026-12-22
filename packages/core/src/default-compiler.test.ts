/** The default compiler of the core (EVAL.COMPILER). A test compiler counts its calls and gives the programs of tier 1. */
import { afterEach, describe, expect, it } from "vitest";
import { setDefaultCompiler, type ProgramCompiler } from "./default-compiler.ts";
import { compile, compileTier1, evaluate, explain, type CompileOptions, type Program } from "./evaluate.ts";
import { fix, lit, ref, type Expr } from "./ir.ts";
import { SheetRun } from "./sheet.ts";
import { space } from "./space.ts";
import { vex } from "./builder.ts";

const ROWS = space.array([{ n: 1 }, { n: 2 }, { n: 3 }]);

/** This function gives a compiler that keeps the sources and the options of its calls. */
function spy(): { readonly compiler: ProgramCompiler; readonly calls: { readonly source: unknown; readonly options: CompileOptions }[]; readonly programs: Program[] } {
  const calls: { source: unknown; options: CompileOptions }[] = [];
  const programs: Program[] = [];
  const compiler: ProgramCompiler = (source, options) => {
    calls.push({ source, options });
    const p = compileTier1(source, options);
    programs.push(p);
    return p;
  };
  return { compiler, calls, programs };
}

afterEach(() => {
  setDefaultCompiler(undefined);
});

describe("EVAL.COMPILER: the default compiler", () => {
  it("EVAL.COMPILER: is tier 1 when no host set a compiler, and the setter gives the compiler before it", () => {
    const { compiler, calls } = spy();
    expect(compile(ref("n")).run({ space: ROWS, origin: "1" })).toEqual({ ok: true, value: 2 });
    expect(setDefaultCompiler(compiler)).toBeUndefined();
    expect(setDefaultCompiler(undefined)).toBe(compiler);
    expect(calls).toEqual([]);
  });

  it("EVAL.COMPILER: makes the programs of compile, evaluate, explain and the builder", () => {
    const { compiler, calls, programs } = spy();
    setDefaultCompiler(compiler);
    const e = ref("n");
    const options = { maxStep: "A" } as const;
    expect(compile(e, options)).toBe(programs[0]);
    expect(calls).toEqual([{ source: e, options }]);
    expect(compile(e)).toBe(programs[1]);
    expect(calls[1]?.options).toEqual({});
    expect(evaluate(e, { space: ROWS, origin: "0" })).toEqual({ ok: true, value: 1 });
    expect(evaluate(e, { space: ROWS, origin: "2" })).toEqual({ ok: true, value: 3 });
    expect(explain(e, { space: ROWS, origin: "2" }).result).toEqual({ ok: true, value: 3 });
    // One compile serves each later evaluation of the same expression.
    expect(calls).toHaveLength(3);
    const chain = vex().over(ROWS).from("n");
    expect(chain.result("1")).toEqual({ ok: true, value: 2 });
    expect(calls).toHaveLength(4);
    // An expression that is not an object has no entry in the cache, and the compiler gives its error too.
    expect(evaluate(7 as unknown as Expr, { space: ROWS, origin: "0" })).toMatchObject({ ok: false, error: { code: "#VALUE!" } });
    expect(calls).toHaveLength(5);
  });

  it("EVAL.COMPILER: another default compiler gives a new program for an expression that evaluated before", () => {
    const [first, second] = [spy(), spy()];
    const e = ref("n");
    const run = (): unknown => evaluate(e, { space: ROWS, origin: "1" });
    expect(run()).toEqual({ ok: true, value: 2 });
    setDefaultCompiler(first.compiler);
    expect(run()).toEqual({ ok: true, value: 2 });
    setDefaultCompiler(second.compiler);
    expect(run()).toEqual({ ok: true, value: 2 });
    setDefaultCompiler(undefined);
    expect(run()).toEqual({ ok: true, value: 2 });
    expect([first.calls.length, second.calls.length]).toEqual([1, 1]);
  });

  it("EVAL.COMPILER SHEET.COMPILE: compiles a formula of a column one time for all runs, and the option compile of a run is first", () => {
    const { compiler, calls } = spy();
    const own = spy();
    setDefaultCompiler(compiler);
    const formula = ref("n");
    const columns = new Map([["c", formula]]);
    const cells = (options: object = {}): unknown[] => {
      const run = new SheetRun(columns, { space: ROWS, ...options });
      return ROWS.keys.map((k) => run.cell("c", k));
    };
    const want = [1, 2, 3].map((value) => ({ ok: true, value }));
    expect(cells()).toEqual(want);
    expect(cells()).toEqual(want);
    expect(calls.map((c) => c.source)).toEqual([formula]);
    expect(cells({ compile: own.compiler })).toEqual(want);
    expect([calls.length, own.calls.length]).toEqual([1, 1]);
  });

  it("SHEET.COMPILE STEP.MAX: a run with another highest step does not take the program of the run before", () => {
    // A fixed point is of step B, so a run with the highest step A refuses it.
    const loop = fix("r", "max", lit(1), lit(1));
    const columns = new Map([["c", loop]]);
    const cell = (options: object): unknown => new SheetRun(columns, { space: ROWS, compile: compileTier1, ...options }).cell("c", "0");
    expect(cell({})).toEqual({ ok: true, value: 1 });
    expect(cell({ maxStep: "A" })).toMatchObject({ ok: false, error: { code: "#VALUE!" } });
  });
});

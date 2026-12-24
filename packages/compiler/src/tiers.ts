/**
 * The tiers (docs/COMPILER.md §2.1). Tier 2 is generated JavaScript, and it gives its values and its error results. Tier
 * 1 is the closure compiler of the core, and it gives each result that tier 2 cannot give. Thus a tiered program gives
 * the results of the interpreter.
 */
import { compileExpr, compileTier1, fail, fromDocument, isDocument, monotoneError, ok, sizeError, stepError, type CompileOptions, type Envelope, type Expr, type Program, type Space, type VexError } from "@mark1russell7/vex";
import { factsOf, type Schema } from "./facts.ts";

/** The options of the compiler: the options of `compile`, and the schema of the host (docs/COMPILER.md §3.2). */
export type GenerateOptions = CompileOptions & { readonly schema?: Schema };
import { printJs } from "./js.ts";
import type { LoopProgram } from "./loop.ts";
import { lower, Unsupported } from "./lower.ts";
import { createRuntime, FALLBACK } from "./runtime.ts";
import { LOAD_STACK, LOWERING_STACK, stackReason } from "./stack.ts";

/**
 * The output of `generate`: the loop IR and the source of a program, and the options that the source is for. Or else
 * the reason that the compiler cannot lower the program.
 */
export type Generated =
  | { readonly ok: true; readonly program: LoopProgram; readonly source: string; readonly options: GenerateOptions }
  | { readonly ok: false; readonly reason: string };

/** A function of tier 2. It gives the value of the program, or `FALLBACK` for each other result. */
export type Tier2 = (space: Space, origin: string, vars: Readonly<Record<string, unknown>> | undefined, tables: Readonly<Record<string, Space>> | undefined) => unknown;

/** This function gives the reason that tier 1 refuses a program with a good shape, or `undefined`. */
const refusal = (e: Expr, options: GenerateOptions): string | undefined => sizeError(e, options) ?? stepError(e, options) ?? monotoneError(e, options);

/**
 * This function lowers an expression or a document and prints its source for the options (DOC.ENTRY). The op tables of
 * the domains give the fast path of each op site. It is pure, so a build can use it.
 */
export function generate(source: Expr | Envelope, options: GenerateOptions = {}): Generated {
  // DOC.ENTRY: a document gives its expression first, or the reason that it is not valid.
  const read = isDocument(source) ? fromDocument(source, options.domains) : ok(source);
  return read.ok ? generateExpr(read.value, options) : { ok: false, reason: read.error.message };
}

/** This function lowers an expression and prints its source, as `generate` does. It reads no document (DOC.EXPR). */
function generateExpr(expr: Expr, options: GenerateOptions): Generated {
  try {
    const facts = factsOf(options);
    const program = lower(expr, facts, options.schema);
    // LOOP.SIZE, STEP.MAX: tier 2 refuses the programs that tier 1 refuses. The lowering checks the shape and the nesting first.
    const size = refusal(expr, options);
    if (size !== undefined) return { ok: false, reason: size };
    return { ok: true, program, source: printJs(program, facts), options };
  } catch (thrown) {
    // A stack overflow in the lowering of a deep expression also goes to tier 1, with its own reason (COMPILE.STACK).
    return { ok: false, reason: thrown instanceof Unsupported ? thrown.message : stackReason(thrown, LOWERING_STACK, "the lowering threw an exception") };
  }
}

/**
 * This function makes the function of tier 2 with `new Function`, with the options of the source. It throws on a page
 * that does not permit `new Function`.
 */
export function load(generated: Extract<Generated, { readonly ok: true }>): Tier2 {
  return link(generated).run;
}

/** This function loads a program, with the function that gives the error of a run that gave `FALLBACK`. */
function link(generated: Extract<Generated, { readonly ok: true }>): { readonly run: Tier2; readonly take: () => VexError | undefined } {
  const runtime = createRuntime(generated.options);
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from printJs, and it reads each name and literal from K (§5).
  const make = new Function("K", "R", generated.source) as (k: readonly unknown[], r: ReturnType<typeof createRuntime>) => Tier2;
  return { run: make(generated.program.constants, runtime), take: () => runtime.take() };
}

/** The counts of the runs of a tiered program. */
export interface TierStats {
  /** The number of runs. */
  readonly runs: number;
  /** The number of runs where tier 2 gave no result, so tier 1 gave it. A run that tier 2 ends with an error is no fallback. */
  readonly fallbacks: number;
}

/** A program with tiers. It has the interface `Program` of the core, so it can replace a compiled program. */
export interface TieredProgram extends Program {
  /** The tier of the program at this time: 2 when it has generated code, and else 1. */
  readonly tier: 1 | 2;
  /**
   * The reason that the program has no generated code, for example a call stack that is too small (COMPILE.STACK). An
   * adaptive program has none before its load.
   */
  readonly reason?: string;
  readonly stats: TierStats;
}

/** The options of a tiered program: the options of the compiler, and the time of the load of tier 2. */
export type TieredOptions = GenerateOptions & {
  /**
   * The number of runs in tier 1 before the program loads tier 2 (COMPILE.ADAPT). The program is then adaptive: it also
   * goes back to tier 1 when most of its runs in tier 2 are fallbacks. Without this option, the program loads tier 2 at once.
   */
  readonly after?: number;
  /**
   * This function gets the program when it loaded tier 2, or when it got a reason to stay in tier 1. A host can count
   * the programs of each reason with it. An exception of this function does not change a run.
   */
  readonly onTier?: (program: TieredProgram) => void;
};

/** The number of fallbacks of an adaptive program before it can go back to tier 1 (COMPILE.ADAPT). */
const FALLBACK_LIMIT = 16;

/**
 * This function compiles an expression or a document into tier 2 if it can, and else into tier 1 (DOC.ENTRY). Tier 2
 * gives a value or an error. When it gives no result, tier 1 does that evaluation again. A run with a trace, a
 * run with the option `maxWork` and `explain` always use tier 1. Tier 2 makes no trace, and it counts no work.
 */
export function tiered(source: Expr | Envelope, options: TieredOptions = {}): TieredProgram {
  // Tier 1 comes from the closure compiler itself, because `compile` can call this function (EVAL.COMPILER).
  return withTier2(compileTier1(source, options), options, generate);
}

/**
 * This function compiles an expression, as `tiered` does. It reads no document (DOC.EXPR). Thus a bundle that has only
 * expressions does not hold the reader of documents and the check of the kernel.
 */
export function tieredExpr(expr: Expr, options: TieredOptions = {}): TieredProgram {
  return withTier2(compileExpr(expr, options), options, generateExpr);
}

/** This function adds tier 2 to a program of tier 1. `lowered` gives the generated code of its expression. */
function withTier2(slow: Program, options: TieredOptions, lowered: (expr: Expr, options: GenerateOptions) => Generated): TieredProgram {
  // The program of tier 1 has the expression of a document, so tier 2 does not read the document again.
  const { expr } = slow;
  const { after, onTier } = options;
  let fast: ReturnType<typeof link> | undefined;
  let waits = after ?? 0;
  let loaded = false;
  // The runs in tier 2, for the decision of an adaptive program.
  let fastRuns = 0;
  const stats = { runs: 0, fallbacks: 0 };
  const tell = (): void => {
    try {
      onTier?.(program);
    } catch {
      // EVAL.TOTAL: a run does not throw, also when the function of the host throws.
    }
  };
  const loadFast = (): void => {
    loaded = true;
    const generated = lowered(expr, options);
    if (generated.ok) {
      try {
        fast = link(generated);
        program.tier = 2;
      } catch (thrown) {
        program.reason = stackReason(thrown, LOAD_STACK, "the page does not permit new Function");
      }
    } else {
      program.reason = generated.reason;
    }
    tell();
  };
  const program: { -readonly [K in keyof TieredProgram]: TieredProgram[K] } = {
    expr,
    tier: 1,
    stats,
    run(r) {
      stats.runs++;
      // WORK.TIERS: generated code counts no work, so tier 1 gives each run with a limit.
      if (r.trace !== undefined || r.maxWork !== undefined) return slow.run(r);
      if (!loaded && waits-- <= 0) loadFast();
      if (fast === undefined) return slow.run(r);
      const value = fast.run(r.space, r.origin, r.vars, r.tables);
      fastRuns++;
      if (value !== FALLBACK) return ok(value);
      const error = fast.take();
      if (error !== undefined) return fail(error);
      stats.fallbacks++;
      if (after !== undefined && stats.fallbacks >= FALLBACK_LIMIT && stats.fallbacks * 2 > fastRuns) {
        fast = undefined;
        program.tier = 1;
        program.reason = "tier 2 gave no result for most of the runs";
        tell();
      }
      return slow.run(r);
    },
    explain: (r) => slow.explain(r),
  };
  if (after === undefined) loadFast();
  return program;
}

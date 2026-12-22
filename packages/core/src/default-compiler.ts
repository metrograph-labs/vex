/**
 * The default compiler (EVAL.COMPILER). The core has no import of another compiler, so a host or a package gives one.
 * The entry `@mark1russell7/vex-compiler/default` gives the compiler of tier 2.
 */
import type { Envelope } from "./document.ts";
import type { CompileOptions, Program } from "./evaluate.ts";
import type { Expr } from "./ir.ts";

/**
 * A compiler of programs. Its program must give the results of `compileTier1`, and it must not throw. It must not call
 * `compile`, because `compile` calls it.
 */
export type ProgramCompiler = (source: Expr | Envelope, options: CompileOptions) => Program;

let current: ProgramCompiler | undefined;

/** This function gives the compiler that `setDefaultCompiler` set, or `undefined` for tier 1. */
export const defaultCompiler = (): ProgramCompiler | undefined => current;

/**
 * This function sets the compiler of `compile`, `evaluate`, the builder and `SheetRun` (EVAL.COMPILER). It gives the
 * compiler before the call, so a caller can put it back. With `undefined`, each program is of tier 1.
 */
export function setDefaultCompiler(compiler: ProgramCompiler | undefined): ProgramCompiler | undefined {
  const before = current;
  current = compiler;
  return before;
}

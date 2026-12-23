/**
 * The Vex compiler (docs/COMPILER.md): generated JavaScript for Vex programs, with the results of the interpreter.
 */
export { generate, load, tiered, tieredExpr, type Generated, type GenerateOptions, type Tier2, type TieredOptions, type TieredProgram, type TierStats } from "./tiers.ts";
export { DEFAULT_AFTER, installTier2, type DefaultTierOptions } from "./default.ts";
export type { Schema } from "./facts.ts";
export { FALLBACK, createRuntime, type Fallback, type LazyError, type Runtime, type RuntimeOptions } from "./runtime.ts";
export type { ErrorSite, Fail, LExpr, LoopProgram, LStmt, PrimOp, RuntimeFn } from "./loop.ts";

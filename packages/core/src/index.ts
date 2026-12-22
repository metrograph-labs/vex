/**
 * The core of Vex: spaces, addresses, the expression IR and its documents, domains, the interpreter and its folds. It
 * also has Vex in the kernel of coeval: the contracts of its kinds and the reference tier.
 */
export * from "./result.ts";
export * from "./errors.ts";
export * from "./error-text.ts";
export * from "./ir.ts";
export * from "./space.ts";
export * from "./domain.ts";
export * from "./list.ts";
export { asList } from "./array-list.ts";
export * from "./trace.ts";
export * from "./evaluate.ts";
export { setDefaultCompiler, type ProgramCompiler } from "./default-compiler.ts";
export * from "./deps.ts";
export * from "./json.ts";
export * from "./document.ts";
export * from "./kernel.ts";
export * from "./plan.ts";
export * from "./traversal.ts";
export * from "./sheet.ts";
export * from "./builder.ts";
export { monotoneError, type MonotoneOptions } from "./monotone.ts";
export { fixRounds, fixValueError, joinKind, worstRow } from "./fix.ts";
export { slopeOf, type SlopeOptions, type SlopeResult, type SlopeSeed } from "./slope.ts";
export * from "./size.ts";
export * from "./steps.ts";

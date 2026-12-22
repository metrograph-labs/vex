/** The reasons of the compiler for a call stack that is too small (COMPILE.STACK). */
import { isStackOverflow } from "@mark1russell7/vex";

/** The reason of a lowering that filled the call stack. The same program can get code from a call with more stack. */
export const LOWERING_STACK = "the lowering needs more of the call stack than this call has, so a call with more stack can give code";

/** The reason of a load that filled the call stack. The engine reads the source of a deep program on that stack. */
export const LOAD_STACK = "the engine needs more of the call stack than this call has to load the code, so a call with more stack can load it";

/** This function gives `stack` for an exception of a full call stack, and `other` for each other exception. */
export const stackReason = (thrown: unknown, stack: string, other: string): string => (isStackOverflow(thrown) ? stack : other);

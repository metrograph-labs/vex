/**
 * Tier 2 on the default path (COMPILE.DEFAULT). The core has a place for one default compiler, and this module puts the
 * compiler of tier 2 there. Thus the core does not import this package.
 */
import { setDefaultCompiler, type ProgramCompiler } from "@mark1russell7/vex";
import { tiered, type TieredOptions } from "./tiers.ts";

/** The number of runs of a program in tier 1 before it loads tier 2 on the default path (docs/COMPILER.md §2.2). */
export const DEFAULT_AFTER = 64;

/** The options of the default path. */
export type DefaultTierOptions = Pick<TieredOptions, "after" | "onTier">;

/**
 * This function makes `compile`, `evaluate`, the builder and `SheetRun` of `@mark1russell7/vex` use tier 2. A program
 * starts in tier 1, and it loads tier 2 after `after` runs (`DEFAULT_AFTER`). It gives a function that puts the earlier
 * compiler back.
 */
export function installTier2(options: DefaultTierOptions = {}): () => void {
  const { after = DEFAULT_AFTER, onTier } = options;
  const compiler: ProgramCompiler = (source, opts) => tiered(source, { ...opts, after, ...(onTier === undefined ? {} : { onTier }) });
  const before = setDefaultCompiler(compiler);
  return () => {
    setDefaultCompiler(before);
  };
}

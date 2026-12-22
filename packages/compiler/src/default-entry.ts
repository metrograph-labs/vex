/**
 * The entry `@mark1russell7/vex-compiler/default`: one import gives tier 2 to each program of `@mark1russell7/vex`
 * (COMPILE.DEFAULT). A host that needs options calls `installTier2` of the root entry.
 */
import { installTier2 } from "./default.ts";

installTier2();

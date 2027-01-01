/**
 * This file makes each test of a module run with the option `faults` at `throw` (COMPILE.MODULE.FAULT). Thus a test of
 * a value fails with the real error when the printed code has a fault. A test of the text of a module sets the option.
 *
 * Each printed module of a test also goes through the gate of `names.ts`. Thus a read of a name with no declaration
 * fails at the print. The gate misses a read before a declaration through a closure, a TypeError, a RangeError and a
 * wrong value with no exception. The parser of the gate has less stack than the printer. The gate COMPILE.GROWTH has a
 * larger stack, so it reads each module past that stack.
 *
 * Each key of a print also goes through the gate of `key-gate.ts`, so a key that differs from its plain key fails at the print.
 *
 * The path of each mock is a call of `String`. Vitest 5 follows a literal path of a mock in a setup file. With such a path,
 * each mutant of the compiler starts each test file of the mutation lane (LANE.FILES). This setup loads the printer only
 * for a test that imports the printer, and Vitest selects such a test by its own imports.
 */
import { vi } from "vitest";
import type * as Module from "../src/module.ts";
import { keyWatch } from "./key-gate.ts";
import type * as Names from "./names.ts";

/** This function gives the faults of the names of a module, with none for a module past the stack of the parser. */
function faultsOf(source: string, names: typeof Names): readonly string[] {
  try {
    return names.nameFaults(source);
  } catch (thrown) {
    if (thrown instanceof SyntaxError && thrown.message.startsWith("Not enough stack space")) return [];
    throw thrown;
  }
}

/** This function gives a printed module, and it throws if the module has a fault of a name. */
function checked(m: Module.Emitted, names: typeof Names): Module.Emitted {
  const faults = m.ok ? faultsOf(m.source, names) : [];
  if (faults.length > 0) throw new Error(`a printed module has a fault of a name:\n${faults.join("\n")}`);
  return m;
}

// oxlint-disable-next-line typescript/no-unnecessary-type-conversion -- a computed path (LANE.FILES).
vi.mock(String("../src/module.ts"), async () => {
  // oxlint-disable-next-line typescript/no-unnecessary-type-conversion -- a computed path (LANE.FILES).
  const actual = await vi.importActual<typeof Module>(String("../src/module.ts"));
  // The gate reads `text-names.ts` of the compiler. An import at the top of this file makes each test a test of that file (LANE.FILES).
  // oxlint-disable-next-line typescript/no-unnecessary-type-conversion -- a computed path (LANE.FILES).
  const names = await vi.importActual<typeof Names>(String("./names.ts"));
  /** This function gives the result of a print under the gate of the keys. */
  const watched = (emit: () => Module.Emitted): Module.Emitted => {
    const watch = keyWatch();
    const m = actual.withKeyProbe(watch.probe, emit);
    if (watch.faults.length > 0) throw new Error(`a print has a fault of a key:\n${watch.faults.join("\n")}`);
    return m;
  };
  return {
    ...actual,
    emitModule: (source: Parameters<typeof actual.emitModule>[0], options: Module.ModuleOptions | Module.DispatchModuleOptions): Module.Emitted => checked(watched(() => actual.emitModule(source, { faults: "throw", ...options })), names),
    emitSheetModule: (columns: Parameters<typeof actual.emitSheetModule>[0], options: Module.SheetModuleOptions): Module.Emitted => checked(watched(() => actual.emitSheetModule(columns, { faults: "throw", ...options })), names),
  };
});

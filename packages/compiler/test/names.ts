/**
 * The names of the text of a module, for the tests. The gate of a test parses a printed module and fails on a name with
 * no declaration. The printer refuses such a module too (COMPILE.MODULE.NAMES), with a quick scan first. This gate parses
 * each module, so it does not depend on that scan. Its globals are the names of the language only.
 */
import { runInNewContext } from "node:vm";
import { faultsOfNames } from "../src/module-names.ts";

export { namesOfText } from "../src/module-names.ts";

/**
 * The names that a module can read from its host: the names of the global object of a new context. The language gives
 * this list, so the list does not grow with each miss of the gate. Node adds its own names to its main context only.
 */
export const LANGUAGE_GLOBALS: ReadonlySet<string> = new Set(runInNewContext("Object.getOwnPropertyNames(globalThis)") as string[]);

/** This function gives one line for each fault of the text of a module. `globals` has the names that a module can read from its host. */
export function nameFaults(source: string, globals: ReadonlySet<string> = LANGUAGE_GLOBALS): readonly string[] {
  return faultsOfNames(source, (name) => globals.has(name));
}

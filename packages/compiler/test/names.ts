/**
 * The names of the text of a module, for the tests. The gate of a test parses a printed module and fails on a name with
 * no declaration. Thus a read of a variable that the printer did not declare fails at the print. The gate needs no input
 * that reaches the read, and a catch of the module cannot hide the read.
 *
 * The gate finds two faults: a name with no declaration, and a read before the declaration in the same function. It
 * does not find a read before a declaration through a closure, a TypeError, a RangeError or a wrong value with no
 * exception. A value test finds these.
 */
import { runInNewContext } from "node:vm";
import { namesOfText } from "../src/text-names.ts";

export { namesOfText };

/**
 * The names that a module can read from its host: the names of the global object of a new context. The language gives
 * this list, so the list does not grow with each miss of the gate. Node adds its own names to its main context only.
 */
export const LANGUAGE_GLOBALS: ReadonlySet<string> = new Set(runInNewContext("Object.getOwnPropertyNames(globalThis)") as string[]);

/** This function gives one line for each fault of the text of a module. `globals` has the names that a module can read from its host. */
export function nameFaults(source: string, globals: ReadonlySet<string> = LANGUAGE_GLOBALS): readonly string[] {
  const { free, early } = namesOfText(source);
  const missing = [...free].filter(([name]) => !globals.has(name)).map(([name, line]) => `line ${String(line)}: the name ${name} has no declaration`);
  return [...missing, ...early.map((x) => `line ${String(x.line)}: a read of ${x.name} before its declaration`)];
}

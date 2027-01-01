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

/**
 * This function gives a gate with the results of `read`. The gate keeps its last text and the faults of that text. A test
 * prints one sheet with each budget of the stack, and these texts differ in one whole number only. The value of a number
 * declares no name, reads no name and moves no line. Thus the gate parses these texts one time.
 *
 * A text that differs in one more place gets a parse of its own. An error of `read` goes to the caller, and the gate does
 * not keep it. Two more texts stay in the comparison: a digit in a name, for example in `run$2`, and a number that starts with
 * 0, because `010` is a syntax error in a module.
 */
export function namesGate(read: (source: string) => readonly string[] = nameFaults): (source: string) => readonly string[] {
  let last: { readonly key: string; readonly faults: readonly string[] } | undefined;
  return (source) => {
    const key = source.replaceAll(/(?<![\p{ID_Continue}$])[1-9]\d*(?![\p{ID_Continue}$])/gu, "1");
    if (last?.key !== key) last = { key, faults: read(source) };
    return last.faults;
  };
}

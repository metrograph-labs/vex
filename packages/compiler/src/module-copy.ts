/**
 * The parts that the two printers of a module share (docs/COMPILER.md §4.4). They are the copy of a function of a
 * domain with its check, and the names of a module. `module.ts` prints an op from the kinds, and `module-dispatch.ts` finds the domain
 * of an op in the run. The root and `./module` of this package do not export this file.
 */
import type { AnyDomain, PrimitiveKind } from "@mark1russell7/vex";
import { functionText } from "./fn-text.ts";
import { inWord, isField, isWord } from "./module-lines.ts";
import { NotStandalone } from "./scope-key.ts";
import { sameValue } from "@mark1russell7/coeval";

/**
 * This function gives a domain in the form of a module (COMPILE.MODULE.FORM). Each part of the form replaces the part of
 * the domain, so the printer reads one domain of plain data. A domain without a form stays the same object.
 */
export function formOf(d: AnyDomain): AnyDomain {
  const form = d.moduleForm;
  if (form === undefined) return d;
  return { ...d, ...form, ops: Object.fromEntries(Object.entries(d.ops).map(([name, spec]) => [name, { ...spec, ...form.ops?.[name] }])) } as AnyDomain;
}

/** The values of each kind that `copied` gives to a function and to its copy. */
export const SAMPLES: Readonly<Record<PrimitiveKind, readonly unknown[]>> = {
  number: [0, 1, -1, 2.5, -0, 1e300, -7],
  string: ["", "a", "ab c"],
  boolean: [true, false],
};

/** A function of a domain, or its copy, for some arguments. */
type AnyFn = (...a: unknown[]) => unknown;

/** This function tells if a value is an object. A function is not one here. */
const isObject = (x: unknown): x is object => typeof x === "object" && x !== null;

/** This function gives the parts of a value of a class: the items of a `Map` or of a `Set`, or else the own fields. */
const partsOfInstance = (x: object): unknown => (x instanceof Map || x instanceof Set ? [...x] : { ...x });

/**
 * This function is the rule of `same` for two objects. Two objects with different prototypes differ. Two values of a
 * class compare by their parts. The rules of `sameValue` compare each list and each plain record.
 */
function sameObjects(a: unknown, b: unknown): boolean | undefined {
  if (!isObject(a) || !isObject(b)) return undefined;
  const proto: unknown = Object.getPrototypeOf(a);
  if (proto !== Object.getPrototypeOf(b)) return false;
  if (proto === null || proto === Object.prototype || Array.isArray(a)) return undefined;
  return sameValue(partsOfInstance(a), partsOfInstance(b), sameObjects);
}

/**
 * This function tells if two plain records have the same fields in the same order, and the same value without parts in
 * each field. Such records are the same in the walk of `sameValue` and in the JSON text, so `same` needs neither. Most
 * ops of a domain of points or boxes give such a record for each sample.
 */
function sameFlat(a: object, b: object): boolean {
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const keys = Object.keys(a);
  const others = Object.keys(b);
  if (keys.length !== others.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string;
    const x = (a as Readonly<Record<string, unknown>>)[key];
    if (key !== others[i] || isObject(x) || typeof x === "function" || !Object.is(x, (b as Readonly<Record<string, unknown>>)[key])) return false;
  }
  return true;
}

/**
 * This function tells if two values are the same. The walk of `sameValue` sees each leaf with `Object.is`, so
 * `Infinity`, `NaN` and `undefined` differ from `null`, and `-0` differs from `0` (V-093). The JSON text sees the order of
 * the fields and the result of a `toJSON` function. A value that has no JSON text compares by the walk only.
 */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b)) return false;
  // Stryker disable next-line ConditionalExpression: the walk and the text give the same answer, so this test only saves them.
  if (sameFlat(a, b)) return true;
  return jsonOf(a) === jsonOf(b) && sameValue(a, b, sameObjects);
}

/** This function gives the JSON text of a value, or `undefined` for a value that has none. */
function jsonOf(x: unknown): string | undefined {
  try {
    return JSON.stringify(x);
  } catch {
    return undefined;
  }
}

/** The result of a call that threw. No function of a domain can give this symbol. */
const THREW = Symbol("threw");

/** This function gives the value of a call, or `THREW`. */
function call(f: AnyFn, args: readonly unknown[]): unknown {
  try {
    return f(...args);
  } catch {
    return THREW;
  }
}

/** The words of an expression that are a value in each place. */
const FIXED_WORDS: ReadonlySet<string> = new Set(["true", "false", "null"]);

/**
 * This function tells if the text of a function shows that it reads only its parameters (COMPILE.MODULE.TEXT.CLOSED). The
 * text has the form of `functionText`. Such a function has no name outside itself, so its copy gives the same values. A
 * string, a choice, a function or a global name in the text stops the walk with the value false.
 */
export function readsOnlyParams(src: string): boolean {
  const at = src.indexOf(" => ");
  const params = src.slice(0, Math.max(at, 0)).replace("(", "").replace(")", "").split(", ");
  const body = src.slice(at + " => ".length);
  if (at < 0 || !params.every(isWord) || body.includes("=>")) return false;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    // A letter outside ASCII can be a part of a name. A choice has a colon after a value, and a colon tells a key here.
    if (c > 126 || "\"'`/\\?".includes(body[i] as string)) return false;
    if (!inWord(body, i)) continue;
    const start = i;
    while (inWord(body, i + 1)) i++;
    const word = body.slice(start, i + 1);
    const isRead = isField(body, start);
    const isNumber = c >= 48 && c <= 57;
    if (!isRead && !isNumber && body[i + 1] !== ":" && !params.includes(word) && !FIXED_WORDS.has(word)) return false;
  }
  return true;
}

/**
 * This function tells if a function and its copy give the same value, or an exception in both, for each list of
 * samples. A list has one sample of each parameter. The indices count through the lists, with the last parameter
 * first. An op of three numbers has 343 lists, so a print does not make them all before the first call.
 */
function sameOnSamples(f: AnyFn, copy: AnyFn, each: readonly (readonly unknown[])[]): boolean {
  if (each.some((values) => values.length === 0)) return true;
  const at = each.map(() => 0);
  const args = each.map((values) => values[0]);
  for (;;) {
    if (!same(call(f, args), call(copy, args))) return false;
    let k = each.length - 1;
    for (; k >= 0; k--) {
      const values = each[k] as readonly unknown[];
      const next = ((at[k] as number) + 1) % values.length;
      at[k] = next;
      args[k] = values[next];
      if (next > 0) break;
    }
    if (k < 0) return true;
  }
}

/** The distances between the samples of two parameters beside each other in `sameOnSome`: no place, one place and two places. */
const STEPS = 3;

/**
 * This function tells if a function and its copy give the same for a part of the lists of samples. The text of the
 * function shows that the copy is the same function, so these lists only examine the text itself. Each sample is in one
 * list or more. Two parameters beside each other get equal samples in some lists and different samples in other lists.
 * So a copy with two names in the wrong order gives another value. With 7 samples of each parameter there are 21 lists. All
 * the lists of an op of four numbers are 2401, and they took 3 ms of a print (COMPILE.MODULE.COST).
 */
function sameOnSome(f: AnyFn, copy: AnyFn, each: readonly (readonly unknown[])[]): boolean {
  const longest = Math.max(1, ...each.map((values) => values.length));
  if (each.reduce((product, values) => product * values.length, 1) <= longest * STEPS) return sameOnSamples(f, copy, each);
  const args = each.map((values) => values[0]);
  for (let first = 0; first < longest; first++) {
    for (let step = 0; step < STEPS; step++) {
      for (let k = 0; k < each.length; k++) {
        const values = each[k] as readonly unknown[];
        args[k] = values[((first + k * step) % longest) % values.length];
      }
      if (!same(call(f, args), call(copy, args))) return false;
    }
  }
  return true;
}

/**
 * This function gives the source of a function of a domain, for a copy in a module. The source must be an expression:
 * the source of a native function or of a method does not compile as one. A copy must give the values of the function:
 * a function that reads a name outside itself gives an exception in the copy. Thus the copy and the function must give
 * the same for the samples of their kinds. A function that reads only its parameters needs only a part of these lists.
 */
export function copied(f: (...a: never[]) => unknown, each: readonly (readonly unknown[])[], what: string): string {
  const src = functionText(f);
  let copy: AnyFn;
  try {
    // oxlint-disable-next-line typescript/no-implied-eval -- the source is the source of a function of a domain.
    const make = new Function(`"use strict"; return (${src});`) as () => AnyFn;
    copy = make();
  } catch {
    throw new NotStandalone(`${what} has no source that a module can copy`);
  }
  const agree = readsOnlyParams(src) ? sameOnSome : sameOnSamples;
  if (!agree(f as AnyFn, copy, each)) throw new NotStandalone(`${what} reads a name outside itself, so a module cannot copy it`);
  return src;
}

/** The reserved words of the strict code of a module, and the two names that strict code does not bind. */
const RESERVED: ReadonlySet<string> = new Set(
  "await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield arguments eval".split(" "),
);

/** The names that each module exports. A run with such a name is a second export, and the module does not parse. */
const MODULE_EXPORTS: ReadonlySet<string> = new Set(["VEX_ERROR", "VexContractError"]);

/** The comment of the class of a contract error in each module. */
export const ERROR_NOTE = "/** The error of a run whose input does not keep the schema of the program. */";

/** This function gives the reason that a name cannot be the name of the run, or `undefined` for a good name (V-060). */
export function nameReason(name: string): string | undefined {
  if (RESERVED.has(name)) return `the name "${name}" is a reserved word of JavaScript`;
  return MODULE_EXPORTS.has(name) ? `the name "${name}" is a name of the module` : undefined;
}

/**
 * This function gives the name of the function of the run (COMPILE.MODULE.NAME). A function with a name of the code hides
 * that name from the code. Thus the run of such a module has an internal name that the code does not have.
 */
export function innerName(name: string, code: ReadonlySet<string>): string {
  if (!code.has(name)) return name;
  let at = 0;
  while (code.has(`run$${String(at)}`)) at += 1;
  return `run$${String(at)}`;
}

/**
 * The limit of the work of one evaluation (WORK.UNIT, WORK.LIMIT). One point is one application of a body: a call of a
 * function, or the body or the test of an axis at one target. One step of a loop, one row of a round of `fix` and one
 * item of `fill` are one point too.
 *
 * An item of a list that a list op makes is one point (WORK.LIST). A list op spends one point for each 100 items that
 * it reads (WORK.READ). A domain op states the largest size of its result, and it spends the points of that size before
 * the call (WORK.OP). A text costs one point for each 100 code units (WORK.TEXT). The count is a count of the language, so the closure compiler and the kernel give the same
 * count. The code `#WORK!` and the name `maxWork` come from the kernel of coeval. That kernel has the same limit for its own documents.
 */
import type { MadeSize, OpSpec } from "./domain.ts";
import { vexError, type VexError } from "./errors.ts";
import { isVexList, type VexList } from "./list.ts";

/** This function gives the error of a value of `maxWork` that is not a limit, or `undefined` (WORK.OPTION). */
export function maxWorkError(maxWork: unknown): VexError | undefined {
  if (maxWork === Number.POSITIVE_INFINITY || (Number.isSafeInteger(maxWork) && (maxWork as number) >= 0)) return undefined;
  const shown = typeof maxWork === "number" ? String(maxWork) : `of the type ${typeof maxWork}`;
  return vexError("bad-expression", `the option maxWork ${shown} is not a whole number from 0 or Infinity (WORK.OPTION)`);
}

/** The number of the items that a list op reads for one point (WORK.READ). */
const READS_OF_A_POINT = 100;

/** This function gives the points of a list op that reads a list of `items` items (WORK.READ). */
export const readPoints = (items: number): number => Math.floor(items / READS_OF_A_POINT);

/** The list ops that make a list or an array from their items. `append` and `flat` spend their points before they make it. */
const MAKERS: ReadonlySet<string> = /* @__PURE__ */ new Set(["values", "keys", "errors", "sortBy", "take", "drop", "setNth", "without", "distinct", "group"]);

/** The number of the code units of a new text for one point (WORK.TEXT). */
const UNITS_OF_A_POINT = 100;

/** This function gives the points of a new text of `units` code units (WORK.TEXT). */
const textPoints = (units: number): number => Math.floor(units / UNITS_OF_A_POINT);

/** This function gives the points of the text that `join` makes from `texts` (WORK.TEXT). It does not make the text. */
export const joinPoints = (texts: readonly string[], sep: string): number => textPoints(texts.reduce((n, t) => n + t.length, sep.length * Math.max(0, texts.length - 1)));

/**
 * This function gives the points of one call of a domain op, before the call (WORK.OP). The points come from the largest
 * size of the result that the op states. An op with no statement costs nothing. A statement that is not a size has no bound, so it stops
 * each run with a limit.
 */
export function opPoints(spec: OpSpec<unknown> | undefined, self: unknown, args: readonly unknown[]): number {
  const makes = spec?.makes;
  if (typeof makes !== "function") return 0;
  const { items = 0, text = 0 } = (makes as (self: unknown, ...args: readonly unknown[]) => MadeSize)(self, ...args);
  return items >= 0 && text >= 0 ? Math.ceil(items) + textPoints(text) : Number.POSITIVE_INFINITY;
}

/** This function gives the points of the list or the array that a list op made (WORK.LIST). Another list op makes no list. */
export function madePoints(op: string, value: unknown): number {
  if (!MAKERS.has(op)) return 0;
  const items = isVexList(value) ? value.items : (value as readonly unknown[]);
  if (op !== "group") return items.length;
  // Each group is an item of the list, and its value is a list of its items.
  return (items as readonly { readonly result: { readonly value: VexList } }[]).reduce((n, it) => n + it.result.value.items.length, items.length);
}

/** The meter of one run: the points that the run spent, and its limit. */
export class Meter {
  readonly limit: number;
  /** The points of the run. After the limit, the count is the limit. */
  work = 0;
  /** `true` after the first point over the limit. It stays `true`, so no rule for errors can hide the stop. */
  over = false;

  constructor(limit: number) {
    this.limit = limit;
  }

  /** This method adds points to the count. It gives `false` when the count goes over the limit, and at each later call. */
  spend(points: number): boolean {
    if (this.over || this.work + points > this.limit) {
      this.over = true;
      this.work = this.limit;
      return false;
    }
    this.work += points;
    return true;
  }

  /** This method gives the error of a run over its limit. */
  error(origin: string): VexError {
    return vexError("work", workMessage(this.limit), { origin, focus: origin });
  }
}

/** This function gives the message of a run over its limit. */
export const workMessage = (limit: number): string => `the evaluation needs more work than its limit of ${String(limit)} points`;

/** The exception that stops the closure compiler at the limit. Only the run catches it, so no form of a program can hide it. */
export const WORK_STOP: unique symbol = Symbol("vex.work");

/** The meter of the run of the kernel at this time. A run of the kernel is synchronous, so one variable is sufficient. */
let current: Meter | undefined;

/** This function starts `run` with a meter, or with no meter. A run inside another run has its own meter. */
export function metered<T>(meter: Meter | undefined, run: () => T): T {
  const outer = current;
  current = meter;
  try {
    return run();
  } finally {
    current = outer;
  }
}

/** This function tells if the run of the kernel has a meter. */
export const isMetered = (): boolean => current !== undefined;

/** This function adds points to the meter of the run of the kernel. It gives the message of the stop, or `undefined`. */
export const spendKernel = (points: number): string | undefined => (current === undefined || current.spend(points) ? undefined : workMessage(current.limit));

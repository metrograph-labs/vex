/**
 * The verdict of one flip of a speed gate (`gate-flip.ts`). This module has no side effects, so a test can read its rules.
 *
 * A gate prints one line for each case. The line starts with `ok`, `FAIL` or `no read`. The line of one process of the
 * compiler gate starts with two spaces, so it is not a line of a case.
 */
import { BROKEN_LINE } from "../packages/compiler/bench/gate-reads.ts";

/** The exit code and the text of one read of a gate. */
export interface Read {
  readonly code: number | null;
  readonly text: string;
}

/** The verdict of one flip. */
export interface FlipVerdict {
  /** The clean read passed, with no failed case. */
  readonly green: boolean;
  /** The read with the fault failed on each case, and each process of it ended normally. */
  readonly red: boolean;
  /** The count of the cases that failed in the read with the fault. */
  readonly failed: number;
  /** The lines of the cases that did not fail in the read with the fault. */
  readonly kept: readonly string[];
}

/** This function gives the lines of a read that start with one of the words. */
function linesOf(text: string, words: readonly string[]): readonly string[] {
  return text.split("\n").filter((line) => words.some((word) => line.startsWith(`${word} `)));
}

/** This function gives the lines of the failed cases. The line of a broken process is not a case, because a crash measures nothing. */
function failedCases(text: string): readonly string[] {
  return linesOf(text, ["FAIL"]).filter((line) => line !== BROKEN_LINE);
}

/**
 * This function gives the verdict of a flip from its two reads. `cases` is the count of the cases that must fail with
 * the fault. A case that stays green, a case with no read and a process that broke each make the flip fail.
 */
export function flipVerdict(clean: Read, injected: Read, cases: number): FlipVerdict {
  const failed = failedCases(injected.text).length;
  const broken = injected.text.split("\n").includes(BROKEN_LINE);
  return {
    green: clean.code === 0 && linesOf(clean.text, ["FAIL"]).length === 0,
    red: cases > 0 && injected.code === 1 && failed === cases && !broken,
    failed,
    kept: linesOf(injected.text, ["ok", "no read"]),
  };
}

/** This function gives the count of the cases of the compiler gate, from the text of `gate.ts` with the case `count`. */
export function caseCount(text: string): number {
  const count = Number(/^cases (\d+)$/mu.exec(text)?.[1]);
  if (!Number.isInteger(count) || count < 1) throw new Error("gate-flip: the compiler gate gave no count of cases.");
  return count;
}

/**
 * The readers of the lines of a printed run, for the passes of the printer of a module (`module-tidy.ts` and
 * `module-fields.ts`). The printer gives one statement on each line, and each block adds two spaces.
 */
import { tokenizer, tokTypes } from "acorn";

/** The tokens that hold a text of the code: a string, a part of a template and a regular expression. */
const TEXT_TOKENS: ReadonlySet<unknown> = new Set([tokTypes.string, tokTypes.template, tokTypes.regexp]);

/**
 * This function gives a line of code with spaces at the place of each text. Each other character keeps its offset. A
 * line with only plain texts needs no tokens, because each quote there starts or ends a text. The tokens of a long line
 * are a large part of the cost of a print (COMPILE.MODULE.COST).
 */
export function codeOf(line: string): string {
  // A line with one of these characters can hold another text than a plain `"…"`, or a comment.
  const other = ["'", "`", "/", "\\"].some((x) => line.includes(x));
  if (!other) return line.split('"').map((x, i) => (i % 2 === 1 ? " ".repeat(x.length + 2) : x)).join("");
  let out = "";
  let at = 0;
  for (const token of tokenizer(line, { ecmaVersion: "latest" })) {
    if (!TEXT_TOKENS.has(token.type)) continue;
    out += line.slice(at, token.start) + " ".repeat(token.end - token.start);
    at = token.end;
  }
  return out + line.slice(at);
}

/** This function tells if the character at a place of a text is a part of a word. A place outside the text has no character. */
export function inWord(text: string, at: number): boolean {
  const c = text.charCodeAt(at);
  return (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || c === 36;
}

/** This function tells if each character of a text is a part of a word. */
export function isWord(text: string): boolean {
  let at = 0;
  while (inWord(text, at)) at++;
  return at === text.length;
}

/** This function tells if the word at a place is the field of a value. The word after `...` is not a field. */
export const isField = (code: string, at: number): boolean => code[at - 1] === "." && code[at - 2] !== ".";

/** This function gives the next place of a whole word in a text from the place `from`, or -1. It makes no object, because a print starts it for each name and line. */
export function wordAt(text: string, name: string, from: number): number {
  let at = text.indexOf(name, from);
  while (at >= 0 && (inWord(text, at - 1) || inWord(text, at + name.length))) at = text.indexOf(name, at + 1);
  return at;
}

/** This function gives the number of spaces at the start of a line. */
export const indentOf = (line: string): number => line.length - line.trimStart().length;

/** This function gives the first line after `at` that is not in the block of the line `at`. */
export function blockEnd(lines: readonly string[], at: number): number {
  const indent = indentOf(lines[at] as string);
  let end = at + 1;
  while (end < lines.length && indentOf(lines[end] as string) >= indent) end++;
  return end;
}

/** A part of a line. The code has a space at the place of each text (`codeOf`), and `to` is the place after the end. */
export interface Part {
  readonly line: string;
  readonly code: string;
  readonly from: number;
  readonly to: number;
}

/** This function gives the text of a part, with its texts. */
export const partText = (part: Part): string => part.line.slice(part.from, part.to);

/**
 * This function gives the code of a part with a space at the place of each character inside brackets. The outer brackets
 * and each other character keep their places, so a sign in the result is a sign of the part itself. It reads the
 * characters with no parser: the first run of the parser costs 3 ms (COMPILE.MODULE.COST).
 */
export function outerOf({ code, from, to }: Part): string {
  let out = "";
  let depth = 0;
  for (let at = from; at < to; at++) {
    const c = code[at] as string;
    if (c === ")" || c === "]" || c === "}") depth--;
    out += depth > 0 ? " " : c;
    if (c === "(" || c === "[" || c === "{") depth++;
  }
  return out;
}

/** This function gives a part of a part, from two places in the text of that part, with no spaces and no parentheses around it. */
export function bareOf(part: Part, from = 0, to: number = part.to - part.from): Part {
  const { line, code } = part;
  let first = part.from + from;
  let last = part.from + to;
  while (first < last && code[first] === " " && line[first] === " ") first++;
  while (first < last && code[last - 1] === " " && line[last - 1] === " ") last--;
  const own = { line, code, from: first, to: last };
  // The first closing bracket at the end closes the first bracket, so the pair holds the whole part.
  return code[first] === "(" && outerOf(own).indexOf(")") === last - first - 1 ? bareOf(own, 1, last - first - 1) : own;
}

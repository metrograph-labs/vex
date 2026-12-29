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

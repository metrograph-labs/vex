/**
 * The last pass of the printer of a module (`COMPILER.md` §4.4, COMPILE.MODULE.SIZE). This pass reads the lines of a
 * printed run, and it removes code that gives no value. It does not change the value of a run, an error of a run or a
 * refusal of the printer.
 *
 * The printer gives one statement on each line, and each block adds two spaces. A name with digits is a fresh name of
 * the printer. A text of a program can hold each word, so each count of a word here also counts the words in a text. A
 * count that is too high only stops a rule. A rule that writes code reads the tokens of the code (`rewritten`), so it
 * does not change a text.
 */
import { type Token, tokenizer, tokTypes } from "acorn";

/** The parts of a module for the pass. */
export interface TidyParts {
  /** The helpers and the declarations at the top of the module, by name, in their order. */
  readonly decls: ReadonlyMap<string, string>;
  /** The statements of the run that this pass can change: the constants of the run and the body. */
  readonly lines: readonly string[];
  /** The other text of the module. This pass does not change it, and each name that it reads stays. */
  readonly kept: string;
  /** The globals that a function of an op can read at each place of the module. */
  readonly globals: ReadonlySet<string>;
}

/** The result of the pass: the declarations that stay, and the statements of the run. */
export interface Tidied {
  readonly decls: ReadonlyMap<string, string>;
  readonly lines: readonly string[];
}

/** The tokens that hold a text of the code: a string, a part of a template and a regular expression. */
const TEXT_TOKENS: ReadonlySet<unknown> = new Set([tokTypes.string, tokTypes.template, tokTypes.regexp]);

// Each pattern of this file is a function that gives a new regular expression. Thus a mutant of a pattern starts only the
// tests that use the pattern, not each test of the mutation lane (LANE.STATIC).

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

/**
 * This function writes each match of `find` in the code of a line. A match in a text does not count, and each text
 * keeps its characters. `find` must have the flag `g`. A line with no match needs no tokens.
 */
function rewritten(line: string, find: RegExp, write: (match: RegExpExecArray) => string): string {
  if (line.search(find) < 0) return line;
  let out = "";
  let at = 0;
  for (const match of codeOf(line).matchAll(find)) {
    out += line.slice(at, match.index) + write(match);
    at = match.index + match[0].length;
  }
  return out + line.slice(at);
}

/**
 * This function writes `to` at each place of the word `name` in the code of a line where `takes` is true. The new text
 * takes the place of `size` characters. A place in a text does not count. The function makes no pattern, because each
 * new pattern costs a compilation.
 */
function replaced(line: string, name: string, to: string, takes: (code: string, at: number) => boolean, size = name.length): string {
  if (wordAt(line, name, 0) < 0) return line;
  const code = codeOf(line);
  let out = "";
  let done = 0;
  for (let at = wordAt(code, name, 0); at >= 0; at = wordAt(code, name, Math.max(at + 1, done))) {
    if (!takes(code, at)) continue;
    out += line.slice(done, at) + to;
    done = at + size;
  }
  return out + line.slice(done);
}

/** This function gives the names in code. A word in a comment or in a text is not a name. */
export function namesOfCode(code: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const token of tokenizer(code, { ecmaVersion: "latest", sourceType: "module" })) if (token.type === tokTypes.name) names.add((token as Token & { readonly value: string }).value);
  return names;
}

/** This function tells if the character at a place of a text is a part of a word. A place outside the text has no character. */
function inWord(text: string, at: number): boolean {
  const c = text.charCodeAt(at);
  return (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || c === 95 || c === 36;
}

/** This function gives the next place of a whole word in a text from the place `from`, or -1. It makes no object, because a print starts it for each name and line. */
function wordAt(text: string, name: string, from: number): number {
  let at = text.indexOf(name, from);
  while (at >= 0 && (inWord(text, at - 1) || inWord(text, at + name.length))) at = text.indexOf(name, at + 1);
  return at;
}

/** This function tells if a text has a word. */
export const hasWord = (text: string, name: string): boolean => wordAt(text, name, 0) >= 0;

/** This function gives the count of a word in a text. */
function countIn(text: string, name: string): number {
  let sum = 0;
  for (let at = wordAt(text, name, 0); at >= 0; at = wordAt(text, name, at + name.length)) sum++;
  return sum;
}

/** This function gives the count of a word in the lines from `from` to the line before `to`. */
function countOf(lines: readonly string[], name: string, from = 0, to = lines.length): number {
  let sum = 0;
  for (let k = from; k < to; k++) sum += countIn(lines[k] as string, name);
  return sum;
}

/** This function gives the number of spaces at the start of a line. */
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** This function gives the first line after `at` that is not in the block of the line `at`. */
function blockEnd(lines: readonly string[], at: number): number {
  const indent = indentOf(lines[at] as string);
  let end = at + 1;
  while (end < lines.length && indentOf(lines[end] as string) >= indent) end++;
  return end;
}

/** This function gives the line that opens the block of the line `at`, or -1 at the top of the run. */
function openerOf(lines: readonly string[], at: number): number {
  const indent = indentOf(lines[at] as string);
  let k = at - 1;
  while (k >= 0 && indentOf(lines[k] as string) >= indent) k--;
  return k;
}

// The next functions read the first and the last characters of a statement, with no pattern. V8 compiles each new pattern
// at its first run and again at its second run, and a print is most often the first run (COMPILE.MODULE.COST).

/** This function tells if a statement is the head of an `if`. */
const isIf = (x: string): boolean => x.startsWith("if (") && x.endsWith(") {");

/** This function tells if a statement starts the last block of a statement with two ways. */
const isLastWay = (x: string): boolean => x === "} else {" || x === "} catch {";

/** This function tells if a statement starts a block after the first block of a statement with two ways. */
const isNextWay = (x: string): boolean => isLastWay(x) || (x.startsWith("} else ") && isIf(x.slice("} else ".length)));

/** This function tells if a statement starts the first block of a statement with two ways. */
const isFirstWay = (x: string): boolean => x === "try {" || isIf(x);

/** This function tells if a statement can run a part of its line more than once. */
const canLoop = (x: string): boolean => x.includes("=>") || ["for ", "while ", "do "].some((head) => x.startsWith(head));

/** This function tells if a statement is the head of a loop that takes each value of `target` one time. */
const loopsOver = (x: string, target: string): boolean => x.startsWith(`for (let ${target} = `) && (x.endsWith(`; ${target}++) {`) || x.endsWith(`; ${target}--) {`));

/** This function gives the value of a `return`, or `undefined` for another line. */
function returned(line: string): string | undefined {
  const x = line.trimStart();
  return x.startsWith("return ") ? x.slice("return ".length, -1) : undefined;
}

/** A line that can start a constant of the run, a column or a pack. The groups are its indent, its form, its digits and the text after them. */
const DECLARED = (): RegExp => /^( *)(const c(?:ol)?|let (?:c|PK))(\d+)(.*)$/;

/** The forms of `DECLARED` at a line. */
interface Declared {
  /** The kind of the declaration. A `constant` is on one line, and a `held` value has a `try` after it. */
  readonly kind: "constant" | "held" | "pack" | "cell" | "column";
  readonly name: string;
  readonly indent: string;
  /** The name of the target of a column. */
  readonly target: string;
}

/** The start and the end of the first line of a column, around the name of its target. */
const COLUMN_START = " = Q((";
const COLUMN_END = ") => {";

/** This function gives the kind of a declaration, or `undefined` for another declaration. A constant of the run has two spaces, and a column can be at each depth. */
function kindOf(indent: string, form: string, rest: string): Declared["kind"] | undefined {
  if (form === "const col") return rest.startsWith(COLUMN_START) && rest.endsWith(COLUMN_END) ? "column" : undefined;
  if (form === "let PK") return rest === ";" ? "pack" : undefined;
  if (indent !== "  ") return undefined;
  if (form === "let c") return rest === ";" ? "held" : undefined;
  if (rest === " = L(() => {") return "cell";
  return rest === " = [];" || (rest.startsWith(" = T(() => ") && rest.endsWith(");")) ? "constant" : undefined;
}

/** This function gives the reader of the declarations. The pattern is made one time for all the lines. */
function declaredOf(): (line: string) => Declared | undefined {
  const declared = DECLARED();
  return (line) => {
    const m = declared.exec(line);
    if (m === null) return undefined;
    const [, indent, form, digits, rest] = m as unknown as readonly [string, string, string, string, string];
    const kind = kindOf(indent, form, rest);
    return kind === undefined ? undefined : { kind, indent, name: form.slice(form.indexOf(" ") + 1) + digits, target: rest.slice(COLUMN_START.length, -COLUMN_END.length) };
  };
}

/** The line of a function that a block opens. */
const FUNCTION_HEAD = (): RegExp => /=> \{$|\bfunction\b.*\{$/;

/** This function gives the line that opens the function of the line `at`, or -1 for the function of the run. */
function functionOf(lines: readonly string[], at: number): number {
  const head = FUNCTION_HEAD();
  let k = openerOf(lines, at);
  while (k >= 0 && !head.test(lines[k] as string)) k = openerOf(lines, k);
  return k;
}

/** The read of the key of an item in a module whose lists have no keys. No such read stays in the code of a module. */
export const NO_KEY = "[NO_KEY]";

/** The key of an item of a list in a loop. The head of the loop must come just before it (`deadKeys`). */
const KEY_READ = (): RegExp => /^\s*const (j\d+) = ([A-Za-z]+\d*)\[(q\d+)\](\[0\]|\[NO_KEY\])?;$/;

/** This function tells if a line reads the length of an array. */
function readsLength(line: string, array: string): boolean {
  const at = wordAt(line, `${array}.length`, 0);
  return at >= 0 && line[at - 1] !== ".";
}

/**
 * This function removes each read of a key that no code reads (COMPILE.MODULE.SIZE.KEY). The read must be the first line
 * of the loop of its position. A read of a pair must also have a loop over the length of its array. An item of a list
 * is a pair, so the read cannot throw.
 */
export function deadKeys(lines: readonly string[]): readonly string[] {
  const keyRead = KEY_READ();
  return lines.filter((line, i) => {
    const m = keyRead.exec(line);
    if (m === null) return true;
    const [, key, array, position, pair] = m as unknown as readonly [string, string, string, string, string | undefined];
    const head = lines[i - 1] ?? "";
    const loop = head.trimStart().startsWith(`for (let ${position} = `) && (pair === undefined || readsLength(head, array));
    return !loop || countOf(lines, key, i + 1, blockEnd(lines, i)) > 0;
  });
}

/**
 * This function gives a line with each read of the name `from` as a read of the name `to`. A property, a key of an
 * object and a part of a longer word are not reads. A spread reads its name.
 */
function renamed(line: string, from: string, to: string): string {
  return replaced(line, from, to, (code, at) => {
    if (code[at - 1] === "." && !code.startsWith("...", at - 3)) return false;
    let before = at - 1;
    let after = at + from.length;
    while (code[before] === " ") before--;
    while (code[after] === " ") after++;
    return code[after] !== ":" || (code[before] !== "{" && code[before] !== ",");
  });
}

/** This function gives a line with each read `G(name)` of a held value as `G(value)`. A line without the text of the read needs no tokens. */
const withValue = (line: string, read: string, value: string): string => (line.includes(read) ? replaced(line, "G", `G(${value})`, (code, at) => code[at - 1] !== "." && code.startsWith(read, at), read.length) : line);

/**
 * This function gives the count of a word in the block that holds the line `at`. The lines before that line count too,
 * because a function there can read a name that the line `at` declares.
 */
const countInBlock = (lines: readonly string[], at: number, name: string): number => countOf(lines, name, openerOf(lines, at) + 1, blockEnd(lines, at));

/** The writes to a name. The first group holds the name after `++` or `--`, and the second group the name before an operator. */
const WRITE = (): RegExp => /(?:\+\+|--)\s*([A-Za-z_$][\w$]*)|(?<![\w$.])(?<!\b(?:const|let) )([A-Za-z_$][\w$]*)\s*(?:\+\+|--|(?:[-+*/%&|^]|<<|>>>?|\*\*|&&|\|\||\?\?)?=(?![=>]))/g;

/** This function gives the lines that write to a name, without the line that declares the name. Only a line with the name needs the pattern. */
function writesOf(lines: readonly string[], name: string): readonly number[] {
  const write = WRITE();
  return lines.flatMap((line, i) => (hasWord(line, name) && [...line.matchAll(write)].some((m) => (m[1] ?? m[2]) === name) ? [i] : []));
}

/**
 * This function tells that a line cannot declare a name. It is true for a line with no function that has no
 * declaration, or one declaration with the name after its `=`. It only saves the pattern of `binderOf`.
 */
function onlyReads(line: string, name: string): boolean {
  if (line.includes("=>") || line.includes("function")) return false;
  const fixed = line.indexOf("const");
  const free = line.indexOf("let");
  const at = Math.max(fixed, free);
  if (at < 0) return true;
  if (Math.min(fixed, free) >= 0 || line.includes("const", at + 1) || line.includes("let", at + 1)) return false;
  const value = line.indexOf("=", at);
  return value >= 0 && wordAt(line, name, 0) > value;
}

/** This function gives the test that tells if a line declares a name, also as a parameter of a function. The pattern of the name is made one time. */
function binderOf(name: string): (line: string) => boolean {
  const word = `(?<![\\w$])${name}(?![\\w$])`;
  let pattern: RegExp | undefined;
  const made = (): RegExp => new RegExp(`\\b(?:const|let)\\s+(?:[^;=]*,\\s*|\\[[^\\]]*)?${word}|\\([^()]*${word}[^()]*\\)\\s*=>|${word}\\s*=>|\\bfunction\\b[^(]*\\([^)]*${word}`);
  // Stryker disable next-line ConditionalExpression: a line without the name, or with reads only, has no declaration of it, so this test only saves the pattern.
  return (line) => wordAt(line, name, 0) >= 0 && !onlyReads(line, name) && (pattern ??= made()).test(line);
}

/** This function tells if a line from `from` to the line before `to` declares a name. */
function binds(lines: readonly string[], name: string, from: number, to: number): boolean {
  const test = binderOf(name);
  for (let k = from; k < to; k++) if (test(lines[k] as string)) return true;
  return false;
}

/** A statement that gives a new name to a fresh name, or to `o`, the key of a run. */
const ALIAS = (): RegExp => /^\s*const ([A-Za-z]+\d+) = ([A-Za-z]+\d+|o);$/;

/**
 * This function tells if the name `name` keeps its value from the line `at` to the line `end`. A name with no write
 * keeps its value. Else no line in that part can write to it. That part must also have no function, because a function
 * can read the name after a later write. Each other write and the declaration must be in the function of the line
 * `at`, because a call cannot then start them. A write in a line with a function has an unknown place.
 */
function keeps(lines: readonly string[], writes: readonly number[], name: string, at: number, end: number): boolean {
  if (writes.length === 0) return true;
  if (writes.some((x) => x > at && x < end) || lines.slice(at, end).some((x) => x.includes("=>") || /\bfunction\b/.test(x))) return false;
  const home = functionOf(lines, at);
  const test = binderOf(name);
  const declared = lines.flatMap((x, i) => (test(x) ? [i] : []));
  return declared.length > 0 && [...writes, ...declared].every((x) => !(lines[x] as string).includes("=>") && functionOf(lines, x) === home);
}

/**
 * This function removes each alias whose two names hold one value in the whole block of the alias. Each read of the
 * alias reads the first name (COMPILE.MODULE.SIZE.ALIAS).
 */
export function aliases(lines: readonly string[]): readonly string[] {
  const out = [...lines];
  const gone = new Set<number>();
  const statement = ALIAS();
  for (let i = 0; i < out.length; i++) {
    const m = statement.exec(out[i] as string);
    if (m === null) continue;
    const [, alias, name] = m as unknown as readonly [string, string, string];
    const end = blockEnd(out, i);
    // Each read of the alias must be in its block, and no line of that block can give either name another meaning. The
    // printer prints the steps of a stopped walk two times, so a nested block can declare the alias again (V-073).
    if (countOf(out, alias) !== 1 + countOf(out, alias, i + 1, end) || binds(out, name, i + 1, end) || binds(out, alias, i + 1, end) || !keeps(out, writesOf(out, name), name, i, end)) continue;
    for (let k = i + 1; k < end; k++) {
      const x = out[k] as string;
      // Stryker disable next-line ConditionalExpression: a line without the alias stays as it is, so this test only saves the pattern.
      if (x.includes(alias)) out[k] = renamed(x, alias, name);
    }
    gone.add(i);
  }
  return out.filter((_, i) => !gone.has(i));
}

/** This function tells if the statement at the line `at` runs at most once in a run. With `head`, the line is the head of a loop, and the loop starts at most once. */
function runsOnce(lines: readonly string[], at: number, head = false): boolean {
  if (!head && canLoop((lines[at] as string).trimStart())) return false;
  for (let k = openerOf(lines, at); k >= 0; k = openerOf(lines, k)) {
    const line = (lines[k] as string).trimStart();
    // The first line of a lazy cell.
    if (line.startsWith("const ") && line.endsWith(" = L(() => {")) return true;
    if (!isFirstWay(line) && !isNextWay(line)) return false;
  }
  return true;
}

/** This function gives the lines without the lines from `first` to `last`, and with the lines `printed` in the place of the line `site`. The line `site` is not one of the lines that go. */
function moved(lines: readonly string[], first: number, last: number, site: number, printed: readonly string[]): readonly string[] {
  const before = lines.slice(0, first);
  const after = lines.slice(last + 1);
  if (site < first) before.splice(site, 1, ...printed);
  else after.splice(site - last - 1, 1, ...printed);
  return before.concat(after);
}

/**
 * This function prints a lazy cell with one read at that read (COMPILE.MODULE.SIZE.ONCE). The cell must be one
 * `return`, and the read must be `G(c())`. The read must run at most once, so the value evaluates at most once and at
 * the same time. `G` stays, because the value can be the sentinel. Each catch of a module takes each exception.
 */
export function onceCells(lines: readonly string[]): readonly string[] {
  let out = lines;
  const declared = declaredOf();
  // The first cell with one read since the last change.
  let again = Infinity;
  for (let i = 0; i + 2 < out.length; i++) {
    const first = declared(out[i] as string);
    if (first?.kind !== "cell") continue;
    const { name } = first;
    const value = returned(out[i + 1] as string);
    if (value === undefined || out[i + 2] !== "  });" || countOf(out, name) !== 2) continue;
    again = Math.min(again, i);
    const inlined = (x: string): string => withValue(x, `G(${name}())`, value);
    const site = out.findIndex((x) => inlined(x) !== x);
    if (site < 0 || !runsOnce(out, site)) continue;
    out = moved(out, i, i + 2, site, [inlined(out[site] as string)]);
    // A removal does not change the count of another name, so only a cell with one read can now have another answer.
    i = Math.min(again, site) - 1;
    again = Infinity;
  }
  return out;
}

/**
 * This function tells if the statement at the line `at` runs at most once for each value of the target `target` in a
 * run. The blocks around it are the loop over that target or a column at that target, and blocks that run once.
 */
function runsOnceAt(lines: readonly string[], at: number, target: string, declared: (line: string) => Declared | undefined): boolean {
  if (canLoop((lines[at] as string).trimStart())) return false;
  const headAt = (k: number): string => (lines[k] ?? "").trimStart();
  let k = openerOf(lines, at);
  while (isFirstWay(headAt(k)) || isNextWay(headAt(k))) k = openerOf(lines, k);
  const column = declared(lines[k] ?? "");
  if (column?.kind === "column") return column.target === target;
  return loopsOver(headAt(k), target) && runsOnce(lines, k, true);
}

/** The start of each name of a column. */
const COLUMN = "col";

/** This function gives the name of a column at each place of it in a line. */
function columnsOf(line: string): readonly string[] {
  const names: string[] = [];
  for (let at = line.indexOf(COLUMN); at >= 0; at = line.indexOf(COLUMN, at)) {
    const start = at;
    while (inWord(line, at)) at++;
    if (!inWord(line, start - 1)) names.push(line.slice(start, at));
  }
  return names;
}

/**
 * This function gives the names of columns with two places in the lines: the declaration and one read. One walk reads all
 * the names, because a search of the lines for each name costs too much (COMPILE.MODULE.COST).
 */
function readOnceIn(lines: readonly string[]): ReadonlySet<string> {
  const counts = new Map<string, number>();
  for (const line of lines) for (const name of columnsOf(line)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count === 2).map(([name]) => name));
}

/** This function gives the line of the one read of a column with its declaration at the line `at`. Most reads come after the declaration, so the search starts there. */
function siteOf(lines: readonly string[], name: string, at: number): number {
  for (let k = at + 1; k < lines.length; k++) if (hasWord(lines[k] as string, name)) return k;
  return lines.findIndex((line) => hasWord(line, name));
}

/** A statement that only stores or pushes the value of a read of a column: the text before the read, and the text after it. */
const COLUMN_SITE = (): RegExp => /^(\s*(?:(?:const )?\w+ = |\w+\.push\())G\(col\d+\(\w+\)\)(\)?;)$/;

/**
 * This function prints a column with one read at that read (COMPILE.MODULE.SIZE.COLUMN). The read must be `G(col(j))`,
 * and it must run at most once for each target. Then the array of the column saves no work, and the run needs no
 * function and no array for it. A column of one `return` goes into each statement. A column with more statements goes
 * before a statement that only keeps the value, so the order of the code stays the same.
 */
export function onceColumns(lines: readonly string[]): readonly string[] {
  let out = lines;
  const declared = declaredOf();
  const columnAt = (k: number): Declared | undefined => {
    const line = out[k] as string;
    const column = line.includes(COLUMN_START) ? declared(line) : undefined;
    return column?.kind === "column" ? column : undefined;
  };
  // A move does not change the count of another name, so one count is enough.
  const once = readOnceIn(lines);
  // The columns that stay. A change of its body can free a column of each set. A move of its read can free only a column of `byRead`.
  const byBody = new Set<string>();
  const byRead = new Set<string>();
  for (let i = 0; i < out.length; i++) {
    const column = columnAt(i);
    if (column === undefined || !once.has(column.name) || byBody.has(column.name) || byRead.has(column.name)) continue;
    const { indent, name, target: from } = column;
    const last = out.indexOf(`${indent}});`, i);
    const body = out.slice(i + 1, last);
    const value = returned(body.at(-1) as string);
    const site = siteOf(out, name, i);
    const line = out[site] as string;
    const keep = body.length === 1 ? null : COLUMN_SITE().exec(line);
    // A second `return` has no place at the read, and other statements go only before a statement that keeps the value. No line of the body can give the target another meaning.
    if (value === undefined || (body.length > 1 && keep === null) || body.slice(0, -1).some((x) => wordAt(x, "return", 0) >= 0) || body.some(binderOf(from))) {
      byBody.add(name);
      continue;
    }
    byRead.add(name);
    // The text after the open bracket of the read. A target that is not a name is not the target of a block.
    const open = `G(${name}(`;
    const read = line.slice(line.indexOf(open) + open.length);
    const target = read.slice(0, read.indexOf("))"));
    if (!runsOnceAt(out, site, target, declared) || body.some(binderOf(target))) continue;
    const at = (x: string): string => (from === target ? x : renamed(x, from, target));
    let printed: readonly string[];
    if (keep === null) {
      const inlined = withValue(line, `G(${name}(${target}))`, at(value));
      // The read is in a text, so the column stays.
      if (inlined === line) continue;
      printed = [inlined];
    } else {
      const shift = " ".repeat(indentOf(line));
      printed = [...body.slice(0, -1).map((x) => shift + at(x).slice(indent.length + 2)), `${keep[1] as string}G(${at(value)})${keep[2] as string}`];
    }
    byRead.delete(name);
    // The columns that this move can free: a column with its read in the new lines, and a column around one of the two places.
    const freed = new Set(printed.flatMap(columnsOf).filter((x) => byRead.has(x)));
    for (const place of [i, site]) {
      for (let k = openerOf(out, place); k >= 0; k = openerOf(out, k)) {
        const around = columnAt(k)?.name;
        if (around !== undefined && (byBody.has(around) || byRead.has(around))) freed.add(around);
      }
    }
    for (const x of freed) {
      byBody.delete(x);
      byRead.delete(x);
    }
    out = moved(out, i, last, site, printed);
    // The walk goes on at the first line that can have another answer now.
    let next = Math.min(i, site);
    for (let k = next - 1; k >= 0 && freed.size > 0; k--) if (freed.delete(columnAt(k)?.name ?? "")) next = k;
    i = next - 1;
  }
  return out;
}

/** A constant with a short literal, with its name and its value. A value with a sign is not here, because a minus before it gives `--`. */
const LITERAL = (): RegExp => /^\s*const ([a-z]+\d+) = (true|false|\d+);$/;

/**
 * This function prints a constant with a short literal at each of its reads (COMPILE.MODULE.SIZE.LITERAL). Each read is in
 * the block of the constant, after the constant. A block that declares the name again keeps the constant.
 */
export function literals(lines: readonly string[]): readonly string[] {
  const out = [...lines];
  const gone = new Set<number>();
  const literal = LITERAL();
  for (let i = 0; i < out.length; i++) {
    const m = literal.exec(out[i] as string);
    if (m === null) continue;
    const [, name, value] = m as unknown as readonly [string, string, string];
    const end = blockEnd(out, i);
    if (binds(out, name, i + 1, end) || countInBlock(out, i, name) !== 1 + countOf(out, name, i + 1, end)) continue;
    for (let k = i + 1; k < end; k++) {
      const x = out[k] as string;
      // Stryker disable next-line ConditionalExpression: a line without the name stays as it is, so this test only saves the pattern.
      if (x.includes(name)) out[k] = renamed(x, name, value);
    }
    gone.add(i);
  }
  return out.filter((_, i) => !gone.has(i));
}

/** A statement that gives the value of a fresh name to another name. */
const STORE = (): RegExp => /^(\s*)(\w+) = (t\d+);$/;

/** A statement that gives the value of a name or a literal to a name. It cannot throw. */
const MOVE = (): RegExp => /^\s*\w+ = \w+;$/;

/**
 * This function gives the lines of the last writes to `name` in the statement from `from` to the line before `to`. Each
 * way through the statement must end with such a write. It gives nothing for another form. Thus no code of the lines runs after a write.
 */
function lastWrites(lines: readonly string[], from: number, to: number, name: string): readonly number[] | undefined {
  const last = to - 1;
  if (last < from) return undefined;
  const line = lines[last] as string;
  const indent = indentOf(line);
  if (line.startsWith(`${name} = `, indent)) return [last];
  if (line.trimStart() !== "}") return undefined;
  const heads: number[] = [];
  let k = last - 1;
  for (; k >= from && !(indentOf(lines[k] as string) === indent && !isNextWay((lines[k] as string).trimStart())); k--) if (indentOf(lines[k] as string) === indent) heads.unshift(k);
  if (k < from || !isFirstWay((lines[k] as string).trimStart()) || heads.length === 0 || !isLastWay((lines[heads.at(-1) as number] as string).trimStart())) return undefined;
  const starts = [k, ...heads];
  const ways = starts.map((start, i) => lastWrites(lines, start + 1, starts[i + 1] ?? last, name));
  return ways.every((x) => x !== undefined) ? ways.flat() : undefined;
}

/**
 * This function removes a fresh name that only carries a value to another name (COMPILE.MODULE.SIZE.STORE). The statement
 * before the store sets the fresh name as its last step, and no other code reads that name. Thus the statement can
 * write to the other name. A statement that throws writes to no name in both forms. Other moves can be between the two,
 * because a move cannot throw and does not read the other name.
 */
export function stores(lines: readonly string[]): readonly string[] {
  const out = [...lines];
  const store = STORE();
  const move = MOVE();
  for (let i = 1; i < out.length; i++) {
    const line = out[i] as string;
    const m = line.includes(" = t") ? store.exec(line) : null;
    if (m === null) continue;
    const [, indent, to, name] = m as unknown as readonly [string, string, string, string];
    const constant = `${indent}const ${name} = `;
    // The first line after the statement that sets the fresh name.
    let set = i;
    while (move.test(out[set - 1] ?? "") && countOf([out[set - 1] as string], to) === 0) set--;
    const before = out[set - 1] ?? "";
    if (before.startsWith(constant)) {
      if (countInBlock(out, i, name) !== 2) continue;
      out.splice(i, 1);
      out[set - 1] = `${indent}${to} = ${before.slice(constant.length)}`;
      i = set - 1;
      continue;
    }
    let at = set - 1;
    while (at >= 0 && (out[at] as string).trimStart() !== `let ${name};`) at--;
    const writes = at < 0 || indentOf(out[at] as string) !== indent.length ? undefined : lastWrites(out, at + 1, set, name);
    // The statement must start just after the declaration, so each line of the declaration is a part of it.
    if (writes === undefined || !isFirstWay((out[at + 1] as string).trimStart()) || out.slice(at + 2, set - 1).some((x) => indentOf(x) === indent.length && !isNextWay(x.trimStart()))) continue;
    if (countInBlock(out, at, name) !== writes.length + 2) continue;
    for (const k of writes) out[k] = (out[k] as string).replace(`${name} = `, () => `${to} = `);
    out.splice(i, 1);
    out.splice(at, 1);
    // A write of the statement can now be a store of another fresh name.
    i = at;
  }
  return out;
}

/** The one statement of a `try` that holds a value, with its name and its value. */
const HOLD = (): RegExp => /^\s*(b\d+) = (.*);$/;

/** A declaration that gives the value of a name to a new name. It cannot throw. */
const FRESH_MOVE = (): RegExp => /^\s*let \w+ = \w+;$/;

/** The read of a cell that can start the search of a sheet (`RC` of the printer). */
const CELL_SEARCH = "RC(";

/** The code that changes a list or a name inside an expression. */
const EFFECT = (): RegExp => /\.push\(|\bA[IOW]C?\(|\+\+|\(\w+ = /;

/**
 * This function prints a held value at its one read (COMPILE.MODULE.SIZE.HELD). A `try` holds the value, or `E` for a
 * failure, and the next statement reads it in the form `G(b)`. The value has no effect, and the statement reads it at
 * most once, so it can throw at the read. `G` stays, because the value can be the sentinel. Moves to new names can be
 * between the two, because the value reads none of them.
 *
 * A run with the search of a sheet keeps each held value. A read of a cell there finds the cycles, so it must start also
 * after another argument that fails.
 */
export function heldOnce(lines: readonly string[]): readonly string[] {
  if (lines.some((x) => x.includes(CELL_SEARCH))) return lines;
  const out = [...lines];
  const hold = HOLD();
  const move = FRESH_MOVE();
  const effect = EFFECT();
  // From the last line to the first, so a value that another value reads can go with it.
  for (let i = out.length - 1; i >= 2; i--) {
    const m = out[i + 1]?.endsWith("} catch {") ? hold.exec(out[i] as string) : null;
    if (m === null) continue;
    const [, name, value] = m as unknown as readonly [string, string, string];
    const indent = " ".repeat(indentOf(out[i] as string) - 2);
    if (out[i - 2] !== `${indent}let ${name};` || out[i - 1] !== `${indent}try {` || out[i + 1] !== `${indent}} catch {` || effect.test(value)) continue;
    let at = i + 4;
    while (move.test(out[at] ?? "")) at++;
    const line = out[at] ?? "";
    if (canLoop(line.trimStart()) || effect.test(line) || countInBlock(out, i - 2, name) !== 4) continue;
    const read = withValue(line, `G(${name})`, value);
    if (read === line) continue;
    out[at] = read;
    out.splice(i - 2, 6);
  }
  return out;
}

/** The first line of a copy of an output: a name for the output of a loop. */
const COPIED = (): RegExp => /^( *)const (z\d+) = (?:G\((o\d+)\)|(o\d+));$/;

/** The second line of a copy of an output: a push of each item into the output of the loop around it. */
const COPY = (): RegExp => /^ *for \(let i = 0; i < (z\d+)\.length; i\+\+\) (o\d+)\.push\((z\d+)\[i\]\);$/;

/** The statements that keep or restore the length of an output. */
const LENGTH = (): RegExp => /^ *(?:const m\d+ = (o\d+)\.length|(o\d+)\.length = m\d+);$/;

/** The words that stop a part of the code before its end, and the start of a function. */
const STOPS = (): RegExp => /\b(?:return|break|continue)\b|=>/;

/**
 * This function tells if a failure at the line `at` leaves no new item in the output `to` with the declaration at the
 * line `home`. Each `try` between the two must keep the length of the output before it and restore it in its `catch`.
 * With no `try` there, a failure leaves the block of the output, so no code reads the output.
 */
function undone(lines: readonly string[], at: number, home: number, to: string): boolean {
  for (let k = openerOf(lines, at); k > home; k = openerOf(lines, k)) {
    if ((lines[k] as string).trimStart() !== "try {") continue;
    const start = " ".repeat(indentOf(lines[k] as string));
    const kept = (lines[k - 1] as string).slice(`${start}const `.length, -` = ${to}.length;`.length);
    return lines[k - 1] === `${start}const ${kept} = ${to}.length;` && lines.indexOf(`${start}  ${to}.length = ${kept};`, at) === lines.indexOf(`${start}} catch {`, at) + 1;
  }
  return true;
}

/**
 * This function pushes the items of a loop into the output of the loop around it, with no output between the two
 * (COMPILE.MODULE.SIZE.COPY). The code of the first output only pushes, keeps its length and restores its length. It
 * does not read the second output, so the items get the same places. The printer pushes into the output itself where it
 * can (COMPILE.MODULE.FUSE). A column that prints at its one read gives the other copies.
 */
export function copies(lines: readonly string[]): readonly string[] {
  const out = [...lines];
  const copied = COPIED();
  const copy = COPY();
  const length = LENGTH();
  const stops = STOPS();
  for (let i = 1; i < out.length; i++) {
    const line = out[i] as string;
    const m = line.includes("const z") ? copied.exec(line) : null;
    const next = m === null ? null : copy.exec(out[i + 1] ?? "");
    if (m === null || next === null) continue;
    const [, indent, items, read, plain] = m as unknown as readonly [string, string, string, string | undefined, string | undefined];
    const from = (read ?? plain) as string;
    const [, first, to, second] = next as unknown as readonly [string, string, string, string];
    const start = out.lastIndexOf(`${indent}const ${from} = [];`, i);
    const home = out.findLastIndex((x, k) => k < i && x.trimStart() === `const ${to} = [];`);
    if (first !== items || second !== items || countInBlock(out, i, items) !== 3 || home < 0 || start < home || openerOf(out, start) !== openerOf(out, i)) continue;
    const body = out.slice(start + 1, i);
    const uses = body.filter((x) => hasWord(x, from));
    const only = uses.every((x) => (countIn(x, from) === 1 && (x.trimStart().startsWith(`${from}.push(`) || length.test(x))));
    if (!only || countInBlock(out, start, from) !== uses.length + 2 || body.some((x) => hasWord(x, to) || stops.test(x)) || !undone(out, i, home, to)) continue;
    out.splice(start, i + 2 - start, ...body.map((x) => (hasWord(x, from) ? renamed(x, from, to) : x)));
    // The loop around the two can now be such a loop too.
    i = home;
  }
  return out;
}

/** A constant of the run or a column: its name and its last line. The last line is -1 for a block with no end. */
interface Constant {
  readonly name: string;
  readonly last: number;
}

/** This function gives the reader of the constants: the constant that starts at a line, or `undefined` for another line. */
function constantsOf(lines: readonly string[]): (at: number) => Constant | undefined {
  const declared = declaredOf();
  /** The last line of each kind of constant. */
  const lastOf = ({ kind, indent }: Declared, at: number): number => {
    if (kind === "constant" || kind === "pack") return at;
    if (kind === "held") return lines[at + 1] === "  try {" ? lines.indexOf("  }", at) : -1;
    return lines.indexOf(`${indent}});`, at);
  };
  return (at) => {
    const c = declared(lines[at] as string);
    return c === undefined ? undefined : { name: c.name, last: lastOf(c, at) };
  };
}

/**
 * This function removes each constant of the run that no code reads (COMPILE.MODULE.SIZE.DEAD). The code of a constant
 * has no effect, and the constant holds each failure of that code. A lazy cell with no read does not run. A print that
 * the printer drops leaves its columns and their packs, in the run and in a function, so the pass removes these too. The
 * parameters of a function come from the code that it keeps, so such a column can read a name with no declaration.
 */
export function deadConstants(lines: readonly string[]): readonly string[] {
  const out = withoutDead(lines);
  return out.length === lines.length ? lines : deadConstants(out);
}

/**
 * This function removes each constant that no other line reads. One text of all the lines answers each question, so a
 * removal starts no new walk (COMPILE.MODULE.COST). A constant that only such a constant reads goes in the next round.
 */
function withoutDead(lines: readonly string[]): readonly string[] {
  const text = lines.join("\n");
  const constantAt = constantsOf(lines);
  const out: string[] = [];
  // The place of the line `i` in the text.
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const c = constantAt(i);
    const end = start + (lines[i] as string).length + 1;
    // A block with no end stays.
    if (c !== undefined && c.last >= i) {
      let after = end;
      for (let k = i + 1; k <= c.last; k++) after += (lines[k] as string).length + 1;
      // No line before the constant has its name, and no line after it.
      if (wordAt(text, c.name, 0) === wordAt(text, c.name, start) && wordAt(text, c.name, after) < 0) {
        i = c.last;
        start = after;
        continue;
      }
    }
    out.push(lines[i] as string);
    start = end;
  }
  return out;
}

/** This function gives the declarations that the text `roots` reads, also through other declarations. */
export function liveDecls(decls: ReadonlyMap<string, string>, roots: string): ReadonlyMap<string, string> {
  const live = new Set<string>();
  // The walk also reads each text that it adds.
  const texts = [roots];
  for (const text of texts) {
    for (const [name, decl] of decls) {
      if (live.has(name) || !hasWord(text, name)) continue;
      live.add(name);
      texts.push(decl);
    }
  }
  return new Map([...decls].filter(([name]) => live.has(name)));
}

/** The tokens of the body of a function of an op. A body with another token has no inline form. */
const BODY_TOKEN = (): RegExp => /\s+|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\.{3}|\.\d\w*|\d[\w.]*|\.[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*|===|!==|\?\?|&&|\|\||\*\*|<<|>>>|>>|==|!=|<=|>=|\+\+|--|=>|\?\.|[-+*/%<>!?:,&|^~()[\]{}]/y;

/** The tokens that change a value or start a function. */
const NOT_INLINE: ReadonlySet<string> = new Set(["++", "--", "=>"]);

/** The words that an inline body can read at each place of a module. */
const PLAIN_WORDS: ReadonlySet<string> = new Set(["true", "false", "null", "NaN", "Infinity", "typeof", "void"]);

/** The words that end no value, so a slash after them starts a regular expression. */
const NOT_VALUES: ReadonlySet<string> = new Set(["typeof", "void"]);

/** This function gives the tokens of a body, or `undefined` for a body with another token. */
function tokensOf(body: string): readonly string[] | undefined {
  const out: string[] = [];
  const token = BODY_TOKEN();
  while (token.lastIndex < body.length) {
    const m = token.exec(body);
    if (m === null || NOT_INLINE.has(m[0])) return undefined;
    out.push(m[0]);
  }
  return out;
}

/** This function tells if a token ends a value, so a slash after it is a division. */
const endsValue = (t: string): boolean => t === ")" || t === "]" || t === "}" || (/^[\w$."']/.test(t) && t !== "..." && !NOT_VALUES.has(t));

/** This function tells if a token is a name or a word of the language. */
const isWord = (t: string): boolean => /^[A-Za-z_$]/.test(t);

/** This function tells if a token is a space. */
const isSpace = (t: string): boolean => /^\s/.test(t);

/** The part of an inline body: a text, or the index of a parameter. */
type BodyPart = string | number;

/**
 * This function gives the parts of the body of an arrow function, or `undefined` for a body that a site cannot hold.
 * The body must be an expression with no assignment and no function. Each of its words must be a parameter, a global or
 * a key of an object. Thus a local name of the site cannot take the place of a word of the body.
 */
function bodyParts(params: readonly string[], body: string, globals: ReadonlySet<string>): readonly BodyPart[] | undefined {
  const tokens = tokensOf(body.trim());
  if (tokens === undefined || tokens[0] === "{") return undefined;
  const parts: BodyPart[] = [];
  const open: string[] = [];
  let last = "";
  for (const [i, t] of tokens.entries()) {
    if (isSpace(t)) {
      parts.push(" ");
      continue;
    }
    const next = tokens.slice(i + 1).find((x) => !isSpace(x));
    if (t === "/" && !endsValue(last)) return undefined;
    if (t === "(" || t === "[" || t === "{") open.push(t);
    if (t === ")" || t === "]" || t === "}") open.pop();
    const at = params.indexOf(t);
    const key = open.at(-1) === "{" && (last === "{" || last === ",");
    // A word after an optional chain is the name of a key, as the token `.x` of a plain read (V-098).
    if (!isWord(t) || last === "?." || (key && next === ":")) parts.push(t);
    else if (key && next !== "," && next !== "}") return undefined;
    else if (at >= 0) parts.push(...(key ? [`${t}:`, at] : [at]));
    else if (PLAIN_WORDS.has(t) || globals.has(t)) parts.push(t);
    else return undefined;
    last = t;
  }
  return parts;
}

/** The declaration of a function of an op or of a check of a domain, as an arrow function. */
const OP_DECL = (): RegExp => /^const ((?:op|v)_\w+) = (?:\(([\w$,\s]*)\)|([A-Za-z_$][\w$]*))\s*=>([\s\S]*);$/;

/** The name, the parameters and the parts of an inline form. */
interface OpForm {
  readonly name: string;
  readonly params: readonly string[];
  readonly parts: readonly BodyPart[];
}

/** This function gives the form of a declaration, or `undefined` for a declaration without one. */
function opForm(text: string, globals: ReadonlySet<string>): OpForm | undefined {
  const m = OP_DECL().exec(text);
  if (m === null) return undefined;
  const params = (m[2] ?? m[3] ?? "").split(",").map((x) => x.trim()).filter((x) => x !== "");
  const parts = bodyParts(params, m[4] as string, globals);
  return parts === undefined || params.length === 0 ? undefined : { name: m[1] as string, params, parts };
}

/**
 * This function gives a text with the call of `f` as its body. It gives `undefined` when the text has no call with a
 * name for each argument.
 */
function withSite(text: string, f: OpForm): string | undefined {
  const site = new RegExp(`(?<![\\w$.])${f.name}\\(([A-Za-z_$][\\w$]*(?:, [A-Za-z_$][\\w$]*)*)\\)`, "g");
  const out = rewritten(text, site, (match) => {
    const args = (match[1] as string).split(", ");
    return args.length === f.params.length ? `(${f.parts.map((p) => (typeof p === "number" ? (args[p] as string) : p)).join("")})` : match[0];
  });
  return out === text ? undefined : out;
}

/**
 * This function prints each function of an op with one call at that call (COMPILE.MODULE.SIZE.INLINE). Each argument
 * must be a name, so the arguments have no order, and a second read of a parameter reads the same value.
 */
export function inlineOps(parts: TidyParts): Tidied {
  const { kept, globals } = parts;
  const decls = new Map(parts.decls);
  const lines = [...parts.lines];
  const all = [kept, ...decls.values(), ...lines].join("\n");
  for (const [name, text] of parts.decls) {
    // Only an op and a check of a domain have an inline form (`OP_DECL`), so the pass reads the text of no other declaration.
    const f = (name.startsWith("op_") || name.startsWith("v_")) && countIn(all, name) === 2 ? opForm(text, globals) : undefined;
    if (f === undefined) continue;
    const at = lines.findIndex((x) => withSite(x, f) !== undefined);
    if (at >= 0) {
      lines[at] = withSite(lines[at] as string, f) as string;
      decls.delete(name);
      continue;
    }
    // A check of the result of an op calls the check of its domain.
    const check = [...decls].find(([k, x]) => k.startsWith("k_") && withSite(x, f) !== undefined);
    if (check !== undefined) {
      decls.set(check[0], withSite(check[1], f) as string);
      decls.delete(name);
    }
  }
  return { decls, lines };
}

/** The helper of a catch that keeps only the error of Vex (COMPILE.MODULE.FAULT). */
const FAULT_KEEP = "function FK(x) { if (x !== E) throw x; }";
/** The helper that gives the error of Vex for each exception of a copy of a function of a domain. */
const FAULT_WRAP = "function FW(f) { return (...a) => { try { return f(...a); } catch { throw E; } }; }";

/** This function gives a line where each catch rethrows each value that is not the error of Vex. */
function narrowCatches(line: string): string {
  return rewritten(line, /catch \{/g, () => "catch ($f) { FK($f);");
}

/** This function gives the declaration of a copy of a function of a domain, inside the wrapper. */
function wrapFaults(name: string, text: string): string {
  return `const ${name} = FW(${text.slice(`const ${name} = `.length, -1)});`;
}

/**
 * This function gives the form of a module where a catch keeps only the error of Vex (COMPILE.MODULE.FAULT). The start
 * of a fault tells the two cases. A copy of a function of a domain gives the error of Vex for each exception, as in the
 * interpreter. Another exception comes from the printed code, and it leaves the run.
 */
export function keepFaults(parts: Tidied, copied: ReadonlySet<string>): Tidied {
  const decls = new Map([...parts.decls].map(([name, text]) => [name, copied.has(name) ? wrapFaults(name, text) : narrowCatches(text)]));
  decls.set("FK", FAULT_KEEP);
  decls.set("FW", FAULT_WRAP);
  return { decls, lines: parts.lines.map(narrowCatches) };
}

/** The statement that ends a filter in place, with its array and its count. */
const KEEP_FIRST = (): RegExp => /^(\s*)KS\((\w+), (\w+)\);$/;

/** The write of a cache on an array. */
const CACHE_WRITE = (): RegExp => /\.(?:ix|vl) = (?!undefined)/;

/**
 * This function prints the end of a filter in place with no call (COMPILE.MODULE.SIZE.KEEP). The helper `KS` also removes
 * the caches of the array. A module where no declaration writes a cache has none to remove. The loop pops the last items,
 * because V8 has a fast path for `pop`. A write of a shorter length goes to the runtime of V8 at each call.
 */
export function keepsLength(parts: Tidied, kept: string): Tidied {
  if (!parts.decls.has("KS") || [kept, ...parts.decls.values(), ...parts.lines].some((x) => CACHE_WRITE().test(x))) return parts;
  return { decls: new Map([...parts.decls].filter(([name]) => name !== "KS")), lines: parts.lines.map((x) => x.replace(KEEP_FIRST(), "$1while ($2.length > $3) $2.pop();")) };
}

/** The kinds of statement where a rule of the pass can start. */
type Kind = "key" | "alias" | "constant" | "cell" | "column" | "literal" | "store" | "held" | "copy";

/** This function tells if the character at a place of a text is a digit. A place outside the text has no character. */
function isDigit(text: string, at: number): boolean {
  const c = text.charCodeAt(at);
  return c >= 48 && c <= 57;
}

/**
 * This function gives the kinds of statement that the lines can have. It reads each line one time for all the rules, and
 * it makes no pattern. A kind too many only starts a rule that changes nothing. A kind too few loses a change, so each
 * test here is wider than the pattern of its rule.
 */
function kindsIn(lines: readonly string[]): ReadonlySet<Kind> {
  const kinds = new Set<Kind>();
  for (const line of lines) {
    const at = indentOf(line);
    if (line.startsWith("const ", at)) {
      const name = at + "const ".length;
      if (line.startsWith("j", name)) kinds.add("key");
      if (line.startsWith("z", name)) kinds.add("copy");
      if (line.startsWith("c", name)) {
        kinds.add("constant");
        if (line.startsWith("col", name)) kinds.add("column");
        else if (line.endsWith(" = L(() => {")) kinds.add("cell");
      }
      // The value of an alias and of a short literal is one word, so it has no space and no bracket. The word of an alias
      // is a fresh name or `o`, so it starts with a letter and ends with a digit or is `o`.
      const value = line.indexOf(" = ", name) + " = ".length;
      if (!line.includes(" ", value) && !line.includes("(", value)) {
        const word = line.slice(value, -1);
        if (isDigit(word, 0) || word === "true" || word === "false") kinds.add("literal");
        else if (isDigit(word, word.length - 1) || word === "o") kinds.add("alias");
      }
    } else if (line.startsWith("let c", at) || line.startsWith("let PK", at)) kinds.add("constant");
    else {
      if (line.startsWith("b", at)) kinds.add("held");
      if (line.includes(" = t", at) && isDigit(line, line.indexOf(" = t", at) + " = t".length)) kinds.add("store");
    }
  }
  return kinds;
}

/**
 * This function gives the statements of a run after each rule of the pass. A rule starts only when the lines have its
 * kind of statement, because the first run of each rule costs a compilation (COMPILE.MODULE.COST). Most small modules
 * start no rule. A rule can make a statement of another kind, so a change asks for a new walk before a rule is left out.
 * Each change of a rule removes a line, so the count of the lines shows a change.
 */
export function tidyLines(lines: readonly string[]): readonly string[] {
  const rules: readonly (readonly [Kind, (lines: readonly string[]) => readonly string[]])[] = [
    ["key", deadKeys],
    ["alias", aliases],
    ["constant", deadConstants],
    ["cell", onceCells],
    ["column", onceColumns],
    ["literal", literals],
    ["store", stores],
    ["held", heldOnce],
    ["copy", copies],
    ["constant", deadConstants],
  ];
  let out = lines;
  let walked = lines;
  let kinds = kindsIn(lines);
  for (const [kind, rule] of rules) {
    if (!kinds.has(kind) && walked.length !== out.length) {
      walked = out;
      kinds = kindsIn(out);
    }
    if (kinds.has(kind)) out = rule(out);
  }
  return out;
}

/**
 * This function gives the smaller form of a module, with the same behavior (COMPILE.MODULE.SIZE). With `faults` at
 * `throw`, each function of a domain stays a declaration, so the wrapper of `keepFaults` holds each of its exceptions.
 */
export function tidy(parts: TidyParts, faults: "value" | "throw" = "value"): Tidied {
  const lines = tidyLines(parts.lines);
  const decls = liveDecls(parts.decls, [parts.kept, ...lines].join("\n"));
  const live = keepsLength({ decls, lines }, parts.kept);
  const small = faults === "throw" ? live : inlineOps({ ...parts, ...live });
  // Each change of the two rules removes a declaration. With no change, the declarations have no new dead one.
  if (small.decls.size === decls.size) return { decls, lines };
  return { decls: liveDecls(small.decls, [parts.kept, ...small.lines].join("\n")), lines: small.lines };
}

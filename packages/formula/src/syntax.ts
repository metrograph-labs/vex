/**
 * The syntax of the formula language: a syntax profile for the syntax kit of coeval, and the syntax tree. The kit reads
 * the text into a document with the place of each part, and `parseFormula` gives the tree of the language from it.
 * Refer to `spec/formula.md`. Each node of the tree has the span of its text, for error messages.
 */
import { parseSpans, type Json, type SyntaxFixity, type SyntaxOperator, type SyntaxProfile, type SyntaxSpan } from "@mark1russell7/coeval";
import { isRecord } from "@mark1russell7/optional/read";
import { MAX_NESTING, type FixJoin } from "@mark1russell7/vex";

/** A part of the source text, from `start` to `end` (not included). */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** An error of a formula: a message and the span of the text that has the problem. */
export class FormulaSyntaxError extends Error {
  readonly span: Span;
  constructor(message: string, span: Span) {
    super(message);
    this.name = "FormulaSyntaxError";
    this.span = span;
  }
}

/** The longest formula that the reader accepts, so a pasted text cannot block the page. */
export const MAX_LENGTH = 10_000;

/**
 * The operators with two values, from the loosest to the tightest. The order is the order of a spreadsheet, and each
 * operator is left-associative, also `^` (FORMULA.PRECEDENCE).
 */
const LEVELS = [["=", "<>", "<", "<=", ">", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]] as const;

/** The operators, longest first, so `<=` is one token and not `<` and `=`. */
export const OPERATORS: readonly BinaryOp[] = LEVELS.flat().toSorted((a, b) => b.length - a.length);

/** A cell address of a grid with a dollar sign, for example `$A$1`. The dollar signs have no effect on the address. */
const ADDRESS_ABS = /\$[A-Za-z]{1,3}\$?\d+|[A-Za-z]{1,3}\$\d+/y;
/** A cell address of a grid, for example `B12`. */
export const ADDRESS: RegExp = /^([A-Za-z]{1,3})(\d+)$/;

const operator = (symbol: string, kind: string, fixity: SyntaxFixity, prec: number): SyntaxOperator => ({ symbol, kind, fixity, prec });

/**
 * The syntax of the formula language as data. `WHERE` and `UNTIL` are the loosest operators, thus the test after them is
 * one expression. A sign before a value and the colon of a range are the tightest.
 */
export const FORMULA_SYNTAX: SyntaxProfile = {
  caseless: true,
  literals: { signed: false, numbers: "loose", strings: { quote: '"', escape: "double" }, words: { true: true, false: false } },
  refs: {
    bare: "names",
    roots: ["this", "parent"],
    unicode: true,
    quotes: "brackets",
    index: "step.name",
    call: "step.call",
    // The dollar signs are not in the document, thus such a text does not come back from it.
    patterns: [{ pattern: ADDRESS_ABS, read: (text) => ["names", text.replaceAll("$", "")], write: () => undefined }],
  },
  operators: [
    operator("WHERE", "part.where", "infix", 1),
    operator("UNTIL", "part.until", "prefix", 1),
    ...LEVELS.flatMap((level, i) => level.map((op) => operator(op, `binary.${op}`, "infix", i + 2))),
    operator("-", "sign.-", "prefix", 8),
    operator("+", "sign.+", "prefix", 8),
    operator(":", "part.range", "infix", 9),
  ],
  calls: { ops: true },
  maxDepth: MAX_NESTING,
};

/**
 * A step of navigation before a column name: `this.`, `parent.`, `row(n).`, `row("name").`, `index(e).` or
 * `table("name").`. A step `table("name").` moves to another table of the document. A step `index(e).` moves to the
 * row at the position that the value of `e` gives.
 */
export type Nav =
  | { readonly t: "this" }
  | { readonly t: "parent" }
  | { readonly t: "row"; readonly n: number }
  | { readonly t: "index"; readonly e: Ast; readonly span: Span }
  | { readonly t: "key"; readonly name: string; readonly span: Span }
  | { readonly t: "table"; readonly name: string; readonly span: Span };

/** The axes of an aggregate. */
export const AXES = ["children", "descendants", "ancestors", "siblings", "others", "all"] as const;
export type AxisName = (typeof AXES)[number];

/**
 * The axis of an aggregate. It is a named axis, or `rows(from, to)` with the rows at the offsets from `from` to `to`.
 * In a grid, it can also be a range of cells, for example `B2:D4`.
 */
export type AggAxis =
  | AxisName
  | { readonly from: number; readonly to: number }
  | { readonly range: { readonly from: string; readonly to: string } }
  | { readonly table: string };

/** This function gives the text of the axis of an aggregate, as a formula writes it. */
export const axisText = (a: AggAxis): string =>
  typeof a === "string" ? a : "range" in a ? `${a.range.from}:${a.range.to}` : "table" in a ? `table(${quoteText(a.table)})` : `rows(${a.from}, ${a.to})`;

/** This function gives a text in double quotes, with two quotes for each quote, as a formula writes it. */
export const quoteText = (s: string): string => `"${s.replaceAll('"', '""')}"`;

/** The aggregates: a function of the values of an axis. */
export const AGGREGATES = { SUM: "sum", AVERAGE: "mean", MIN: "min", MAX: "max", COUNT: "count", ANY: "any", ALL: "all" } as const;
export type AggregateName = keyof typeof AGGREGATES;

export type BinaryOp = "+" | "-" | "*" | "/" | "^" | "&" | "=" | "<>" | "<" | "<=" | ">" | ">=";

/** A name of a loop: its first value at the row of the formula, and its value after a step. */
export interface LoopName {
  readonly name: string;
  readonly span: Span;
  readonly first: Ast;
  readonly step: Ast;
}

/** The largest limit of `ITERATE`. */
export const MAX_ITERATE = 100_000;

/** The syntax tree of a formula. */
export type Ast =
  | { readonly k: "num"; readonly v: number; readonly span: Span }
  | { readonly k: "str"; readonly v: string; readonly span: Span }
  | { readonly k: "bool"; readonly v: boolean; readonly span: Span }
  | { readonly k: "name"; readonly nav: readonly Nav[]; readonly name: string; readonly span: Span }
  | { readonly k: "neg"; readonly arg: Ast; readonly span: Span }
  | { readonly k: "binary"; readonly op: BinaryOp; readonly left: Ast; readonly right: Ast; readonly span: Span }
  | { readonly k: "call"; readonly fn: string; readonly fnSpan: Span; readonly args: readonly Ast[]; readonly span: Span }
  | {
      readonly k: "agg";
      readonly fn: AggregateName;
      readonly fnSpan: Span;
      readonly nav: readonly Nav[];
      readonly axis: AggAxis;
      readonly where?: Ast;
      readonly body?: Ast;
      readonly span: Span;
    }
  /** `ITERATE(limit, name, first, step, ..., result, UNTIL test)`: an iteration with names (FORMULA.ITERATE). */
  | { readonly k: "iterate"; readonly fnSpan: Span; readonly limit: number; readonly names: readonly LoopName[]; readonly until?: Ast; readonly result: Ast; readonly span: Span }
  /** `FOLD(axis WHERE test, name, first, step, ..., result)`: a fold over the rows of an axis (FORMULA.FOLD). */
  | {
      readonly k: "fold";
      readonly fnSpan: Span;
      readonly nav: readonly Nav[];
      readonly axis: AggAxis;
      readonly where?: Ast;
      readonly names: readonly LoopName[];
      readonly result: Ast;
      readonly span: Span;
    }
  /** `FIX(name, join, first, step)`: a column with one value for each row, after the rounds of its step (FORMULA.FIX). */
  | { readonly k: "fix"; readonly fnSpan: Span; readonly name: string; readonly join: FixJoin; readonly first: Ast; readonly step: Ast; readonly span: Span }
  /** `LAST(name)`: the value of the row in the last round of the `FIX` with the name (FORMULA.FIX). */
  | { readonly k: "last"; readonly fnSpan: Span; readonly name: string; readonly span: Span };

/** The words of the joins of `FIX`, by their capital letters. */
const FIX_JOINS: ReadonlyMap<string, FixJoin> = new Map([["OR", "or"], ["AND", "and"], ["MAX", "max"], ["MIN", "min"]]);

const RANGE_ONLY = "a range like A1:B3 is valid only as the argument of an aggregate, for example SUM(A1:B3)";
const WORD = /^[A-Za-z_]\w*$/;
const AXIS_WORDS: ReadonlySet<string> = new Set(AXES);

/** A document of the kit with its place in the text. */
interface Part {
  readonly doc: Json;
  readonly at: SyntaxSpan;
}

/** A document of a kind, for example `["ops", "SUM"]`, with its value. */
interface Node {
  readonly type: string | readonly string[];
  readonly value: Json;
}

/** One step of a path: a name with its text, or a call. `plain` is `false` for a name between brackets. */
type Step =
  | { readonly t: "name"; readonly name: string; readonly plain: boolean; readonly span: Span }
  | { readonly t: "call"; readonly fn: string; readonly fnSpan: Span; readonly args: readonly Part[]; readonly span: Span };

const fail = (message: string, span: Span): never => {
  throw new FormulaSyntaxError(message, span);
};
const spanOf = (at: SyntaxSpan): Span => ({ start: at.offset, end: at.offset + at.length });
const nodeOf = (doc: Json): Node | undefined => (isRecord(doc) ? (doc as unknown as Node) : undefined);

/** This function gives the item `i` of the value of a document, with its place. */
const item = (p: Part, i: number): Part => ({ doc: ((nodeOf(p.doc) as Node).value as readonly Json[])[i] as Json, at: p.at.parts?.[i] ?? p.at });

/** This function gives the family and the name of the kind of a document, for example `binary` and `+`. */
function kindOf(doc: Json): readonly [family: string, name: string] {
  const type = nodeOf(doc)?.type;
  return typeof type === "string" ? [type, ""] : [type?.[0] ?? "", type?.[1] ?? ""];
}

const isPart = (doc: Json, name: string): boolean => {
  const [family, kind] = kindOf(doc);
  return family === "part" && kind === name;
};

/** The reader of one formula: it gives the syntax tree from the document of the kit. */
class Reader {
  private readonly text: string;
  constructor(text: string) {
    this.text = text;
  }

  /** This method gives a part of the text for a message. */
  private quoted(span: Span): string {
    return `"${this.text.slice(span.start, span.end)}"`;
  }

  /** This method gives the steps of a path, for example of `parent.row(-1).cost`. Another document gives `undefined`. */
  private steps(p: Part): Step[] | undefined {
    const [family, name] = kindOf(p.doc);
    if (family === "ref") {
      const path = (nodeOf(p.doc) as Node).value as readonly (string | number)[];
      return path.slice(path[0] === "names" ? 1 : 0).map((key, i): Step => {
        const at = p.at.parts?.[path[0] === "names" ? i + 1 : i] ?? p.at;
        const span = spanOf(at);
        const plain = this.text[span.start] !== "[";
        if (plain && /\d/.test(this.text.charAt(span.start))) return fail(`${this.quoted(span)} is not a word. Write a name that starts with a digit in brackets`, span);
        // The document has the root of the profile. The name of a column keeps the letters of the text.
        return { t: "name", name: plain && i === 0 && path[0] !== "names" ? this.text.slice(span.start, span.end) : String(key), plain, span };
      });
    }
    if (family === "ops") {
      const args = ((nodeOf(p.doc) as Node).value as readonly Json[]).map((_, i) => item(p, i));
      const start = p.at.offset + (/^[\s(]*/.exec(this.text.slice(p.at.offset)) as RegExpExecArray)[0].length;
      // A name between brackets does not name a function.
      if (this.text[start] === "[") return undefined;
      return [{ t: "call", fn: name, fnSpan: { start, end: start + name.length }, args, span: spanOf(p.at) }];
    }
    if (family !== "step") return undefined;
    const before = this.steps(item(p, 0));
    if (before === undefined) return undefined;
    const last = item(p, 1);
    if (name === "call") return [...before, ...(this.steps(last) ?? [])];
    const span = spanOf(last.at);
    return [...before, { t: "name", name: last.doc as string, plain: this.text[span.start] !== "[", span }];
  }

  /** This method gives the navigation at the start of a path, and the number of its steps. The last step is not navigation. */
  private nav(steps: readonly Step[]): readonly Nav[] {
    const out: Nav[] = [];
    for (const step of steps.slice(0, -1)) {
      const nav = step.t === "name" ? this.wordNav(step) : this.callNav(step);
      if (nav === undefined) break;
      out.push(nav);
    }
    return out;
  }

  private wordNav(step: Extract<Step, { t: "name" }>): Nav | undefined {
    const word = step.name.toLowerCase();
    return step.plain && (word === "this" || word === "parent") ? { t: word } : undefined;
  }

  private callNav(step: Extract<Step, { t: "call" }>): Nav | undefined {
    const word = step.fn.toLowerCase();
    if (word !== "row" && word !== "index" && word !== "table") return undefined;
    const [arg, more] = step.args;
    if (arg === undefined || more !== undefined) return fail(`${word}(...) before a name takes one argument`, step.span);
    if (word === "index") return { t: "index", e: this.ast(arg), span: { start: step.fnSpan.start, end: step.span.end } };
    if (typeof arg.doc === "string") return { t: word === "row" ? "key" : "table", name: arg.doc, span: spanOf(arg.at) };
    if (word === "table") return fail("the name of a table is a text in double quotes", spanOf(arg.at));
    return { t: "row", n: this.whole(arg, "the row offset must be a whole number") };
  }

  /** This method reads a whole number with an optional sign. */
  private whole(p: Part, message: string): number {
    const [family, sign] = kindOf(p.doc);
    const number = family === "sign" ? item(p, 0) : p;
    const value = (sign === "-" && family === "sign" ? -1 : 1) * (typeof number.doc === "number" ? number.doc : Number.NaN);
    return Number.isSafeInteger(value) ? value : fail(message, spanOf(number.at));
  }

  /** This method reads the axis of an aggregate or of a fold. A path without an axis gives `undefined`. */
  private axis(p: Part): { readonly nav: readonly Nav[]; readonly axis: AggAxis; readonly rest: readonly Step[] } | undefined {
    const steps = this.steps(p);
    if (steps === undefined) return undefined;
    // table("name") is the axis of the rows of another table, but table("name").row("row"). reads one row of it. The
    // axis has no navigation before it, because the rows of a table do not depend on the row of the formula.
    const [first, second] = steps;
    if (first?.t === "call" && first.fn.toLowerCase() === "table" && !(second?.t === "call" && second.fn.toLowerCase() === "row")) {
      const table = this.callNav(first);
      if (table?.t === "table") return { nav: [], axis: { table: table.name }, rest: steps.slice(1) };
    }
    const nav = this.nav(steps);
    const at = steps[nav.length];
    const rest = steps.slice(nav.length + 1);
    if (at?.t === "name") return at.plain && AXIS_WORDS.has(at.name.toLowerCase()) ? { nav, axis: at.name.toLowerCase() as AxisName, rest } : undefined;
    if (at?.fn.toLowerCase() !== "rows") return undefined;
    const [from, to, more] = at.args;
    if (from === undefined || to === undefined || more !== undefined) return fail("rows(from, to) needs two offsets, for example rows(-1, 0)", at.span);
    const offset = (arg: Part): number => this.whole(arg, "the offsets of rows(from, to) must be whole numbers");
    return { nav, axis: { from: offset(from), to: offset(to) }, rest };
  }

  /** This method splits `axis WHERE test`. */
  private tested(p: Part): { readonly head: Part; readonly where?: Ast } {
    return isPart(p.doc, "where") ? { head: item(p, 0), where: this.ast(item(p, 1)) } : { head: p };
  }

  /** This method gives the syntax tree of an expression. */
  ast(p: Part): Ast {
    const span = spanOf(p.at);
    const { doc } = p;
    if (typeof doc === "number") return { k: "num", v: doc, span };
    if (typeof doc === "string") return { k: "str", v: doc, span };
    if (typeof doc === "boolean") return { k: "bool", v: doc, span };
    const [family, name] = kindOf(doc);
    if (family === "binary") return { k: "binary", op: name as BinaryOp, left: this.ast(item(p, 0)), right: this.ast(item(p, 1)), span };
    if (family === "sign") {
      const arg = this.ast(item(p, 0));
      return name === "-" ? { k: "neg", arg, span } : { ...arg, span };
    }
    if (family === "part") return this.misplaced(p, name);
    // The number has too many digits for a float: the compiler gives the error.
    if (family === "ext") return { k: "num", v: Number.POSITIVE_INFINITY, span };
    const steps = this.steps(p);
    if (steps === undefined) return fail("a dot is valid only after this, parent, row(n), index(e) or table(\"name\")", span);
    return this.path(steps, span);
  }

  /** This method gives the error of a part that is valid only in an argument of some functions. */
  private misplaced(p: Part, name: string): never {
    const start = name === "until" ? p.at.offset : item(p, 0).at.offset + item(p, 0).at.length;
    const at = start + (/^[\s(]*/.exec(this.text.slice(start)) as RegExpExecArray)[0].length;
    if (name === "range") return fail(RANGE_ONLY, { start: at, end: at + 1 });
    return fail(name === "until" ? "UNTIL is valid only in the last argument of ITERATE" : "WHERE is valid only after the axis of an aggregate or of FOLD", { start: at, end: at + 5 });
  }

  /** This method reads a name with its navigation, or a call of a function. */
  private path(steps: readonly Step[], span: Span): Ast {
    const nav = this.nav(steps);
    const [last, next] = steps.slice(nav.length) as [Step, Step?];
    if (last.t === "call") return nav.length === 0 && next === undefined ? this.call(last) : fail(`a column name is necessary after the navigation, not ${this.quoted(last.span)}`, last.span);
    if (last.plain && AXIS_WORDS.has(last.name.toLowerCase())) return fail(`"${last.name}" is an axis. An axis is valid only as the first argument of an aggregate, for example SUM(${last.name}.cost)`, last.span);
    if (next !== undefined) return fail(`${this.quoted(next.span)} is not expected here: ${this.quoted(last.span)} is not a navigation`, next.span);
    return { k: "name", nav, name: last.name, span };
  }

  private call(step: Extract<Step, { t: "call" }>): Ast {
    const upper = step.fn.toUpperCase();
    if (upper === "ITERATE") return this.iterate(step);
    if (upper === "FOLD") return this.fold(step);
    if (upper === "FIX") return this.fix(step);
    if (upper === "LAST") return this.last(step);
    if (Object.hasOwn(AGGREGATES, upper)) {
      const agg = this.aggregate(upper as AggregateName, step);
      if (agg !== undefined) return agg;
    }
    return { k: "call", fn: step.fn, fnSpan: step.fnSpan, args: step.args.map((arg) => this.ast(arg)), span: step.span };
  }

  /** This method reads an aggregate. A call without an axis or a range gives `undefined`: then it is an op of the domains. */
  private aggregate(fn: AggregateName, step: Extract<Step, { t: "call" }>): Ast | undefined {
    const [first, value, more] = step.args;
    if (first === undefined) return undefined;
    const { fnSpan, span } = step;
    if (isPart(first.doc, "range")) {
      const [from, to] = [this.address(item(first, 0)), this.address(item(first, 1))];
      if (from === undefined || to === undefined) return fail("a range needs two cell addresses, for example A1:B3", spanOf(first.at));
      if (value !== undefined) return fail(`${fn} takes only one range`, spanOf(value.at));
      return { k: "agg", fn, fnSpan, nav: [], axis: { range: { from, to } }, span };
    }
    const { head, where } = this.tested(first);
    const found = this.axis(head);
    if (found === undefined) return undefined;
    const { nav, axis, rest } = found;
    const [column, extra] = rest;
    const wrong = extra ?? (column?.t === "call" ? column : undefined);
    if (wrong !== undefined) return fail(`${this.quoted(wrong.span)} is not expected after the axis or its column`, wrong.span);
    if (column !== undefined && value !== undefined) return fail(`${fn} has a column after the axis, so it takes no second argument`, spanOf(value.at));
    if (more !== undefined) return fail(`${fn} takes an axis and one value`, spanOf(more.at));
    const body = column === undefined ? (value === undefined ? undefined : this.ast(value)) : this.path([column], column.span);
    return { k: "agg", fn, fnSpan, nav, axis, ...(where === undefined ? {} : { where }), ...(body === undefined ? {} : { body }), span };
  }

  /** This method gives a cell address in capital letters. Another document gives `undefined`. */
  private address(p: Part): string | undefined {
    const [step, more] = this.steps(p) ?? [];
    return more === undefined && step?.t === "name" && step.plain && ADDRESS.test(step.name) ? step.name.toUpperCase() : undefined;
  }

  /** This method gives the word of a name of the function `fn`. Another part is an error. */
  private word(p: Part, fn: string): string {
    const [step, more] = this.steps(p) ?? [];
    return more === undefined && step?.t === "name" && WORD.test(step.name) ? step.name : fail(`a name of ${fn} must be a word, for example x`, spanOf(p.at));
  }

  /** This method reads the names of a loop and its result: `name, first, step` for each name, and then the result. */
  private loop(fn: string, args: readonly Part[], span: Span): { readonly names: readonly LoopName[]; readonly result: Ast } {
    const result = args.at(-1);
    if (result === undefined || args.length % 3 !== 1) return fail(`${fn} needs a name, a first value and a step for each name, and then a result`, { start: args[0]?.at.offset ?? span.start, end: span.end });
    const names: LoopName[] = [];
    for (let k = 0; k + 1 < args.length; k += 3) {
      const [at, first, step] = args.slice(k, k + 3) as [Part, Part, Part];
      const name = this.word(at, fn);
      if (names.some((n) => n.name === name)) return fail(`the name "${name}" is already a name of this ${fn}`, spanOf(at.at));
      names.push({ name, span: spanOf(at.at), first: this.ast(first), step: this.ast(step) });
    }
    return { names, result: this.ast(result) };
  }

  private iterate({ args, fnSpan, span }: Extract<Step, { t: "call" }>): Ast {
    const [limit, ...rest] = args;
    const value = limit?.doc;
    if (typeof value !== "number" || !Number.isInteger(value) || value > MAX_ITERATE) return fail(`the limit of ITERATE must be a whole number from 0 to ${MAX_ITERATE}`, limit === undefined ? span : spanOf(limit.at));
    // UNTIL before a value is the test of the loop, and it is the last argument.
    const last = rest.at(-1);
    const until = last !== undefined && isPart(last.doc, "until") ? this.ast(item(last, 0)) : undefined;
    const { names, result } = this.loop("ITERATE", until === undefined ? rest : rest.slice(0, -1), span);
    return { k: "iterate", fnSpan, limit: value, names, ...(until === undefined ? {} : { until }), result, span };
  }

  private fold({ args, fnSpan, span }: Extract<Step, { t: "call" }>): Ast {
    const [first, ...rest] = args;
    const { head, where } = first === undefined ? { head: undefined, where: undefined } : this.tested(first);
    const found = head === undefined ? undefined : this.axis(head);
    if (found === undefined || found.rest.length > 0) return fail("the first argument of FOLD is an axis, for example children", head === undefined ? span : spanOf(head.at));
    return { k: "fold", fnSpan, nav: found.nav, axis: found.axis, ...(where === undefined ? {} : { where }), ...this.loop("FOLD", rest, span), span };
  }

  private fix({ args, fnSpan, span }: Extract<Step, { t: "call" }>): Ast {
    const [at, by, first, step, more] = args;
    if (at === undefined || by === undefined || first === undefined || step === undefined || more !== undefined) return fail("FIX needs a name, a join, a first value and a step", span);
    const name = this.word(at, "FIX");
    const joinSpan = spanOf(by.at);
    const join = FIX_JOINS.get(this.text.slice(joinSpan.start, joinSpan.end).toUpperCase());
    if (join === undefined) return fail("the join of FIX must be OR, AND, MAX or MIN", joinSpan);
    return { k: "fix", fnSpan, name, join, first: this.ast(first), step: this.ast(step), span };
  }

  private last({ args, fnSpan, span }: Extract<Step, { t: "call" }>): Ast {
    const [at, more] = args;
    if (at === undefined || more !== undefined) return fail("LAST needs the name of a FIX", span);
    return { k: "last", fnSpan, name: this.word(at, "LAST"), span };
  }
}

/** This function reads a formula. An optional `=` can start it. A problem gives a `FormulaSyntaxError`. */
export function parseFormula(src: string): Ast {
  if (src.length > MAX_LENGTH) return fail(`the formula is too long: the limit is ${MAX_LENGTH} characters`, { start: MAX_LENGTH, end: src.length });
  // A space in the place of the mark keeps the offsets of the text.
  const text = src.replace(/^(\s*)=/, "$1 ");
  if (text.trim() === "") return fail("the formula is empty", { start: src.length, end: src.length });
  const read = parseSpans(FORMULA_SYNTAX, text);
  if (!read.ok) {
    const [issue] = read.issues;
    if (issue === undefined) return fail("the formula is not valid", { start: 0, end: src.length });
    const message = issue.message.replace(/\.$/, "");
    return fail(message.charAt(0).toLowerCase() + message.slice(1), { start: issue.offset, end: issue.offset + issue.length });
  }
  return new Reader(text).ast({ doc: read.doc, at: read.spans });
}

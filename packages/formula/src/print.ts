/**
 * The printer of the formula language: it gives the text of an expression as a person writes it, for example
 * `Qty * Price`. A program from another tool then has a text in the sheet, and the text compiles back to the program.
 */
import { CELL_KIND, isCellRef, MAX_NESTING, type Expr } from "@mark1russell7/vex";
import { BUILT_IN_NAMES, functionName, OP_NAMES } from "./functions.ts";
import { AXES, quoteText, type BinaryOp } from "./syntax.ts";

/** The operator of an op with two arguments and its level, from the loosest (1) to the tightest (FORMULA.PRECEDENCE). */
const OPERATOR: ReadonlyMap<string, readonly [symbol: BinaryOp, level: number]> = new Map([
  ["eq", ["=", 1]],
  ["lt", ["<", 1]],
  ["lte", ["<=", 1]],
  ["gt", [">", 1]],
  ["gte", [">=", 1]],
  ["add", ["+", 3]],
  ["subtract", ["-", 3]],
  ["multiply", ["*", 4]],
  ["divide", ["/", 4]],
  ["pow", ["^", 5]],
]);
const COMPARE = 1;
const JOIN = 2;
const SIGN = 6;
const ATOM = 7;

/** The built-in functions that are one op, with the smallest and the largest number of their arguments. */
const FUNCTION: ReadonlyMap<string, readonly [name: string, min: number, max: number]> = new Map([
  ["if", ["IF", 3, 3]],
  ["ifError", ["IFERROR", 2, 2]],
  ["and", ["AND", 1, Infinity]],
  ["or", ["OR", 1, Infinity]],
  ["not", ["NOT", 1, 1]],
  ["min", ["MIN", 1, Infinity]],
  ["max", ["MAX", 1, Infinity]],
  ["sum", ["SUM", 1, Infinity]],
  ["x", ["X", 1, 1]],
  ["y", ["Y", 1, 1]],
  ["date", ["DATE", 3, 3]],
  ["year", ["YEAR", 1, 1]],
  ["month", ["MONTH", 1, 1]],
  ["day", ["DAY", 1, 1]],
  ["weekday", ["WEEKDAY", 1, 1]],
]);

/** The words that have a meaning in the language, so a column with such a name is in brackets. */
const RESERVED: ReadonlySet<string> = new Set([...AXES, "true", "false", "where", "until", "this", "parent"]);

/** A text and the level of its last operator. A text at a looser level than its place gets parentheses. */
type Piece = readonly [text: string, level: number];

/** This function gives the text of a column name. A name that brackets cannot hold gives `undefined`. */
function nameText(name: string): Piece | undefined {
  if (/^[A-Za-z_]\w*$/.test(name) && !RESERVED.has(name.toLowerCase())) return [name, ATOM];
  return /^[^\p{Cc}[\].]+$/u.test(name) && name.trim() === name ? [`[${name}]`, ATOM] : undefined;
}

/** This function tells if `e` takes a value as a text first: the left part of the operator `&`. */
const asText = (e: Expr | undefined): Expr | undefined =>
  e?.tag === "app" && e.op === "concat" && e.args.length === 2 && e.args[0]?.tag === "lit" && e.args[0].value === "" ? e.args[1] : undefined;

/** This function gives the text of an application, or `undefined` when no formula gives it. */
function appText(op: string, args: readonly Expr[], depth: number): Piece | undefined {
  const [left, right] = args;
  const infix = (symbol: BinaryOp, level: number, l: Expr, r: Expr): Piece | undefined => {
    const a = at(l, level, depth);
    // Each operator is left-associative, so an equal level needs parentheses at the right.
    const b = at(r, level + 1, depth);
    return a === undefined || b === undefined ? undefined : [`${a} ${symbol} ${b}`, level];
  };
  if (left !== undefined && right !== undefined && args.length === 2) {
    const operator = OPERATOR.get(op);
    if (operator !== undefined) return infix(...operator, left, right);
    const text = op === "concat" ? asText(left) : undefined;
    if (text !== undefined) return infix("&", JOIN, text, right);
  }
  if (left !== undefined && args.length === 1) {
    if (op === "not" && left.tag === "app" && left.op === "eq" && left.args.length === 2) return infix("<>", COMPARE, left.args[0] as Expr, left.args[1] as Expr);
    // A sign before a number makes a negative number, so the change of the sign of a number has the name of its op.
    if (op === "negate" && !(left.tag === "lit" && !signed(left.value))) {
      const arg = at(left, SIGN, depth);
      return arg === undefined ? undefined : [`-${arg}`, SIGN];
    }
  }
  const [name, min, max] = FUNCTION.get(op) ?? (OP_NAMES.get(functionName(op).toLowerCase()) === op && !BUILT_IN_NAMES.has(functionName(op)) ? [functionName(op), 1, Infinity] : ["", 1, 0]);
  if (args.length < min || args.length > max) return undefined;
  const texts = args.map((a) => at(a, COMPARE, depth));
  return texts.includes(undefined) ? undefined : [`${name}(${texts.join(", ")})`, ATOM];
}

/** This function tells if a value is a number with a minus sign. */
const signed = (value: unknown): boolean => typeof value === "number" && (value < 0 || Object.is(value, -0));

/** This function gives the text of an expression in a place that takes the level `level` and each tighter level. */
function at(e: Expr, level: number, depth: number): string | undefined {
  const piece = depth > MAX_NESTING ? undefined : pieceOf(e, depth + 1);
  return piece === undefined ? undefined : piece[1] < level ? `(${piece[0]})` : piece[0];
}

function pieceOf(e: Expr, depth: number): Piece | undefined {
  switch (e.tag) {
    case "lit":
      if (typeof e.value === "string") return [quoteText(e.value), ATOM];
      if (typeof e.value === "boolean") return [e.value ? "TRUE" : "FALSE", ATOM];
      if (typeof e.value !== "number" || !Number.isFinite(e.value)) return undefined;
      return signed(e.value) ? [`-${String(-e.value)}`, SIGN] : [String(e.value), ATOM];
    case "ref":
      return e.path.length === 1 && (e.at ?? []).length === 0 ? nameText(e.path[0] ?? "") : undefined;
    case "ext":
      return e.kind === CELL_KIND && isCellRef(e.data) && e.data.at.length === 0 ? nameText(e.data.column) : undefined;
    case "app":
      return appText(e.op, e.args, depth);
    case "call":
    case "each":
    case "fix":
    case "fn":
    case "fold":
    case "iterate":
    case "last":
    case "let":
    case "rec":
    case "var":
      return undefined;
  }
}

/**
 * This function gives the text of an expression as a formula (FORMULA.TEXT). The text compiles back to the same
 * expression. It covers the literals, the columns of the row and the ops. Another expression, for example a loop, gives
 * `undefined`, and `toVexChain` gives a text for it.
 */
export function formulaText(expr: Expr): string | undefined {
  return at(expr, COMPARE, 0);
}

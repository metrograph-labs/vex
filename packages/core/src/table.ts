/**
 * The calculation of a table as a sheet (TABLE.ENTRY): the formula cells of its rows, and its total row.
 *
 * - The entry has no I/O and changes no input. Thus a server and a page give the same cells and the same totals.
 * - `tableCells` evaluates the formula columns at each row, in one run of a sheet.
 * - `tableTotals` gives the total of each column that has one. The total of a rate is the rate of the sums, and not the mean of the rates.
 * - The programs use the ops of the domains of the caller. The totals also use `sum` and `count` of the kernel.
 */
import type { AnyDomain } from "./domain.ts";
import type { ErrorCode, VexError } from "./errors.ts";
import { evaluate, nestingError } from "./evaluate.ts";
import { app, axes, each, lit, ref, shapeError, type Expr, type ExprOf } from "./ir.ts";
import { isVexList } from "./list.ts";
import { ISO_DATE, ISO_TIME, type FieldType, type FieldValue } from "./query.ts";
import { cell, columnOrder, SheetRun } from "./sheet.ts";
import { space } from "./space.ts";

/** The error code of a cell that the time limit stopped (TABLE.TIME). It is a code of this entry, and not of a program. */
export const TABLE_TIME = "#TIME!";

/** The error of a cell: its code, and a sentence for the person who reads the cell. */
export interface TableError {
  readonly code: ErrorCode | typeof TABLE_TIME;
  readonly problem: string;
}

/** A formula cell with something to show: its value, or its error. */
export type TableCell = { readonly value: FieldValue } | { readonly error: TableError };

/** A column that a person fills. */
export interface ValueColumn {
  readonly name: string;
  readonly type: FieldType;
}

/** A column with a formula. */
export interface FormulaColumn {
  readonly name: string;
  readonly type: "formula";
  /** The type of the values of the formula. */
  readonly result: FieldType;
  /** The program of one cell. It has only literals, ops and references to a column by its name (TABLE.PROGRAM). */
  readonly program: Expr;
  /** A problem that the caller found in the formula. Each cell of the column then has the error `#VALUE!`. */
  readonly problem?: string | undefined;
  /**
   * The check of the caller for a value that fits `result` (TABLE.CELLS.CHECK), for example that a date is a day of the
   * calendar. It gives the reason that a value is not good, or `undefined`. If it throws, only that cell has an error.
   */
  readonly check?: ((value: FieldValue) => string | undefined) | undefined;
}

/** A column of a table. Each column has its own name. */
export type TableColumn = ValueColumn | FormulaColumn;

/** The values of one row that a person fills, by the name of the column. */
export type RowValues = Readonly<Record<string, unknown>>;

/** A row of a table for its totals: its values, and its formula cells. */
export interface TableRow {
  readonly values: RowValues;
  /** The formula cells of the row, as `tableCells` gives them. A total reads only their values, so an error can have each form. */
  readonly formulas?: Readonly<Record<string, { readonly value: unknown } | { readonly error: unknown }>> | undefined;
}

/** The time of a calculation: its limit in milliseconds, and a clock that does not go back. */
export interface TableTime {
  readonly limitMs: number;
  readonly clock: () => number;
}

/** The options of a calculation. */
export interface TableOptions {
  /** The domains of the values of the cells. Their ops are the ops of the formulas. */
  readonly domains: readonly AnyDomain[];
}

/** The options of `tableCells`. */
export interface CellOptions extends TableOptions {
  /** The time limit of the call. Without it, the call evaluates each cell. */
  readonly time?: TableTime | undefined;
}

/** The formula cells of some rows. */
export interface TableCells {
  /** The cells of each row, by the name of the column, in the order of the rows. A formula that gives an empty text has no cell. */
  readonly rows: readonly Readonly<Record<string, TableCell>>[];
  /** The count of the cells with an error. */
  readonly errors: number;
  /** The count of the cells that the time limit stopped. They are in `errors` too. */
  readonly late: number;
}

/**
 * The total of one column. `kind` is `sum` for a sum of the cells, and `rate` for a rate of sums.
 * `skipped` is the count of the rows that do not count, because a value for the total is absent. Without such a row, it is absent.
 */
export type TotalCell = { readonly kind: "sum" | "rate"; readonly skipped?: number } & ({ readonly value: number } | { readonly error: TableError });

/** The sentence of each error code, for the person who reads the cell. */
const PROBLEMS: Readonly<Record<ErrorCode, string>> = {
  "#N/A": "The row has no value in a column that the formula needs.",
  "#NUM!": "The result is not a number that a cell can hold, for example after a division by 0.",
  "#VALUE!": "A value of the row does not fit the formula.",
  "#ARGS": "Two or more parts of the formula have an error.",
  "#CALC!": "An op of the formula cannot read its value.",
  "#NAME?": "The formula has a name that this table does not know.",
  "#REF!": "The formula reads a place that does not exist.",
  "#CYCLE!": "The formula needs its own value.",
  "#DEPTH!": "The formula is too deep.",
  "#WORK!": "The formula needs too much work.",
};

/** This function gives the code of an error. An error of two or more parts with one code has that code, because it tells more than `#ARGS`. */
function codeOfCell(error: VexError): ErrorCode {
  const [only, ...others] = new Set((error.causes ?? []).map(codeOfCell));
  return only !== undefined && others.length === 0 ? only : error.code;
}

const errorOf = (error: VexError): TableError => {
  const code = codeOfCell(error);
  return { code, problem: PROBLEMS[code] };
};

/** This function gives an error of the code `#VALUE!` with its own sentence. */
const valueError = (problem: string): { readonly error: TableError } => ({ error: { code: "#VALUE!", problem } });

/** This function tells if a cell has a value (TABLE.VALUE). An absent value, null and the empty text are no value. */
export const hasValue = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

/**
 * This function gives the reason that a program is not the program of a cell, or `undefined` (TABLE.PROGRAM). A program of
 * a cell has literals, ops and references to one column at the same row. It has no loop, so its work has a limit.
 */
export function cellProgramError(program: unknown): string | undefined {
  const bad = shapeError(program);
  if (bad !== undefined) return bad;
  const deep = nestingError(program as Expr);
  if (deep !== undefined) return deep;
  const todo = [program as Expr];
  for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
    if (node.tag === "app") todo.push(...node.args);
    else if (node.tag === "ref") {
      if (node.path.length !== 1 || node.at !== undefined) return "a formula of a table reads a column of its own row, by the name of the column";
    } else if (node.tag !== "lit") return `a formula of a table cannot have a node with the tag "${node.tag}"`;
  }
  return undefined;
}

/** A program of a cell: `cellProgramError` gives no reason for it. */
type CellProgram = ExprOf<"lit"> | ExprOf<"ref"> | ExprOf<"app">;

/**
 * This function gives the program of a cell with another node for each reference to a column (TABLE.COLUMNS). A
 * caller can thus give a column a new name in each formula, or list the columns that a formula reads.
 *
 * - It throws a `TypeError` for a program that is not the program of a cell, with the reason of `cellProgramError`.
 * - `column` gets the name of the column, one time for each reference, from left to right.
 * - The result has new nodes with the fields of Vex only. Thus it does not keep other data of a program from JSON.
 */
export function withColumns(program: Expr, column: (name: string) => Expr): Expr {
  const problem = cellProgramError(program);
  if (problem !== undefined) throw new TypeError(problem);
  return replaceColumns(program, column);
}

/** This function does the work of `withColumns` for a program that is good. */
function replaceColumns(program: Expr, column: (name: string) => Expr): Expr {
  const node = program as CellProgram;
  if (node.tag === "ref") return column(node.path[0]!);
  return node.tag === "lit" ? lit(node.value) : app(node.op, ...node.args.map((arg) => replaceColumns(arg, column)));
}

const isFormula = (column: TableColumn): column is FormulaColumn => column.type === "formula";

/** This function gives the reason that the program of a column does not run, or `undefined`. */
const problemOf = (column: FormulaColumn): string | undefined => column.problem ?? cellProgramError(column.program);

/** This function gives the program of each good formula, with a cell reference for each formula column that it reads. */
function programsOf(columns: readonly TableColumn[]): ReadonlyMap<string, Expr> {
  const formulas = columns.filter(isFormula);
  const names = new Set(formulas.map((column) => column.name));
  return new Map(formulas.filter((column) => problemOf(column) === undefined).map((column) => [column.name, replaceColumns(column.program, (name) => (names.has(name) ? cell(name) : ref([name])))] as const));
}

/** This function tells if a value has the type of the result of its formula (TABLE.CELLS.TYPE). */
function fits(type: FieldType, value: unknown): value is FieldValue {
  if (type === "number" || type === "boolean") return typeof value === type;
  if (typeof value !== "string") return false;
  return type === "text" || (type === "date" ? ISO_DATE : ISO_TIME).test(value);
}

/** This function gives the cell of a value that fits its type, after the check of the caller (TABLE.CELLS.CHECK). */
function checked(column: FormulaColumn, value: FieldValue): TableCell {
  try {
    const reason = column.check?.(value);
    return reason === undefined ? { value } : valueError(reason);
  } catch (thrown) {
    return { error: { code: "#CALC!", problem: `The check of the column failed${thrown instanceof Error ? `: ${thrown.message}` : "."}` } };
  }
}

/**
 * This function gives the formula cells of each row (TABLE.CELLS). It evaluates each formula at each row, in one run of a
 * sheet, and it changes no row. A formula can read each column, also a column with a formula.
 *
 * - A formula with a problem has an error in each of its cells, and the other columns keep their cells.
 * - The `check` of a column is only about its own cells. A formula that reads the column gets the value, and a total does not.
 * - After the time limit, each other cell has the error `#TIME!` (TABLE.TIME).
 * - For a row that a person edits, call the function with that row only.
 */
export function tableCells(columns: readonly TableColumn[], rows: readonly RowValues[], options: CellOptions): TableCells {
  const { domains, time } = options;
  const start = time?.clock() ?? 0;
  // A cell with no value is not in the record, so a read of it gives #N/A. The record has no prototype, so a column with the
  // name "toString" reads no function.
  const records = rows.map((row) => Object.assign(Object.create(null) as Record<string, unknown>, Object.fromEntries(Object.entries(row).filter(([, value]) => hasValue(value)))));
  const run = new SheetRun(programsOf(columns), { space: space.array(records), domains });
  const readers = columns.filter(isFormula).map((column): readonly [string, (row: number) => TableCell | undefined] => {
    const problem = problemOf(column);
    if (problem !== undefined) return [column.name, () => valueError(`The formula has a problem: ${problem}`)];
    return [
      column.name,
      (row) => {
        const result = run.cell(column.name, String(row));
        if (!result.ok) return { error: errorOf(result.error) };
        if (!hasValue(result.value)) return undefined;
        if (!fits(column.result, result.value)) return valueError(`The value does not fit the type ${column.result} of the column.`);
        return checked(column, result.value);
      },
    ];
  });
  let errors = 0;
  let late = 0;
  const cells = rows.map((_, row) => {
    const out: [string, TableCell][] = [];
    for (const [name, read] of readers) {
      let found: TableCell | undefined;
      if (time !== undefined && time.clock() - start >= time.limitMs) {
        late += 1;
        found = { error: { code: TABLE_TIME, problem: `The formulas of the table used their time of ${String(time.limitMs / 1000)} s, so this cell has no value.` } };
      } else found = read(row);
      if (found === undefined) continue;
      if ("error" in found) errors += 1;
      out.push([name, found]);
    }
    return Object.fromEntries(out);
  });
  return { rows: cells, errors, late };
}

/**
 * A part of a formula for its total.
 * - `constant`: the part is the same at each row.
 * - `amount`: the part adds up over the rows. `row` is its program at one row.
 * - `rate`: the part does not add up. `total` is its program over the rows, and `needs` has each program that a row needs a value for.
 */
type Part =
  | { readonly kind: "constant"; readonly row: Expr }
  | { readonly kind: "amount"; readonly row: Expr }
  | { readonly kind: "rate"; readonly total: Expr; readonly needs: readonly Expr[] };

/**
 * The most programs that the rows of one rate need (TABLE.TOTAL.LIMIT). A formula that names one rate two times has that
 * rate two times. Thus a chain of such formulas without a limit makes a program that doubles at each formula.
 */
const MAX_NEEDS = 64;

/** The ops that give an amount when an argument is an amount. The op `divide` has its own rule. */
const AMOUNT_OPS: ReadonlySet<string> = new Set(["add", "subtract", "multiply", "min", "max", "clamp", "abs", "negate", "floor", "ceil", "round", "roundHalfAway", "ifError"]);

const sumOf = (row: Expr): Expr => app("sum", each(axes.all, row));

/** This function gives the part of a program. `partOf` gives the part of a column, and `at` gives its reference in the records of the totals. */
function partOfProgram(program: Expr, partOf: (column: string) => Part | undefined, at: (column: string) => Expr): Part | undefined {
  const node = program as CellProgram;
  if (node.tag === "lit") return typeof node.value === "number" ? { kind: "constant", row: node } : undefined;
  if (node.tag === "ref") return partOf(node.path[0]!);
  const { op, args } = node;
  const row = (): Expr => replaceColumns(node, at);
  const partsOf = (some: readonly Expr[]): readonly Part[] | undefined => {
    const parts = some.map((arg) => partOfProgram(arg, partOf, at)).filter((part) => part !== undefined);
    return parts.length === some.length ? parts : undefined;
  };
  if (op === "if") {
    // The test can read a text, for example for the sum of the rows with one category. A choice between two rates has no total.
    const results = partsOf(args.slice(1));
    return results?.length === 2 && results.every((part) => part.kind !== "rate") ? { kind: "amount", row: row() } : undefined;
  }
  const parts = partsOf(args);
  const [first, second] = parts ?? [];
  if (parts === undefined || first === undefined) return undefined;
  if (op === "divide" && second?.kind === "amount") {
    return first.kind === "rate" ? undefined : { kind: "rate", total: app("divide", sumOf(first.row), sumOf(second.row)), needs: [first.row, second.row] };
  }
  if (op !== "divide" && !AMOUNT_OPS.has(op)) return undefined;
  if (parts.some((part) => part.kind === "amount")) return { kind: "amount", row: row() };
  const needs = parts.flatMap((part) => (part.kind === "rate" ? part.needs : []));
  if (needs.length === 0) return { kind: "constant", row: row() };
  if (needs.length > MAX_NEEDS) return undefined;
  return { kind: "rate", total: app(op, ...parts.map((part) => (part.kind === "rate" ? part.total : part.row))), needs };
}

/** The records of the rows for the totals. */
type Records = readonly Readonly<Record<string, unknown>>[];

/** This function gives the options of an evaluation over the records. */
const over = (records: Records, { domains }: TableOptions) => ({ space: space.array(records), origin: "0", domains });

/**
 * This function gives a reader of the records that have a value for each program of a list. It evaluates each program one
 * time for all columns, because a page shows the totals again after each edit.
 */
function recordsWith(records: Records, options: TableOptions): (needs: readonly Expr[]) => Records {
  const known = new Map<string, readonly boolean[]>();
  const haveOf = (need: Expr): readonly boolean[] => {
    const key = JSON.stringify(need);
    let have = known.get(key);
    if (have === undefined) {
      const result = evaluate(each(axes.all, need), over(records, options));
      have = result.ok && isVexList(result.value) ? result.value.items.map((item) => item.result.ok) : [];
      known.set(key, have);
    }
    return have;
  };
  return (needs) => {
    const tests = needs.map(haveOf);
    return records.filter((_, row) => tests.every((have) => have[row] === true));
  };
}

/** This function gives the value of a column in a row for the totals. A cell with an error or a value of a wrong type gives `undefined`. */
function valueAt(column: TableColumn, row: TableRow): unknown {
  let value: unknown;
  if (isFormula(column)) {
    const found = Object.hasOwn(row.formulas ?? {}, column.name) ? row.formulas?.[column.name] : undefined;
    value = found !== undefined && "value" in found ? found.value : undefined;
  } else value = Object.hasOwn(row.values, column.name) ? row.values[column.name] : undefined;
  const isNumber = (isFormula(column) ? column.result : column.type) === "number";
  return hasValue(value) && (!isNumber || typeof value === "number") ? value : undefined;
}

/**
 * This function gives the total of each column that has one, by the name of the column (TABLE.TOTAL). The caller gives the
 * rows with their formula cells, as `tableCells` gives them.
 *
 * - The total of a number column is the sum of its cells. An empty cell adds nothing.
 * - The total of a formula that gives an amount, for example `price × count`, is the sum of its cells.
 * - The total of a formula that divides by an amount is the rate of the sums, for example `good ÷ all` (TABLE.TOTAL.RATE).
 * - The total of a formula over rates is the same formula over their totals, for example `availability × performance`.
 * - A text, a date, a constant and a mix with no clear sum have no total (TABLE.TOTAL.NONE).
 */
export function tableTotals(columns: readonly TableColumn[], rows: readonly TableRow[], options: TableOptions): Readonly<Record<string, TotalCell>> {
  // A column can have each name, so the records have a name of their own for each column.
  const keys = new Map(columns.map((column, index) => [column.name, `c${String(index)}`] as const));
  const at = (name: string): Expr => ref([keys.get(name) ?? "none"]);
  const records = rows.map((row) => Object.fromEntries(columns.flatMap((column) => {
    const value = valueAt(column, row);
    return value === undefined ? [] : [[keys.get(column.name)!, value] as const];
  })));

  const parts = new Map<string, Part>();
  for (const column of columns) if (column.type === "number") parts.set(column.name, { kind: "amount", row: at(column.name) });
  // Each formula comes after the formulas that it reads, so a long chain needs no recursion. A formula of a loop reads a
  // column that has no part yet, so it has no part.
  const programs = programsOf(columns);
  const formulas = new Map(columns.filter(isFormula).map((column) => [column.name, column] as const));
  for (const name of columnOrder(programs, new Map())) {
    const column = formulas.get(name);
    if (column?.result !== "number" || !programs.has(name)) continue;
    const part = partOfProgram(column.program, (read) => parts.get(read), at);
    // The records have the cells of the formulas, so the sum reads the cell and does not calculate it again.
    if (part !== undefined) parts.set(name, part.kind === "amount" ? { kind: "amount", row: at(name) } : part);
  }

  const having = recordsWith(records, options);
  const totals: [string, TotalCell][] = [];
  for (const column of columns) {
    const part = parts.get(column.name);
    if (part === undefined || part.kind === "constant") continue;
    const counted = having(part.kind === "rate" ? part.needs : [part.row]);
    if (counted.length === 0) continue;
    const result = evaluate(part.kind === "rate" ? part.total : sumOf(part.row), over(counted, options));
    // An empty cell of a number column is a usual cell. A row with no value of a formula is a fact that the reader must know.
    const skipped = isFormula(column) ? rows.length - counted.length : 0;
    totals.push([column.name, { kind: part.kind === "rate" ? "rate" : "sum", ...(skipped > 0 ? { skipped } : {}), ...(result.ok ? { value: result.value as number } : { error: errorOf(result.error) }) }]);
  }
  return Object.fromEntries(totals);
}

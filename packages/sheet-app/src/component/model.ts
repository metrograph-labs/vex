/**
 * The model of the sheet component. It reads the props and the rows of a host. It gives the text and the value of each
 * cell. It uses the document and the engine of the sheet app, so a formula has the same result in the two. It has
 * no DOM.
 */
import type { Expr, Result } from "@mark1russell7/vex";
import { compileAst, FORMULA_DOMAINS, FormulaSyntaxError, parseFormula, toVexChain, type Ast } from "@vex/formula";
import { setCell, uniqueNames, type Column, type SheetDoc, type ValueType } from "../doc.ts";
import { evaluateBook, type Compiler } from "../engine.ts";
import { formatValue } from "../values.ts";
import { cellText } from "../view.ts";
import { compileProgram, isProgramText, programFormula, programText } from "./program.ts";

/** A column of the sheet component. It shows a field of the rows, or it has one formula for all the rows. */
export interface SheetColumn {
  /** The name of the column in the formulas. For a column with no formula, it is also the field of the rows. */
  readonly name: string;
  /** The text of the head of the column. The default is the name. */
  readonly title?: string | undefined;
  /** The type of the values. The default comes from the values of the field. */
  readonly type?: ValueType | undefined;
  /** The formula of the column. Vex evaluates it at each row. */
  readonly formula?: string | undefined;
  /**
   * The formula of the column as a program: an expression of Vex as JSON data. A `ref` with one name reads that column at
   * the row, and the column can have a formula. With a program, the sheet does not read `formula`.
   */
  readonly program?: Expr | undefined;
  /** The formula of the total row in this column, for example `SUM(all.Cost)`. */
  readonly total?: string | undefined;
}

/** The props of the sheet component. Each prop is optional, and `SHEET_RECORD` has their JSON Schema. */
export interface SheetProps {
  /** The name of the sheet. */
  readonly label?: string | undefined;
  /** The columns, in their order. The default is one column for each field of the rows. */
  readonly columns?: readonly SheetColumn[] | undefined;
  /** The value `false` makes a sheet that a person only reads. The default is `true`. */
  readonly editable?: boolean | undefined;
}

/** The rows of the sheet component: data of the shape `table`. */
export interface SheetRows {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

/** One cell: its text on the screen, its value, and its error. */
export interface SheetCell {
  readonly text: string;
  /** The value: a number, a text or a boolean. A date, a color or a vector is its text. An empty cell has `null`. */
  readonly value: string | number | boolean | null;
  readonly error?: { readonly code: string; readonly message: string } | undefined;
}

/** The head of a column: its name, its title and its formulas. A program has its text as the formula. */
export interface SheetHead {
  readonly name: string;
  readonly title: string;
  readonly type?: ValueType | undefined;
  readonly formula?: string | undefined;
  readonly total?: string | undefined;
}

/** A sheet after its evaluation. */
export interface SheetModel {
  readonly label: string;
  readonly editable: boolean;
  readonly columns: readonly SheetHead[];
  /** The cells of the rows, by row and column. */
  readonly cells: readonly (readonly SheetCell[])[];
  /** The cells of the total row, by column. A sheet with no total has none, and a column with no total has `undefined`. */
  readonly totals: readonly (SheetCell | undefined)[] | undefined;
  /** The count of the cells with an error. */
  readonly errors: number;
  /** The count of the formulas that do not compile. */
  readonly broken: number;
  /** The documents that the engine evaluates. */
  readonly rowsDoc: SheetDoc;
  readonly totalDoc: SheetDoc | undefined;
}

/** A changed cell, after an edit of a person. It is the payload of the event `change`. */
export interface SheetChange {
  /** The position of the row in the rows of the host, from 0. The total row has `null`. */
  readonly row: number | null;
  /** The name of the column. */
  readonly column: string;
  /** The cause: the person wrote the cell, or a formula gave it a new value. */
  readonly cause: "edit" | "formula";
  /** The new value. A cell with a text that is not a value of its type has the text. */
  readonly value: string | number | boolean | null;
  /** The code of the error of the cell, for example `#VALUE!`. A cell with no error does not have it. */
  readonly error?: string;
}

const ROWS = "rows";
const TOTAL = "total";
const TOTAL_ROW = "total";
/**
 * A value column of the total table. No formula can write its name, because a NUL is not a character of the language.
 * The compiler finds the total table by it.
 */
const TOTAL_MARK = "\u0000total";

/** The axes that give the rows of the sheet in a formula of the total row. The total row is above all the rows. */
const BELOW: ReadonlySet<unknown> = new Set(["all", "others", "children", "descendants"]);

type LoopNames = Extract<Ast, { readonly k: "iterate" }>["names"];

/** This function makes the aggregates of a formula of the total row read the rows of the sheet. */
function readRows(ast: Ast): Ast {
  const names = (list: LoopNames): LoopNames => list.map((n) => ({ ...n, first: readRows(n.first), step: readRows(n.step) }));
  switch (ast.k) {
    case "num":
    case "str":
    case "bool":
    case "name":
    case "last":
      return ast;
    case "neg":
      return { ...ast, arg: readRows(ast.arg) };
    case "binary":
      return { ...ast, left: readRows(ast.left), right: readRows(ast.right) };
    case "call":
      return { ...ast, args: ast.args.map(readRows) };
    // The test and the body of an aggregate evaluate at the rows of its axis, so they stay as they are.
    case "agg":
      return BELOW.has(ast.axis) ? { ...ast, axis: { table: ROWS } } : ast;
    case "fold":
      return BELOW.has(ast.axis) ? { ...ast, axis: { table: ROWS } } : ast;
    case "iterate":
      return { ...ast, names: names(ast.names), result: readRows(ast.result), ...(ast.until === undefined ? {} : { until: readRows(ast.until) }) };
    case "fix":
      return { ...ast, first: readRows(ast.first), step: readRows(ast.step) };
  }
}

/** The compiler of the component. It is one constant, because the engine keeps the compile results of each compiler. */
const COMPILER: Compiler = {
  domains: FORMULA_DOMAINS,
  toVexChain,
  compile: (text, ctx) => {
    if (isProgramText(text)) return compileProgram(text, ctx);
    try {
      const ast = parseFormula(text);
      return compileAst(ctx.valueColumns.includes(TOTAL_MARK) ? readRows(ast) : ast, ctx);
    } catch (e) {
      if (e instanceof FormulaSyntaxError) return { ok: false, error: { message: e.message, span: e.span } };
      throw e;
    }
  },
};

/** This function gives the text of a cell for a raw value of a row of the host. */
function rawText(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** This function gives the type of a field from its values: all numbers, all booleans, or else text. */
function typeOf(rows: SheetRows["rows"], name: string): ValueType {
  const kinds = new Set(rows.flatMap((r) => (r[name] === undefined || r[name] === null ? [] : [typeof r[name]])));
  if (kinds.size !== 1) return "text";
  return kinds.has("number") ? "number" : kinds.has("boolean") ? "boolean" : "text";
}

/** This function gives the columns of the sheet: the columns of the props, or one column for each field of the rows. */
function columnsOf(props: SheetProps, rows: SheetRows["rows"]): readonly SheetColumn[] {
  return props.columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))].map((name) => ({ name }));
}

/** This function gives the cell of a result of the engine. `raw` is the text of a value cell. */
function cellOf(result: Result<unknown> | undefined, raw: string | null): SheetCell {
  const text = cellText(result);
  if (result === undefined) return { text, value: null };
  if (!result.ok) return { text, value: raw, error: { code: result.error.code, message: result.error.message } };
  const value = result.value;
  return { text, value: typeof value === "number" || typeof value === "boolean" || typeof value === "string" ? value : formatValue(value) };
}

/** This function evaluates the documents of a sheet. */
function evaluated(base: Pick<SheetModel, "label" | "editable" | "columns">, rowsDoc: SheetDoc, totalDoc: SheetDoc | undefined): SheetModel {
  const tables = totalDoc === undefined ? [rowsDoc] : [rowsDoc, totalDoc];
  const rows = evaluateBook({ version: 1, tables, active: 0 }, COMPILER);
  const total = totalDoc === undefined ? undefined : evaluateBook({ version: 1, tables, active: 1 }, COMPILER);
  const cells = rowsDoc.rows.map((r) => rowsDoc.columns.map((c) => cellOf(rows.cell(r.id, c.id), c.kind === "value" ? (r.cells[c.id] ?? "") : null)));
  const totals = total === undefined ? undefined : rowsDoc.columns.map((c, i) => (base.columns[i]?.total === undefined ? undefined : cellOf(total.cell(TOTAL_ROW, c.id), null)));
  const broken = [rows, total].flatMap((e) => (e === undefined ? [] : [...e.compiled.values()])).filter((c) => !c.ok).length;
  return { ...base, rowsDoc, totalDoc, cells, totals, broken, errors: rows.errors + (total?.errors ?? 0) };
}

/** This function makes the sheet of the props and the rows of a host, and evaluates each cell. */
export function sheetModel(props?: SheetProps | null, data?: SheetRows | null): SheetModel {
  const rows = data?.rows ?? [];
  const given = columnsOf(props ?? {}, rows);
  // Two columns with one name are not a valid table, so the second one gets the next free name.
  const columns = uniqueNames(given).map(({ program, ...c }, i): SheetHead => {
    const formula = program === undefined ? c.formula : programFormula(program);
    return { ...c, formula, title: c.title ?? given[i]?.name ?? c.name, type: formula === undefined ? (c.type ?? typeOf(rows, given[i]?.name ?? c.name)) : undefined };
  });
  const docColumns = columns.map((c, i): Column => {
    const program = given[i]?.program;
    const formula = program === undefined ? c.formula : programText(program);
    return formula === undefined ? { id: `c${i}`, name: c.name, kind: "value", type: c.type ?? "text" } : { id: `c${i}`, name: c.name, kind: "formula", formula };
  });
  const rowsDoc: SheetDoc = {
    version: 1,
    title: ROWS,
    columns: docColumns,
    rows: rows.map((r, i) => ({ id: `r${i}`, parent: null, cells: Object.fromEntries(columns.flatMap((c, j) => (c.formula === undefined ? [[`c${j}`, rawText(r[given[j]?.name ?? c.name])]] : []))) })),
  };
  const totals = columns.flatMap((c, i): Column[] => (c.total === undefined ? [] : [{ id: `c${i}`, name: c.name, kind: "formula", formula: c.total }]));
  const totalDoc: SheetDoc | undefined =
    totals.length === 0 ? undefined : { version: 1, title: TOTAL, columns: [{ id: "mark", name: TOTAL_MARK, kind: "value", type: "text" }, ...totals], rows: [{ id: TOTAL_ROW, parent: null, cells: {} }] };
  return evaluated({ label: props?.label ?? "Sheet", editable: props?.editable ?? true, columns }, rowsDoc, totalDoc);
}

/** This function tells if a person can edit the cells of a column: the sheet is editable, and the column has no formula. */
export const canEdit = (model: SheetModel, column: number): boolean => model.editable && model.rowsDoc.columns[column]?.kind === "value";

/** This function gives the text that a person edits in a cell. A formula cell has an empty text. */
export const inputText = (model: SheetModel, row: number, column: number): string => model.rowsDoc.rows[row]?.cells[`c${column}`] ?? "";

/** This function gives the sheet after a person writes `text` in a cell. Each formula evaluates again. */
export function editCell(model: SheetModel, row: number, column: number, text: string): SheetModel {
  if (!canEdit(model, column) || inputText(model, row, column) === text) return model;
  return evaluated(model, setCell(model.rowsDoc, `r${row}`, `c${column}`, text), model.totalDoc);
}

const same = (a: SheetCell | undefined, b: SheetCell | undefined): boolean => Object.is(a?.value, b?.value) && a?.error?.code === b?.error?.code;

/**
 * This function gives each cell that has a different value or a different error after an edit of the cell at `row` and
 * `column`. The edited cell comes first, then the rows in their order, and then the total row.
 */
export function changesOf(before: SheetModel, after: SheetModel, row: number, column: number): readonly SheetChange[] {
  const change = (r: number | null, c: number, cell: SheetCell | undefined): SheetChange => ({
    row: r,
    column: after.columns[c]?.name ?? "",
    cause: r === row && c === column ? "edit" : "formula",
    value: cell?.value ?? null,
    ...(cell?.error === undefined ? {} : { error: cell.error.code }),
  });
  const out: SheetChange[] = [];
  for (const [r, cells] of after.cells.entries()) for (const [c, cell] of cells.entries()) if (!same(before.cells[r]?.[c], cell)) out.push(change(r, c, cell));
  for (const [c, cell] of (after.totals ?? []).entries()) if (!same(before.totals?.[c], cell)) out.push(change(null, c, cell));
  return out.toSorted((a, b) => Number(b.cause === "edit") - Number(a.cause === "edit"));
}

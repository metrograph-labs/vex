/**
 * The data of a cell reference of a sheet (SHEET.CELL). The run of a sheet and the search for the cells that a change
 * reaches both read it.
 */
import { isMove, moveExpr, type FixedMove } from "./ir.ts";

/** The extension kind of a cell reference. */
export const CELL_KIND = "vex.cell";

/**
 * The data of a cell reference: the column, and the address from the focus. The data of an extension is not an
 * expression, so the address has only fixed moves. `cell` takes computed moves in another form.
 */
export interface CellRef {
  readonly column: string;
  readonly at: readonly FixedMove[];
}

/** This function tells if the data of an extension is a cell reference: a column, and an address of fixed moves. */
export const isCellRef = (u: unknown): u is CellRef =>
  typeof u === "object" &&
  u !== null &&
  typeof (u as { column?: unknown }).column === "string" &&
  Array.isArray((u as { at?: unknown }).at) &&
  (u as { at: readonly unknown[] }).at.every((m) => isMove(m) && moveExpr(m) === undefined);

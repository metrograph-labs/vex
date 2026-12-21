/**
 * The text form of the sheet component. It is for a reader that does not see the sheet, for example a search. It is pure,
 * and it needs no DOM.
 */
import { sheetModel, type SheetCell, type SheetHead, type SheetProps, type SheetRows } from "./model.ts";

/** This function gives the words of a column: its title, and its formula or its type. */
const columnText = (c: SheetHead): string => (c.formula === undefined ? `${c.title} (${c.type ?? "text"})` : `${c.title} = ${c.formula.replace(/^\s*=\s*/, "")}`);

/**
 * This function gives the text of a sheet: its label, its columns, one line for each row, the total row and the errors.
 * An error comes as its code in the row, and its reason comes one time at the end with the count of its cells.
 */
export function sheetText(props?: SheetProps | null, rows?: SheetRows | null): readonly string[] {
  const { label, columns, cells, totals } = sheetModel(props, rows);
  const reasons = new Map<string, number>();
  const line = (name: string, list: readonly (SheetCell | undefined)[]): string => {
    const parts = list.flatMap((cell, i) => {
      const title = columns[i]?.title ?? "";
      if (cell?.error !== undefined) {
        const reason = `${cell.error.code} in ${title}: ${cell.error.message}`;
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      }
      return cell === undefined || cell.text === "" ? [] : [`${title}: ${cell.text}`];
    });
    return `${name}. ${parts.length === 0 ? "Empty" : parts.join(", ")}`;
  };
  const body = [...cells.map((list, i) => line(`Row ${i + 1}`, list)), ...(totals === undefined ? [] : [line("Total", totals)])];
  return [
    label,
    `Columns: ${columns.length === 0 ? "none" : columns.map(columnText).join(", ")}`,
    ...(cells.length === 0 ? ["No rows"] : []),
    ...body,
    ...[...reasons].map(([reason, count]) => (count === 1 ? reason : `${reason} (${count} cells)`)),
  ];
}

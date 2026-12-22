/**
 * The import and export of a table as CSV (RFC 4180). The reader and the writer are the functions of
 * `@procedures/json`. The app loads this module at the first import or export of a CSV file, so the first load of the
 * page is smaller. `index.ts` does not export it, because a static import puts it in the first load again.
 */
import { JsonError, parseCsv, stringifyCsv } from "@procedures/json/csv";
import { emptyDoc, isSheetDoc, nextId, uniqueNames, type Column, type Row, type SheetDoc, type ValueType } from "./doc.ts";
import type { Evaluation } from "./engine.ts";
import { formatValue, parseValue } from "./values.ts";

/**
 * This function exports a document as CSV. The first two columns are `id` and `parent`, so an import keeps the tree.
 * A formula column gives its values, because CSV has no formulas. JSON keeps the formulas.
 */
export function exportCsv(doc: SheetDoc, ev: Evaluation): string {
  const header = ["id", "parent", ...doc.columns.map((c) => c.name)];
  const body = doc.rows.map((r) => [
    r.id,
    r.parent ?? "",
    ...doc.columns.map((c) => {
      if (c.kind === "value") return r.cells[c.id] ?? "";
      const res = ev.cell(r.id, c.id);
      return res === undefined ? "" : res.ok ? formatValue(res.value) : res.error.code;
    }),
  ]);
  return stringifyCsv([header, ...body]);
}

/** This function guesses the type of a column from its texts: the first type that reads each text that is not empty. */
function guessType(texts: readonly string[]): ValueType {
  const full = texts.filter((t) => t.trim() !== "");
  const order: readonly ValueType[] = ["number", "boolean", "date", "vec2", "color"];
  return order.find((t) => full.length > 0 && full.every((s) => parseValue(t, s).kind === "ok")) ?? "text";
}

/** This function tells if the rows of a document keep the blocks of the tree. */
const keepsTree = (doc: SheetDoc): boolean => isSheetDoc(doc);

/**
 * This function imports CSV text as a document. With the columns `id` and `parent`, it keeps the tree of the rows. A
 * text that is not valid CSV throws a `JsonError` with the line of the fault, for example a quote with no closing quote.
 */
export function importCsv(text: string, title = "Imported"): SheetDoc {
  const [header = [], ...lines] = parseCsv(text).filter((r) => r.some((f) => f.trim() !== ""));
  const idAt = header.indexOf("id");
  const parentAt = header.indexOf("parent");
  const dataAt = header.map((_h, i) => i).filter((i) => i !== idAt && i !== parentAt);
  // A file can give two columns the same name. Then the second column gets the next free name, for example "a 2".
  const columns: Column[] = uniqueNames(dataAt.map((i, n): Column => ({ id: `c${n + 1}`, name: header[i]?.trim() || `Column ${n + 1}`, kind: "value", type: guessType(lines.map((l) => l[i] ?? "")) })));
  const used = new Set<string>();
  const ids: string[] = lines.map((l) => {
    const want = idAt >= 0 ? (l[idAt] ?? "").trim() : "";
    const id = want !== "" && !used.has(want) ? want : nextId("r", used);
    used.add(id);
    return id;
  });
  const seen = new Set<string>();
  const rows: Row[] = lines.map((l, k) => {
    const want = parentAt >= 0 ? (l[parentAt] ?? "").trim() : "";
    const id = ids[k] ?? `r${k + 1}`;
    // A parent must come before its child. Another parent makes the row a root.
    const parent = want !== "" && seen.has(want) ? want : null;
    seen.add(id);
    return { id, parent, cells: Object.fromEntries(dataAt.map((i, n) => [`c${n + 1}`, l[i] ?? ""])) };
  });
  const doc: SheetDoc = { version: 1, title, columns, rows: rows.length > 0 ? rows : emptyDoc().rows };
  // A file can give the rows of a tree in an order that breaks the blocks. Then the import makes each row a root.
  return keepsTree(doc) ? doc : { ...doc, rows: rows.map((r) => ({ ...r, parent: null })) };
}

/**
 * This function imports the text of a CSV file with the name `name`. For a text that is not valid CSV, it gives the
 * reason as a text.
 */
export function readCsvFile(text: string, name: string): SheetDoc | string {
  try {
    return importCsv(text, name.replace(/\.[^.]*$/, ""));
  } catch (error) {
    if (!(error instanceof JsonError)) throw error;
    return `"${name}" is not a valid CSV file. ${error.message}`;
  }
}

/**
 * The CSV of the sheet app. The reader and the writer come from `@procedures/json`, and they give the results that the
 * app had before for each valid text.
 */
import { JsonError, parseCsv, stringifyCsv } from "@procedures/json/csv";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importCsv, readCsvFile } from "./csv.ts";

/** The reader of CSV text that the app had before the reader of `@procedures/json`. */
function earlierReader(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** A text of a field: the characters that need quotes come often. */
const field = fc.string({ unit: fc.constantFrom("a", "1", " ", ",", '"', "\n", "\r", "é"), maxLength: 5 });
const table = fc.array(fc.array(field, { minLength: 1, maxLength: 4 }), { maxLength: 5 });

/** The rows that an import reads: a row with no text is not a row of the document. */
const full = (rows: readonly (readonly string[])[]): readonly (readonly string[])[] => rows.filter((r) => r.some((f) => f.trim() !== ""));

describe("the CSV of the import and the export", () => {
  it("reads the rows of each valid text as the earlier reader of the app did", async () => {
    await fc.assert(
      fc.property(table, fc.constantFrom("\r\n", "\n"), (rows, lineBreak) => {
        const text = stringifyCsv(rows, { lineBreak });
        expect(full(parseCsv(text))).toStrictEqual(full(earlierReader(text)));
        expect(full(parseCsv(text))).toStrictEqual(full(rows));
      }),
    );
  });

  it("reads a quote inside a field without quotes as a character, as the earlier reader did", () => {
    const text = 'size,note\n5"x,a "b" c\n';
    expect(parseCsv(text)).toStrictEqual([["size", "note"], ['5"x', 'a "b" c']]);
    expect(earlierReader(text)).toStrictEqual(parseCsv(text));
  });

  it("removes the byte order mark, so the first column keeps its name", () => {
    expect(importCsv("\uFEFFid,Cost\nx,1\n").rows.map((r) => r.id)).toStrictEqual(["x"]);
  });

  it("names the table by the file without its ending, and tells why a file is not valid", () => {
    expect(readCsvFile("a\n1\n", "costs.2026.csv")).toMatchObject({ title: "costs.2026", rows: [{ cells: { c1: "1" } }] });
    expect(readCsvFile("a\n\"1\n", "costs.csv")).toMatch(/^"costs.csv" is not a valid CSV file\. .*line 2/);
  });

  it("refuses a text with a quote that has no end, and names its line", () => {
    // The earlier reader put the rest of the file into one field, with no message.
    const text = 'a,b\n1,"2\n3,4\n';
    expect(earlierReader(text)).toStrictEqual([["a", "b"], ["1", "2\n3,4\n"]]);
    expect(() => importCsv(text)).toThrow(JsonError);
    expect(() => importCsv(text)).toThrow("line 2");
  });
});

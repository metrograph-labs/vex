import { checkCatalog, checkRecord, checkRecordTests, rank, validate, type ComponentRecord } from "@mark1russell7/splay/catalog";
import { describe, expect, it } from "vitest";
import * as entry from "./index.ts";
import { sheetModel } from "./model.ts";
import { SHEET_RECORD } from "./record.ts";

// The assignment is a check of the types: the record has each field of a component record.
const RECORD: ComponentRecord = SHEET_RECORD;

const rowsOf = (n: number): object => ({ rows: Array.from({ length: n }, (_, i) => ({ i })) });

describe("SHEET_RECORD", () => {
  it("is a correct component record for the catalog of splay", () => {
    expect(checkRecord(RECORD)).toMatchObject({ tag: "ok" });
    expect(checkCatalog([RECORD])).toMatchObject({ tag: "ok" });
  });

  it("accepts its fit fixtures, and gives a problem at the field of each misfit fixture", () => {
    expect(RECORD.tests.fit.length).toBeGreaterThan(0);
    expect(RECORD.tests.misfit.length).toBeGreaterThan(0);
    expect(checkRecordTests(RECORD)).toEqual([]);
  });

  it("accepts 2,000 rows and no more", () => {
    expect(validate([RECORD], RECORD.id, {}, rowsOf(2000))).toEqual([]);
    expect(validate([RECORD], RECORD.id, {}, rowsOf(2001))).toHaveLength(1);
  });

  it("names the mount function that the entry exports", () => {
    expect(entry).toHaveProperty(RECORD.module.export, entry.mountSheet);
  });

  it("has a preview with no error in a cell", () => {
    const model = sheetModel(SHEET_RECORD.preview.props, SHEET_RECORD.preview.rows);
    expect(model.errors).toBe(0);
    expect(model.totals?.map((c) => c?.value)).toEqual([undefined, 11, undefined, 160.5]);
  });

  it("comes for a table, and does not come for a flow", () => {
    expect(rank([RECORD], { rows: SHEET_RECORD.preview.rows, words: ["formula"] }).map((r) => r.id)).toEqual(["table.sheet"]);
    expect(rank([RECORD], { shapes: ["flow"] })).toEqual([]);
  });
});

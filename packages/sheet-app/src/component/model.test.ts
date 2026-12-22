import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { changesOf, editCell, sheetModel, type SheetProps } from "./model.ts";
import { sheetText } from "./text.ts";

const ORDER: SheetProps = { label: "Order", columns: [{ name: "Item" }, { name: "Qty", total: "SUM(all.Qty)" }, { name: "Price" }, { name: "Cost", formula: "= Qty * Price", total: "SUM(all.Cost)" }] };
const ROWS = { rows: [{ Item: "Pump", Qty: 2, Price: 40 }, { Item: "Hose", Qty: 5, Price: 6.5 }] };
const total = (formula: string, rows: Record<string, unknown>[] = ROWS.rows): unknown => {
  const cell = sheetModel({ columns: [{ name: "Item" }, { name: "Qty" }, { name: "Price", total: formula }] }, { rows }).totals?.[2];
  return cell?.error?.message ?? cell?.value;
};

describe("sheetModel", () => {
  it("makes one column for each field of the rows, with a type from the values", () => {
    const model = sheetModel(undefined, { rows: [{ a: 1, b: true }, { a: null, c: "x", d: 1 }, { d: "y", e: { f: 1 } }] });
    expect(model.columns.map((c) => [c.name, c.type])).toEqual([["a", "number"], ["b", "boolean"], ["c", "text"], ["d", "text"], ["e", "text"]]);
    expect(model.cells.map((r) => r.map((c) => c.value))).toEqual([[1, true, null, null, null], [null, null, "x", "1", null], [null, null, null, "y", '{"f":1}']]);
  });

  it("evaluates a formula of a column at each row, and a formula of the total row over all rows", () => {
    const model = sheetModel(ORDER, ROWS);
    expect(model.cells.map((r) => r[3]?.value)).toEqual([80, 32.5]);
    expect(model.totals?.map((c) => c?.value)).toEqual([undefined, 7, undefined, 112.5]);
    expect(model.totals?.[3]?.text).toBe("112.5");
  });

  it("reads each axis of the total row, a test, and another total", () => {
    expect(total("SUM(all, Qty * Price)")).toBe(112.5);
    expect(total("SUM(children.Qty)")).toBe(7);
    expect(total("COUNT(all WHERE Qty > 2)")).toBe(1);
    expect(total("SUM(all, Qty / SUM(all.Qty))")).toBe(1);
    expect(total("IF(SUM(all.Qty) > 3, MAX(all.Price), 0)")).toBe(40);
    const rate = sheetModel({ columns: [{ name: "Due", total: "SUM(all.Due)" }, { name: "Paid", total: "SUM(all.Paid)" }, { name: "Rate", formula: "Paid / Due", total: "Paid / Due" }] }, { rows: [{ Due: 10, Paid: 5 }, { Due: 30, Paid: 5 }] });
    expect(rate.totals?.[2]?.value).toBe(0.25);
  });

  it("gives a total with no rows, and an error for an aggregate that needs one", () => {
    expect(total("SUM(all.Qty)", [])).toBe(0);
    expect(total("AVERAGE(all.Qty)", [])).toEqual(expect.any(String));
    expect(total("Nope + 1")).toMatch(/Nope/);
    expect(total("FOLD(all, x, 0, x + Qty, x)")).toMatch(/FOLD/);
  });

  it("shows a wrong formula as an error in each of its cells, and the other cells stay correct", () => {
    const model = sheetModel({ columns: [{ name: "Qty" }, { name: "Bad", formula: "Qty *", total: "SUM(all.Bad" }, { name: "Two", formula: "Qty * 2" }] }, ROWS);
    for (const row of model.cells) expect(row[1]).toMatchObject({ text: "#VALUE!", value: null, error: { code: "#VALUE!" } });
    expect(model.cells[0]?.[1]?.error?.message).toContain('the formula of "Bad" has an error');
    expect(model.totals?.[1]?.error?.code).toBe("#VALUE!");
    expect(model.cells.map((r) => r[2]?.value)).toEqual([4, 10]);
    expect(model).toMatchObject({ errors: 3, broken: 2 });
  });

  it("gives the second column of a name a free name in the formulas, and keeps its field and its title", () => {
    const model = sheetModel(undefined, { rows: [{ a: 1, A: 2 }] });
    expect(model.columns.map((c) => c.title)).toEqual(["a", "A"]);
    expect(model.cells[0]?.map((c) => c.value)).toEqual([1, 2]);
  });
});

describe("changesOf", () => {
  it("gives the edited cell first, then each cell that a formula changed", () => {
    const before = sheetModel(ORDER, ROWS);
    expect(changesOf(before, editCell(before, 1, 1, "6"), 1, 1)).toEqual([
      { row: 1, column: "Qty", cause: "edit", value: 6 },
      { row: 1, column: "Cost", cause: "formula", value: 39 },
      { row: null, column: "Qty", cause: "formula", value: 8 },
      { row: null, column: "Cost", cause: "formula", value: 119 },
    ]);
  });

  it("gives the text and the code of the error for a text that is not a number", () => {
    const before = sheetModel({ columns: [{ name: "Qty" }] }, ROWS);
    expect(changesOf(before, editCell(before, 0, 0, "many"), 0, 0)).toEqual([{ row: 0, column: "Qty", cause: "edit", value: "many", error: "#VALUE!" }]);
  });

  it("does not edit a formula cell or a sheet that a person only reads", () => {
    const model = sheetModel(ORDER, ROWS);
    expect(editCell(model, 0, 3, "1")).toBe(model);
    const fixed = sheetModel({ ...ORDER, editable: false }, ROWS);
    expect(editCell(fixed, 0, 1, "1")).toBe(fixed);
  });

  it("gives the same sheet after an edit as a new sheet with the edited rows", () => {
    const value = fc.integer({ min: -1000, max: 1000 });
    const row = fc.record({ Item: fc.constant("x"), Qty: value, Price: value });
    fc.assert(
      fc.property(fc.array(row, { minLength: 1, maxLength: 6 }), fc.nat(), value, (rows, at, qty) => {
        const i = at % rows.length;
        const before = sheetModel(ORDER, { rows });
        const after = editCell(before, i, 1, String(qty));
        const fresh = sheetModel(ORDER, { rows: rows.map((r, j) => (j === i ? { ...r, Qty: qty } : r)) });
        expect(after.cells).toEqual(fresh.cells);
        expect(after.totals).toEqual(fresh.totals);
        // The changes are exactly the cells that are different.
        const different = after.cells.flat().filter((c, k) => !Object.is(c.value, before.cells.flat()[k]?.value)).length + (after.totals ?? []).filter((c, k) => !Object.is(c?.value, before.totals?.[k]?.value)).length;
        expect(changesOf(before, after, i, 1)).toHaveLength(different);
      }),
      { seed: 20261221, numRuns: 60 },
    );
  });
});

describe("sheetText", () => {
  it("gives the sheet as lines for a reader that sees no picture", () => {
    expect(sheetText(ORDER, ROWS)).toEqual([
      "Order",
      "Columns: Item (text), Qty (number), Price (number), Cost = Qty * Price",
      "Row 1. Item: Pump, Qty: 2, Price: 40, Cost: 80",
      "Row 2. Item: Hose, Qty: 5, Price: 6.5, Cost: 32.5",
      "Total. Qty: 7, Cost: 112.5",
    ]);
  });

  it("gives the reason of an error one time, with the count of its cells", () => {
    const text = sheetText({ columns: [{ name: "Qty" }, { name: "Bad", formula: "Qty *" }] }, ROWS);
    expect(text[2]).toBe("Row 1. Qty: 2, Bad: #VALUE!");
    expect(text.filter((l) => l.includes("has an error"))).toEqual([expect.stringMatching(/^#VALUE! in Bad: the formula of "Bad" has an error.*\(2 cells\)$/)]);
  });

  it("gives a text with no rows and no props", () => {
    expect(sheetText()).toEqual(["Sheet", "Columns: none", "No rows"]);
  });
});

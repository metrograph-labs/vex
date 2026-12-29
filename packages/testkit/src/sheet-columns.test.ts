/**
 * The order of the columns of a sheet (SHEET.FILL) on random sheets. The layers of coeval give the order.
 */
import * as fc from "fast-check";
import { app, cell, columnOrder, lit, type Expr } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";

const NO_CELLS = new Map<string, ReadonlyMap<string, Expr>>();

/** The reads of each column of a sheet, by the positions of the columns. */
type Reads = readonly (readonly number[])[];

/** This function makes a sheet whose column `c<i>` reads the columns of the list `i`. */
const sheetOf = (reads: Reads): ReadonlyMap<string, Expr> =>
  new Map(reads.map((list, i) => [`c${String(i)}`, list.reduce<Expr>((sum, j) => app("add", sum, cell(`c${String(j)}`)), lit(1))]));

/**
 * This function gives the order that `columnOrder` gave before coeval had the layers. Each pass places the columns whose
 * reads all have a place. The sheet has no cycle, so each pass places at least one column.
 */
function orderByPasses(reads: Reads): readonly string[] {
  const placed: number[] = [];
  while (placed.length < reads.length) placed.push(...reads.flatMap((list, i) => (!placed.includes(i) && list.every((j) => placed.includes(j)) ? [i] : [])));
  return placed.map((i) => `c${String(i)}`);
}

describe("SHEET.FILL: the order of the columns", () => {
  it("SHEET.FILL: without a cycle, the order is the order of the passes over the columns that are ready", async () => {
    // The rank of each column permits only the reads of a column with a lower rank, so there is no cycle.
    const sheets = fc.uniqueArray(fc.nat({ max: 99 }), { minLength: 1, maxLength: 9 }).chain((ranks) =>
      fc.tuple(...ranks.map((rank) => fc.subarray([...ranks.keys()].filter((j) => (ranks[j] ?? 0) < rank)))),
    );
    await fc.assert(
      fc.property(sheets, (reads) => {
        expect(columnOrder(sheetOf(reads), NO_CELLS)).toStrictEqual(orderByPasses(reads));
      }),
    );
  });
});

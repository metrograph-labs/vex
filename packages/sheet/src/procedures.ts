/**
 * The sheet as a procedure: its text form, for a caller that has no page, for example an agent or a search. The mount
 * needs an element of a page, so it is not a procedure. The module needs `@procedures/client` and `zod`.
 */
import { SHEET_RECORD, sheetText, type SheetProps } from "@mark1russell7/vex-sheet";
import { defineModule, defineProcedure, type ProcedureModule } from "@procedures/client";
import { z } from "zod";

/** The schema of the props is the JSON Schema of the record, so the component and the procedure take the same props. */
const props = z.fromJSONSchema(SHEET_RECORD.props as unknown as Parameters<typeof z.fromJSONSchema>[0]);

/** The procedures of the sheet, in the module `vex.sheet`. */
export const sheetModule: ProcedureModule = defineModule("vex.sheet", [
  defineProcedure({
    path: ["vex", "sheet", "text"],
    input: z.object({
      props: props.optional().describe("The label, the columns with their formulas, and the formulas of the total row"),
      rows: z.array(z.record(z.string(), z.unknown())).max(SHEET_RECORD.accepts[0].max).describe("The rows: one record for each row"),
    }),
    output: z.array(z.string()).describe("The label, the columns, one line for each row, the total row, and the reason of each error"),
    metadata: {
      title: "The text of a sheet",
      description: "Evaluates the formulas of a sheet over its rows, and gives the sheet as lines of text. An error comes as its code in the row, with its reason at the end.",
      effects: { reads: [], writes: [], idempotent: true },
    },
    handler: (input) => [...sheetText(input.props as SheetProps | undefined, { rows: input.rows })],
  }),
]);

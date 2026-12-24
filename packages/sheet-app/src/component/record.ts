/**
 * The component record of the sheet, for the entry `/catalog` of `@mark1russell7/splay`. It is plain data. It accepts the
 * shape `table`: rows of records with any fields.
 *
 * The host serves the built files of `@mark1russell7/vex-sheet` below `/shared/vex/`, and it loads `sheet.css`. A host
 * with a different address changes `module.href`. The catalog of splay 0.2.10 has no field for the text form. A record
 * with a later version of splay names `sheetText` in its field `text`.
 */
export const SHEET_RECORD = {
  id: "table.sheet",
  version: "1.1.0",
  kind: "table",
  places: ["page"],
  title: "Sheet",
  hint: "A table that a person edits, with a formula for a column and a formula for the total row.",
  icon: ["M4 5h16v14H4z", "M4 10h16", "M4 15h16", "M10 5v14"],
  layer: "table",
  order: 20,
  accepts: [{ shape: "table", max: 2000 }],
  props: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    additionalProperties: false,
    properties: {
      label: { type: "string", minLength: 1, description: "The name of the sheet." },
      editable: { type: "boolean", description: "The value false makes a sheet that a person only reads. The default is true." },
      columns: {
        type: "array",
        minItems: 1,
        maxItems: 50,
        description: "The columns, in their order. The default is one column for each field of the rows.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name"],
          properties: {
            name: { type: "string", minLength: 1, description: "The name of the column in the formulas. With no formula, it is also the field of the rows." },
            title: { type: "string", minLength: 1, description: "The text of the head of the column. The default is the name." },
            type: { type: "string", enum: ["number", "text", "boolean", "vec2", "color", "date"], description: "The type of the values. The default comes from the values." },
            formula: { type: "string", minLength: 1, maxLength: 10000, description: "The formula of the column, for example Qty * Price." },
            program: {
              type: "object",
              required: ["tag"],
              properties: { tag: { type: "string" } },
              description: 'The formula of the column as a program: a Vex expression as JSON, for example {"tag":"app","op":"multiply","args":[{"tag":"ref","path":["Qty"]},{"tag":"ref","path":["Price"]}]}. It comes before the formula.',
            },
            total: { type: "string", minLength: 1, maxLength: 10000, description: "The formula of the total row, for example SUM(all.Cost)." },
          },
        },
      },
    },
  },
  actions: [
    {
      event: "change",
      payload: {
        type: "object",
        additionalProperties: false,
        required: ["row", "column", "cause", "value"],
        properties: {
          row: { type: ["integer", "null"], description: "The position of the row, from 0. The total row has null." },
          column: { type: "string" },
          cause: { type: "string", enum: ["edit", "formula"] },
          value: { type: ["string", "number", "boolean", "null"] },
          error: { type: "string", description: "The code of the error of the cell." },
        },
      },
      says: "A cell has a new value after an edit: the edited cell, and each cell with a formula that reads it.",
    },
  ],
  module: { href: "/shared/vex/sheet.js", export: "mountSheet" },
  fits: [
    { words: ["sheet", "spreadsheet", "formula", "total", "edit"], weight: 3 },
    { words: ["table", "rows", "columns", "sum", "calculate", "budget"], weight: 2 },
  ],
  preview: {
    props: {
      label: "An order",
      columns: [{ name: "Item" }, { name: "Qty", total: "SUM(all.Qty)" }, { name: "Price" }, { name: "Cost", formula: "Qty * Price", total: "SUM(all.Cost)" }],
    },
    rows: {
      rows: [
        { Item: "Pump", Qty: 2, Price: 40 },
        { Item: "Hose", Qty: 5, Price: 6.5 },
        { Item: "Valve", Qty: 4, Price: 12 },
      ],
    },
  },
  tests: {
    fit: [
      { props: {}, rows: { rows: [{ Item: "Pump", Qty: 2 }] } },
      { props: {}, rows: { rows: [] } },
      { props: { label: "Prices", editable: false, columns: [{ name: "Price", title: "Price in dollars", type: "number", total: "AVERAGE(all.Price)" }] }, rows: { rows: [{ Price: 3 }, { Price: null }] } },
      // A wrong formula is correct data for the record: the sheet shows its error in the cells.
      { props: { columns: [{ name: "Price" }, { name: "Cost", formula: "Price *" }] }, rows: { rows: [{ Price: 3 }] } },
      {
        props: { columns: [{ name: "Price" }, { name: "Double", program: { tag: "app", op: "multiply", args: [{ tag: "ref", path: ["Price"] }, { tag: "lit", value: 2 }] } }] },
        rows: { rows: [{ Price: 3 }] },
      },
    ],
    misfit: [
      { props: {}, rows: { rows: ["Pump"] }, field: "/rows/rows/0" },
      { props: { label: "" }, rows: { rows: [] }, field: "/props/label" },
      { props: { colour: "red" }, rows: { rows: [] }, field: "/props/colour" },
      { props: { columns: [{ name: "Price", type: "money" }] }, rows: { rows: [] }, field: "/props/columns/0/type" },
      { props: { columns: [{ name: "Price", program: "Price * 2" }] }, rows: { rows: [] }, field: "/props/columns/0/program" },
      { props: { columns: [{ formula: "1 + 1" }] }, rows: { rows: [] }, field: "/props/columns/0/name" },
    ],
  },
} as const;

# The Vex sheet app: a proposal

*Written: 2026-10-11. Status: accepted. §8 gives the decisions of the owner.*

## 1. The idea

Vex is the semantics of a spreadsheet without the grid on the screen. The sheet app makes Vex a tool that people use directly. It is a table of records with columns of formulas, typed values, and error values that explain themselves.

## 2. What makes it different

| Excel, Google Sheets or Airtable | The Vex sheet app |
|---|---|
| A formula for each cell, copied down a column. A copy can go wrong. | One formula for each column. Vex evaluates it at each row. |
| Ranges like `B2:B40` | Axes: the other rows, the children, the neighbors, the rows where a test is true |
| A cell has a number, a text or a date | A column has a domain: numbers, vectors, colors, angles, or a domain of your code |
| `#REF!` with no reason | Each error value has a reason, a location and the steps that made it |
| A cycle stops the sheet | Each cell on a cycle gives `#CYCLE!`. The other cells stay correct. |
| Rows are flat | Rows can nest. A formula can sum the children or read the parent. |
| Formulas are text in cells | Formulas are data (the IR of Vex): diffs, links and tests |

## 3. The first version

- A table with rows and columns. A column is a value column or a formula column.
- Value columns of the kinds number, text, boolean, `Vec2`, color and date.
- A formula editor with highlighting, completion of the ops of the domain, and errors as you type.
- A cell inspector: the value, the error and its reason, and the steps of the evaluation.
- Tree rows: indent and outdent a row. Roll-ups with `children` and `descendants`.
- Sort and filter views. A view does not change the results of the formulas.
- Undo and redo, keyboard navigation, the light and the dark theme, and accessibility checks.
- Import and export of CSV. Save and load of JSON. A share link for a small sheet. Automatic save in the browser.

## 4. Later versions

- Collaboration in real time.
- Domains as plug-ins.
- A desktop app.

## 5. The architecture

- A new package in this monorepo, built with Vite and React. The site serves it at `/vex/app/`. It uses the tokens and the theme of the site.
- The engine is `root.sheet()` and the IR. The app adds no new semantics.
- The document is JSON: the tables, the columns, the rows and the formulas.
- The formula language is a new front end that gives the IR (§6). The builder and the Lab reader are the other front ends.
- A worker evaluates a large table, so the page stays fast.
- The chart, the CSV code and the Vex chain of a formula load at their first use. When one of them does not load, the app tells the reader, and the sheet still works.

## 6. The formula language

| Option | Example | For | Against |
|---|---|---|---|
| A. Vex chains, as in the Lab | `root.from("price")._.multiply("qty")` | No new language | Long, and strange for users of spreadsheets |
| B. A formula language like Excel, compiled to the IR | `= price * qty`, `= SUM(children.cost)`, `= RANK(score)` | Easy for users of spreadsheets | A new language with its own spec and tests |
| C. Option B, with a view of each formula as a Vex chain | Both | Easy, and it teaches Vex | The most work |

The recommendation is C. The IR stays the one semantics, so the differential tests of the plan to zero defects cover the new language too.

## 7. Quality

The app is also a use case of [the plan to zero defects](./QUALITY-PLAN.md). Its formula language gets a spec and differential tests. Its widgets get the browser, screenshot and keyboard tests. Each defect that the app finds in Vex gets a regression row.

## 8. Decisions of the owner

The owner made these decisions on 2026-10-11:

1. The place: a package in this monorepo. The site serves the app at `/vex/app/`.
2. The formula language: option C. A formula language like Excel compiles to the IR, and the app shows each formula as a Vex chain.
3. The model: a table of records first.
4. The scope of the first version: the full list of §3.

## 9. Decisions of the design

- A table is a tree space. A row without a parent is a root. A flat table has only roots.
- `row(-1)` is the move `offset(-1)`. In a tree space it goes to the previous sibling (spec `NAV.OFFSET.TREE`). Thus a running total works in a flat table and in each group.
- A value column is a field of the records. A formula column is a column of `root.sheet()`, so a cycle gives `#CYCLE!`.
- The formula language has its own spec, `spec/formula.md`, with requirement IDs and tests.
- A row has a name: the text of its first column, when that column is a text column. `row("name").` reads the row with that name (spec `FORMULA.NAV.NAME`). A name of no row, or of two rows, is an error. Thus a formula does not read a row that the author did not mean.
- The link `#example=<id>` opens an example. The gallery page of the spreadsheets uses it.
- The app reads the link in the address when it starts and each time the address changes. After an edit, the app removes the link from the address. Thus a reload opens the changed sheet, not the link.
- A cell of a formula column can have its own formula (spec `SHEET.CELL.FORMULA`). That formula replaces the formula of the column in that cell. The grid marks the cell, and the button **Own formula** adds or removes the formula. The first row of a recurrence is the usual case, so the column needs no `IFERROR`.
- A chart draws the columns that the user chooses, over the rows on the screen. A column of numbers gives a line, and a column of vectors gives a path. A chart of paths has one scale on the two axes, so a shape keeps its form.
- A grid is a document with the mode "grid". Its columns have the letters A, B, C, and each cell keeps its text as its own formula. A text that starts with "=" is a formula, and another text is a number, `TRUE` or `FALSE`, a date or a text.
- In a grid, `B2` reads a cell, and an aggregate takes a range like `SUM(B2:D4)` (spec `FORMULA.GRID.*`). A range expands to the cells that it reads, so the cycles of a grid give `#CYCLE!` as in a table.
- A grid adds and deletes rows only at the end, and it has no sort. A row in the middle moves the numbers of the rows after it. A formula keeps its text, so its addresses then read other cells.
- A document is a book of tables, and the screen shows one table at a time. The tabs at the bottom show the other tables. The title of a table is its name.
- A formula reads another table with `table("title")`: an aggregate over its rows, or one row by its name (spec `FORMULA.TABLE.*`). One run of Vex has all the tables (spec `SHEET.TABLES`), so a cycle across tables gives `#CYCLE!`.
- A new title of a table does not change the formulas that read it, so they give an error with the reason.
- The chart is a part of the document. Thus undo, the share link and the JSON file keep it.

## 10. The sheet as a component

The folder `packages/sheet-app/src/component/` has the sheet as a component for a catalog of `@mark1russell7/splay`. A page shows it over any table, with no React and no bundler.

- `SHEET_RECORD` is the record of the component: `table.sheet`. It accepts the shape `table` with 2,000 rows at most.
- `mountSheet(element, { props, rows, emit, theme })` draws the sheet and gives `update` and `destroy`. The call `update(rows)` keeps the elements of the page and writes only the cells that are different.
- `sheetText(props, rows)` gives the sheet as lines of text, for a search or for a reader that sees no picture. It needs no DOM.
- The package `@mark1russell7/vex-sheet` in `packages/sheet/` holds the two built files, `sheet.js` and `sheet.css`. `pnpm --filter @mark1russell7/vex-sheet build` makes them. The host serves them below `/shared/vex/` and loads the styles.
- A browser test packs that package, installs the tarball, and mounts a sheet from the installed files. It is `packages/site/e2e/sheet-packed.spec.ts`.
- The entry `./procedures` of the package gives the text of a sheet as the procedure `vex.sheet.text`.

The prop `columns` gives the columns. Without it, each field of the rows is a column.

```json
{
  "label": "An order",
  "columns": [
    { "name": "Item" },
    { "name": "Qty", "total": "SUM(all.Qty)" },
    { "name": "Price" },
    { "name": "Cost", "formula": "Qty * Price", "total": "SUM(all.Cost)" }
  ]
}
```

- A column can have a program document in `program`, not a text in `formula`. The formula line shows the text of the program (spec `FORMULA.TEXT`). With the two fields, the sheet uses `program`.
- The formula of a column evaluates at each row. The formula of a total evaluates at the total row, one time.
- In a total, the axes `all`, `others`, `children` and `descendants` are the rows of the sheet. A name with no axis reads the total of that column. Thus `Paid / Due` in a total is the rate of the two totals.
- `FOLD` does not work over the rows in a total, because it cannot read another table (spec `FORMULA.FOLD`). The cell shows the error.
- A wrong formula shows its error code in each of its cells. The reason is the tooltip of the cell and the note below the sheet.
- After an edit, the event `change` comes one time for each cell with a new value or a new error. The edited cell comes first. An `update` of the host gives no event.
- Each render gives the span `vex.sheet.render` and the metrics `vex.sheet.renders` and `vex.sheet.render.duration`. The host gives the tracer and the meter. No signal has a name, a formula or a value of the sheet.

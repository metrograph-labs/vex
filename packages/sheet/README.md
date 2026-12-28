# @mark1russell7/vex-sheet

A spreadsheet for a page with no bundler. Each formula column of the sheet is a program of [Vex](https://metrograph-labs.github.io/vex/). The package holds two built files: `sheet.js`, an ES module with no import, and `sheet.css`.

## Mount a sheet

Copy `build/sheet.js` and `build/sheet.css` to a folder that your server serves. The page needs no other file.

```html
<link rel="stylesheet" href="/shared/vex/sheet.css" />
<div id="sheet"></div>
<script type="module">
  import { mountSheet } from "/shared/vex/sheet.js";

  const sheet = mountSheet(document.getElementById("sheet"), {
    props: {
      columns: [
        { name: "Qty" },
        { name: "Price" },
        { name: "Cost", formula: "Qty * Price", total: "SUM(all.Cost)" },
      ],
    },
    rows: { rows: [{ Qty: 2, Price: 40 }, { Qty: 5, Price: 6 }, { Qty: 4, Price: 12 }] },
    theme: "light",
    emit: (event, payload) => console.info(event, payload),
  });
</script>
```

After an edit, the event `change` comes one time for each changed cell. The edited cell comes first, and its `cause` is `edit`. The cause of the other cells is `formula`. The calls `sheet.update(rows)` and `sheet.destroy()` change the rows and remove the sheet.

After an install, the two files are in `node_modules/@mark1russell7/vex-sheet/build/`. A browser test of this repository installs the packed package and mounts the sheet above from these files.

## A column with a program

A column can give its formula as text in `formula`, or as the program itself in `program`. A program is the JSON form of the IR of Vex. A store that keeps programs gives them with no change:

```json
{
  "name": "Cost",
  "program": {
    "tag": "app",
    "op": "multiply",
    "args": [
      { "tag": "ref", "path": ["Qty"] },
      { "tag": "ref", "path": ["Price"] }
    ]
  }
}
```

When a column has the two fields, the sheet uses `program`. The formula line shows the text of the program. A program that is not valid gives an error in each cell of its column, and the reason is below the sheet.

## The record of the component

`SHEET_RECORD` tells a catalog the shape of the data, the JSON Schema of the props and the module address. A host can check the props before it mounts the sheet.

## The procedure

The entry `@mark1russell7/vex-sheet/procedures` gives the module `sheetModule` for `@procedures/client`. Its procedure `vex.sheet.text` gives the sheet as lines of text, for a search or for an agent. It needs no page. Install `@procedures/client` and `zod` to use this entry.

The mount is not a procedure, because it needs an element of a page.

## Telemetry

The host gives a tracer, a meter and a logger. Each render then gives the span `vex.sheet.render` and the metrics `vex.sheet.renders` and `vex.sheet.render.duration`. No signal has a name, a formula or a value of the sheet.

# @vex/sheet-app

## 0.3.15

### Patch Changes

- Updated dependencies [e60e1d1]
- Updated dependencies [b2c9f04]
- Updated dependencies [ca6757f]
  - @mark1russell7/vex-domains@0.29.0
  - @mark1russell7/vex@0.29.0
  - @vex/formula@0.3.15

## 0.3.14

### Patch Changes

- Updated dependencies [c3cf08c]
- Updated dependencies [c3cf08c]
- Updated dependencies [9d64241]
- Updated dependencies [c3cf08c]
  - @mark1russell7/vex-domains@0.28.0
  - @mark1russell7/vex@0.28.0
  - @vex/formula@0.3.14

## 0.3.13

### Patch Changes

- @mark1russell7/vex@0.27.1
  - @mark1russell7/vex-domains@0.27.1
  - @vex/formula@0.3.13

## 0.3.12

### Patch Changes

- Updated dependencies [4443108]
  - @mark1russell7/vex-domains@0.27.0
  - @vex/formula@0.3.12
  - @mark1russell7/vex@0.27.0

## 0.3.11

### Patch Changes

- Updated dependencies [e901b06]
  - @mark1russell7/vex@0.26.0
  - @mark1russell7/vex-domains@0.26.0
  - @vex/formula@0.3.11

## 0.3.10

### Patch Changes

- @vex/formula@0.3.10
  - @mark1russell7/vex@0.25.6
  - @mark1russell7/vex-domains@0.25.6

## 0.3.9

### Patch Changes

- @mark1russell7/vex@0.25.5
  - @mark1russell7/vex-domains@0.25.5
  - @vex/formula@0.3.9

## 0.3.8

### Patch Changes

- @mark1russell7/vex@0.25.4
  - @mark1russell7/vex-domains@0.25.4
  - @vex/formula@0.3.8

## 0.3.7

### Patch Changes

- @mark1russell7/vex@0.25.3
  - @mark1russell7/vex-domains@0.25.3
  - @vex/formula@0.3.7

## 0.3.6

### Patch Changes

- Updated dependencies [dd96af2]
  - @mark1russell7/vex-domains@0.25.2
  - @vex/formula@0.3.6
  - @mark1russell7/vex@0.25.2

## 0.3.5

### Patch Changes

- @mark1russell7/vex@0.25.1
  - @mark1russell7/vex-domains@0.25.1
  - @vex/formula@0.3.5

## 0.3.4

### Patch Changes

- @vex/formula@0.3.4
  - @mark1russell7/vex@0.25.0
  - @mark1russell7/vex-domains@0.25.0

## 0.3.3

### Patch Changes

- @mark1russell7/vex@0.24.3
  - @mark1russell7/vex-domains@0.24.3
  - @vex/formula@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies [b148030]
  - @mark1russell7/vex@0.24.2
  - @mark1russell7/vex-domains@0.24.2
  - @vex/formula@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [3494367]
  - @mark1russell7/vex@0.24.1
  - @mark1russell7/vex-domains@0.24.1
  - @vex/formula@0.3.1

## 0.3.0

### Minor Changes

- 87987d0: A column of the sheet component takes its formula as a program document in the field `program`. `formulaText` prints a program as the text of a formula.

### Patch Changes

- Updated dependencies [87987d0]
- Updated dependencies [87987d0]
  - @vex/formula@0.3.0
  - @mark1russell7/vex@0.24.0
  - @mark1russell7/vex-domains@0.24.0

## 0.2.39

### Patch Changes

- 9f6fe37: `compileExpr`, `evaluateExpr` and `explainExpr` of the core, and `tieredExpr` of the compiler, take only an expression (DOC.EXPR). A bundle with only these functions does not hold the reader of documents or the check of the kernel. The builder and `SheetRun` use them. Thus the build of the sheet component goes from 375 kB to 256 kB before compression.
- 9f6fe37: The formula language is a profile of the syntax kit of coeval, and its own tokenizer and parser are gone. Each valid formula gives the same expression. The words `WHERE` and `UNTIL` need brackets as the name of a column. The errors of a text that is not a formula have other words, at the same place. A formula can nest 500 levels, with one level for each operator of a chain.
- Updated dependencies [9f6fe37]
- Updated dependencies [9f6fe37]
- Updated dependencies [9f6fe37]
- Updated dependencies [9f6fe37]
  - @mark1russell7/vex@0.23.0
  - @mark1russell7/vex-domains@0.23.0
  - @vex/formula@0.2.38

## 0.2.38

### Patch Changes

- Updated dependencies [500c9c2]
  - @mark1russell7/vex@0.22.5
  - @mark1russell7/vex-domains@0.22.5
  - @vex/formula@0.2.37

## 0.2.37

### Patch Changes

- @mark1russell7/vex@0.22.4
  - @mark1russell7/vex-domains@0.22.4
  - @vex/formula@0.2.36

## 0.2.36

### Patch Changes

- @mark1russell7/vex@0.22.3
  - @mark1russell7/vex-domains@0.22.3
  - @vex/formula@0.2.35

## 0.2.35

### Patch Changes

- Updated dependencies [d581263]
  - @mark1russell7/vex@0.22.2
  - @mark1russell7/vex-domains@0.22.2
  - @vex/formula@0.2.34

## 0.2.34

### Patch Changes

- Updated dependencies
  - @mark1russell7/vex@0.22.1
  - @mark1russell7/vex-domains@0.22.1
  - @vex/formula@0.2.33

## 0.2.33

### Patch Changes

- 05ab1a5: The sheet reads and writes CSV with `@procedures/json`. An import removes the byte order mark of a file. A file with a quote that has no closing quote gives a message with its line. Before, the rest of such a file went into one cell.
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [fd6c2fe]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
  - @mark1russell7/vex@0.22.0
  - @mark1russell7/vex-domains@0.22.0
  - @vex/formula@0.2.32

## 0.2.32

### Patch Changes

- Updated dependencies [33c59c2]
- Updated dependencies [33c59c2]
- Updated dependencies [33c59c2]
  - @mark1russell7/vex-domains@0.21.0
  - @mark1russell7/vex@0.21.0
  - @vex/formula@0.2.31

## 0.2.31

### Patch Changes

- 1f0d364: The sheet is a component of a catalog: `SHEET_RECORD`, `mountSheet` and `sheetText`. A page shows the sheet over any table, with a formula for each column and for the total row. A changed cell gives an event, and each render has a span and metrics.

## 0.2.30

### Patch Changes

- Updated dependencies
  - @mark1russell7/vex@0.20.5
  - @mark1russell7/vex-domains@0.20.5

## 0.2.29

### Patch Changes

- @mark1russell7/vex@0.20.4
  - @mark1russell7/vex-domains@0.20.4

## 0.2.28

### Patch Changes

- Updated dependencies [6420aa6]
  - @mark1russell7/vex@0.20.3
  - @mark1russell7/vex-domains@0.20.3

## 0.2.27

### Patch Changes

- @mark1russell7/vex@0.20.2
  - @mark1russell7/vex-domains@0.20.2

## 0.2.26

### Patch Changes

- Updated dependencies [87b73aa]
- Updated dependencies [b38492a]
  - @mark1russell7/vex-domains@0.20.1
  - @mark1russell7/vex@0.20.1

## 0.2.25

### Patch Changes

- Updated dependencies [ae9e0dc]
  - @mark1russell7/vex@0.20.0
  - @mark1russell7/vex-domains@0.20.0

## 0.2.24

### Patch Changes

- Updated dependencies [0928dda]
  - @mark1russell7/vex-domains@0.19.1
  - @mark1russell7/vex@0.19.1

## 0.2.23

### Patch Changes

- Updated dependencies [8b48e48]
- Updated dependencies [d5adb07]
- Updated dependencies [3797bc7]
- Updated dependencies [6b9c074]
- Updated dependencies [f95f744]
- Updated dependencies [85c9fe3]
  - @mark1russell7/vex@0.19.0
  - @mark1russell7/vex-domains@0.19.0

## 0.2.22

### Patch Changes

- Updated dependencies [1a25b2d]
- Updated dependencies [9f5c982]
- Updated dependencies [efd532b]
- Updated dependencies [a0daad1]
- Updated dependencies [4c6ab5c]
- Updated dependencies [925c7e8]
- Updated dependencies [51d1343]
- Updated dependencies [b74101c]
- Updated dependencies [0f69b68]
- Updated dependencies [40508b7]
- Updated dependencies [e3e577c]
- Updated dependencies [ff09d45]
- Updated dependencies [e6532fa]
- Updated dependencies [d430c51]
- Updated dependencies [f5e4496]
- Updated dependencies [74f129f]
- Updated dependencies [f6413f1]
- Updated dependencies [2a41f1a]
- Updated dependencies [0bc2ad8]
- Updated dependencies [4ab792d]
- Updated dependencies [4c98dff]
- Updated dependencies [747987a]
- Updated dependencies [fd057c7]
- Updated dependencies [376309a]
- Updated dependencies [968b9a5]
- Updated dependencies [1d3b047]
- Updated dependencies [bd4ec21]
- Updated dependencies [9613960]
- Updated dependencies [54ef960]
- Updated dependencies [49c267e]
- Updated dependencies [aceaa11]
- Updated dependencies [7aac6ae]
- Updated dependencies [5078ec8]
  - @mark1russell7/vex@0.18.0
  - @mark1russell7/vex-domains@0.18.0

## 0.2.21

### Patch Changes

- @mark1russell7/vex@0.17.2
  - @mark1russell7/vex-domains@0.17.2

## 0.2.20

### Patch Changes

- @mark1russell7/vex@0.17.1
  - @mark1russell7/vex-domains@0.17.1

## 0.2.19

### Patch Changes

- Updated dependencies [a4ffc92]
- Updated dependencies [5394da6]
  - @mark1russell7/vex@0.17.0
  - @mark1russell7/vex-domains@0.17.0

## 0.2.18

### Patch Changes

- Updated dependencies [032a9d3]
  - @mark1russell7/vex@0.16.0
  - @mark1russell7/vex-domains@0.16.0

## 0.2.17

### Patch Changes

- Updated dependencies [0e25e96]
- Updated dependencies [be7202e]
- Updated dependencies [320b3f5]
  - @mark1russell7/vex@0.15.0
  - @mark1russell7/vex-domains@0.15.0

## 0.2.16

### Patch Changes

- Updated dependencies [d41464f]
- Updated dependencies [6e06bd7]
- Updated dependencies [82ecf84]
- Updated dependencies [c304087]
  - @mark1russell7/vex@0.14.0
  - @mark1russell7/vex-domains@0.14.0

## 0.2.15

### Patch Changes

- Updated dependencies [535409b]
  - @mark1russell7/vex@0.13.4
  - @mark1russell7/vex-domains@0.13.4

## 0.2.14

### Patch Changes

- @mark1russell7/vex@0.13.3
  - @mark1russell7/vex-domains@0.13.3

## 0.2.13

### Patch Changes

- @mark1russell7/vex@0.13.2
  - @mark1russell7/vex-domains@0.13.2

## 0.2.12

### Patch Changes

- @mark1russell7/vex@0.13.1
  - @mark1russell7/vex-domains@0.13.1

## 0.2.11

### Patch Changes

- @mark1russell7/vex@0.13.0
  - @mark1russell7/vex-domains@0.13.0

## 0.2.10

### Patch Changes

- Updated dependencies [ac4f97b]
- Updated dependencies [f6c55b3]
  - @mark1russell7/vex@0.12.0
  - @mark1russell7/vex-domains@0.12.0

## 0.2.9

### Patch Changes

- Updated dependencies [5501948]
  - @mark1russell7/vex@0.11.2
  - @mark1russell7/vex-domains@0.11.2

## 0.2.8

### Patch Changes

- @mark1russell7/vex@0.11.1
  - @mark1russell7/vex-domains@0.11.1

## 0.2.7

### Patch Changes

- Updated dependencies [52c1e27]
- Updated dependencies [9918bfb]
  - @mark1russell7/vex@0.11.0
  - @mark1russell7/vex-domains@0.11.0

## 0.2.6

### Patch Changes

- Updated dependencies [59ef80d]
- Updated dependencies [394465d]
  - @mark1russell7/vex@0.10.0
  - @mark1russell7/vex-domains@0.10.0

## 0.2.5

### Patch Changes

- Updated dependencies [53ab73f]
  - @mark1russell7/vex@0.9.1
  - @mark1russell7/vex-domains@0.9.1

## 0.2.4

### Patch Changes

- @mark1russell7/vex@0.9.0
  - @mark1russell7/vex-domains@0.9.0

## 0.2.3

### Patch Changes

- @mark1russell7/vex@0.8.1
  - @mark1russell7/vex-domains@0.8.1

## 0.2.2

### Patch Changes

- Updated dependencies [431bea0]
- Updated dependencies [f85789c]
- Updated dependencies [1520434]
  - @mark1russell7/vex@0.8.0
  - @mark1russell7/vex-domains@0.8.0

## 0.2.1

### Patch Changes

- Updated dependencies [344f306]
- Updated dependencies [6a9728e]
- Updated dependencies [e6a565f]
- Updated dependencies [7c2d0c3]
- Updated dependencies [da04054]
- Updated dependencies [9987fb6]
- Updated dependencies [159c1ab]
- Updated dependencies [159c1ab]
- Updated dependencies [124a3d4]
- Updated dependencies [2383c3b]
  - @mark1russell7/vex@0.7.0
  - @mark1russell7/vex-domains@0.7.0

## 0.2.0

### Minor Changes

- a6111da: A cell of a sheet can have its own formula (spec SHEET.CELL.FORMULA). That formula replaces the formula of its column at its key, and the other keys keep the formula of the column. `SheetRun` takes the formulas of cells in the option `cells`, and the builder has `sheet().cellFormula(k, column, formula)`. The formula of a cell must give a value of the type of its column. `ReferenceSheetRun` of the testkit takes the formulas of cells too.
  
  In the sheet app, the button **Own formula** gives the selected cell its own formula, and the grid marks that cell. The first month of the loan example has its own formulas, so its columns need no `IFERROR`.
- 330f714: `DateDomain` and `LocalDate`: a day of the calendar, without a time and without a time zone. A date plus some days is a date, and a date minus a date is a count of days. The ops are `add`, `subtract`, `addMonths`, `endOfMonth`, `year`, `month`, `day`, `weekday` and the comparisons. The op `date` of `NumDomain` makes a date from a year, a month and a day, and a month or a day outside its range rolls over.
  
  The formula language has `DATE`, `YEAR`, `MONTH`, `DAY`, `WEEKDAY`, `EDATE` and `EOMONTH` (spec FORMULA.DATE). The sheet app has date columns, a CSV import finds them, and a chart can use a column of dates for its horizontal axis. The new example is a list of invoices.
- 11f8c91: The formula language reads a row by its name: `row("Launch").Start` (spec FORMULA.NAV.NAME). A name of no row, or of two rows, is an error with its span. `X(v)` and `Y(v)` give the components of a vector.
  
  The sheet app gives each row the text of its first column as its name, when that column is a text column. It has seven new examples where formulas read other formulas: a page layout, rabbits and foxes, a project plan, a thrown ball, test scores, an org chart and a recipe. The link `#example=<id>` opens an example.
- 21d9f01: The sheet app has grids (spec FORMULA.GRID.ADDRESS, FORMULA.GRID.RANGE and FORMULA.GRID.ONLY). The columns of a grid have the letters A, B, C, and each cell keeps its text as its own formula. A text that starts with `=` is a formula. In a grid, `B2` and `$B$2` read a cell, an empty cell reads as 0, and an aggregate takes a range like `SUM(B2:D4)`. A range expands to a balanced tree of the cells that it reads, so it needs no new IR, and a cycle gives `#CYCLE!`. The button **New grid** starts a grid, and the price list is an example.
- affe0ee: The sheet app draws a chart of the columns that you choose. A column of numbers gives a line across the rows or across a column of numbers. A column of vectors gives a path with one scale on the two axes. A click on a point selects its row. The chart is a part of the document, so undo, the share link and the JSON file keep it. The loan, the rabbits and foxes, and the thrown ball open with a chart.
- a3ce6e5: A document of the sheet app is a book of tables, with a tab for each table (spec FORMULA.TABLE.AXIS, FORMULA.TABLE.ROW and FORMULA.TABLE.ERRORS). A formula reads another table with `table("title")`: an aggregate over its rows, for example `SUM(table("Products") WHERE Name = this.Item, Price)`, or one row by its name, `table("Products").row("Ink").Price`. Inside the axis of another table, `this.name` reads the row of the formula through a variable. One run has all the tables, so a cycle across tables gives `#CYCLE!`. The JSON file, the share link and the save in the browser keep each table, and the JSON of one table opens as a book with one table. The new example has orders and products.
- ac85b6d: The axis `window(from, to)` has the keys at the offsets from `from` to `to` of the focus, in order (spec AXIS.WINDOW). In a tree space, the offsets go among the siblings. The builder has `.window(from, to, body)`, and the JSON Schema of the IR has the axis. The arbitraries and the builder model of the testkit make windows too, and the property P14 checks the targets.
  
  The formula language writes the axis as `rows(from, to)`, for example `AVERAGE(rows(-2, 0).Sales)` (spec FORMULA.AGGREGATE.WINDOW). The sheet app has a new example, monthly sales, with a moving average, a total for the year and the best month so far.

### Patch Changes

- 300c610: A link to an example or a shared sheet opens in a tab where the app is already open. After an edit, the app removes the link from the address, so a reload keeps the edit. The menu of the examples writes the example into the address.
- Updated dependencies [a6111da]
- Updated dependencies [330f714]
- Updated dependencies [0c0d030]
- Updated dependencies [ae7a253]
- Updated dependencies [01b8d2a]
- Updated dependencies [ac85b6d]
  - @mark1russell7/vex@0.6.0
  - @mark1russell7/vex-domains@0.6.0

## 0.1.2

### Patch Changes

- Updated dependencies [918c6e8]
  - @mark1russell7/vex@0.5.0
  - @mark1russell7/vex-domains@0.5.0

## 0.1.1

### Patch Changes

- Updated dependencies [85849fe]
- Updated dependencies [5d91ac8]
- Updated dependencies [580487f]
- Updated dependencies [2b67de2]
- Updated dependencies [41cf9d6]
- Updated dependencies [6a9bdf5]
- Updated dependencies [58f7475]
- Updated dependencies [c5fb3c5]
- Updated dependencies [7aa0e40]
- Updated dependencies [c5f39ec]
- Updated dependencies [8d22fea]
  - @mark1russell7/vex@0.4.0
  - @mark1russell7/vex-domains@0.4.0

---
"@mark1russell7/vex-compiler": minor
---

`emitModule` and `emitSheetModule` refuse a module whose text reads a name with no declaration. The result is `{ ok: false, reason }`, and the reason gives the line and the name. Before, such a module printed, and a catch in it gave the `ReferenceError` as an error value. The usual cause is an op that reads a variable outside its function. The text of each other module stays the same.

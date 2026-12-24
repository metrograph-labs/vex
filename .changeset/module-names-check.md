---
"@mark1russell7/vex-compiler": minor
---

`emitModule` and `emitSheetModule` refuse a module that reads a name with no declaration, or before its declaration in the same function (COMPILE.MODULE.NAMES). Such a read is always a defect of the printer. Before, a catch of the module made a value from its `ReferenceError`. The result is `{ ok: false, reason }`, and the reason starts with `a defect of the printer:`. The text of each correct module stays the same.

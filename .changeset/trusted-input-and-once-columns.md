---
"@mark1russell7/vex-compiler": patch
---

The new option `input` of `emitModule` and `emitSheetModule` selects who checks the input (COMPILE.MODULE.INPUT). With `trust`, the run does not compare the records and the variables with the schema. The default `check` keeps the check.

A module has less code and less work at each run. A column with one read for each target prints its value at that read (COMPILE.MODULE.SIZE.COLUMN). A plain list of the input is the array of the host with no copy (COMPILE.MODULE.FUSE.INPUT). A strict loop has no `try` block of its own, and `fill(1, x)` pushes a costly `x` directly.

PATCH: the version is below 1.0.0, the option is new with a default, and each module gives the same values and errors.

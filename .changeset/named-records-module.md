---
"@mark1russell7/vex-compiler": patch
"@mark1russell7/vex-mcp": patch
---

A standalone module can run over named records. With `space: "record"`, the run of `emitModule` takes an object of records by key, and it gives an object with the value of each key. The new list `optional` of the schema names the fields that a record can be without. A read of an absent field gives the error of the interpreter.

The new function `emitModuleTypes` gives the declaration file of a module, and an optional field has a `?` there. The tool `vex_module` takes the two inputs, and its result has the types. The level is PATCH: before 1.0.0, a backward-compatible feature raises PATCH.

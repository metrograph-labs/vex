---
"@mark1russell7/vex": patch
"@mark1russell7/vex-compiler": patch
---

Tier 2 by default: `import "@mark1russell7/vex-compiler/default"` gives generated code to `compile`, `evaluate`, the builder and `SheetRun`. `installTier2` does the same with options. The core has a place for one compiler (`setDefaultCompiler`), and it gets no new dependency. `tiered` has the options `after` and `onTier`. A sheet run with another `maxStep` no longer takes the program of an earlier run.

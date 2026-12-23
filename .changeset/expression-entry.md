---
"@mark1russell7/vex": patch
"@mark1russell7/vex-compiler": patch
"@mark1russell7/vex-domains": patch
"@vex/sheet-app": patch
---

`compileExpr`, `evaluateExpr` and `explainExpr` of the core, and `tieredExpr` of the compiler, take only an expression (DOC.EXPR). A bundle with only these functions does not hold the reader of documents or the check of the kernel. The builder and `SheetRun` use them. Thus the build of the sheet component goes from 375 kB to 256 kB before compression.

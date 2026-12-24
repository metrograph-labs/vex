---
"@mark1russell7/vex-compiler": minor
---

The source of tier 2 has a function for each memo node in a loop (COMPILE.SOURCE.DEPTH). So loops inside loops keep one depth of blocks, and the text of the keys grows linearly with the levels. A program with 166 nested levels that read the origin has 0.45 MB of source in place of 4.8 MB. The values and the errors stay the same. The type `LoopProgram` has the new field `functions`, and `LExpr` has the new form `invoke`.

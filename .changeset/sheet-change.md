---
"@mark1russell7/vex": patch
---

`SheetRun` has the new method `change(space, table)`. It gives the run after a change of the records of a table. The new run keeps the result of each cell that the change does not reach, so only the other cells evaluate again. A kept result is the same object, so a host can compare two results with `===`.

PATCH before 1.0.0: a new method, with no change to the other methods.

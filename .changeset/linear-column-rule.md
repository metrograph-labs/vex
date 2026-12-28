---
"@mark1russell7/vex-compiler": patch
---

A print of a deep program in a loop takes less time. It walks each part of the program a fixed number of times. One walk counts the reads of all the columns, and the printer keeps the facts of each part of the program. A module can also have a shorter text when the name of one column is the start of the name of another column. The rule finds the read of the right column in that module. The level is PATCH: the values and the public API stay the same.

---
"@mark1russell7/vex-compiler": patch
---

A fold that makes a new record at each item keeps the fields of the record in names, with no object between two items. The printed module allocates less, and it prints the same values and errors. Only a module with such a fold changes its text.

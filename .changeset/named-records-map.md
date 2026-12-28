---
"@mark1russell7/vex-compiler": patch
---

A module over named records makes the map of the names only when its code finds a record by its name. A program with a list of all records made that map before, and no code read it. The level is PATCH: the values and the public API stay the same.

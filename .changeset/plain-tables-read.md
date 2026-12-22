---
"@vex/sheet-app": patch
---

The sheet reads and writes CSV with `@procedures/json`. An import removes the byte order mark of a file. A file with a quote that has no closing quote gives a message with its line, and no longer a sheet with the rest of the file in one cell.

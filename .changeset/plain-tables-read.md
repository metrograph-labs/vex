---
"@vex/sheet-app": patch
---

The sheet reads and writes CSV with `@procedures/json`. An import removes the byte order mark of a file. A file with a quote that has no closing quote gives a message with its line. Before, the rest of such a file went into one cell.

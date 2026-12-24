---
"@mark1russell7/vex-compiler": patch
---

The printer of a module gives the text of a small op, for example `(a, b) => a + b`, with no parser. The text of each module is the same as before. The first print of a small module in a process has 11 % to 16 % fewer heap bytes.

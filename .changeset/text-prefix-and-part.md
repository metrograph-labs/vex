---
"@mark1russell7/vex-domains": patch
"@mark1russell7/vex-mcp": patch
---

`TextDomain` has the ops `startsWith(text, prefix)` (TEXT.STARTSWITH) and `slice(text, start, end)` (TEXT.SLICE), in each tier and in a module. `startsWith` tests the start of a text, for example the month of a day in the form `YYYY-MM-DD`. `slice` gives a part of a text. `end` is optional, and a negative position counts back from the end. The catalog of the tools lists the two ops.

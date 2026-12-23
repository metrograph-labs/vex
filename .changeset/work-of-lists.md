---
"@mark1russell7/vex": patch
"@mark1russell7/vex-mcp": patch
---

The option `maxWork` also counts the lists of a program. Before, a list that doubles at each `let` filled the memory of the process, also with the option.

- Each item of a list that a list op makes is one point (WORK.LIST), for example an item of `append`, `flat` or `sortBy`.
- Each list op spends one point for each 100 items that it reads (WORK.READ).
- `matchView`, `sortIds` and `groupValues` have the new option `maxWork` (QUERY.WORK). It is the limit of each program at each record, and the default is 1000000 points. A formula from a link above the limit gives an error at that record. The value `Infinity` removes the limit.
- The tools `vex_evaluate` and `vex_explain` have a limit of 1000000 and 100000 points at each key.

A run of `evaluate` without the option has no limit, as before. A program with long lists spends more points than before. Thus a host with a tight `maxWork` can measure its programs again with the value `Infinity`.

PATCH: the version is below 1.0.0, the new option is optional, and no export or signature breaks.

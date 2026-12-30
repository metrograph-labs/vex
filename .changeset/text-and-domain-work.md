---
"@mark1russell7/vex": patch
"@mark1russell7/vex-domains": patch
"@mark1russell7/vex-testkit": patch
---

The limit of the work counts the lists and the texts that the ops of the domains make. A run with `maxWork` spends the points before the op starts, so a text that doubles at each `let` stops at the limit.

- `OpSpec` has the new field `makes`: the largest size of the result of a call, or `"none"` (WORK.OP). `MadeSize` is the type of that size.
- A new text costs one point for each 100 code units, also the text of `join` (WORK.TEXT).
- Each op of the domains that makes a list, a record or a text states its size.
- The testkit has `unstatedOps`, which names each op with no fixed result and no stated size. `checkLaws` tests each stated size.

A program with long texts can need more points than before. Measure it with `maxWork: Infinity`.

The step is a patch: before 1.0.0 a fix and a new optional field raise the last number.

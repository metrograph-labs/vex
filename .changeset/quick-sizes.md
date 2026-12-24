---
"@mark1russell7/vex": patch
---

The check of the sizes of the loops (LOOP.SIZE) first does a quick test (`sizeError`). The quick test accepts a loop whose steps only copy an old value, add items to it or give a value with a fixed bound. Such a program saves the full check, so the first print of a module with a loop takes less time. Each program gets the same result as before.

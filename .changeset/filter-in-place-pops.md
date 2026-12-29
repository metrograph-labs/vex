---
"@mark1russell7/vex-compiler": patch
---

A printed module ends a filter in place with `while (a.length > n) a.pop();` and no write of the length. V8 has a fast path for `pop`, and it sends each write of a shorter length to its runtime. The values and the errors stay the same.

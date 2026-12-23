---
"@mark1russell7/vex-compiler": patch
---

A standalone module with `fuse` has less code. Its values, errors and refusals stay the same.

- A constant with a short literal prints the literal at each read (COMPILE.MODULE.SIZE.LITERAL).
- A fresh name that only carries a value to another name is not printed (COMPILE.MODULE.SIZE.STORE).
- A value that a `try` holds prints at its one read (COMPILE.MODULE.SIZE.HELD).
- A filter in place ends with a write of the length (COMPILE.MODULE.SIZE.KEEP).
- `fill(1, x)` prints `[x]` for a value of a known kind (COMPILE.MODULE.SIZE.FILL.ONE).

The last pass makes fewer objects and patterns, so a print takes less memory. A rule of the pass starts only when the module has a statement for it.

PATCH: the version is below 1.0.0, and the public API does not change.

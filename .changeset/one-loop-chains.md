---
"@mark1russell7/vex-compiler": patch
---

In a standalone module, a chain of filter, map, `append` and `sortBy` is one loop with one array. The steps of the chain make no list for the next step (COMPILE.MODULE.FUSE.PIPE). A list that reads no key keeps its array when the next step reads the key, so the run makes it one time. With `fuse: false`, the text of a module does not change.

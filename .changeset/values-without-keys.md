---
"@mark1russell7/vex-compiler": patch
---

The lists of a standalone module hold only values when no code of the module reads a key (COMPILE.MODULE.FUSE.VALUES). Before, each item was a pair of a key and a value. With `lists: "plain"`, a new list with no error items is the array of the result itself, with no copy. The option `fuse: false` keeps the text of the version before.

PATCH: the version is below 1.0.0, no export changes, and each module gives the same values and errors.

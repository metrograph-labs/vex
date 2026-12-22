---
"@mark1russell7/vex": patch
"@mark1russell7/vex-compiler": patch
---

The print of a module does less work. The module `bounds` of the speed gate makes 9 % fewer calls and uses 16 % fewer heap bytes. The module `shape` uses 40 % fewer heap bytes. The check of the copy of an op makes no list of its samples first, and it compares two flat records field by field. The size check of an op takes a bound of zero as it is. The text of each module is the same.

PATCH: no change of the exports.

---
"@mark1russell7/vex-domains": patch
---

`XYDomain` has the ops of the axes: `swap`, `along`, `across`, `compose` and `select` (XY.AXES). They give the components of the same ops of `Vec2Domain`, on plain data. Thus a standalone module with `XYDomain` can use one program for a row and for a column. No op of `XYDomain` lifts a number.

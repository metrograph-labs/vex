---
"@mark1russell7/vex-domains": minor
---

`QuantityDomain` takes `@mark1russell7/quantity` from 0.7.0. A unit text with a very large power is not a unit, and the domain reads it in a short time. A sum, a difference or a ratio of levels gives an error with the reason, as a ratio of absolute temperatures does (QTY.POINT).

An absolute temperature in `degC` or `degF` is a point. A sum of two points gives an error with the reason. Before, it gave a wrong number. The difference of two points is in `K`, and a point plus a difference in `K` is a point.

The step is a minor: an error in place of a number can break a formula, and before 1.0.0 a break raises the second number.

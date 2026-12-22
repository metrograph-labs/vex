---
"@mark1russell7/vex": minor
---

A `Monoid` has the function `combine`, which is the shape of the shared interface of the algebra packages. `fold` of a traversal still accepts a monoid with `concat`, and the type of that form is `ConcatMonoid` (deprecated). Each monoid of `monoids` has its function under the two names, so a call of `monoids.sum.concat` gives the same result.

Breaking: the type `Monoid` has no member `concat`. Code that declares a value as `Monoid` with `concat`, or that reads `concat` from a `Monoid`, uses `ConcatMonoid` or changes the name to `combine`.

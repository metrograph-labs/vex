---
"@mark1russell7/vex": minor
---

The type `Monoid` is the `Monoid` of `@mark1russell7/structures`, the shared package of algebraic structures. `fold` of a traversal takes each monoid of that package. The build copies the type into the declarations, so the package has no new runtime dependency. The form with `concat` (`ConcatMonoid`) still works. It is deprecated, and version 0.30.0 removes it.

MINOR: `Monoid` is a type alias, and not an interface as before. Its members are the same. Only code that adds a member to the interface with a second declaration must change.

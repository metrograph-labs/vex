---
"@mark1russell7/vex": minor
"@mark1russell7/vex-domains": minor
"@mark1russell7/vex-compiler": minor
"@mark1russell7/vex-testkit": patch
"@mark1russell7/vex-mcp": patch
---

A wrong call and a wrong vector give an error, and each rounding rule has its own op.

- `NumDomain` has the ops `floorMod` and `roundHalfAway`, with the answers of `MOD` and `ROUND` in a spreadsheet. `Vec2Domain` and `XYDomain` have `roundHalfAway`. `mod` and `round` keep their rules, and the specification tells each rule.
- **Breaking:** an op that declares `params` refuses another count of arguments with `#VALUE!`. Before, an absent argument gave `#NUM!` or a wrong value, and an argument too many had no effect. The new field `optional` of an op gives the count of the last parameters that a call can omit.
- **Breaking:** `decode` of `Vec2Domain` and `NDVectorDomain` throws for a value that is not a vector. Before, `[1, "2"]` or `[1, 2, 3]` gave a vector.
- **Breaking:** the op `leaves` of `JsonDomain` puts a backslash before a point or a backslash in a key. Before, the keys `a` and `b` and the one key `a.b` had the same path. The paths of `schemaOf` have the same change.

The step is MINOR, because a breaking change raises the MINOR version before 1.0.0.

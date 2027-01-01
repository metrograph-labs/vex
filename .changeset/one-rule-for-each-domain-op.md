---
"@mark1russell7/vex": minor
"@mark1russell7/vex-domains": minor
"@mark1russell7/vex-compiler": patch
"@mark1russell7/vex-testkit": patch
---

Each op of each domain has a rule in the specification, and a wrong value gives an error.

New:

- `eq` is the equality of `Vec2`, `XY`, `NDVector` and `Color`, so `includes` finds such a value in a list. `equals` is deprecated, and version 0.30.0 removes it.
- `DateDomain` has `min` and `max`.
- `schemaProgram(depth)` and the second argument of `schemaOf` give the depth of a schema. `schemaReport` names each document and each field that a schema does not have.
- `domainOrderFaults` of `@mark1russell7/vex` finds the domains of a list in an order that hides an op.
- Almost each op states the kind of its result, so the compiler reads more programs. A bundle with `ColorDomain` alone grows from 2970 to 3155 bytes.
- `decode` of `Vec2Domain` reads the JSON text of a `Vec2` too.

Breaking:

- `vex` throws a `TypeError` for a general domain before a special one with the same op, for example `JsonDomain` before `QuantityDomain`.
- `concat` gives the texts of the items of a list, and the JSON text of an object in an array. A value without a text gives `#CALC!`. Before, they gave `[object Object]`.
- A color needs an alpha from 0 to 1. `decode` of a color refuses a wrong alpha and a list of another length. `toHex` throws for a channel `NaN`. `ColorDomain` has no `fromScalar`, which no op used.
- `pick` and `withKeys` of a named vector take an array or a list of texts only. A set and an iterator give `#CALC!`.
- `LocalDate.parse` reads only the forms that `toString` writes. `subtract` of a date refuses a value that is not a date or a number.
- `from`, `to` and `cost` of a graph refuse a wrong end and a wrong cost. `leaves` has a limit of 1000000 leaves. The limit of `aStar` counts arcs, and it grows with the graph.
- The kind of an array in a schema has its parts in the order of their texts: `array<number|string>` and not `array<string|number>`.
- `@mark1russell7/vex-domains` names its minimum version of Node.js, 22.12, in `engines`.
- `QuantityDomain` has no `encode`, because its values are plain data.

Repaired:

- `length` of a very large and of a very small named vector.
- `normalize`, `lerp` and `angle` of 2D vectors at their ends.
- `addMonths` and `endOfMonth` at the ends of the range of dates.
- A component with the name `__proto__` of a named vector.
- `divide` of an amount, which is exact for decimal inputs.

Deprecated: `Fn`, `FnDomain`, `Maybe` and `MaybeDomain`. Use `Optional` of `@mark1russell7/optional`. Version 0.30.0 removes them.

The step is MINOR, because a breaking change raises the MINOR version before 1.0.0.

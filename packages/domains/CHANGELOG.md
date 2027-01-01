# @mark1russell7/vex-domains

## 0.29.0

### Patch Changes

- e60e1d1: A bundle with `ColorDomain` alone is smaller: 2995 bytes after the minifier, and 3155 before. Each color op gives the same result to the bit. The size gate stops a bundle above 3000 bytes.
- ca6757f: Each op of a 2D vector has one definition. `Vec2Domain`, `XYDomain`, the methods of `Vec2` and the form of a vector in a module take each op from one table. The table has the function, the laws, the identity and the kinds. The methods of `Vec2` had a second copy of the arithmetic. The two domains each had a copy of the laws and the kinds.
  
  Each result has the same bits as before. `normalize` of a zero vector, and `lerp` with the weight 0 or 1, give a new vector with the same components.
  
  The domains of angles, colors, dates and texts do not change. No domain comes from type definitions outside this repository yet: each domain still states its ops in its own table.
  
  The step is PATCH, because no export changes.
- Updated dependencies [b2c9f04]
  - @mark1russell7/vex@0.29.0

## 0.28.0

### Minor Changes

- c3cf08c: The entry `@mark1russell7/vex-domains/structure` uses the types of `@mark1russell7/structures`. Its parts for angles and colors have names.
  
  - `CIRCLE` is the group of the angles on the circle, with the tolerance `CIRCLE_TOLERANCE`. `TURN_TOLERANCE` bounds the add of floats on the circle.
  - `Color.mix` has a third argument, the color space: `srgb` (the default), `srgb-linear` or `oklab`. The weights 0 and 1 give one of the two colors with no rounding. A mix of a color with itself gives the same color.
  - `Angle.normalize` does not change an angle that is in the range from -π to π.
  - The types `CodecStructure`, `OperationStructure`, `RingStructure`, `OrderStructure` and `MonadStructure` are not in the entry. Use `Codec`, `Magma`, `Ring`, `Order` and `Monad` of `@mark1russell7/structures/catalog`. This removal is the breaking change, so the version is MINOR.
- 9d64241: Each op of each domain has a rule in the specification, and a wrong value gives an error.
  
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
- c3cf08c: A wrong call and a wrong vector give an error, and each rounding rule has its own op.
  
  - `NumDomain` has the ops `floorMod` and `roundHalfAway`, with the answers of `MOD` and `ROUND` in a spreadsheet. `Vec2Domain` and `XYDomain` have `roundHalfAway`. `mod` and `round` keep their rules, and the specification tells each rule.
  - **Breaking:** an op that declares `params` refuses another count of arguments with `#VALUE!`. Before, an absent argument gave `#NUM!` or a wrong value, and an argument too many had no effect. The new field `optional` of an op gives the count of the last parameters that a call can omit.
  - **Breaking:** `decode` of `Vec2Domain` and `NDVectorDomain` throws for a value that is not a vector. Before, `[1, "2"]` or `[1, 2, 3]` gave a vector.
  - **Breaking:** the op `leaves` of `JsonDomain` puts a backslash before a point or a backslash in a key. Before, the keys `a` and `b` and the one key `a.b` had the same path. The paths of `schemaOf` have the same change.
  
  The step is MINOR, because a breaking change raises the MINOR version before 1.0.0.

### Patch Changes

- c3cf08c: A bundle with one domain holds no domain that it does not use. Two copies of the package accept the values of each other.
  
  - The build has one file for each module. A minified bundle with `ColorDomain` alone has 2,970 bytes. Before, it had more than 26,000 bytes, because a bundler kept each domain of the one shared file.
  - Each class has a shared mark, and the test `is` of its domain reads the mark and not `instanceof`. Thus a program can load two copies, for example from two bundles.
  
  The step is PATCH, because no export changes.
- Updated dependencies [9d64241]
- Updated dependencies [c3cf08c]
  - @mark1russell7/vex@0.28.0

## 0.27.1

### Patch Changes

- @mark1russell7/vex@0.27.1

## 0.27.0

### Minor Changes

- 4443108: `QuantityDomain` takes `@mark1russell7/quantity` from 0.7.0. A unit text with a very large power is not a unit, and the domain reads it in a short time. A sum, a difference or a ratio of levels gives an error with the reason, as a ratio of absolute temperatures does (QTY.POINT).
  
  An absolute temperature in `degC` or `degF` is a point. A sum of two points gives an error with the reason. Before, it gave a wrong number. The difference of two points is in `K`, and a point plus a difference in `K` is a point.
  
  The step is a minor: an error in place of a number can break a formula, and before 1.0.0 a break raises the second number.

### Patch Changes

- @mark1russell7/vex@0.27.0

## 0.26.0

### Minor Changes

- e901b06: The limit of the work counts the lists and the texts that the ops of the domains make. A run with `maxWork` spends the points before the op starts, so a text that doubles at each `let` stops at the limit.
  
  - `OpSpec` has the new field `makes`: the largest size of the result of a call, or `"none"` (WORK.OP). `MadeSize` is the type of that size.
  - A new text costs one point for each 100 code units, also the text of `join` (WORK.TEXT).
  - Each op of the domains that makes a list, a record or a text states its size. One point is one item. The ops are `codePoints` of a text, `kinds`, `fields` and `leaves` of a JSON value, and the ops of named vectors that give a vector. `depthFirst` and `aStar` of a graph cost one point for each node and each arc.
  - The testkit has `unstatedOps`, which names each op with no fixed result and no stated size. `checkLaws` compares each stated size with the results.
  
  A program with long texts, large graphs or vectors can need more points than before, and a program near its limit can give `#WORK!`. Measure it with `maxWork: Infinity`. A run without `maxWork` does not change.
  
  The step is a minor: a program that stayed under its limit before can give `#WORK!`. Before 1.0.0, a breaking change raises the middle number.

### Patch Changes

- Updated dependencies [e901b06]
  - @mark1russell7/vex@0.26.0

## 0.25.6

### Patch Changes

- @mark1russell7/vex@0.25.6

## 0.25.5

### Patch Changes

- @mark1russell7/vex@0.25.5

## 0.25.4

### Patch Changes

- @mark1russell7/vex@0.25.4

## 0.25.3

### Patch Changes

- @mark1russell7/vex@0.25.3

## 0.25.2

### Patch Changes

- dd96af2: The new entry `@mark1russell7/vex-domains/structure` gives the algebraic structures of each domain as data. A structure has the laws that hold. For some laws that a reader can expect, it has values that break them. A law that only the rounding of floats breaks has a tolerance. PATCH: a new entry before 1.0.0.
- @mark1russell7/vex@0.25.2

## 0.25.1

### Patch Changes

- @mark1russell7/vex@0.25.1

## 0.25.0

### Patch Changes

- @mark1russell7/vex@0.25.0

## 0.24.3

### Patch Changes

- @mark1russell7/vex@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [b148030]
  - @mark1russell7/vex@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies [3494367]
  - @mark1russell7/vex@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [87987d0]
  - @mark1russell7/vex@0.24.0

## 0.23.0

### Patch Changes

- 9f6fe37: `compileExpr`, `evaluateExpr` and `explainExpr` of the core, and `tieredExpr` of the compiler, take only an expression (DOC.EXPR). A bundle with only these functions does not hold the reader of documents or the check of the kernel. The builder and `SheetRun` use them. Thus the build of the sheet component goes from 375 kB to 256 kB before compression.
- Updated dependencies [9f6fe37]
- Updated dependencies [9f6fe37]
- Updated dependencies [9f6fe37]
  - @mark1russell7/vex@0.23.0

## 0.22.5

### Patch Changes

- Updated dependencies [500c9c2]
  - @mark1russell7/vex@0.22.5

## 0.22.4

### Patch Changes

- @mark1russell7/vex@0.22.4

## 0.22.3

### Patch Changes

- @mark1russell7/vex@0.22.3

## 0.22.2

### Patch Changes

- Updated dependencies [d581263]
  - @mark1russell7/vex@0.22.2

## 0.22.1

### Patch Changes

- Updated dependencies
  - @mark1russell7/vex@0.22.1

## 0.22.0

### Minor Changes

- fd6c2fe: A run can have a limit of work. The option `maxWork` of `evaluate`, of `run` of a program and of a plan of the kernel sets the most points of the run. One point is one application of a body, for example a call, a target of an axis or a step of `iterate`. A row of a round of `fix` and an item of `fill` are one point too. A run that needs more points gives the new code `#WORK!` of the new kind `work`, and `ifError` does not hide it. The result of a run with the option has the field `work`, so `maxWork: Infinity` measures a program. A run without the option has no limit, as before.
  
  MINOR: `ErrorCode` and `ErrorKind` have a new member. A `switch` or a record over each code needs a new case.

### Patch Changes

- 05ab1a5: `Color` has three new functions. `Color.fromHex` reads `#rgb` and `#rrggbb`. `toHex` writes `#rrggbb`. `readableOn` gives the candidate with the highest WCAG 2.1 contrast on a color. The other functions do not change.
- 05ab1a5: The new domain `DigraphDomain` runs a depth-first search and the A* search over a directed graph as plain data. `depthFirst(g, part)` gives the order, the finish order, the parents or the back arcs. `aStar(g, start, goal, estimates)` gives the arcs of the cheapest path. The specification fixes the order of ties, and a standalone module can copy the ops. The tools of `vex-mcp` accept the name `DigraphDomain`.
  
  PATCH before 1.0.0: a new export and a new accepted name, with no change to the other exports.
- 05ab1a5: `slopeOf(expr, { vars, fields, domains, fns })` gives the derivative of a program as a second program. The options name the inputs that move, and the host can give a value with its own slope. The ops of `NumDomain` have their partial derivatives in the new optional property `slopes`, and a function of the host can state it too. A part without a rule gives a reason, not a wrong slope. The new tool `vex_slope` gives the same program as JSON.
  
  PATCH before 1.0.0: a new export, a new optional property and a new tool, with no change to the other exports.
- 05ab1a5: `emitModule` has the option `dispatch: "run"`. The module then finds the domain of each op from its value, as the interpreter does. Thus an op can give a list, a record or a value of each kind, and the schema can have the kind `any`. The default `dispatch: "print"` prints the same modules as before. A module can also copy the op `concat` of `TextDomain`.
- Updated dependencies [05ab1a5]
- Updated dependencies [fd6c2fe]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
- Updated dependencies [05ab1a5]
  - @mark1russell7/vex@0.22.0

## 0.21.0

### Patch Changes

- 33c59c2: `XYDomain` has the ops of the axes: `swap`, `along`, `across`, `compose` and `select` (XY.AXES). They give the components of the same ops of `Vec2Domain`, on plain data. Thus a standalone module with `XYDomain` can use one program for a row and for a column. No op of `XYDomain` lifts a number.
- 33c59c2: `TextDomain` has the ops `startsWith(text, prefix)` (TEXT.STARTSWITH) and `slice(text, start, end)` (TEXT.SLICE), in each tier and in a module. `startsWith` tests the start of a text, for example the month of a day in the form `YYYY-MM-DD`. `slice` gives a part of a text. `end` is optional, and a negative position counts back from the end. The catalog of the tools lists the two ops.
- Updated dependencies [33c59c2]
  - @mark1russell7/vex@0.21.0

## 0.20.5

### Patch Changes

- Updated dependencies
  - @mark1russell7/vex@0.20.5

## 0.20.4

### Patch Changes

- @mark1russell7/vex@0.20.4

## 0.20.3

### Patch Changes

- 6420aa6: Repository moved to metrograph-labs: new repository, homepage and bugs links, and new cron minutes. No change to the API.
- Updated dependencies [6420aa6]
  - @mark1russell7/vex@0.20.3

## 0.20.2

### Patch Changes

- @mark1russell7/vex@0.20.2

## 0.20.1

### Patch Changes

- 87b73aa: `epochMillis` of `TextDomain` reads a `t` and a `z` in lower case, as RFC 3339 §5.6 permits. `ISO_TIME` of the entry `@mark1russell7/vex/query` reads the same forms, so the catalog of the fields agrees with the op. The catalog of the tools tells that `epochMillis` cuts a fraction to milliseconds and does not round it.
- Updated dependencies [87b73aa]
- Updated dependencies [b38492a]
  - @mark1russell7/vex@0.20.1

## 0.20.0

### Minor Changes

- ae9e0dc: The list op `includes(list, value)` (LIST.INCLUDES) gives `true` when an item equals the value by the op `eq` of the domain of the value. It is in the interpreter, the reference tier and tier 2. A standalone module gives a reason for it. The op `epochMillis` of `TextDomain` (TEXT.EPOCHMILLIS) reads an ISO 8601 time with `Z` or an offset and gives the milliseconds since 1970. Thus the ops of numbers compare two times. It is in each tier and in a module. The catalog of `vex-mcp` lists the two ops, and the row of `ifError` tells how to give a default for a missing field.
  
  Breaking: on a Vex list, the list op `includes` comes before a function of the host with the same name.

### Patch Changes

- Updated dependencies [ae9e0dc]
  - @mark1russell7/vex@0.20.0

## 0.19.1

### Patch Changes

- 0928dda: The new entry `@mark1russell7/vex-domains/quantity` gives `QuantityDomain`: amounts in units as plain data, `{ value, unit }`. The package `@mark1russell7/quantity` does the unit arithmetic, and it converts each amount exactly. Thus `lte` of 155 mm and 16 cm is `true`. Two amounts of different kinds give `#CALC!` with the reason. The main entry does not change.
  
  The MCP tools accept the name `QuantityDomain` in their list of domains, and the catalog has the domain. The default domains do not change.
- @mark1russell7/vex@0.19.1

## 0.19.0

### Patch Changes

- Updated dependencies [8b48e48]
- Updated dependencies [d5adb07]
- Updated dependencies [3797bc7]
- Updated dependencies [6b9c074]
- Updated dependencies [f95f744]
- Updated dependencies [85c9fe3]
  - @mark1russell7/vex@0.19.0

## 0.18.0

### Minor Changes

- 0f69b68: The limit of `iterate` can come from the size of the data. `dataLimit(axis)` gives the number of targets of an axis, and the axis `list` gives the count of a list. The builder also takes a list chain. The interpreter, tier 2 and standalone modules give one value, and a limit that is not valid gives `#NUM!` of the kind `limit`.
  
  A program with a data limit is of step B, so `maxStep: "A"` refuses it. A limit that is a number stays at step A.
  
  The field `limit` of the type of an `iterate` node has a wider type, so code that reads it as a number must change. This is why the version raises MINOR.
- f5e4496: A program can calculate a fixed point. The node `fix(name, join, init, step)` makes a column with a value for each row, and `last(name)` reads the last round. The rounds repeat the step until no row changes. The joins `or` and `max` move a row up, and `and` and `min` move a row down.
  
  A check proves that each step moves one way, from the kinds of the ops. A step without a proof gives an error with a reason before a run. The function `monotoneError` gives this reason. An op states its direction in the new field `monotone`, and a function of the host does the same. A column of `n` rows makes `n + 1` rounds at most, and a column that still changes gives `#NUM!`. `explain` shows each round. The testkit has `arbFixExpr` and `arbFixGraph`.
  
  A program with `fix` is of step B, so `maxStep: "A"` refuses it. The interpreter and the reference tier have the construct.
  
  The type `Expr` has two new tags, so a `switch` that covers each tag must change. This is why the version raises MINOR.
- f6413f1: `InsetsDomain` keeps the four sides of an inset as plain data, and the op `insets` of `NumDomain` makes a value. A number lifts to four sides, also in a module. A domain can declare `fields`, so two domains of plain objects can share a module.
  
  The new op `insets` of `NumDomain` comes before a host function of that name, so `vex-domains` raises MINOR before 1.0.0. The default list of `vex-mcp` has the new domain, so a record with exactly the four sides goes to it before `NumRecordDomain`. An unclear change counts as breaking, so `vex-mcp` raises MINOR too.
- 376309a: `emitModule` and `emitSheetModule` refuse a program nested deeper than 500 levels, with the reason of the interpreter (V-088). Before this change, a module of such a program gave a value where the interpreter gives `#VALUE!`. A program of many thousand levels gave a `RangeError`. The published 0.17.2 has both faults. A program that printed a value past the limit gets a refusal at this time, so this change is a break, and it raises MINOR. `@mark1russell7/vex` has the new export `nestingError`.
- 9613960: `NumDomain` has the op `sign` (NUM.SIGN). `Vec2Domain` and `XYDomain` have the ops `sign` and `minAxis` (VEC2.SIGN, VEC2.MINAXIS and XY.SIGN). A force separation uses them for a push along the smallest axis, with the sign of the gap.
  
  - `sign` gives the value of `Math.sign`, on each component of a vector. `NaN` gives `#NUM!`, and an infinite value gives 1 or -1.
  - `minAxis(v)` gives (1, 0) if `x <= y`, else (0, 1). It compares signed values, a tie gives (1, 0), and a component `NaN` gives `#NUM!`.
  
  The ops of `XYDomain` are functions, so a standalone module can copy them. The ops of `Vec2Domain` are in tier 2, and the class stays out of a module.
  
  The level is MINOR: before 1.0, a breaking change raises MINOR, and an unclear case counts as breaking. The op of a domain comes before a function of the host. Thus a host function `sign` on a number gives way to the op of `NumDomain`. A host function `sign` or `minAxis` on a vector gives way in the same manner.

### Patch Changes

- 1a25b2d: The body of a `let` of an append can read the new list with `get`, or as a list in an argument or a field. A later step can then append to that list. In a module, such a read gave the old items of the list (V-096). The helpers `GT`, `LV` and `LVC` count the items of their cache, so the module gives the values of the interpreter.
- 9f5c982: A module appends in place in two more forms of a step of a loop. A `let` can bind the append to a new name, and the body can read that name and give another list (COMPILE.MODULE.APPEND.LET). A step before the step of the name can read the list with `count`, `nth`, `first` or a fold over the axis `list` (COMPILE.MODULE.APPEND.READ). Before, each such step copied the whole list at each append. The values and the errors stay the values and the errors of the interpreter.
- efd532b: With `fuse`, a step of a loop appends into the array of its name when a branch of the step gives another list (COMPILE.MODULE.APPEND.OTHER). A `let` can bind such a branch, and its body can append to the new name. A step that a later step reads by `count`, `nth`, `first` or a fold over the axis `list` prints after that step (COMPILE.MODULE.APPEND.LATE). Before, each such append copied the list, so n appends cost O(n squared). Such an append makes no array for its right list when a fused loop can push its items (COMPILE.MODULE.APPEND.PUSH). The values and the errors stay the values and the errors of the interpreter.
- a0daad1: Tier 2 gives a list op on an array with the code of the interpreter, so such a run needs no fallback to tier 1. `errors` of an array with a hole stays in tier 1, because its values have the position of the call. `listOps` has the new function `array` (COMPILE.LIST.ARRAY, LIST.OPS).
- 4c6ab5c: A module reads each argument of a call in a sum over all the records in the scope of its declaration. Before, such a module threw `ReferenceError` or gave `VEX_ERROR` (V-094, COMPILE.MODULE). A failed property of the testkit gives its error as the cause.
- 925c7e8: Tier 2 gives the result of the interpreter for an empty `reduce` in a context that catches an error. Tier 1 gives the identity of the op, also in `ifError`, in an item of a list op and in a test of `where`. A failed test of a data limit does not hide `#DEPTH!` of a later test (V-071, COMPILE.FALLBACK).
- b74101c: Each published package has the MIT license file in its own folder. Thus npm packs the license with each package. The code does not change.
- 40508b7: With `fuse`, an `each` over the axis `list` whose body is the name of the item gives the array of its list (COMPILE.MODULE.EACH.SAME). Before, the module copied the list item by item into a new array. The value is not fresh, so no op changes that array in place. The values and the errors stay the values and the errors of the interpreter.
- ff09d45: A module makes no array for a list of `fill` when only `count` or a loop over the axis `list` reads it (COMPILE.MODULE.FILL.RANGE). This is also true through `take`. The loop goes over the count, which has the checks of `fill` and `take`. Before, the module made an array of pairs only to read its length. The values and the errors stay the values and the errors of the interpreter.
- e6532fa: A chain has the method `fix(name, join, init, step)`. It makes a fixed-point column, as `iterate` makes a loop. The step gets a chain of the last round, so a program of the builder has no read of `last` outside a column. The join gives the kind of the chain, and the core exports the type `FixValue`.
- d430c51: Tier 2 and the standalone modules lower a fixed point. A program with `fix` runs in tier 2 with the result of tier 1. This includes each error value of a row and the failure at the round limit. `emitModule` and `emitSheetModule` make a module of such a program, in place of a refusal.
  
  The core exports `fixRounds`, `fixValueError`, `joinKind` and `worstRow` for the compiler. The testkit has `arbFixProgram`, the generator of the test of the tiers.
  
  A module refuses a column at a key of a literal or of `fill`, because a module has no record at such a key.
- 2a41f1a: A module counts a data limit that reads no key one time for each run. Thus a walk that stops early does not pay for a count at each key. The values and the errors do not change (COMPILE.MODULE.LIMIT.ONCE).
- 0bc2ad8: The new list op `setNth(list, i, value)` gives a list with a new value at one position (LIST.SETNTH). The item keeps its key. The op works in the interpreter, in tier 2 and in a standalone module, and a list chain has `setNth(i, value)`. Its size rule counts the list and the value one time each (LOOP.SIZE.SETNTH).
- fd057c7: A standalone module gives the error of the interpreter for an op result that is `undefined`, `null` or a number that is not finite. This rule applies to each declaration `returns` (V-070, COMPILE.MODULE.RESULT).
- 54ef960: LOOP.SIZE accepts more steps that do not grow by a factor. A bound is the largest of some sums, so `if` and `ifError` give the larger value (LOOP.SIZE.BRANCH). A fold that copies a list item by item is valid (LOOP.SIZE.COPY). A record from the fields of one item and `take` with a literal limit have the bound of one item (LOOP.SIZE.PART). Each program that the check accepted before stays accepted, and each step that doubles a value stays refused.
- 7aac6ae: `TextDomain` has the op `codePoints`: the code points of a text as a list of numbers, in each tier (TEXT.CODEPOINTS). The new kind `list:number` of `returns` declares an op of a domain with a list as its result (KIND.RETURNS.LIST). A module takes that op as a list (COMPILE.MODULE.LIST.OP).
- 5078ec8: A standalone module can hold a program over `Vec2` values (COMPILE.MODULE.FORM). A domain can give a `moduleForm`, the parts that a module copies in place of its own. In a module, a vector is plain `{ x, y }` data, the `toJSON` of a `Vec2`. The interpreter and `tiered` do not change.
- Updated dependencies [1a25b2d]
- Updated dependencies [9f5c982]
- Updated dependencies [efd532b]
- Updated dependencies [a0daad1]
- Updated dependencies [4c6ab5c]
- Updated dependencies [925c7e8]
- Updated dependencies [51d1343]
- Updated dependencies [b74101c]
- Updated dependencies [0f69b68]
- Updated dependencies [40508b7]
- Updated dependencies [e3e577c]
- Updated dependencies [ff09d45]
- Updated dependencies [e6532fa]
- Updated dependencies [d430c51]
- Updated dependencies [f5e4496]
- Updated dependencies [74f129f]
- Updated dependencies [f6413f1]
- Updated dependencies [2a41f1a]
- Updated dependencies [0bc2ad8]
- Updated dependencies [4ab792d]
- Updated dependencies [4c98dff]
- Updated dependencies [747987a]
- Updated dependencies [fd057c7]
- Updated dependencies [376309a]
- Updated dependencies [968b9a5]
- Updated dependencies [1d3b047]
- Updated dependencies [bd4ec21]
- Updated dependencies [54ef960]
- Updated dependencies [49c267e]
- Updated dependencies [aceaa11]
- Updated dependencies [7aac6ae]
- Updated dependencies [5078ec8]
  - @mark1russell7/vex@0.18.0

## 0.17.2

### Patch Changes

- @mark1russell7/vex@0.17.2

## 0.17.1

### Patch Changes

- @mark1russell7/vex@0.17.1

## 0.17.0

### Patch Changes

- 5394da6: `@mark1russell7/vex-domains` exports the schema program of JSON documents (EXAMPLE.SCHEMA): `SCHEMA_PROGRAM`, `SCHEMA_DOMAINS`, the function `schemaOf(docs)` and the type `JsonFieldSchema`.
- Updated dependencies [a4ffc92]
  - @mark1russell7/vex@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [032a9d3]
  - @mark1russell7/vex@0.16.0

## 0.15.0

### Patch Changes

- be7202e: `JsonDomain` has the op `leaves(o, depth)` (JSON.LEAVES). It gives the leaves of the object `o` as an array of records `{ path, kind, value }`, in the order of a walk. The walk goes into an object with fields while the path has fewer than `depth` keys. The paths join the keys with `.`. Thus a schema walk is one op, and the list ops read its result. The function reads no name outside itself, so a standalone module can copy it.
  
  The catalog of `@mark1russell7/vex-mcp` has the row of `leaves`.
  
  The level is PATCH, as the brief of the op asks. The new op adds a name to the domain, and no op of the domain changes.
- Updated dependencies [0e25e96]
- Updated dependencies [320b3f5]
  - @mark1russell7/vex@0.15.0

## 0.14.0

### Breaking Changes

- The runtime dependency `@mark1russell7/coeval` changes from `^0.8.0` to `^0.9.0`. In coeval 0.9.0, equal profiles share one frozen formula kit (K41). Do these steps:
  - An app that uses only Vex needs no change. Change its range of each package of the group to `^0.14.0`, because `^0.13.0` does not include 0.14.0.
  - An app that also imports coeval, for example to give `VEX_WORLD` or `toKernelError` to its own kernel, changes its range of coeval to `^0.9.0`. Else the app gets two copies of coeval, and their types do not agree.
  - An app that changes an evaluator of the formula kit of coeval after it gets it must not do that now. The evaluators are frozen. Make a new profile.
  - 0.14.0 replaces the planned 0.13.5. No 0.13.5 was released.

### Patch Changes

- 6e06bd7: A JSON domain reads the kinds and fields of a JSON value (JSON.KIND, JSON.FIELD). `JsonDomain` has the ops `kind`, `kinds`, `fields` and `field`. Put it last in the list of domains. The catalog of the MCP server lists it.
- Updated dependencies [d41464f]
- Updated dependencies [82ecf84]
- Updated dependencies [c304087]
  - @mark1russell7/vex@0.14.0

## 0.13.4

### Patch Changes

- Updated dependencies [535409b]
  - @mark1russell7/vex@0.13.4

## 0.13.3

### Patch Changes

- @mark1russell7/vex@0.13.3

## 0.13.2

### Patch Changes

- @mark1russell7/vex@0.13.2

## 0.13.1

### Patch Changes

- @mark1russell7/vex@0.13.1

## 0.13.0

### Patch Changes

- @mark1russell7/vex@0.13.0

## 0.12.0

### Patch Changes

- f6c55b3: `Vec2Domain` has four ops for a main axis and a cross axis (VEC2.ALONG, VEC2.COMPOSE and VEC2.SELECT). Thus one program serves the two directions of a stack, a span or a row of keys and values.
  
  - `along(v, dir)` gives `dot(v, dir)`, the component along the unit axis `dir`.
  - `across(v, dir)` gives `dot(v, swap(dir))`, the component on the other axis.
  - `compose(dir, main, cross)` gives `dir * main + swap(dir) * cross`.
  - `select(mask, a, b)` gives the component of `a` where the mask is not 0, else the component of `b`. A number argument lifts to a vector.
  
  A component of a `Vec2` stays finite (VEC2.FINITE), so each result of a program before this change stays the same. An open bound uses `select` with `max` or `min`, not an infinite bound.
  
  The level is PATCH: the ops are new, and no op or type changes. Before 1.0, a new feature is a PATCH.
- Updated dependencies [ac4f97b]
  - @mark1russell7/vex@0.12.0

## 0.11.2

### Patch Changes

- Updated dependencies [5501948]
  - @mark1russell7/vex@0.11.2

## 0.11.1

### Patch Changes

- @mark1russell7/vex@0.11.1

## 0.11.0

### Patch Changes

- Updated dependencies [52c1e27]
- Updated dependencies [9918bfb]
  - @mark1russell7/vex@0.11.0

## 0.10.0

### Patch Changes

- 59ef80d: coeval is the core of Vex (decision D13 of coeval, and decision D13 in `docs/REVIEW.md`). `@mark1russell7/coeval` ^0.6.0 is the one runtime dependency of `@mark1russell7/vex`, and the build does not copy it.
  
  - `VEX_WORLD` gives the contract of each kind of a document as data. The static kit of the kernel checks each document by it before `fromDocument` reads it (DOC.CHECK). The check uses `vexChecker`, a machine without the code of the evaluators, so a bundle that only reads documents does not hold them. A document that is not valid still gives `#VALUE!` with a JSON Pointer to the bad part, with the reason of the kernel. A computed key or position of a move can be a bare literal (DOC.MOVE).
  - `deps` finds the reads with the static kit of the kernel (`refsOf`). Its results do not change.
  - The kernel is the reference tier (EVAL.REFERENCE). `kernelPlan` gives the plan of a program in the kernel with `vexMachine`. The plan has `run`, `evaluate`, `reference` and `agree`. `reference` reads the document with the reference interpreter of the kernel, which compiles nothing. `agree` compares the tiers of the kernel with a tier that you give (EVAL.AGREE). `vexDefinitions` gives the definitions of the formula kit for the reference interpreter.
  - `referenceEvaluate` of the test kit uses the reference interpreter of the kernel. It takes a document too, and the options `vars` and `extensions`. The test kit has `arbChangedDocument`, `arbNumberExpr` and `arbNumberSpace`. The properties P19 to P22 compare the tiers with the kernel, and P17 compares the compiler with it too.
  - `toDocument` writes an expression of any depth.
  - `@mark1russell7/vex`, `@mark1russell7/vex-domains` and `@mark1russell7/vex-testkit` declare `"sideEffects": false`. No module of them has an effect at its import, so a bundler removes each module that a program does not use. The top level of the kernel has the annotation `__PURE__` too.
  - The MCP server ends the reason of a program that is not valid with one period, also when the reason of the kernel has its own period.
  - V-056: a program that is not an object, for example `0`, made `evaluate`, `explain` and a sheet with a compiler throw a `TypeError`. It gives `#VALUE!`.
  
  The API only grows, no export changes its type, and a document that is not valid still gives `#VALUE!`. Thus the level is patch (SemVer before 1.0).
- Updated dependencies [59ef80d]
- Updated dependencies [394465d]
  - @mark1russell7/vex@0.10.0

## 0.9.1

### Patch Changes

- Updated dependencies [53ab73f]
  - @mark1russell7/vex@0.9.1

## 0.9.0

### Patch Changes

- @mark1russell7/vex@0.9.0

## 0.8.1

### Patch Changes

- @mark1russell7/vex@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies [431bea0]
- Updated dependencies [f85789c]
- Updated dependencies [1520434]
  - @mark1russell7/vex@0.8.0

## 0.7.0

### Minor Changes

- e6a565f: The kinds (KIND.PRIMITIVE, KIND.RETURNS, KIND.STATIC). A domain can declare `primitive`, the JavaScript type of its values, and an op can declare `returns`, the kind of its result. The scalar domains declare both, and the law checker of the test kit checks both. `generate` and `tiered` take a `schema` with the kinds of the fields and the variables. An op site whose values have known kinds calls its op with no guard, and a value against the schema goes to tier 1.
- da04054: `NumDomain` has the ops `sin`, `cos`, `asin` and `hypot`. The angles are in radians. A result that is not finite, for example `asin(2)`, gives `#NUM!`. The formula language has them as `SIN`, `COS`, `ASIN` and `HYPOT`.
- 159c1ab: The vectors have ops to make them and to read them. The op `vec2` of `NumDomain` makes a `Vec2` from two numbers: `vec2(x, y)`. The ops `x` and `y` of `Vec2Domain` give the components. `NDVectorDomain` has the component-wise ops `min` and `max`. Thus one expression can calculate a size or a position in two dimensions.
  
  Each op of `Vec2Domain` declares the kinds of its parameters and of its result. The law checker of the test kit checks each declaration, and the compiler knows the kind of each result.
- 2383c3b: Vectors as plain data, for a standalone module. `XYDomain` has the component-wise ops of `Vec2Domain` for `{ x, y }` objects, and each op is a function, so `emitModule` can copy the domain. The op `xy` of `NumDomain` makes a value of it. An op can declare a result of another domain with `returns: "domain:Name"` (KIND.RETURNS): the compiler knows the kind of the result, and the law checker of the test kit checks such a result when its new option `domains` has that domain.

### Patch Changes

- Updated dependencies [344f306]
- Updated dependencies [6a9728e]
- Updated dependencies [e6a565f]
- Updated dependencies [7c2d0c3]
- Updated dependencies [9987fb6]
- Updated dependencies [159c1ab]
- Updated dependencies [124a3d4]
- Updated dependencies [2383c3b]
  - @mark1russell7/vex@0.7.0

## 0.6.0

### Minor Changes

- 330f714: `DateDomain` and `LocalDate`: a day of the calendar, without a time and without a time zone. A date plus some days is a date, and a date minus a date is a count of days. The ops are `add`, `subtract`, `addMonths`, `endOfMonth`, `year`, `month`, `day`, `weekday` and the comparisons. The op `date` of `NumDomain` makes a date from a year, a month and a day, and a month or a day outside its range rolls over.
  
  The formula language has `DATE`, `YEAR`, `MONTH`, `DAY`, `WEEKDAY`, `EDATE` and `EOMONTH` (spec FORMULA.DATE). The sheet app has date columns, a CSV import finds them, and a chart can use a column of dates for its horizontal axis. The new example is a list of invoices.
- 0c0d030: `NumDomain` has the ops `ln`, `exp` and `log10`. A result that is not finite, for example `ln(0)`, gives `#NUM!`.
  
  The formula language has the finance functions `PMT`, `FV`, `PV` and `NPER` of a spreadsheet, with its signs (spec FORMULA.FINANCE). Each function compiles to arithmetic, so the steps of a cell show the calculation. The tests compare each function with the examples of the documentation of Excel.

### Patch Changes

- Updated dependencies [a6111da]
- Updated dependencies [ae7a253]
- Updated dependencies [01b8d2a]
- Updated dependencies [ac85b6d]
  - @mark1russell7/vex@0.6.0

## 0.5.0

### Minor Changes

- 918c6e8: Vex does not depend on the call stack of the engine.
  
  - A `SheetRun` reads its cells from a work list. A chain of 100000 cells, or a tree 100000 levels deep, gives its value in each read order (spec SHEET.DEEP).
  - `isExpr`, `deps` and the new `nestingOf` use a loop with their own stack. An expression can nest `MAX_NESTING` (500) levels deep. A deeper expression gives `#VALUE!` before the evaluation (EVAL.NESTING).
  - A full call stack in host code, for example a recursive op or extension handler, gives the new code `#DEPTH!` with the kind `depth`. `ifError`, a non-strict reduction and `#ARGS` do not hide it (EVAL.DEPTH, V-050). Before, the overflow was `#CALC!`, so `ifError` gave its fallback, and a sheet showed a wrong number.
  - `serialize` and `parse` give `#DEPTH!` for data that is too deep, not an exception.
  - The new helpers `isStackOverflow` and `isDepthError` find the overflow.
  - The testkit exports `ReferenceSheetRun`, the recursive form of the search, as an oracle for the tests of `SheetRun`.

### Patch Changes

- Updated dependencies [918c6e8]
  - @mark1russell7/vex@0.5.0

## 0.4.0

### Minor Changes

- 85849fe: Fix V-043: the moves before an axis are now the address of the axis, so `parent().children(body)` evaluates `body` at each child of the parent. Before, the builder dropped the moves, and the axis started at the origin. The IR node `each` has an optional address `at` (spec AXIS.ADDRESS), `deps` gives the address of each axis, and the test kit generates and checks axes with an address (property P12).
- 5d91ac8: `if(then, otherwise)` on a boolean chain gives the form `if` (spec BUILD.IF). Only the selected branch evaluates. Before, a program had to use `ifError` tricks that also hide real errors.
- 2b67de2: Add the WCAG 2.1 ops `relativeLuminance` and `contrast` to `ColorDomain`. The old op `luminance` applies the Rec. 709 weights to the raw channels without the sRGB transfer function, so it does not give the contrast ratios of WCAG. The palette pilot found the gap.
- 41cf9d6: An empty `reduce` gives the identity of the op only when exactly one domain has an identity for it. When more domains have one, the result is `#N/A` with their names, and the new option `reduce(op, { domain })` names the domain to use (V-049, spec LIST.REDUCE.EMPTY). Before, an empty sum of vectors could be the number 0.
- 6a9bdf5: The JSON form of a literal keeps every value. A record with the key `$vex` gets an escape form (V-045, spec IR.JSON.ESCAPE), and `-0`, `NaN` and the infinities get a number form (V-046, spec IR.JSON.NUMBER). A domain value can be in a list or a record of a literal. A file from an older version reads as before.
- c5fb3c5: A list chain has `keys()` and `errors()` (spec BUILD.LIST.KEYS). `keys()` gives the keys of the items with a value, in the order of the axis, and `errors()` gives the error of each item that failed. The IR had both list ops, and the builder now offers them. The Lab reads them too.
- 7aa0e40: A list chain gives its list at an origin with `result`, `at` and `explain` (spec BUILD.LIST.READ). Before, a host evaluated the program of the list chain by hand to read the key of each item.
- c5f39ec: Add `TextDomain`, the domain of texts, with the ops `concat`, `length`, `upper`, `lower`, `trim`, `contains` and `eq`. `concat` joins a text and a value of any kind, like the operator `&` of a spreadsheet.
- 8d22fea: In a tree space, `offset(d)` with one number moves among the siblings in key order (spec NAV.OFFSET.TREE). For example, `offset(-1)` goes to the previous sibling, so a running total works in each group of a tree.

### Patch Changes

- 0badf4c: Fix V-048: a first read of a cell at the end of a long recurrence went deep into the call stack. The overflow became an error value, and `ifError` gave its fallback, so a sheet showed a wrong number without an error. `SheetRun.cell` now evaluates the column in key order up to the key (spec SHEET.RECURRENCE).
- 580487f: Fix V-044: a domain value with `toJSON`, for example a `Vec2`, now round-trips through `serialize` and `parse`. Before, `serialize` wrote the `toJSON` form, and `parse` gave a plain object. The test kit adds the builder model test (`arbChain`, `runChain`, `modelChain`), and `referenceEvaluate` takes the free functions (`fns`).
- 58f7475: The types of the builder accept each form of a number for a parameter with `liftScalar`: a number, a field with numbers, an argument and a chain. Before, they accepted only a number literal, but the interpreter lifts each form (spec TYPE.LIFT and CALL.LIFT). The flock pilot found the gap: a sum of vectors divided by a count did not compile.
- Updated dependencies [85849fe]
- Updated dependencies [5d91ac8]
- Updated dependencies [580487f]
- Updated dependencies [2b67de2]
- Updated dependencies [41cf9d6]
- Updated dependencies [6a9bdf5]
- Updated dependencies [58f7475]
- Updated dependencies [c5fb3c5]
- Updated dependencies [7aa0e40]
- Updated dependencies [c5f39ec]
- Updated dependencies [8d22fea]
  - @mark1russell7/vex@0.4.0

## 0.3.0

### Patch Changes

- cb86b41: Add a README to each package (an example that a test checks, the features and the links), and the keywords, homepage, bugs and author fields.
- 07e271e: Add typed free functions: `vex(...).withOptions({ fns })` keeps the types of the functions, and `chain.call(name, ...args)` applies one with typed arguments and a typed result. Add `sheet().declare<T>()`, so a column can read itself or a later column with its type. `NDVector.get` and the test kit have small clean-ups, and every published package has a coverage gate.
- Updated dependencies [cb86b41]
- Updated dependencies [07e271e]
  - @mark1russell7/vex@0.3.0

## 0.2.0

### Minor Changes

- 855fcd5: Publish under the npm names `@mark1russell7/vex`, `@mark1russell7/vex-domains` and `@mark1russell7/vex-testkit`. The type `Optional` is the Optional of the family (`@mark1russell7/optional`); the declarations hold a copy of it, so there is no new runtime dependency.
- 6eff59c: Add sheets (`root.sheet()`, `cell()`, `#CYCLE!` with Tarjan's algorithm), `compile()` (the interpreter is now a closure compiler), `root.ext()`, and the location of extension errors (EVAL.LOCATION).

### Patch Changes

- Updated dependencies [855fcd5]
- Updated dependencies [6eff59c]
- Updated dependencies [c7983f5]
  - @mark1russell7/vex@0.2.0

# @mark1russell7/vex

## 0.29.0

### Minor Changes

- b2c9f04: The type `Monoid` is the `Monoid` of `@mark1russell7/structures`, the shared package of algebraic structures. `fold` of a traversal takes each monoid of that package. The build copies the type into the declarations, so the package has no new runtime dependency. The form with `concat` (`ConcatMonoid`) still works. It is deprecated, and version 0.30.0 removes it.
  
  MINOR: `Monoid` is a type alias, and not an interface as before. Its members are the same. Only code that adds a member to the interface with a second declaration must change.

## 0.28.0

### Minor Changes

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

## 0.27.1

No changes in this release.

## 0.27.0

No changes in this release.

## 0.26.0

### Minor Changes

- e901b06: The limit of the work counts the lists and the texts that the ops of the domains make. A run with `maxWork` spends the points before the op starts, so a text that doubles at each `let` stops at the limit.
  
  - `OpSpec` has the new field `makes`: the largest size of the result of a call, or `"none"` (WORK.OP). `MadeSize` is the type of that size.
  - A new text costs one point for each 100 code units, also the text of `join` (WORK.TEXT).
  - Each op of the domains that makes a list, a record or a text states its size. One point is one item. The ops are `codePoints` of a text, `kinds`, `fields` and `leaves` of a JSON value, and the ops of named vectors that give a vector. `depthFirst` and `aStar` of a graph cost one point for each node and each arc.
  - The testkit has `unstatedOps`, which names each op with no fixed result and no stated size. `checkLaws` compares each stated size with the results.
  
  A program with long texts, large graphs or vectors can need more points than before, and a program near its limit can give `#WORK!`. Measure it with `maxWork: Infinity`. A run without `maxWork` does not change.
  
  The step is a minor: a program that stayed under its limit before can give `#WORK!`. Before 1.0.0, a breaking change raises the middle number.

## 0.25.6

No changes in this release.

## 0.25.5

No changes in this release.

## 0.25.4

No changes in this release.

## 0.25.3

No changes in this release.

## 0.25.2

No changes in this release.

## 0.25.1

No changes in this release.

## 0.25.0

No changes in this release.

## 0.24.3

No changes in this release.

## 0.24.2

### Patch Changes

- b148030: The entry `@mark1russell7/vex/table` has two new parts. A formula column can have a function `check`, which gives the reason that a value of the right type is not good. The function `withColumns` gives another node for each reference to a column of a formula, for example for a new name of a column. The level is PATCH: before 1.0.0, a backward-compatible feature raises PATCH.

## 0.24.1

### Patch Changes

- 3494367: The new entry `@mark1russell7/vex/table` calculates the formula columns and the total row of a table. The total of a rate is the rate of the sums, and not the mean of the rates. An error of a cell has its code and a sentence for the reader.
  
  The new tool `vex_table` of the MCP server gives the cells and the totals of a table in one call.

## 0.24.0

### Patch Changes

- 87987d0: The quick test of the loop sizes also accepts a step that copies one of some old values. A print of a program with such a step does not start the full check. Each program gets the same result as before (LOOP.SIZE).

## 0.23.0

### Minor Changes

- 9f6fe37: Vex and the compiler use `@mark1russell7/coeval` `^0.42.1`, not `^0.34.0`. The result of a Vex program does not change. The `agree` of a kernel plan also gives the tiers that compared (`compared`, `waived` and `skipped`).
  
  The declarations of Vex refer to the types of coeval, for example `Envelope`. A project that also takes coeval 0.34 gets two copies of the kernel. Thus the change counts as a breaking change.

### Patch Changes

- 9f6fe37: `compileExpr`, `evaluateExpr` and `explainExpr` of the core, and `tieredExpr` of the compiler, take only an expression (DOC.EXPR). A bundle with only these functions does not hold the reader of documents or the check of the kernel. The builder and `SheetRun` use them. Thus the build of the sheet component goes from 375 kB to 256 kB before compression.
- 9f6fe37: The check of the sizes of the loops (LOOP.SIZE) first does a quick test (`sizeError`). The quick test accepts a loop whose steps only copy an old value, add items to it or give a value with a fixed bound. Such a program saves the full check, so the first print of a module with a loop takes less time. Each program gets the same result as before.

## 0.22.5

### Patch Changes

- 500c9c2: The option `maxWork` also counts the lists of a program. Before, a list that doubles at each `let` filled the memory of the process, also with the option.
  
  - Each item of a list that a list op makes is one point (WORK.LIST), for example an item of `append`, `flat` or `sortBy`.
  - Each list op spends one point for each 100 items that it reads (WORK.READ).
  - `matchView`, `sortIds` and `groupValues` have the new option `maxWork` (QUERY.WORK). It is the limit of each program at each record, and the default is 1000000 points. A formula from a link above the limit gives an error at that record. The value `Infinity` removes the limit.
  - The tools `vex_evaluate` and `vex_explain` have a limit of 1000000 and 100000 points at each key.
  
  A run of `evaluate` without the option has no limit, as before. A program with long lists spends more points than before. Thus a host with a tight `maxWork` can measure its programs again with the value `Infinity`.
  
  PATCH: the version is below 1.0.0, the new option is optional, and no export or signature breaks.

## 0.22.4

No changes in this release.

## 0.22.3

No changes in this release.

## 0.22.2

### Patch Changes

- d581263: The package comes from a build with newer versions of the build tools. Its API does not change.

## 0.22.1

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.22.0

### Minor Changes

- fd6c2fe: A run can have a limit of work. The option `maxWork` of `evaluate`, of `run` of a program and of a plan of the kernel sets the most points of the run. One point is one application of a body, for example a call, a target of an axis or a step of `iterate`. A row of a round of `fix` and an item of `fill` are one point too. A run that needs more points gives the new code `#WORK!` of the new kind `work`, and `ifError` does not hide it. The result of a run with the option has the field `work`, so `maxWork: Infinity` measures a program. A run without the option has no limit, as before.
  
  MINOR: `ErrorCode` and `ErrorKind` have a new member. A `switch` or a record over each code needs a new case.
- 05ab1a5: A `Monoid` has the function `combine`, which is the shape of the shared interface of the algebra packages. `fold` of a traversal still accepts a monoid with `concat`, and the type of that form is `ConcatMonoid` (deprecated). Each monoid of `monoids` has its function under the two names, so a call of `monoids.sum.concat` gives the same result.
  
  Breaking: the type `Monoid` has no member `concat`. Code that declares a value as `Monoid` with `concat`, or that reads `concat` from a `Monoid`, uses `ConcatMonoid` or changes the name to `combine`.

### Patch Changes

- 05ab1a5: The layers of coeval give the order in which a sheet fills its columns. The order of a sheet with no cycle is the same. A column that reads a cycle comes after the columns of the cycle. The order of a long chain of columns takes linear time.
- 05ab1a5: The print of a module does less work. The module `bounds` of the speed gate makes 9 % fewer calls and uses 16 % fewer heap bytes. The module `shape` uses 40 % fewer heap bytes. The check of the copy of an op makes no list of its samples first, and it compares two flat records field by field. The size check of an op takes a bound of zero as it is. The text of each module is the same.
  
  PATCH: no change of the exports.
- 05ab1a5: `SheetRun` has the new method `change(space, table)`. It gives the run after a change of the records of a table. The new run keeps the result of each cell that the change does not reach, so only the other cells evaluate again. A kept result is the same object, so a host can compare two results with `===`.
  
  PATCH before 1.0.0: a new method, with no change to the other methods.
- 05ab1a5: `slopeOf(expr, { vars, fields, domains, fns })` gives the derivative of a program as a second program. The options name the inputs that move, and the host can give a value with its own slope. The ops of `NumDomain` have their partial derivatives in the new optional property `slopes`, and a function of the host can state it too. A part without a rule gives a reason, not a wrong slope. The new tool `vex_slope` gives the same program as JSON.
  
  PATCH before 1.0.0: a new export, a new optional property and a new tool, with no change to the other exports.
- 05ab1a5: Tier 2 by default: `import "@mark1russell7/vex-compiler/default"` gives generated code to `compile`, `evaluate`, the builder and `SheetRun`. `installTier2` does the same with options. The core has a place for one compiler (`setDefaultCompiler`), and it gets no new dependency. `tiered` has the options `after` and `onTier`. A sheet run with another `maxStep` no longer takes the program of an earlier run.
- 05ab1a5: `RecordView` of the entry `/query` has the field `groupFormula`: a program that gives the group of each record. The link of a view holds it as `gvex`. `groupValues` gives the group of each record, `groupFilter` gives the filter of one group, and `groupKey` gives the program of the key. A facet with the name `gvex` has the key `f.gvex` in a link.

## 0.21.0

### Minor Changes

- 33c59c2: A document of Vex has the encoding of coeval for its literals (DOC.LITERAL), so each language of the family reads them. `-0`, `NaN` and the infinities are `ext.number`, and a value of a domain is `ext.domain`. A list or a record with such a value is the construct `list` or `record`. `TERM_KINDS` and `VEX_WORLD` have the kind `list`.
  
  This is a change of the format. An older version of Vex does not read a new document with such a literal. `fromDocument` still reads the old forms with the key `$vex` (DOC.LITERAL.OLD). `serialize`, `parse` and the data of the MCP tools do not change. `toDocument` gives `#VALUE!` for an extension with the kind `number` or `domain` (DOC.EXT.LITERAL).

## 0.20.5

### Patch Changes

- Release the files that the current dependencies build. The shipped files differed from npm at the same version, and no code of the package changed (a dependency or tool update).

## 0.20.4

No changes in this release.

## 0.20.3

### Patch Changes

- 6420aa6: Repository moved to metrograph-labs: new repository, homepage and bugs links, and new cron minutes. No change to the API.

## 0.20.2

No changes in this release.

## 0.20.1

### Patch Changes

- 87b73aa: `epochMillis` of `TextDomain` reads a `t` and a `z` in lower case, as RFC 3339 §5.6 permits. `ISO_TIME` of the entry `@mark1russell7/vex/query` reads the same forms, so the catalog of the fields agrees with the op. The catalog of the tools tells that `epochMillis` cuts a fraction to milliseconds and does not round it.
- b38492a: The entry `@mark1russell7/vex/query` holds a query model of flat records (spec section 13). It imports only the core. `fieldCatalog` finds the fields of the records, with their types and their facets. `compileView` compiles a view of search words, facets and a formula to one program.
  
  `matchView` gives the matches and the counts of the facets. `sortIds` sorts by a field, and a time field sorts by `epochMillis`. `viewToQuery` and `viewFromQuery` write a view into the query of a link and read it back. `sameFilter` compares two views.

## 0.20.0

### Minor Changes

- ae9e0dc: The list op `includes(list, value)` (LIST.INCLUDES) gives `true` when an item equals the value by the op `eq` of the domain of the value. It is in the interpreter, the reference tier and tier 2. A standalone module gives a reason for it. The op `epochMillis` of `TextDomain` (TEXT.EPOCHMILLIS) reads an ISO 8601 time with `Z` or an offset and gives the milliseconds since 1970. Thus the ops of numbers compare two times. It is in each tier and in a module. The catalog of `vex-mcp` lists the two ops, and the row of `ifError` tells how to give a default for a missing field.
  
  Breaking: on a Vex list, the list op `includes` comes before a function of the host with the same name.

## 0.19.1

No changes in this release.

## 0.19.0

### Minor Changes

- d5adb07: Vex and the compiler use `@mark1russell7/coeval` `^0.26.1`, not `^0.21.0`. Each minor of coeval from 0.22.0 to 0.26.0 changes behavior that a host can see. One change is that a deep recursion through closures in a coeval document gives `#DEPTH!` at a lower depth. So this change is a MINOR. The API of Vex does not change.
- 3797bc7: Vex and the compiler use `@mark1russell7/coeval` `^0.27.0`. In 0.27.0, an evaluation of a coeval document with more than 200000 applications of a closure gives `#WORK!`. The API of Vex does not change.
- 6b9c074: The release train: the ranges of @mark1russell7/coeval change to a version outside the old range. This release has breaking changes.
- f95f744: The release train: the ranges of @mark1russell7/coeval change to a version outside the old range. This release has breaking changes.
- 85c9fe3: The release train: the ranges of @mark1russell7/coeval, @mark1russell7/service, @procedures/client, @procedures/mcp-server change to a version outside the old range. This release has breaking changes.

### Patch Changes

- 8b48e48: The plan of a document checks the nesting before the checks that recurse, as `evaluate` does (V-097). A document of more than 500 levels gets the error of nesting, and no `RangeError`. In the fast path of an op, a word after `?.` is the name of a key (V-098). A module keeps that name.

## 0.18.0

### Minor Changes

- 51d1343: Vex takes `@mark1russell7/coeval` 0.20.1 in place of 0.17. The behavior of Vex does not change. Vex does not use the functions that the breaking changes of coeval 0.18, 0.19 and 0.20 change. These are `conforms`, `encodeValue`, `factsOf`, the attributes of trees and the cells of a host.
  
  The declarations of Vex refer to the types of coeval, for example `Envelope`. A project that also takes coeval 0.17 gets two copies of the kernel. Thus the change counts as a breaking change.
- 0f69b68: The limit of `iterate` can come from the size of the data. `dataLimit(axis)` gives the number of targets of an axis, and the axis `list` gives the count of a list. The builder also takes a list chain. The interpreter, tier 2 and standalone modules give one value, and a limit that is not valid gives `#NUM!` of the kind `limit`.
  
  A program with a data limit is of step B, so `maxStep: "A"` refuses it. A limit that is a number stays at step A.
  
  The field `limit` of the type of an `iterate` node has a wider type, so code that reads it as a number must change. This is why the version raises MINOR.
- f5e4496: A program can calculate a fixed point. The node `fix(name, join, init, step)` makes a column with a value for each row, and `last(name)` reads the last round. The rounds repeat the step until no row changes. The joins `or` and `max` move a row up, and `and` and `min` move a row down.
  
  A check proves that each step moves one way, from the kinds of the ops. A step without a proof gives an error with a reason before a run. The function `monotoneError` gives this reason. An op states its direction in the new field `monotone`, and a function of the host does the same. A column of `n` rows makes `n + 1` rounds at most, and a column that still changes gives `#NUM!`. `explain` shows each round. The testkit has `arbFixExpr` and `arbFixGraph`.
  
  A program with `fix` is of step B, so `maxStep: "A"` refuses it. The interpreter and the reference tier have the construct.
  
  The type `Expr` has two new tags, so a `switch` that covers each tag must change. This is why the version raises MINOR.
- 376309a: `emitModule` and `emitSheetModule` refuse a program nested deeper than 500 levels, with the reason of the interpreter (V-088). Before this change, a module of such a program gave a value where the interpreter gives `#VALUE!`. A program of many thousand levels gave a `RangeError`. The published 0.17.2 has both faults. A program that printed a value past the limit gets a refusal at this time, so this change is a break, and it raises MINOR. `@mark1russell7/vex` has the new export `nestingError`.
- 968b9a5: Vex takes `@mark1russell7/coeval` 0.21.0 in place of 0.20.1. The behavior of Vex does not change. Vex does not use `typeFromSchema`, and a reference to a name in a document of Vex has one step. Thus the breaking changes of coeval 0.21.0 do not reach Vex.
  
  The declarations of Vex refer to the types of coeval, for example `Envelope`. A project that also takes coeval 0.20 gets two copies of the kernel. Thus the change counts as a breaking change.
- 1d3b047: The release train: the ranges of @mark1russell7/coeval, @procedures/client, @procedures/mcp-server change to a version outside the old range.
- 49c267e: A new check refuses a step of `fold` or `iterate` that uses the old lists or texts of its loop more than one time (LOOP.SIZE). For example, a step with `append(xs, xs)` doubles the list at each step. `compile`, tier 2, `emitModule` and `vex_check` refuse it.
  
  Each op that can give a list or a text has a size rule as data (LOOP.SIZE.OPS). A domain with `size: "fixed"` gives each op a rule. A function of the host gets a rule with its property `size`. An op without a rule cannot hold a value of the loop. The new exports are `sizeError` and `ruleOf`.

### Patch Changes

- 1a25b2d: The body of a `let` of an append can read the new list with `get`, or as a list in an argument or a field. A later step can then append to that list. In a module, such a read gave the old items of the list (V-096). The helpers `GT`, `LV` and `LVC` count the items of their cache, so the module gives the values of the interpreter.
- 9f5c982: A module appends in place in two more forms of a step of a loop. A `let` can bind the append to a new name, and the body can read that name and give another list (COMPILE.MODULE.APPEND.LET). A step before the step of the name can read the list with `count`, `nth`, `first` or a fold over the axis `list` (COMPILE.MODULE.APPEND.READ). Before, each such step copied the whole list at each append. The values and the errors stay the values and the errors of the interpreter.
- efd532b: With `fuse`, a step of a loop appends into the array of its name when a branch of the step gives another list (COMPILE.MODULE.APPEND.OTHER). A `let` can bind such a branch, and its body can append to the new name. A step that a later step reads by `count`, `nth`, `first` or a fold over the axis `list` prints after that step (COMPILE.MODULE.APPEND.LATE). Before, each such append copied the list, so n appends cost O(n squared). Such an append makes no array for its right list when a fused loop can push its items (COMPILE.MODULE.APPEND.PUSH). The values and the errors stay the values and the errors of the interpreter.
- a0daad1: Tier 2 gives a list op on an array with the code of the interpreter, so such a run needs no fallback to tier 1. `errors` of an array with a hole stays in tier 1, because its values have the position of the call. `listOps` has the new function `array` (COMPILE.LIST.ARRAY, LIST.OPS).
- 4c6ab5c: A module reads each argument of a call in a sum over all the records in the scope of its declaration. Before, such a module threw `ReferenceError` or gave `VEX_ERROR` (V-094, COMPILE.MODULE). A failed property of the testkit gives its error as the cause.
- 925c7e8: Tier 2 gives the result of the interpreter for an empty `reduce` in a context that catches an error. Tier 1 gives the identity of the op, also in `ifError`, in an item of a list op and in a test of `where`. A failed test of a data limit does not hide `#DEPTH!` of a later test (V-071, COMPILE.FALLBACK).
- b74101c: Each published package has the MIT license file in its own folder. Thus npm packs the license with each package. The code does not change.
- 40508b7: With `fuse`, an `each` over the axis `list` whose body is the name of the item gives the array of its list (COMPILE.MODULE.EACH.SAME). Before, the module copied the list item by item into a new array. The value is not fresh, so no op changes that array in place. The values and the errors stay the values and the errors of the interpreter.
- e3e577c: The generated code of `@mark1russell7/vex-compiler` gives the error result of a program itself, with `#ARGS` too. It keeps a small record of each failure, and a materialize step builds the error with the error texts of the core. The core exports these texts as `errorText`, `errorAt` and `noKeyError`. A run that tier 2 ends with an error does not count as a fallback. The tiers give the same results as before. The compile of a program with a chain of functions does not take exponential time in a context that catches an error (V-068).
- ff09d45: A module makes no array for a list of `fill` when only `count` or a loop over the axis `list` reads it (COMPILE.MODULE.FILL.RANGE). This is also true through `take`. The loop goes over the count, which has the checks of `fill` and `take`. Before, the module made an array of pairs only to read its length. The values and the errors stay the values and the errors of the interpreter.
- e6532fa: A chain has the method `fix(name, join, init, step)`. It makes a fixed-point column, as `iterate` makes a loop. The step gets a chain of the last round, so a program of the builder has no read of `last` outside a column. The join gives the kind of the chain, and the core exports the type `FixValue`.
- d430c51: Tier 2 and the standalone modules lower a fixed point. A program with `fix` runs in tier 2 with the result of tier 1. This includes each error value of a row and the failure at the round limit. `emitModule` and `emitSheetModule` make a module of such a program, in place of a refusal.
  
  The core exports `fixRounds`, `fixValueError`, `joinKind` and `worstRow` for the compiler. The testkit has `arbFixProgram`, the generator of the test of the tiers.
  
  A module refuses a column at a key of a literal or of `fill`, because a module has no record at such a key.
- 74f129f: The step of a fold of the builder can hold a list chain with its own index, also a chain from outside the fold. Before, over an axis that is not a list, such a fold threw a `TypeError` (V-065).
- f6413f1: `InsetsDomain` keeps the four sides of an inset as plain data, and the op `insets` of `NumDomain` makes a value. A number lifts to four sides, also in a module. A domain can declare `fields`, so two domains of plain objects can share a module.
  
  The new op `insets` of `NumDomain` comes before a host function of that name, so `vex-domains` raises MINOR before 1.0.0. The default list of `vex-mcp` has the new domain, so a record with exactly the four sides goes to it before `NumRecordDomain`. An unclear change counts as breaking, so `vex-mcp` raises MINOR too.
- 2a41f1a: A module counts a data limit that reads no key one time for each run. Thus a walk that stops early does not pay for a count at each key. The values and the errors do not change (COMPILE.MODULE.LIMIT.ONCE).
- 0bc2ad8: The new list op `setNth(list, i, value)` gives a list with a new value at one position (LIST.SETNTH). The item keeps its key. The op works in the interpreter, in tier 2 and in a standalone module, and a list chain has `setNth(i, value)`. Its size rule counts the list and the value one time each (LOOP.SIZE.SETNTH).
- 4ab792d: The generated code of `@mark1russell7/vex-compiler` takes `each`, `fold` and a data limit over the axis `list`, also with `reverse`, `where`, an address and `as` (COMPILE.LIST.AXIS). Tier 1 still evaluates that axis over a list with an error item. The core exports `asList`, the list of a value (LIST.ARRAY). The rule is PATCH before 1.0.0: this is a new feature that keeps each result.
- 4c98dff: The generated code of `@mark1russell7/vex-compiler` takes the list ops on list values, list literals and `fill`. A program with `get`, `nth`, `append`, `take`, `sortBy` and the other list ops is in tier 2. It gives the results of the interpreter (COMPILE.LIST.VALUE). The core exports `listOps`, the list ops of `compile` for the values of a host (LIST.OPS). The rule is PATCH before 1.0.0: this is a new feature that keeps each result.
- 747987a: `cell(column, at)` and `r.cell(column, at)` of a sheet take computed moves, so a formula over an array can read the last key. A read with a computed move gives the same result in the interpreter, in tier 2 and in a standalone module. This is also true on a cycle that only the values make (`SHEET.CELL.COMPUTED`, `COMPILE.MODULE.SHEET.COMPUTED`).
  
  A module reads a cell in the expression of a move before a move that can fail, as the interpreter does. Before this change, such a module could miss a cycle.
  
  The random sheets of the test kit have reads at a computed position. Before 1.0.0, a new feature raises PATCH.
- fd057c7: A standalone module gives the error of the interpreter for an op result that is `undefined`, `null` or a number that is not finite. This rule applies to each declaration `returns` (V-070, COMPILE.MODULE.RESULT).
- bd4ec21: The kernel exports `readsOf`, `columnOrder`, `isCellRef` and the type `Direction`. `SheetRun` and the module of the compiler use these functions in place of two copies. The results and the errors do not change.
- 54ef960: LOOP.SIZE accepts more steps that do not grow by a factor. A bound is the largest of some sums, so `if` and `ifError` give the larger value (LOOP.SIZE.BRANCH). A fold that copies a list item by item is valid (LOOP.SIZE.COPY). A record from the fields of one item and `take` with a literal limit have the bound of one item (LOOP.SIZE.PART). Each program that the check accepted before stays accepted, and each step that doubles a value stays refused.
- aceaa11: The language has steps A, B and C (STEP.LADDER). The checker gives the lowest step of a program, with the reason (STEP.LOWEST). Each construct is of step A today, so each program is of step A.
  
  The new host option `maxStep` sets the highest step that the host accepts. The default is B. `compile`, tier 2, `emitModule`, `emitSheetModule` and the tools refuse a program above it, and the reason names the needed step (STEP.MAX). `vex_check` gives the step and the reason. `vex_explain` gives the step on the first line. The new exports are `programStep`, `stepError`, `VEX_STEPS`, `VEX_STEP_NAMES`, `CONSTRUCT_STEPS`, `DEFAULT_MAX_STEP` and the types `VexStep`, `StepOptions` and `ProgramStep`.
- 7aac6ae: `TextDomain` has the op `codePoints`: the code points of a text as a list of numbers, in each tier (TEXT.CODEPOINTS). The new kind `list:number` of `returns` declares an op of a domain with a list as its result (KIND.RETURNS.LIST). A module takes that op as a list (COMPILE.MODULE.LIST.OP).
- 5078ec8: A standalone module can hold a program over `Vec2` values (COMPILE.MODULE.FORM). A domain can give a `moduleForm`, the parts that a module copies in place of its own. In a module, a vector is plain `{ x, y }` data, the `toJSON` of a `Vec2`. The interpreter and `tiered` do not change.

## 0.17.2

No changes in this release.

## 0.17.1

No changes in this release.

## 0.17.0

### Minor Changes

- a4ffc92: The core takes `@mark1russell7/coeval` `^0.15.0`, thus the types that it exports from coeval change, but no result of a Vex program changes.

## 0.16.0

### Minor Changes

- 032a9d3: The core takes `@mark1russell7/coeval` `^0.14.0`, thus the types that it exports from coeval change, but no result of a Vex program changes.

## 0.15.0

### Minor Changes

- 320b3f5: The list ops `distinct(list)`, `group(list, keys)` and `join(list, sep)` (LIST.DISTINCT, LIST.GROUP, LIST.JOIN), with the list chain methods `distinct()`, `group(keys)` and `join(sep)`. Tier 2 and a standalone module give a reason for them, so tier 1 evaluates them. The catalog of `vex-mcp` lists the three ops.
  
  Breaking: on a Vex list, a list op comes before a function of the host with its name. Thus a host function `distinct`, `group` or `join` no longer applies to a Vex list. Rename such a function. On an array, a function of the host or a domain op with the name still comes first.

### Patch Changes

- 0e25e96: The interpreter runs list loops and op calls faster (no change of values). A domain with a primitive type does not run its test `is` (KIND.PRIMITIVE).

## 0.14.0

### Breaking Changes

- The runtime dependency `@mark1russell7/coeval` changes from `^0.8.0` to `^0.9.0`. In coeval 0.9.0, equal profiles share one frozen formula kit (K41). Do these steps:
  - An app that uses only Vex needs no change. Change its range of each package of the group to `^0.14.0`, because `^0.13.0` does not include 0.14.0.
  - An app that also imports coeval, for example to give `VEX_WORLD` or `toKernelError` to its own kernel, changes its range of coeval to `^0.9.0`. Else the app gets two copies of coeval, and their types do not agree.
  - An app that changes an evaluator of the formula kit of coeval after it gets it must not do that now. The evaluators are frozen. Make a new profile.
  - 0.14.0 replaces the planned 0.13.5. No 0.13.5 was released.

### Minor Changes

- c304087: The release train: the ranges of @mark1russell7/coeval change to a version outside the old range.

### Patch Changes

- d41464f: The builder writes the item names of a list loop (BUILD.LIST.ITEM). The body of `each` of a list chain also gets a chain of the value of the item and a chain of its index. The step of `fold` gets the index after the item.
- 82ecf84: A loop over a list can name the item and its index (AXIS.LIST.ITEM). The optional field `as` of `each` and `fold` binds the value of each item, and then its position as `nth` counts it (AXIS.LIST.INDEX). The names are visible in the body and in each step, not in the test of `where` (AXIS.LIST.SCOPE). An error item stays an error item. Tier 2 gives a reason for such a program, and tier 1 evaluates it.

## 0.13.4

### Patch Changes

- 535409b: `sortBy` has the option `by` (LIST.SORT.BY). `sortBy(list, { by: "from" })` sorts the items by the result of the op `from` on the value of each item. A standalone module has the option too (COMPILE.MODULE.SORT.BY). The catalog of the MCP server tells it.

## 0.13.3

No changes in this release.

## 0.13.2

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

### Minor Changes

- ac4f97b: An array of a field or of a name is a list where a list op or the axis `list` needs a list (LIST.ARRAY). The key of each item is its position, from `"0"`. A position without a value, or with `null`, gives an error item of `#N/A`. Thus a layout reads a config array, for example `fr = [0.2, 0.3, 0.5]`, with `count`, `nth`, `take` and `list(...)`, and it needs no host functions for it.
  
  - `indexOf(list, value)` gives the position of the first item with the value, from 0, as `nth` counts (LIST.INDEXOF). The value is a number, a text or a boolean. A value that no item has gives `#N/A`.
  - `fill(n, value)` gives a list of `n` items with the value, and the positions as keys (LIST.FILL). `n` is a whole number from 0 to 100000.
  
  For an array, a domain or a function of the host with the op comes first. A program that gave `#VALUE!` for an array can give a value. For a list of Vex, the new ops come before a function of the host with the name `indexOf` or `fill`. Such a program can give a different value.
  
  Tier 2 gives a reason for `indexOf` and `fill`. A list op of tier 2 on an array goes to tier 1 at run time, so the tiers give the same result (P17). A standalone module gives a reason for these programs. The random programs of `@mark1russell7/vex-testkit` use the two new ops, and the catalog of `@mark1russell7/vex-mcp` has their rows.
  
  The level is MINOR. The new ops can change the result of a program with a function of the host named `indexOf` or `fill`. Before 1.0, such a change raises MINOR, as the list ops of block 1 did.

## 0.11.2

### Patch Changes

- 5501948: A record keeps a field with the name `__proto__` (V-062). Before, an assignment of that key changed the prototype of the new record, and the record lost the field. This defect was in `parse`, in `serialize`, in the node `rec` and in the builder methods `rec` and `fork`. Thus a binding with that name was missing, and a literal record got another prototype. Each record gets its fields from `Object.fromEntries`.
  
  The change is a fix, and the API does not change, so the change is a patch.

## 0.11.1

No changes in this release.

## 0.11.0

### Minor Changes

- 9918bfb: Lists as the state of a loop, the second block of design E of the study of recursion. A name of `iterate` or `fold` can hold a list, and a step gives the next list from the old one (LOOP.LIST). `get(list, key)` gives the value of the first item with the key, and a key that no item has gives `#N/A` (LIST.GET). A literal can be a list, so the empty list and a list with one key start a stack or a seen set (LIST.LITERAL). Thus a force layout keeps all positions in one name, and each step reads the old positions by key.
  
  In the builder, a name of a loop whose first value is a list chain is a list chain in each step. A list chain as the result gives a list chain. `root.list(items)` makes a list literal, and a list chain has `get(key)` (BUILD.LIST.LOOP). The type `ListOp` has one more name, so a `switch` over it needs one more case. The types `LoopVars` and `LoopStep` change for names that hold lists.
  
  `isVexList` checks each item: a text key, and a value or an error value (LIST.SHAPE). Another value of the kind `vex.list` is a record, so no list op applies to it, and both tiers give `#VALUE!`. Before, a list op threw on such a value.
  
  Tier 2 and a module give a reason for these programs, and tier 1 evaluates them. The reference interpreter and the random programs of the test kit have them. The catalog of the MCP server lists `get` and the list literals.

### Patch Changes

- 52c1e27: `@mark1russell7/vex` takes `@mark1russell7/coeval` ^0.6.3. From 0.6.2, each top-level call of coeval has a pure mark. Thus a bundle without the standard library of coeval is 1.7 kB gzip smaller. Vex uses no `perform` of coeval and no `HostThing`. Thus the two changed results of 0.6.3 do not change a result of Vex.

## 0.10.0

### Minor Changes

- 394465d: List ops that build lists, the first block of design E of the study of recursion. `drop(list, n)` gives the items after the first `n` items (LIST.DROP). `append(list, other)` gives the items of two lists (LIST.APPEND). `without(list, other)` removes the items with a key of `other` (LIST.WITHOUT). `flat(list)` joins the lists that are the values of the items (LIST.FLAT). Each item keeps its key and its value, and LIST.LENIENT applies to each list that an op reads (LIST.BUILD). Thus a search can keep its stack in a list.
  
  A list chain of the builder has `drop(n)`, `append(other)`, `without(other)` and `flat()`, and the body of an axis can give a list chain (BUILD.LIST.BUILD). The type `ListOp` has four more names, so a `switch` over it needs four more cases.
  
  Tier 2 and a module give a reason for the four ops, and tier 1 evaluates the program. The reference interpreter and the random programs of the test kit have the four ops. The catalog of the MCP server lists them.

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

## 0.9.1

### Patch Changes

- 53ab73f: A program can be a document of coeval, the language base of the family (decision D12 of coeval). `toDocument` gives the document of an expression, `fromDocument` reads a document back, and `isDocument` tells a document from the tagged IR. Each term is an envelope `{ type, value }`, and a reference is a path from `self` or from `names` (spec §4.1, `DOC.*`).
  
  `compile`, `evaluate`, `explain` and `parse` take a document as well as an expression. `tiered`, `generate` and `emitModule` of the compiler and the tools of `vex-mcp` take a document too. The results for the tagged IR do not change. A document that is not valid gives `#VALUE!` with its reason and its location. The helpers of `@mark1russell7/coeval` are in the build, so `@mark1russell7/vex` has no runtime dependency.

## 0.9.0

No changes in this release.

## 0.8.1

No changes in this release.

## 0.8.0

### Minor Changes

- 431bea0: A binding of `let` can be a function: `fn(params, body)`. The node `call(name, ...args)` applies it (FN.BIND, FN.CALL). The body evaluates at the position of the call, with the names of the place of its binding. A function cannot call itself, so each call ends (FN.TOTAL). `deps` reads the body at each call. Tier 2 puts the body at each call, in at most 10000 places. A standalone module prints one JavaScript function for each function and each set of kinds of its arguments. The JSON Schema of the IR has the two nodes. The reference interpreter and the random programs of the test kit have functions too.
  
  In the builder, `root.fn(kinds, body)` makes a function with the kinds of its parameters (BUILD.FN). `functions(fns, body)` of a chain binds functions and gives a typed call of each.
- f85789c: Lists as values. A `let` binds a list, and a list op applies to its name (LIST.VALUE). The axis `list(expr)` has the keys of the items of a list as targets, in the order of the list (AXIS.LIST). `sortBy(list)` sorts the items by their values, `take(list, n)` gives the first items and `nth(list, i)` gives one value. Tier 2 gives a reason for a program with lists, and tier 1 evaluates it. A standalone module keeps each list as an array. The reference interpreter and the random programs of the test kit have lists too.
  
  A list chain of the builder has `sortBy()`, `take(n)`, `nth(i)` and `each(body)`, the axis list over its items (BUILD.LIST.ORDER).
- 1520434: The axis `reverse(axis)` has the targets of an axis in the reverse order, from the last to the first (AXIS.REVERSE). The inner axis is a base axis: not `where`, `reverse` or `table`. A fold over it starts at the last target, for example to pack a row from its last child. The builder has the option `reverse: true` of each axis. Tier 2 and a standalone module loop from the end, and the reference interpreter and the random programs of the test kit have the axis too.

## 0.7.0

### Minor Changes

- 344f306: The moves `key` and `index` take an expression for the key or the position (NAV.COMPUTED), as `INDEX` of a spreadsheet. The expressions of an address evaluate first, at the node, and then the moves apply. A key that is not a text, or a position that is not a number, gives `#VALUE!`. `deps` keeps the expression in the address and gives its reads (DEPS.COMPUTED). The builder takes a chain in `.index()` and `.to()`.
  
  The type `Move` now has `key: string | Expr` and `i: number | Expr`. The new type `FixedMove` has only fixed values: `applyMove`, `resolveAddr` and a cell reference take it, and `fixAddr` gives it. A cell reference takes only fixed moves. The reference interpreter and the random programs of the test kit have computed moves. Tier 2 and the standalone modules evaluate them with no fallback.
- 6a9728e: Kinds of domains (KIND.DOMAIN): a value of a domain without a primitive type has the kind `domain:Name`. An op with `returns: "domain"` gives this kind, a schema can declare it for a field, and a site on such a value is static. Thus a standalone module can hold the values of a kernel: a domain of plain data, for example a structure that a fold builds. A domain declares `samples`, and a module checks each copy of an op with them. A module checks a field of such a kind with a copy of `is` of the domain.
- e6a565f: The kinds (KIND.PRIMITIVE, KIND.RETURNS, KIND.STATIC). A domain can declare `primitive`, the JavaScript type of its values, and an op can declare `returns`, the kind of its result. The scalar domains declare both, and the law checker of the test kit checks both. `generate` and `tiered` take a `schema` with the kinds of the fields and the variables. An op site whose values have known kinds calls its op with no guard, and a value against the schema goes to tier 1.
- 7c2d0c3: Bounded loops: the expressions `fold` and `iterate` (LOOP.NAMES, FOLD.ORDER, FOLD.ERROR, ITERATE.LIMIT, ITERATE.UNTIL, ITERATE.ERROR). `init` gives the names of a loop and their first values, and `step` gives the next values. A fold makes one step at each target of an axis, in order. An iteration makes up to `limit` steps, a whole number from 0 to 100000, and a true `until` stops it. `result` gives the value. The builder has `fold` on a list chain and `iterate` on a chain. The reference interpreter and the random programs of the test kit have the loops. Tier 2 and the standalone modules compile them to loops with a variable for each name, and a loop that reads no key of the run evaluates once for each run.
- 9987fb6: A `SheetRun` takes the option `compile`, for example `tiered` of `@mark1russell7/vex-compiler` (SHEET.COMPILE). The run evaluates each formula of a column with its compiled program, and the results stay the results of the interpreter. A formula compiles once for each compiler and its options, also across runs. The test kit exports the arbitraries of random sheets: `arbSheet`, `arbTwoTables` and `arbSheetFormula`.
  
  `SheetRun.fill(table)` evaluates each cell of a table in a static order (SHEET.FILL): each column after the columns that it reads, and the keys in the order of its reads from itself. A fill of 20000 rows takes 13 to 26 ms, and the search before took 160 ms. The results of a run are in a map for each column, so the search is faster too. A key of an array space finds its record by its position.
- 159c1ab: V-053: A node with a tag that the version does not know made `compile` throw a `TypeError`, for example a program with `fold` in 0.6.0. Now `compile`, `evaluate` and a sheet check the shape of the expression first (EVAL.SHAPE). An expression that is not valid gives `#VALUE!` with the reason. The new function `shapeError` gives the reason. The compiler gives the same error through tier 1, and `emitModule` gives the reason.
- 124a3d4: The new package `@mark1russell7/vex-compiler` turns a program into JavaScript source. `tiered(expr, options)` gives a program with the interface of `compile`, and its results are the results of the interpreter (COMPILE.TIERED, property P17). The source has the fast path of each op site for the domains of the options. On the programs of the speed lane, the generated code is 1.0 to 1.13 times the hand-written loops, and 70 to 110 times faster than `compile`. Where it cannot give a result, `compile` gives it (COMPILE.FALLBACK). A program keeps the value of each node that depends only on the space, for example the total of a column, so a run at each key of a space costs O(n) (COMPILE.MEMO). A node that reads the origin only through a few values has an entry for each value, so an aggregate by group evaluates once for each group (COMPILE.GROUP).
  
  The core exports `isFieldName`, `safeIs` and `matchesKind` for the compiler. Each space of the core has `records`, the records in the order of the keys (SPACE.RECORDS).
- 2383c3b: Vectors as plain data, for a standalone module. `XYDomain` has the component-wise ops of `Vec2Domain` for `{ x, y }` objects, and each op is a function, so `emitModule` can copy the domain. The op `xy` of `NumDomain` makes a value of it. An op can declare a result of another domain with `returns: "domain:Name"` (KIND.RETURNS): the compiler knows the kind of the result, and the law checker of the test kit checks such a result when its new option `domains` has that domain.

## 0.6.0

### Minor Changes

- a6111da: A cell of a sheet can have its own formula (spec SHEET.CELL.FORMULA). That formula replaces the formula of its column at its key, and the other keys keep the formula of the column. `SheetRun` takes the formulas of cells in the option `cells`, and the builder has `sheet().cellFormula(k, column, formula)`. The formula of a cell must give a value of the type of its column. `ReferenceSheetRun` of the testkit takes the formulas of cells too.
  
  In the sheet app, the button **Own formula** gives the selected cell its own formula, and the grid marks that cell. The first month of the loan example has its own formulas, so its columns need no `IFERROR`.
- ae7a253: `space.graph(records, edges)` makes a graph space: records by key, and the edges from each key (spec SPACE.GRAPH). A graph can have cycles. The axes `successors`, `predecessors` and `reachable` follow the edges (spec AXIS.GRAPH), and the builder has `.successors()`, `.predecessors()` and `.reachable()`. In a tree space, the edges go from a parent to its children, so the axes work there too. The arbitraries of the testkit make graph spaces, and the property P16 checks the axes against the edges.
- 01b8d2a: The axis `table(name)` has each key of another table of the evaluation as a target (spec AXIS.TABLE). Its body and its test evaluate in the space of that table, and there the origin is the target, so a value of the first space goes in through a variable. The option `tables` of an evaluation gives the spaces by name, and the builder has `.table(name, body)`.
  
  A `SheetRun` can have more tables (spec SHEET.TABLES): the option `tables` gives each table with its space, its columns and the formulas of its cells, and the option `name` names the main table. `cell`, `warm` and `explain` take the name of a table. One search covers the cells of all the tables, so a cycle across tables gives `#CYCLE!`. The reference interpreter and `ReferenceSheetRun` of the testkit have the tables too, and the properties P8, P15 and the scheduler property compare them with the core.
- ac85b6d: The axis `window(from, to)` has the keys at the offsets from `from` to `to` of the focus, in order (spec AXIS.WINDOW). In a tree space, the offsets go among the siblings. The builder has `.window(from, to, body)`, and the JSON Schema of the IR has the axis. The arbitraries and the builder model of the testkit make windows too, and the property P14 checks the targets.
  
  The formula language writes the axis as `rows(from, to)`, for example `AVERAGE(rows(-2, 0).Sales)` (spec FORMULA.AGGREGATE.WINDOW). The sheet app has a new example, monthly sales, with a moving average, a total for the year and the best month so far.

## 0.5.0

### Minor Changes

- 918c6e8: Vex does not depend on the call stack of the engine.
  
  - A `SheetRun` reads its cells from a work list. A chain of 100000 cells, or a tree 100000 levels deep, gives its value in each read order (spec SHEET.DEEP).
  - `isExpr`, `deps` and the new `nestingOf` use a loop with their own stack. An expression can nest `MAX_NESTING` (500) levels deep. A deeper expression gives `#VALUE!` before the evaluation (EVAL.NESTING).
  - A full call stack in host code, for example a recursive op or extension handler, gives the new code `#DEPTH!` with the kind `depth`. `ifError`, a non-strict reduction and `#ARGS` do not hide it (EVAL.DEPTH, V-050). Before, the overflow was `#CALC!`, so `ifError` gave its fallback, and a sheet showed a wrong number.
  - `serialize` and `parse` give `#DEPTH!` for data that is too deep, not an exception.
  - The new helpers `isStackOverflow` and `isDepthError` find the overflow.
  - The testkit exports `ReferenceSheetRun`, the recursive form of the search, as an oracle for the tests of `SheetRun`.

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

## 0.3.0

### Minor Changes

- 07e271e: Add typed free functions: `vex(...).withOptions({ fns })` keeps the types of the functions, and `chain.call(name, ...args)` applies one with typed arguments and a typed result. Add `sheet().declare<T>()`, so a column can read itself or a later column with its type. `NDVector.get` and the test kit have small clean-ups, and every published package has a coverage gate.

### Patch Changes

- cb86b41: Add a README to each package (an example that a test checks, the features and the links), and the keywords, homepage, bugs and author fields.

## 0.2.0

### Minor Changes

- 855fcd5: Publish under the npm names `@mark1russell7/vex`, `@mark1russell7/vex-domains` and `@mark1russell7/vex-testkit`. The type `Optional` is the Optional of the family (`@mark1russell7/optional`); the declarations hold a copy of it, so there is no new runtime dependency.
- 6eff59c: Add sheets (`root.sheet()`, `cell()`, `#CYCLE!` with Tarjan's algorithm), `compile()` (the interpreter is now a closure compiler), `root.ext()`, and the location of extension errors (EVAL.LOCATION).
- c7983f5: Add tree spaces: `space.tree(records, parents)`, the move `parent()`, and the axes `children`, `ancestors`, `descendants` and `siblings`. The test kit generates tree spaces, and property P11 checks the tree axes against the parents.

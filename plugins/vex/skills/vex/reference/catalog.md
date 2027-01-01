# The catalog of the domains

The function `catalogText` of `packages/mcp` makes this file from the domain objects of `@mark1russell7/vex-domains`, and its test writes it. The MCP tool `vex_catalog` gives the same text. Do not change it by hand.

- An op applies to a receiver, the first argument. The first domain in `vex(...)` whose `is` accepts the receiver gives the op.
- In the builder, write `value._.op(...rest)`. In the IR, write `app("op", receiver, ...rest)`.
- An argument in brackets is optional. Another count of arguments gives `#VALUE!`.
- "Lifts numbers" means that a number argument becomes a value of the domain, for example 2 becomes the vector (2, 2).
- "Laws" are the claims of the op. The law checker of `@mark1russell7/vex-testkit` tests them.
- "Identity" is the value of `reduce` over an empty list.
- "Moves" gives the direction of the result for each argument, with the receiver first. The check of `fix` reads it. An op with no directions cannot take a value that reads `last`.
- "not declared" means that the op does not declare the kinds of its result or of its parameters.

## The ops of the core

These ops apply to each value. They are not ops of a domain.

| Op | What it gives |
|---|---|
| `if(test, then, otherwise)` | `then` or `otherwise`. Only the selected branch evaluates. |
| `and(...)`, `or(...)` | A boolean. The evaluation stops at the first value that decides. |
| `ifError(value, fallback)` | `fallback` when `value` gives an error. It does not hide `#DEPTH!` or `#WORK!`. It gives the default of a missing field: `ifError(ref("state"), "")` is the empty text for a record without `state`. |
| `count`, `values`, `keys`, `errors`, `first` | A fact of a list, for each kind of item |
| `sum`, `mean`, `min`, `max` | A number from a list of numbers. Other items give an error. |
| `any`, `all`, `none` | A boolean from a list of booleans |
| `reduce(list, op)` | The left fold of the list with the op of the domain of the items, for example `reduce(sizes, "max")` |
| `sortBy(list)` | A list with the items in the order of their values, from the smallest. The values are numbers or texts. |
| `sortBy(list, { by })` | A list with the items in the order of the results of the op `by` on their values, for example `sortBy(bands, { by: "from" })`. The results are numbers or texts. |
| `take(list, n)` | A list of the first `n` items |
| `nth(list, i)` | The value of the item at the position `i`, from 0 |
| `setNth(list, i, value)` | A list with the new value at the position `i`, from 0, as `nth` counts. The item keeps its key. A position past the last item gives `#N/A`. |
| `drop(list, n)` | A list of the items after the first `n` items |
| `append(list, other)` | A list of the items of `list`, and then the items of `other` |
| `without(list, other)` | A list of the items of `list` whose key is not the key of an item of `other` |
| `flat(list)` | A list of the items of the lists that are the values of the items, in order |
| `get(list, key)` | The value of the first item with the key `key`. A key that no item has gives `#N/A`. |
| `indexOf(list, value)` | The position of the first item with the value, from 0, as `nth` counts. The value is a number, a text or a boolean. A value that no item has gives `#N/A`. |
| `includes(list, value)` | `true` when an item equals the value by the op `eq` of the domain of the value, and else `false`. For example, `includes(["ask", "request"], ref("kind"))` tests a field against some values. A value without `eq` gives `#NAME?`. |
| `fill(n, value)` | A list of `n` items with the value, from 0 to 100000 items. The keys are the positions. |
| `distinct(list)` | A list of the first item of each value, in order. The values are numbers, texts or booleans. |
| `group(list, keys)` | A list with one item for each text of `keys`, in order. Its value is the list of the items at the positions of that text. |
| `join(list, sep)` | The texts of the items, with the text `sep` between them |

A list op skips error items. The option `{ strict: true }` gives the first error. A literal can be a list, for example the empty list `{ "kind": "vex.list", "items": [] }`, and a name of a loop can hold a list.

An array of a field or of a name is a list where a list op or the axis `list` needs one. The keys are the positions, from `"0"`. Thus `count(fr)`, `nth(fr, 1)` and `take(fr, 2)` read the array `fr`. A domain or a function of the host with the op comes first.

## The fixed point

The node `fix(name, join, init, step)` gives a column: a value for each row of the space. Its `step` reads the last round with `last(name)`. The join `or` or `max` moves a row up, and `and` or `min` moves a row down.

- The check proves that the step does not fall when the last round rises. A step without a proof gives an error before a run.
- Over a list that reads `last`, these list ops have a direction: `any`, `all`, `min` and `max` move up, and `none` moves down.
- The first argument of an op that reads `last` must have a known kind, for example `add(last("d"), ref("w"))`.
- A column of `n` rows makes `n + 1` rounds at most. A column that still changes then gives `#NUM!`.

## The names of a loop over a list

Over the axis `list`, the field `as: [item]` or `as: [item, index]` of `each` and `fold` names the value of each item, and then its position from 0. The body of `each` and the steps of `fold` see these names. The test of `where`, `init` and `result` do not see them. For example, `each(axes.list(v("sizes")), app("multiply", v("w"), v("i")), undefined, ["w", "i"])` gives each size times its position. In the builder, the body of `each` of a list chain gets the item and the index after the chain of the target: `sizes.each((c, w, i) => w._.multiply(i))`. The step of `fold` gets the index after the item.

## `NumDomain`

Numbers. A result that is not finite gives `#NUM!`. The values are of the type `number`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(number, number)` | number |  | commutative, associative | 0 | up, up |
| `subtract` | `subtract(number, number)` | number |  |  |  | up, down |
| `multiply` | `multiply(number, number)` | number |  | commutative, associative | 1 |  |
| `divide` | `divide(number, number)` | number |  |  |  |  |
| `mod` | `mod(number, number)` | number |  |  |  |  |
| `pow` | `pow(number, number)` | number |  |  |  |  |
| `min` | `min(number, number)` | number |  | commutative, associative, idempotent |  | up, up |
| `max` | `max(number, number)` | number |  | commutative, associative, idempotent |  | up, up |
| `clamp` | `clamp(number, number, number)` | number |  |  |  | up, up, up |
| `abs` | `abs(number)` | number |  |  |  |  |
| `negate` | `negate(number)` | number |  |  |  | down |
| `sign` | `sign(number)` | number |  |  |  | up |
| `sqrt` | `sqrt(number)` | number |  |  |  |  |
| `ln` | `ln(number)` | number |  |  |  |  |
| `exp` | `exp(number)` | number |  |  |  |  |
| `log10` | `log10(number)` | number |  |  |  |  |
| `sin` | `sin(number)` | number |  |  |  |  |
| `cos` | `cos(number)` | number |  |  |  |  |
| `asin` | `asin(number)` | number |  |  |  |  |
| `hypot` | `hypot(number, number)` | number |  | commutative |  |  |
| `date` | `date(number, number, number)` | LocalDate |  |  |  |  |
| `vec2` | `vec2(number, number)` | Vec2 |  |  |  |  |
| `xy` | `xy(number, number)` | XY |  |  |  |  |
| `insets` | `insets(number, number, number, number)` | Insets |  |  |  |  |
| `floor` | `floor(number)` | number |  |  |  | up |
| `ceil` | `ceil(number)` | number |  |  |  | up |
| `round` | `round(number)` | number |  |  |  | up |
| `gt` | `gt(number, number)` | boolean |  |  |  |  |
| `gte` | `gte(number, number)` | boolean |  |  |  |  |
| `lt` | `lt(number, number)` | boolean |  |  |  |  |
| `lte` | `lte(number, number)` | boolean |  |  |  |  |
| `eq` | `eq(number, number)` | boolean |  | commutative |  |  |
| `floorMod` | `floorMod(number, number)` | number |  |  |  |  |
| `roundHalfAway` | `roundHalfAway(number)` | number |  |  |  | up |

## `BoolDomain`

Booleans. The values are of the type `boolean`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `and` | `and(boolean, boolean)` | boolean |  | commutative, associative, idempotent | true | up, up |
| `or` | `or(boolean, boolean)` | boolean |  | commutative, associative, idempotent | false | up, up |
| `xor` | `xor(boolean, boolean)` | boolean |  | commutative, associative | false |  |
| `not` | `not(boolean)` | boolean |  |  |  | down |
| `eq` | `eq(boolean, boolean)` | boolean |  | commutative |  |  |

## `TextDomain`

Texts. `epochMillis` reads an ISO 8601 time with `Z` or an offset, and cuts a fraction to milliseconds: it does not round it. `slice` takes a start and an optional end, and a negative position counts back from the end. The values are of the type `string`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `concat` | `concat(string, value)` | string |  |  |  |  |
| `length` | `length(string)` | number |  |  |  |  |
| `codePoints` | `codePoints(string)` | list of number |  |  |  |  |
| `epochMillis` | `epochMillis(string)` | number |  |  |  |  |
| `upper` | `upper(string)` | string |  |  |  |  |
| `lower` | `lower(string)` | string |  |  |  |  |
| `trim` | `trim(string)` | string |  |  |  |  |
| `contains` | `contains(string, string)` | boolean |  |  |  |  |
| `startsWith` | `startsWith(string, string)` | boolean |  |  |  |  |
| `slice` | `slice(string, number, [number])` | string |  |  |  |  |
| `eq` | `eq(string, string)` | boolean |  | commutative |  |  |

## `Vec2Domain`

2D vectors: `new Vec2(x, y)`, or `vec2` of `NumDomain`. A component that is not finite gives `#NUM!`. The values are of the type `Vec2`. A number lifts to a value of the domain.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `x` | `x(Vec2)` | number |  |  |  |  |
| `y` | `y(Vec2)` | number |  |  |  |  |
| `add` | `add(Vec2, Vec2)` | Vec2 | yes | commutative, associative | (0, 0) |  |
| `subtract` | `subtract(Vec2, Vec2)` | Vec2 | yes |  |  |  |
| `multiply` | `multiply(Vec2, Vec2)` | Vec2 | yes | commutative, associative | (1, 1) |  |
| `divide` | `divide(Vec2, Vec2)` | Vec2 | yes |  |  |  |
| `min` | `min(Vec2, Vec2)` | Vec2 | yes | commutative, associative, idempotent |  |  |
| `max` | `max(Vec2, Vec2)` | Vec2 | yes | commutative, associative, idempotent |  |  |
| `scale` | `scale(Vec2, number)` | Vec2 |  |  |  |  |
| `negate` | `negate(Vec2)` | Vec2 |  |  |  |  |
| `halve` | `halve(Vec2)` | Vec2 |  |  |  |  |
| `abs` | `abs(Vec2)` | Vec2 |  |  |  |  |
| `sign` | `sign(Vec2)` | Vec2 |  |  |  |  |
| `round` | `round(Vec2)` | Vec2 |  |  |  |  |
| `floor` | `floor(Vec2)` | Vec2 |  |  |  |  |
| `ceil` | `ceil(Vec2)` | Vec2 |  |  |  |  |
| `clamp` | `clamp(Vec2, number, number)` | Vec2 |  |  |  |  |
| `swap` | `swap(Vec2)` | Vec2 |  |  |  |  |
| `compose` | `compose(Vec2, number, number)` | Vec2 |  |  |  |  |
| `select` | `select(Vec2, Vec2, Vec2)` | Vec2 | yes |  |  |  |
| `rotate` | `rotate(Vec2, number)` | Vec2 |  |  |  |  |
| `normalize` | `normalize(Vec2)` | Vec2 |  |  |  |  |
| `minAxis` | `minAxis(Vec2)` | Vec2 |  |  |  |  |
| `lerp` | `lerp(Vec2, Vec2, number)` | Vec2 |  |  |  |  |
| `length` | `length(Vec2)` | number |  |  |  |  |
| `lengthSq` | `lengthSq(Vec2)` | number |  |  |  |  |
| `distance` | `distance(Vec2, Vec2)` | number |  | commutative |  |  |
| `dot` | `dot(Vec2, Vec2)` | number |  | commutative |  |  |
| `along` | `along(Vec2, Vec2)` | number |  |  |  |  |
| `across` | `across(Vec2, Vec2)` | number |  |  |  |  |
| `cross` | `cross(Vec2, Vec2)` | number |  |  |  |  |
| `angle` | `angle(Vec2)` | number |  |  |  |  |
| `area` | `area(Vec2)` | number |  |  |  |  |
| `sum` | `sum(Vec2)` | number |  |  |  |  |
| `minComponent` | `minComponent(Vec2)` | number |  |  |  |  |
| `maxComponent` | `maxComponent(Vec2)` | number |  |  |  |  |
| `eq` | `eq(Vec2, Vec2)` | boolean |  | commutative |  |  |
| `equals` | `equals(Vec2, Vec2)` | boolean |  | commutative |  |  |
| `anyNonPositive` | `anyNonPositive(Vec2)` | boolean |  |  |  |  |
| `allPositive` | `allPositive(Vec2)` | boolean |  |  |  |  |
| `anyNegative` | `anyNegative(Vec2)` | boolean |  |  |  |  |
| `allNonNegative` | `allNonNegative(Vec2)` | boolean |  |  |  |  |
| `anyZero` | `anyZero(Vec2)` | boolean |  |  |  |  |
| `allZero` | `allZero(Vec2)` | boolean |  |  |  |  |
| `anyLessThan` | `anyLessThan(Vec2, number)` | boolean |  |  |  |  |
| `allLessThan` | `allLessThan(Vec2, number)` | boolean |  |  |  |  |
| `anyGreaterThan` | `anyGreaterThan(Vec2, number)` | boolean |  |  |  |  |
| `allGreaterThan` | `allGreaterThan(Vec2, number)` | boolean |  |  |  |  |
| `roundHalfAway` | `roundHalfAway(Vec2)` | Vec2 |  |  |  |  |

## `XYDomain`

2D vectors as plain data: `{ x, y }`, or `xy` of `NumDomain`. Each op is a function, so a standalone module can copy the domain. No op lifts a number. Put it before `NumRecordDomain`. The values are of the type `XY`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `x` | `x(XY)` | number |  |  |  |  |
| `y` | `y(XY)` | number |  |  |  |  |
| `add` | `add(XY, XY)` | XY |  | commutative, associative | (0, 0) |  |
| `subtract` | `subtract(XY, XY)` | XY |  |  |  |  |
| `multiply` | `multiply(XY, XY)` | XY |  | commutative, associative | (1, 1) |  |
| `divide` | `divide(XY, XY)` | XY |  |  |  |  |
| `min` | `min(XY, XY)` | XY |  | commutative, associative, idempotent |  |  |
| `max` | `max(XY, XY)` | XY |  | commutative, associative, idempotent |  |  |
| `scale` | `scale(XY, number)` | XY |  |  |  |  |
| `negate` | `negate(XY)` | XY |  |  |  |  |
| `abs` | `abs(XY)` | XY |  |  |  |  |
| `sign` | `sign(XY)` | XY |  |  |  |  |
| `minAxis` | `minAxis(XY)` | XY |  |  |  |  |
| `swap` | `swap(XY)` | XY |  |  |  |  |
| `compose` | `compose(XY, number, number)` | XY |  |  |  |  |
| `select` | `select(XY, XY, XY)` | XY |  |  |  |  |
| `floor` | `floor(XY)` | XY |  |  |  |  |
| `ceil` | `ceil(XY)` | XY |  |  |  |  |
| `round` | `round(XY)` | XY |  |  |  |  |
| `dot` | `dot(XY, XY)` | number |  | commutative |  |  |
| `along` | `along(XY, XY)` | number |  |  |  |  |
| `across` | `across(XY, XY)` | number |  |  |  |  |
| `length` | `length(XY)` | number |  |  |  |  |
| `distance` | `distance(XY, XY)` | number |  | commutative |  |  |
| `area` | `area(XY)` | number |  |  |  |  |
| `sum` | `sum(XY)` | number |  |  |  |  |
| `eq` | `eq(XY, XY)` | boolean |  | commutative |  |  |
| `equals` | `equals(XY, XY)` | boolean |  | commutative |  |  |
| `roundHalfAway` | `roundHalfAway(XY)` | XY |  |  |  |  |

## `InsetsDomain`

The four sides of an inset as plain data: `{ startX, startY, endX, endY }`, or `insets` of `NumDomain`. `start` and `end` give `XY` values, and a module can copy them. `startVec2` and `endVec2` give `Vec2` values, and a module refuses them. A side that is not finite gives `#NUM!`. The values are of the type `Insets`. A number lifts to a value of the domain.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `startX` | `startX(Insets)` | number |  |  |  |  |
| `startY` | `startY(Insets)` | number |  |  |  |  |
| `endX` | `endX(Insets)` | number |  |  |  |  |
| `endY` | `endY(Insets)` | number |  |  |  |  |
| `start` | `start(Insets)` | XY |  |  |  |  |
| `end` | `end(Insets)` | XY |  |  |  |  |
| `startVec2` | `startVec2(Insets)` | Vec2 |  |  |  |  |
| `endVec2` | `endVec2(Insets)` | Vec2 |  |  |  |  |
| `add` | `add(Insets, Insets)` | Insets | yes | commutative, associative | (0, 0, 0, 0) |  |
| `scale` | `scale(Insets, number)` | Insets |  |  |  |  |

## `NDVectorDomain`

Vectors with named components. A component that one vector does not have counts as 0. No op lifts a number. The values are of the type `NDVector`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(NDVector, NDVector)` | NDVector |  | commutative, associative | NDVector({}) |  |
| `subtract` | `subtract(NDVector, NDVector)` | NDVector |  |  |  |  |
| `multiply` | `multiply(NDVector, NDVector)` | NDVector |  | commutative, associative |  |  |
| `min` | `min(NDVector, NDVector)` | NDVector |  | commutative, associative, idempotent |  |  |
| `max` | `max(NDVector, NDVector)` | NDVector |  | commutative, associative, idempotent |  |  |
| `mergePreferNonZero` | `mergePreferNonZero(NDVector, NDVector)` | NDVector |  | associative, idempotent |  |  |
| `scale` | `scale(NDVector, number)` | NDVector |  |  |  |  |
| `clamp` | `clamp(NDVector, number, number)` | NDVector |  |  |  |  |
| `dot` | `dot(NDVector, NDVector)` | number |  | commutative |  |  |
| `length` | `length(NDVector)` | number |  |  |  |  |
| `norm1` | `norm1(NDVector)` | number |  |  |  |  |
| `normInf` | `normInf(NDVector)` | number |  |  |  |  |
| `eq` | `eq(NDVector, NDVector)` | boolean |  | commutative |  |  |
| `equals` | `equals(NDVector, NDVector)` | boolean |  | commutative |  |  |
| `pick` | `pick(NDVector, value, [boolean])` | NDVector |  |  |  |  |
| `withKeys` | `withKeys(NDVector, value)` | NDVector |  |  |  |  |
| `get` | `get(NDVector, string)` | number |  |  |  |  |
| `set` | `set(NDVector, string, number)` | NDVector |  |  |  |  |

## `LiftedNDVectorDomain`

The vectors of `NDVectorDomain`, but a number argument of `add`, `subtract`, `multiply` or `dot` becomes `{ scalar: n }`. The values are of the type `NDVector`. A number lifts to a value of the domain.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(NDVector, NDVector)` | NDVector | yes | commutative, associative | NDVector({}) |  |
| `subtract` | `subtract(NDVector, NDVector)` | NDVector | yes |  |  |  |
| `multiply` | `multiply(NDVector, NDVector)` | NDVector | yes | commutative, associative |  |  |
| `min` | `min(NDVector, NDVector)` | NDVector |  | commutative, associative, idempotent |  |  |
| `max` | `max(NDVector, NDVector)` | NDVector |  | commutative, associative, idempotent |  |  |
| `mergePreferNonZero` | `mergePreferNonZero(NDVector, NDVector)` | NDVector |  | associative, idempotent |  |  |
| `scale` | `scale(NDVector, number)` | NDVector |  |  |  |  |
| `clamp` | `clamp(NDVector, number, number)` | NDVector |  |  |  |  |
| `dot` | `dot(NDVector, NDVector)` | number | yes | commutative |  |  |
| `length` | `length(NDVector)` | number |  |  |  |  |
| `norm1` | `norm1(NDVector)` | number |  |  |  |  |
| `normInf` | `normInf(NDVector)` | number |  |  |  |  |
| `eq` | `eq(NDVector, NDVector)` | boolean |  | commutative |  |  |
| `equals` | `equals(NDVector, NDVector)` | boolean |  | commutative |  |  |
| `pick` | `pick(NDVector, value, [boolean])` | NDVector |  |  |  |  |
| `withKeys` | `withKeys(NDVector, value)` | NDVector |  |  |  |  |
| `get` | `get(NDVector, string)` | number |  |  |  |  |
| `set` | `set(NDVector, string, number)` | NDVector |  |  |  |  |

## `NumRecordDomain`

Plain records of finite numbers, for example from `rec`. `toNDVector` makes a vector. The values are of the type `record of numbers`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `toNDVector` | `toNDVector(record of numbers)` | NDVector |  |  |  |  |

## `ColorDomain`

RGB colors, with the WCAG ops of contrast. The values are of the type `Color`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(Color, Color)` | Color |  | commutative, associative | rgba(0, 0, 0, 0) |  |
| `multiply` | `multiply(Color, number)` | Color |  |  |  |  |
| `clamp` | `clamp(Color, [number], [number])` | Color |  |  |  |  |
| `mix` | `mix(Color, Color, number, [string])` | Color |  |  |  |  |
| `luminance` | `luminance(Color)` | number |  |  |  |  |
| `relativeLuminance` | `relativeLuminance(Color)` | number |  |  |  |  |
| `contrast` | `contrast(Color, Color)` | number |  | commutative |  |  |
| `eq` | `eq(Color, Color)` | boolean |  | commutative |  |  |
| `equals` | `equals(Color, Color)` | boolean |  | commutative |  |  |

## `AngleDomain`

Angles. The values are of the type `Angle`. A number lifts to a value of the domain.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(Angle, Angle)` | Angle | yes | commutative, associative | 0 rad |  |
| `subtract` | `subtract(Angle, Angle)` | Angle | yes |  |  |  |
| `scale` | `scale(Angle, number)` | Angle |  |  |  |  |
| `normalize` | `normalize(Angle)` | Angle |  |  |  |  |
| `toVec2` | `toVec2(Angle, [number])` | Vec2 |  |  |  |  |
| `sin` | `sin(Angle)` | number |  |  |  |  |
| `cos` | `cos(Angle)` | number |  |  |  |  |
| `degrees` | `degrees(Angle)` | number |  |  |  |  |

## `DateDomain`

Days of the calendar, without a time. `date` of `NumDomain` makes a date. The values are of the type `LocalDate`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `add` | `add(LocalDate, number)` | LocalDate |  |  |  |  |
| `subtract` | `subtract(LocalDate, value)` | number |  |  |  |  |
| `addMonths` | `addMonths(LocalDate, number)` | LocalDate |  |  |  |  |
| `endOfMonth` | `endOfMonth(LocalDate, number)` | LocalDate |  |  |  |  |
| `min` | `min(LocalDate, LocalDate)` | LocalDate |  | commutative, associative, idempotent |  |  |
| `max` | `max(LocalDate, LocalDate)` | LocalDate |  | commutative, associative, idempotent |  |  |
| `year` | `year(LocalDate)` | number |  |  |  |  |
| `month` | `month(LocalDate)` | number |  |  |  |  |
| `day` | `day(LocalDate)` | number |  |  |  |  |
| `weekday` | `weekday(LocalDate)` | number |  |  |  |  |
| `gt` | `gt(LocalDate, LocalDate)` | boolean |  |  |  |  |
| `gte` | `gte(LocalDate, LocalDate)` | boolean |  |  |  |  |
| `lt` | `lt(LocalDate, LocalDate)` | boolean |  |  |  |  |
| `lte` | `lte(LocalDate, LocalDate)` | boolean |  |  |  |  |
| `eq` | `eq(LocalDate, LocalDate)` | boolean |  | commutative |  |  |

## `QuantityDomain`

Amounts in units as plain data: `{ value, unit }`, from the entry `@mark1russell7/vex-domains/quantity`. `@mark1russell7/quantity` converts each amount exactly, so `lte` of 155 mm and 16 cm is `true`. `add`, `subtract`, `min` and `max` give the unit of the receiver. Two amounts of different kinds give `#CALC!`. No op lifts a number. Put it before `JsonDomain`. The values are of the type `Quantity`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `value` | `value(Quantity)` | number |  |  |  |  |
| `unit` | `unit(Quantity)` | string |  |  |  |  |
| `kind` | `kind(Quantity)` | string |  |  |  |  |
| `convert` | `convert(Quantity, string)` | Quantity |  |  |  |  |
| `valueIn` | `valueIn(Quantity, string)` | number |  |  |  |  |
| `add` | `add(Quantity, Quantity)` | Quantity |  |  |  |  |
| `subtract` | `subtract(Quantity, Quantity)` | Quantity |  |  |  |  |
| `multiply` | `multiply(Quantity, number)` | Quantity |  |  |  |  |
| `divide` | `divide(Quantity, number)` | Quantity |  |  |  |  |
| `ratio` | `ratio(Quantity, Quantity)` | number |  |  |  |  |
| `negate` | `negate(Quantity)` | Quantity |  |  |  |  |
| `abs` | `abs(Quantity)` | Quantity |  |  |  |  |
| `min` | `min(Quantity, Quantity)` | Quantity |  |  |  |  |
| `max` | `max(Quantity, Quantity)` | Quantity |  |  |  |  |
| `compare` | `compare(Quantity, Quantity)` | number |  |  |  |  |
| `lt` | `lt(Quantity, Quantity)` | boolean |  |  |  |  |
| `lte` | `lte(Quantity, Quantity)` | boolean |  |  |  |  |
| `gt` | `gt(Quantity, Quantity)` | boolean |  |  |  |  |
| `gte` | `gte(Quantity, Quantity)` | boolean |  |  |  |  |
| `eq` | `eq(Quantity, Quantity)` | boolean |  |  |  |  |

## `DigraphDomain`

A directed graph as plain data: `{ nodes, froms, tos, costs }`, with arcs in arrays and nodes as numbers from 0. `depthFirst(part)` gives the part `order`, `finished`, `parents` or `back` of a depth-first search. `aStar(start, goal, estimates)` gives the arcs of the cheapest path. Use them in place of a search with `iterate`: a module can copy them. Wrong data and a goal with no path give `#CALC!`. Put it before `JsonDomain`. The values are of the type `Digraph`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `from` | `from(Digraph, number)` | number |  |  |  |  |
| `to` | `to(Digraph, number)` | number |  |  |  |  |
| `cost` | `cost(Digraph, number)` | number |  |  |  |  |
| `depthFirst` | `depthFirst(Digraph, string)` | list of number |  |  |  |  |
| `aStar` | `aStar(Digraph, number, number, value)` | list of number |  |  |  |  |

## `JsonDomain`

JSON data: texts, finite numbers, booleans, arrays and plain objects, for example the documents of a database. Each op is a function, so a standalone module can copy the domain. Put it last, so that `add`, `eq` and the other ops of `NumDomain`, `TextDomain` and `BoolDomain` come first. `kinds` gives `"null"` for a `null` item. `field` of a missing key or of a `null` field gives `#CALC!`. The values are of the type `JSON value`.

| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |
|---|---|---|---|---|---|---|
| `kind` | `kind(JSON value)` | string |  |  |  |  |
| `kinds` | `kinds(JSON value)` | list |  |  |  |  |
| `fields` | `fields(JSON value)` | list |  |  |  |  |
| `field` | `field(JSON value, value)` | value |  |  |  |  |
| `leaves` | `leaves(JSON value, number)` | list |  |  |  |  |

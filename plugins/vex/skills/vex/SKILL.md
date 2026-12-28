---
name: vex
description: Write, review or fix code that calculates values over a collection of records, tree nodes or grid cells with Vex (@mark1russell7/vex). Use it for layouts, spreadsheet formulas, roll-ups over trees, 2D geometry and each project that imports @mark1russell7/vex, vex-domains, vex-compiler or vex-testkit. It tells which domains and ops exist, which mistakes to avoid, when to make a new domain and how to report a gap in Vex.
---

# Vex

Vex is a TypeScript library for typed spreadsheet formulas over records. A program evaluates at one key of a space. It reads fields relative to that key, applies the ops of domains, and gives a value or an error value. It does not throw.

## Before you write a program

1. Find the installed version: `npm ls @mark1russell7/vex @mark1russell7/vex-domains`. Some features need a newer version. Refer to [versions](reference/versions.md).
2. Read the [catalog](reference/catalog.md) of the domains and their ops. Do not write a host function for math that an op does.
3. Find the shape of the data: named items, a list, a grid, a tree or a graph. Each shape is a space.
4. Write the math once, for one item. Then evaluate it at each key.
5. Look for a [recipe](reference/recipes.md) of the same task.
6. Test the program on sample records with the MCP tools of the plugin before you write it into the code. `vex_evaluate` gives the value or the error at each key, and `vex_explain` gives the trace.

## The MCP tools

| Tool | What it gives |
|---|---|
| `vex_catalog` | The catalog of the domains, or the section of one domain |
| `vex_check` | The size, the nesting and the reads of a program, and if the compiler gives it generated code |
| `vex_evaluate` | The value or the error at each key of a space of records |
| `vex_explain` | The trace at one key: each node, with its focus, its reads and its result |
| `vex_slope` | The program of the derivative against variables or fields, or the reason that a part has no slope |
| `vex_module` | The source of a standalone ES module and its types, or the reason that the program cannot be one |
| `vex_table` | The cell of each formula column of a table at each row, and the total of each column that has one |

A program is the JSON form of the IR. A value of a domain has the form `{ "$vex": "domain", "domain": "Vec2", "value": [1, 2] }`, in the program, in the records and in the results.

## The model

| Term | Meaning |
|---|---|
| space | The records and their keys: `space.record`, `space.array`, `space.grid`, `space.tree` or `space.graph`. A space does not change. |
| origin | The key where the evaluation starts |
| focus | The key where a field reference reads. A move changes the focus. Inside an axis, the focus is the target. |
| address | A list of moves from the focus: `key`, `index`, `offset`, `other`, `origin` and `parent` |
| axis | A relation from the focus to target keys: `all`, `others`, `neighbors`, `window`, `children`, `where` and more. It gives a list. |
| domain | A kind of value and its ops. The first domain whose `is` accepts the receiver gives the op. |
| result | A `Result` (`ok` or an error) or an `Optional` (`some` or `none`). An error has a code like `#REF!` and a message. |

The distance from each box to the nearest other box:

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const boxes = space.record({ A: { position: new Vec2(0, 0) }, B: { position: new Vec2(3, 4) }, C: { position: new Vec2(6, 8) } });
const root = vex(Vec2Domain, NumDomain).over(boxes);
const nearest = root.from("position").others((e) => e._.distance("position")).min();

nearest.at("A");        // => { tag: "some", value: 5 }
nearest.all().values(); // => [5, 5, 5]
```

`root.from("position")` reads the field at the origin. Inside `others`, the field name `"position"` reads at each other box. `min()` reduces the list.

## The rules

1. Calculate a value for x and y once, with one `Vec2`. `vec2` makes a vector, and `x` and `y` read it.
2. A list reduction `sum`, `mean`, `min` or `max` takes only numbers. Use `reduce("max")` for vectors and other domain values.
3. In the builder, a bare text argument is the name of a field. Use `root.lit("text")` for a text value.
4. Put each domain of the program in `vex(...)`. The first domain whose `is` accepts a value gives its ops.
5. Inside an axis, a field name reads at each target. A value from before the axis keeps its value.
6. A reduction skips the error items. Give `{ strict: true }` to get the first error.
7. Use `ifError(fallback)` only for an error that you expect. An unexpected error tells you about a defect in the data. A missing field gives `#N/A`, so `ifError(ref("state"), "")` gives a default for it.
8. A program is JSON data. Use `serialize` and `parse` to keep it or send it. Follow `ir.schema.json` to write it by hand. For the shared form of the family, use `toDocument` and `fromDocument`.
9. Do not copy the math of a program into TypeScript. One program is the source of truth, and `explain` shows each step.
10. For speed, compile the program with `tiered` of `@mark1russell7/vex-compiler`. It gives the results of the interpreter. To give tier 2 to each program of a host, import `@mark1russell7/vex-compiler/default` once.
11. Write a calculation that repeats as a function in a `let`, with `fn` and `call`. Do not copy the same expression twice.
12. For a build without Vex at run time, use `emitModule`. For a tree, give `space: "tree"`, and give the parents to the run. For a graph, give `space: "graph"`, and give the edges as positions to the run. For records by name, give `space: "record"`. Name each field that can be absent in `optional` of the schema. For the formula columns of a sheet, use `emitSheetModule`. Refer to [a standalone module](reference/recipes.md#a-standalone-module).

## Two dimensions in one value

When the math of the width and the height is the same, write it once:

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const items = vex(NumDomain, Vec2Domain).over(space.array([{ w: 10, h: 20 }, { w: 30, h: 5 }]));
// The cell: the component-wise maximum of the sizes, at least 1 by 1. max(1) lifts 1 to the vector (1, 1).
const cell = items.start(0).each((t) => t.from("w")._.vec2(t.from("h"))).reduce("max")._.max(1);
// The corner of the item in column 1 and row 0: (1, 0) times the cell and a gap of 10.
const corner = items.start(1)._.vec2(0)._.multiply(cell._.add(10));

cell.at("0");          // => { tag: "some", value: new Vec2(30, 20) }
corner._.x().at("0"); // => { tag: "some", value: 40 }
```

When the math works along a main axis and a cross axis, as in a stack, write it once. The axis `dir` is (1, 0) or (0, 1). `v._.along(dir)` and `v._.across(dir)` give the two components, and `dir._.compose(main, cross)` makes the vector. A `Vec2` cannot have an infinite bound. For a bound on one component, `mask._.select(a, b)` takes `a` where the mask is not 0. These ops need 0.12.0.

For the four sides of an inset, use `InsetsDomain` and the op `insets`. A number lifts to four sides in `add`. `start` and `end` give `XY` values, and `startVec2` and `endVec2` give `Vec2` values.

For a push along the smallest axis, as in a force separation, use `overlap._.minAxis()._.multiply(gap._.sign())._.multiply(overlap)`. `minAxis` gives (1, 0) or (0, 1), a tie gives (1, 0), and it compares signed values. The sign of 0 is 0, so a gap of 0 gives no push.

For a standalone module, use `XYDomain` and the op `xy` instead: their vectors are plain `{ x, y }` data. `XYDomain` also has `swap`, `along`, `across`, `compose` and `select` (the next release). Refer to [make a domain](reference/domains.md#a-domain-for-a-standalone-module).

## The IR

The builder makes an expression: a tree of plain data. Code can make the same tree with the functions of `@mark1russell7/vex`.

| Function | Node |
|---|---|
| `lit(value)` | A literal |
| `ref(path, at?)` | The field at `path`, in the record at the address `at` |
| `app(op, ...args)` | An op. The first argument is the receiver. `if`, `and`, `or` and `ifError` are `app` nodes too. |
| `let_(bind, body)` and `v(name)` | Names and their values |
| `fn(params, body)` and `call(name, ...args)` | A function as a binding of `let`, and a call of it. The body evaluates at the position of the call. |
| `rec(fields)` | A record of values |
| `each(axis, body, at?, as?)` | A list: `body` at each target of `axis` |
| `fold(axis, init, step, result, at?, as?)` | A loop over the targets of `axis`, in order |
| `iterate(limit, init, step, result, until?)` | A loop of at most `limit` steps. `limit` is a number, or `dataLimit(axis)` for the count of an axis or a list (step B) |
| `fix(name, join, init, step)`, `last(name)` | A column: `step` repeats at each row until no row changes, and `last(name)` reads the last round at the focus. `join` is `or` or `max` to move up, and `and` or `min` to move down (step B). The method `fix` of a chain gives the step a chain of `last` |
| `ext(kind, data)` | The value of an extension handler |

The moves are `key(k)`, `index(i)`, `offset(...d)`, `other`, `origin` and `parent`. `key` and `index` also take an expression. The axes are in `axes`, for example `axes.all`, `axes.others`, `axes.window(from, to)`, `axes.reverse(axis)`, `axes.list(expr)` and `axes.where(axis, test)`. In the builder, the option `reverse: true` of an axis gives the reverse order.

A list is a value. Bind it with `let_`, sort it with `sortBy`, and loop over its items in their order with `axes.list(v(name))`. To sort by an op, write `sortBy(list, { by: "from" })` (0.13.4). `take(list, n)` gives the first items, and `nth(list, i)` gives one value.

Over `axes.list`, the argument `as: [item, index]` of `each` and `fold` names the value of each item and its position (0.14.0). The test of `where` does not see these names. In the builder, the body of `each` of a list chain gets the item and the index after the chain of the target. Thus `sizes.each((c, w, i) => w._.multiply(i))` gives each size times its index. The step of `fold` gets the index after the item (0.14.0). A list chain also has `sortBy()`, `take(n)`, `nth(i)` and `each(body)`, and `root.fn(kinds, body)` with `functions(fns, body)` makes and binds functions.

Four list ops build lists. Each item keeps its key and its value. `drop(list, n)` gives the items after the first `n` items. `append(list, other)` joins two lists. `without(list, other)` removes the items with a key of `other`. `flat(list)` joins the lists that are the values of the items.

Thus a search can keep a stack in a list: `take(stack, 1)` is the top, and `drop(stack, 1)` removes it. In the builder, a list chain has `drop(n)`, `append(other)`, `without(other)` and `flat()`. A standalone module has these four ops from 0.13.1.

`setNth(list, i, value)` gives a list with a new value at the position `i`, and the item keeps its key. A position past the last item gives `#N/A`. A list chain has `setNth(i, value)` (the next release). In a loop, the value can read one old item: `setNth(xs, i, add(nth(xs, i), 1))`. A record of the fields of one old item, as in `rec({ a: field(old, "a"), b: field(old, "b") })`, is valid (LOOP.SIZE.PART). A value that holds two whole old items, as in `rec({ a: old, b: old })` or `append(old, old)`, doubles the bound, so LOOP.SIZE refuses it.

A name of `iterate` or `fold` can hold a list, and each step gives the next list. `get(list, key)` gives the value of the first item with the key. A key that no item has gives `#N/A`. A literal can be a list: `lit(vexList([]))` is the empty list. In the builder, `root.list(items)` makes a list literal, and a list chain has `get(key)`.

An array of a field or of a name is a list where a list op or the axis `list` needs one. The keys are the positions, from `"0"`. Thus `count(fr)`, `nth(fr, s)` and `take(fr, s)` read a config array `fr`, and a layout needs no host functions for it. `indexOf(list, value)` gives the position of a number, a text or a boolean, and `fill(n, value)` makes a list of `n` equal items. A domain or a function of the host with the op comes first.

`includes(list, value)` gives `true` when an item equals the value by the op `eq` of the domain of the value (the next release). Thus `includes(["ask", "request"], ref("kind"))` tests a field against some values in one op.

`epochMillis(text)` of `TextDomain` reads an ISO 8601 time, with `Z` or an offset, and gives the milliseconds since 1970 (the next release). Compare two times with `lt` and `gt` of the numbers, not with the order of the texts. A time without a zone gives `#CALC!`. Refer to [a filter of records](reference/recipes.md#a-filter-of-records).

`startsWith(text, prefix)` of `TextDomain` tests the start of a text, and `slice(text, start, end)` gives a part of it (the next release). Thus `startsWith(ref("day"), "2026-12-")` finds the days of a month. `end` is optional, and a negative position counts back from the end.

`distinct(list)` keeps the first item of each value. `group(list, keys)` gives a list of lists, one for each text key at the same position. `join(list, sep)` joins texts. A list chain has `distinct()`, `group(keys)` and `join(sep)` (0.15.0). On a Vex list, these ops come before a function of the host with the same name.

Thus a force layout keeps all positions in one name of `iterate`, and each step reads the old positions by key. `get` takes the key as a value, so put the key of each record in a field, for example `id`. From 0.13.1, a standalone module runs these programs as plain loops. Tier 2 gives a reason for them, and tier 1 evaluates them. From 0.13.3, a cell of a sheet module and the value of a module can be a list.

```ts doctest
import { app, axes, each, evaluate, lit, ref, space } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const sizes = space.array([{ size: new Vec2(10, 20) }, { size: new Vec2(30, 5) }]);
const cell = app("max", app("reduce", each(axes.all, ref("size")), lit("max")), lit(1));

evaluate(cell, { space: sizes, origin: "0", domains: [NumDomain, Vec2Domain] }); // => { ok: true, value: new Vec2(30, 20) }
```

A function cannot call itself, so each call ends. Use `iterate` for a loop, and a sheet for a calculation over the levels of a tree. Use `fix` for a calculation over a graph with cycles.

The node `fix` makes a column of step B. Rounds repeat its step until no row changes. A check proves that the rows move one way, so a step without a proof gives an error before a run. A column of `n` rows makes `n + 1` rounds at most, and `#NUM!` follows if it still changes. Tier 2 and modules lower `fix`, with the results of tier 1.

```ts doctest
import { app, call, evaluate, fn, let_, lit, ref, space, v } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";

// The clamp of a value between 0 and the field max of the record, written once and called twice.
const clamp = fn(["x"], app("min", app("max", v("x"), lit(0)), ref("max")));
const spread = let_({ clamp }, app("subtract", call("clamp", ref("hi")), call("clamp", ref("lo"))));

evaluate(spread, { space: space.array([{ lo: -5, hi: 50, max: 40 }]), origin: "0", domains: [NumDomain] }); // => { ok: true, value: 40 }
```

## Make Vex better

Vex grows when its users find what it lacks. Each program that you write is a test of the theory.

**Make a new domain** when a value has its own ops. These are the signs:

- Two or more numbers move together: a size, a point, a range, a color.
- A value has a unit or a rule: money with a currency, an angle, a date, a percentage.
- The same group of operations on a value repeats in different places.
- An operation obeys a law (commutative, associative, idempotent), so a reduction can use it.

Refer to [make a domain](reference/domains.md). A domain of one project starts in that project. When it is general, propose it for `@mark1russell7/vex-domains`.

**Report a gap** when Vex cannot express a calculation, or when an op is missing. Do not hide the gap behind a host function or an extension without a report.

1. Write the smallest program that shows the gap, and the workaround that you used.
2. Ask the user, then open an issue on `github.com/metrograph-labs/vex` with the title `Gap: <what is missing>`.
3. Tell the user about the gap in your report.

## Read more

- The site: `https://metrograph-labs.github.io/vex/`, with the tour, the concepts, the axes, sheets, vectors and the Lab
- The specification: `spec/README.md` of the repository. Each rule has a requirement ID and a test.
- The compiler: `docs/COMPILER.md` of the repository
- [The catalog](reference/catalog.md), [the recipes](reference/recipes.md), [make a domain](reference/domains.md) and [the versions](reference/versions.md)

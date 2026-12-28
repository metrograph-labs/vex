# @mark1russell7/vex

[![npm](https://img.shields.io/npm/v/@mark1russell7/vex)](https://www.npmjs.com/package/@mark1russell7/vex) [![CI](https://github.com/metrograph-labs/vex/actions/workflows/ci.yml/badge.svg)](https://github.com/metrograph-labs/vex/actions/workflows/ci.yml) [![license](https://img.shields.io/npm/l/@mark1russell7/vex)](https://github.com/metrograph-labs/vex/blob/main/LICENSE)

Typed spreadsheet formulas over TypeScript objects. A Vex program evaluates at one record of a collection. It reads fields relative to that record, and combines them with the ops of domains, for example 2D vectors. A failure does not throw: it is an error value with a code like `#REF!` or `#N/A`, and a trace shows where it started.

**[Documentation, live examples and the Lab](https://metrograph-labs.github.io/vex/)**

## Install

```sh
npm install @mark1russell7/vex @mark1russell7/vex-domains
```

## Example

The distance from each box to the nearest other box:

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const boxes = space.record({
  A: { position: new Vec2(0, 0) },
  B: { position: new Vec2(3, 4) },
  C: { position: new Vec2(6, 8) },
});
const root = vex(Vec2Domain, NumDomain).over(boxes);
const nearest = root.from("position").others((e) => e._.distance("position")).min();

nearest.at("A");        // => { tag: "some", value: 5 }
nearest.all().values(); // => [5, 5, 5]
nearest.at("A");        // : Optional<number>
```

The types know the fields of the records and the ops of each domain. `root.from("mass")` and `._.explode()` do not compile.

## Features

- **Axes.** `others`, `each`, `neighbors` in a grid, and `children`, `ancestors`, `descendants` and `siblings` in a tree. A `where` test filters the targets.
- **Sheets.** Named columns of formulas that read each other, like the columns of a spreadsheet. A cycle of reads gives `#CYCLE!`.
- **Error values.** Each failure has a code, a kind, a message, the path of its node, the origin and the focus. `ifError` catches an error.
- **Programs are data.** A program is a JSON tree. `explain` gives a trace, `deps` gives the reads, and `compile` gives a program that evaluates at each record of each space.
- **Documents.** A program can also be a document of [coeval](https://github.com/mark1russell7/coeval), the kernel of the languages of the family.
- **Queries of records.** The entry `@mark1russell7/vex/query` compiles the search, the facets and the sort of a page to Vex programs.
- **Tables.** The entry `@mark1russell7/vex/table` calculates the formula columns and the total row of a table.
- **One runtime dependency.** The package has three ES module entries, `.`, `./query` and `./table`, with their type declarations. Its one dependency is `@mark1russell7/coeval`.

## Documents

`toDocument` gives the document of a program in coeval, and `fromDocument` reads it back. In a document, each term is an envelope `{ type, value }`. A reference is a path from a root: `self` is the record where the program evaluates, and `names` holds the bound names. `compile`, `evaluate`, `explain` and `parse` take a document too.

```ts doctest
import { app, evaluate, fromDocument, lit, ref, space, toDocument } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";

const next = app("add", ref("n"), lit(1));
const doc = { type: ["ops", "add"], value: [{ type: "ref", value: ["self", "n"] }, 1] };

toDocument(next);   // => { ok: true, value: doc }
fromDocument(doc);  // => { ok: true, value: next }
evaluate(doc, { space: space.array([{ n: 2 }]), origin: "0", domains: [NumDomain] }); // => { ok: true, value: 3 }
```

A literal that JSON cannot write has the encoding of coeval. `NaN` is `{ type: ["ext", "number"], value: "NaN" }`, and a value of a domain is `{ type: ["ext", "domain"], value: { domain, data } }`. Thus each language of the family reads the literals of a document.

A document that is not valid gives the error `#VALUE!` with the reason and the location of the part. The rules are in [the specification](https://github.com/metrograph-labs/vex/blob/main/spec/README.md#41-documents).

## Queries of records

A view of a collection is data: search words, the values of each facet, an optional formula and a sort. `compileView` gives one program for the view. `matchView` evaluates it at each record, and gives the matches and the counts of the facets. `viewToQuery` writes the view into the query of a link, and `viewFromQuery` reads it back.

A view can also hold a group formula. `groupValues` gives the group of each record, and `groupFilter` gives the filter of one group.

```ts doctest
import { matchView, viewToQuery } from "@mark1russell7/vex/query";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";

const tasks = [
  { id: "a", kind: "ask", state: "open", search: "pick a name" },
  { id: "b", kind: "ask", state: "done", search: "pick a color" },
  { id: "c", kind: "note", state: "open", search: "a dark mode" },
];
const view = { text: "pick", where: { state: ["open"] } };

matchView(view, tasks, { domains: [TextDomain, BoolDomain, NumDomain] }).matches; // => ["a"]
viewToQuery(view); // => "q=pick&state=open"
```

The rules are in [the specification](https://github.com/metrograph-labs/vex/blob/main/spec/README.md#13-the-query-entry).

## Tables

A table is data: its columns and its rows. A column has values that a person fills, or it has a formula. A formula reads the other columns of its row, also the columns with a formula. `tableCells` gives the formula cells of each row. An error is a value of its cell, with its code and a sentence for the reader.

`tableTotals` gives the total of each column that has one. The total of an amount is a sum, and the total of a rate is the rate of the sums. The mean of the rates of the rows is a different number, and it is wrong.

```ts doctest
import { app, ref } from "@mark1russell7/vex";
import { tableCells, tableTotals, type TableColumn } from "@mark1russell7/vex/table";
import { NumDomain } from "@mark1russell7/vex-domains";

const columns: TableColumn[] = [
  { name: "price", type: "number" },
  { name: "count", type: "number" },
  { name: "cost", type: "formula", result: "number", program: app("multiply", ref("price"), ref("count")) },
  { name: "each", type: "formula", result: "number", program: app("divide", ref("cost"), ref("count")) },
];
const values = [{ price: 2, count: 10 }, { price: 5, count: 30 }];
const { rows } = tableCells(columns, values, { domains: [NumDomain] });
const totals = tableTotals(columns, values.map((row, i) => ({ values: row, formulas: rows[i] })), { domains: [NumDomain] });

rows[1];        // => { cost: { value: 150 }, each: { value: 5 } }
totals["cost"]; // => { kind: "sum", value: 170 }
totals["each"]; // => { kind: "rate", value: 4.25 }
```

A formula column can have a function `check`. It gets each value that fits the type of the column, and it gives the reason that the value is not good. The cell then has the error `#VALUE!` with this reason, and it does not count in a total. `withColumns(program, column)` gives another node for each reference to a column, for example for a new name of a column.

The rules are in [the specification](https://github.com/metrograph-labs/vex/blob/main/spec/README.md#14-the-table-entry).

## The kernel of coeval

coeval is the core of Vex (decision D13 of coeval). `VEX_WORLD` gives the contract of each kind of a document as data: the shape of its parts, the data of its fields and its names. The static kit of the kernel checks each document by these contracts before `fromDocument` reads it. `deps` finds the reads with the static kit too.

The kernel is also the reference tier of Vex. `kernelPlan` evaluates the document of a program with `vexMachine`, and the interpreter and the compiler give its results. `reference` reads the document with the reference interpreter of the kernel, and `agree` compares the tiers.

```ts doctest
import { app, kernelPlan, ref, space } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";

const plan = kernelPlan(app("add", ref("n"), ref("n")), { domains: [NumDomain] });
plan.run({ space: space.array([{ n: 2 }]), origin: "0" }); // => { ok: true, value: 4 }
```

Vex keeps what is its own: the typed domains, the spaces, the moves and the axes, the closure compiler, the loop compiler and the sheets.

## Speed

A program of this package runs in the interpreter (tier 1). In CI, the interpreter takes approximately 17 to 21 times the time of hand-written loops for the nearest other box. For a step of the Game of Life, it takes approximately 38 to 41 times.

For speed, compile the program with [`@mark1russell7/vex-compiler`](https://www.npmjs.com/package/@mark1russell7/vex-compiler). Its tier 2 takes 1.2 to 1.7 times the time of the same loops, with the results of the interpreter. The speed gates in `packages/core/bench/gate.ts` and `packages/compiler/bench/gate.ts` give each limit and the runs that set it.

## Related packages

- [`@mark1russell7/vex-domains`](https://www.npmjs.com/package/@mark1russell7/vex-domains): 2D vectors, colors, angles, numbers and booleans
- [`@mark1russell7/vex-testkit`](https://www.npmjs.com/package/@mark1russell7/vex-testkit): property tests for the laws of your domains
- [`@mark1russell7/vex-compiler`](https://www.npmjs.com/package/@mark1russell7/vex-compiler): generated JavaScript for your programs, with the results of the interpreter

## License

MIT

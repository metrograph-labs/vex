# @mark1russell7/vex-compiler

[![npm](https://img.shields.io/npm/v/@mark1russell7/vex-compiler)](https://www.npmjs.com/package/@mark1russell7/vex-compiler) [![license](https://img.shields.io/npm/l/@mark1russell7/vex-compiler)](https://github.com/metrograph-labs/vex/blob/main/LICENSE)

The compiler of [Vex](https://metrograph-labs.github.io/vex/), the typed spreadsheet formulas over TypeScript objects. It turns a Vex program into JavaScript source, and the result of each run is the result of the interpreter.

## Install

```sh
npm install @mark1russell7/vex @mark1russell7/vex-compiler
```

## Example

The distance from each box to the nearest other box. `tiered` gives a program with the interface of `compile`.

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { tiered } from "@mark1russell7/vex-compiler";
import { Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const root = vex(Vec2Domain).over(space.record({ A: { position: new Vec2(0, 0) }, B: { position: new Vec2(3, 4) } }));
const nearest = root.from("position").others((e) => e._.subtract("position")._.length()).min();
const program = tiered(nearest.program, { domains: [Vec2Domain] });
program.tier; // => 2
program.run({ space: root.space, origin: "A" }); // => { ok: true, value: 5 }
```

## The tiers

| Tier | What | When |
|---|---|---|
| 1 | The closure compiler of the core (`compile`) | The fallback, each trace, and each page without `new Function` |
| 2 | Generated JavaScript, made with `new Function` | Each other run |

The generated code expects the usual case. A check guards each fact that it expects: each field exists, each value has the expected kind, and no op fails. When a check fails, tier 1 does that run again. Thus each error value comes from the interpreter, with its message and its location.

A list op skips an error item, as the interpreter does, and `ifError` gives its second argument. These cases stay in tier 2.

`program.stats` counts the runs and the fallbacks. `program.reason` tells why a program has no generated code.

## Tier 2 by default

One import gives tier 2 to each program of `@mark1russell7/vex`. `compile`, `evaluate`, the builder and `SheetRun` then use it, and your other code stays the same.

```ts
import "@mark1russell7/vex-compiler/default";
```

A program starts in tier 1, and it loads tier 2 after 64 runs. It goes back to tier 1 when most of its runs in tier 2 are fallbacks. To set the count of runs, or to see the tier of each program, call `installTier2`:

```ts
import { installTier2 } from "@mark1russell7/vex-compiler";

const stop = installTier2({ after: 10, onTier: (program) => console.log(program.tier, program.reason) });
```

`stop()` puts the earlier compiler back. The two packages must use the same copy of `@mark1russell7/vex`. Do not use the import on a page with a content security policy that forbids `new Function`.

## The same results

Property P17 compares `tiered` with `evaluate` on random programs, random spaces and the programs of the builder. The property also measures the share of the values that tier 2 gives. Thus a fallback cannot hide a gap.

These cases operate in tier 1:

- An `each` with an error item, because generated code makes no error values.
- `errors` of an array with a hole, and the axis `list` over an error item. A list op on a list value or an array and the axis `list` are in tier 2.
- An error of an extension, and each exception that is not an error of an op.

A program keeps the value of each node that depends only on the space, for each space (COMPILE.MEMO). Thus a run at each key of a space computes such a node once, for example a total of a column. A node that reads the origin only through a few values, its keys, has an entry for each value of its keys (COMPILE.GROUP). Thus "the largest width in the column of the origin" evaluates once for each column. A space does not change, so the values stay correct.

The compiler reads the op tables of the domains when it loads a program. A program keeps the method of each op site for the next receiver. A property read of the receiver must give the same function, so a getter that gives the method is not a method.

## Safety

The source has no name and no literal of the program. It reads each one from a list of constants, by its index. The same program always gives the same source.

## API

| Function | What it does |
|---|---|
| `tiered(expr, options)` | A program of tier 2 if it can, and else of tier 1 |
| `tieredExpr(expr, options)` | `tiered` without the reader of documents, for a small bundle (DOC.EXPR) |
| `installTier2(options)` | Tier 2 for each program of the core. It gives a function that puts the earlier compiler back. |
| `generate(expr, options)` | The loop IR and the source of a program for the options, or the reason that it has none |
| `load(generated)` | The function of tier 2. It gives the value, or `FALLBACK`. |
| `emitModule(expr, options)` | The source of a standalone ES module of a program over an array, a tree, a graph or named records, or the reason that it has none |
| `emitModuleTypes(options)` | The declaration file (`.d.ts`) of the module that `emitModule` prints with the same options |
| `emitSheetModule(columns, options)` | The source of a standalone ES module of the formula columns of a sheet, with the results of `SheetRun` |

`tiered`, `generate` and `emitModule` take an expression or a document of coeval, as `toDocument` of `@mark1russell7/vex` gives it.

### The options of a module

`emitModule`, `emitModuleTypes` and `emitSheetModule` come from the entry `@mark1russell7/vex-compiler/module`. This entry loads a parser, and the root entry does not. They take these options:

| Option | What it does |
|---|---|
| `schema` | The kinds of the fields of the records and of the variables. A field can have a `ListKind`. The list `optional` names the fields that a record can be without. |
| `domains` | The domains of the ops of the program |
| `name` | The name of the function of the module. The default is `run`. |
| `space` | `"array"`, `"tree"`, `"graph"` or `"record"`. The default is `"array"`. A module of a sheet does not take `"record"`. |
| `fuse` | `false` prints the code without the fusion of the list ops. The default is `true`. |
| `faults` | `throw` lets a fault of the printed code leave the run. An exception of a function of a domain stays an error of Vex. The default is `value`, which gives an error of Vex for each exception. |
| `lists` | `"envelope"` gives each list of the input and of the result as a `vex.list`. `"plain"` gives plain arrays of the values, with `VEX_ERROR` for an error item. The default is `"envelope"`. |
| `input` | `"trust"` prints no check of the records and the variables. The caller then promises that they keep the schema and that no list has an error item. The default is `"check"`. |
| `keys` | `true` makes the run take the keys of its records as its last argument. The default is `false`. |

`emitSheetModule` also takes `cells`, `kinds` and `budget`.

With `fuse`, a value that does not depend on the key is one `vex.list` at each key, and this object is frozen. Each other `vex.list` of a result is not frozen.

With `lists: "plain"`, the key of an item of the input is the text of its position, and the result has no keys. A list in a record or in an argument of an op stays a `vex.list`.

With `space: "record"`, the run takes an object of records by key, and it gives an object with the value of each key. The move `key` finds a record by its name. Such a space has no offset and no axis `window`.

A read of an absent optional field gives the error of Vex, as in the interpreter. An absent field has no value, `undefined` or `null`. A value of another kind throws a `VexContractError`. In the types of `emitModuleTypes`, an optional field has a `?`.

With `keys: true`, the last argument of the run is an array with one different text for each record. `get`, `without`, each `vex.list` and the move `key` use these texts. A program that reads no key of a record keeps its text, so the option costs no bytes there. In an array space, a program that reads a key has no offset and no axis `window`.

## Speed

The speed gate compares tier 2 with hand-written loops. Lower is better. The tier 2 values come from 53 CI jobs on Node.js 26.13.1, from 2026-11-12 to 2026-11-14. The tier 1 values come from 5 CI jobs on 2026-10-30. The values of the shapes module come from 13 CI jobs on Node.js 26.15.0, from 2026-12-29 to 2026-12-31.

| Program | Tier 2 / loops | Tier 1 / loops |
|---|---|---|
| The nearest other box, at each of 60 keys | 1.32 to 1.63 | 16.6 to 21.2 |
| One step of the Game of Life, 16 by 16 | 1.08 to 1.22 | 38.0 to 40.6 |
| A tree module, 1000 nodes | 0.49 to 0.59 | |
| The shapes module of ireko, 1111 nodes | 1.02 to 1.16 | |
| The shapes module of ireko with plain lists, 1111 nodes | 0.67 to 0.73 | |
| The radial module of ireko, 12 children, linked | 1.71 to 1.85 | |
| The radial module of ireko, 60 children, nested | 1.67 to 1.84 | |

`bench/gate.ts` gives the limits and the runs that set them. The plan of the compiler is in [`docs/COMPILER.md`](https://github.com/metrograph-labs/vex/blob/main/docs/COMPILER.md).

## License

MIT

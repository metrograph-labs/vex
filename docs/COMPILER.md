# The Vex compiler: architecture and plan

*Written: 2026-10-13. Status: accepted, phase C1 done. §11 gives the decisions of the owner, and §13 gives the record.*

## 1. The idea

An interpreter and a compiler apply the same semantics at different times. `evaluate` applies them at the time of the run and gives values. A compiler applies them before the run and gives code. Thus a compiler is the interpreter, specialized to one program.

Vex already has many functions over one IR: `evaluate`, `explain`, `deps`, `serialize` and `toVexChain`. The compiler is one more of these functions, and its output is code. The interpreter stays the reference of the semantics. The compiler is correct when it gives the result of the interpreter for each program.

The reason is speed. The closure compiler of today (`compile`) is 17 to 78 times slower than hand-written loops. The time goes into result objects, the search for the domain of each value, the check of each argument, and a list for each axis.

A spike on the program "the nearest other box" (60 boxes) measured this:

| Path | Time of one run | Ratio to the loops |
|---|---|---|
| Hand-written loops | 87.7 µs | 1 |
| The closure compiler of today | 6831 µs | 78 |
| Generated code that calls the ops directly | 87.7 µs | 1.00 |
| Generated code with the arithmetic in local numbers | 49.5 µs | 0.56 |

Generated code is as fast as the loops, or faster, because it makes no objects.

The main user is ireko: its layout strategies become Vex programs, and its build compiles them to plain JavaScript (§6).

## 2. The architecture

```
front ends: the builder, the formulas, the text language, JSON
   ↓
the Vex IR (the semantics; the interpreter is the reference)
   ↓ analysis: the kind of each value, what depends on the origin, the cost
the typed IR (each op resolved to its domain)
   ↓ lowering: an axis becomes a loop, a reduction becomes a running value
the loop IR (with checks that send an evaluation back to the interpreter)
   ↓ back ends
   ├─ JavaScript closures: the compile of today, without eval, on each page
   ├─ JavaScript source: at run time with `new Function`, or at build time as a module
   └─ later: shaders for large grids, SQL for sheets in a database
```

Each stage is a function of the stage before it. A back end reads only the loop IR, so a new back end needs no change of the analysis or of the lowering.

### 2.1 The tiers

At run time, a program operates in one of three tiers:

| Tier | What | Where |
|---|---|---|
| 0 | The interpreter | Each page. Only this tier gives a trace (`explain`). |
| 1 | The closure compiler (`compile` of today) | Each page, also a page that does not permit `eval` |
| 2 | Generated JavaScript | A page that permits `new Function`, and each build |

A tier-2 program is specialized to the kinds of values that it expects. A check that fails gives the error of the interpreter. Tier 1 gives the few results that tier 2 cannot give (§4.1).

A build is tier 2 with declared kinds in place of observed kinds. Thus the run-time compiler and the build-time compiler are one design.

### 2.2 Tier 2 by default (COMPILE.DEFAULT)

The core has one runtime dependency, and it does not import the compiler. Thus the core cannot start tier 2 itself. Three designs were possible:

| Design | Result |
|---|---|
| The core depends on the compiler | Refused. The core gets a dependency, and each page loads the compiler. |
| The compiler moves into the core | Refused. Each page loads the compiler, also a page that does not permit `new Function`. |
| The core has a place for one default compiler | Accepted. The core gets no dependency, and a host adds tier 2 with one import. |

```ts
import "@mark1russell7/vex-compiler/default";
```

After this import, `compile`, `evaluate`, the builder and `SheetRun` use tier 2. No other code of the host changes. A host that needs options calls `installTier2({ after, onTier })` of the root entry. `onTier` gets each program that loads tier 2 or goes back, with its tier and its reason. Thus a host can count the programs that stay in tier 1, by reason.

**When a program loads tier 2 (COMPILE.ADAPT).** The load of tier 2 costs 4 to 30 times the load of tier 1. A program that runs one time does not pay this back. Thus a program starts in tier 1, and it loads tier 2 after 64 runs (`DEFAULT_AFTER`). A local read of 2026-12-22 gave the runs that pay back the load, for 26 programs of the pilots and of the corpus:

| Quantile of the programs | Runs that pay back the load |
|---|---|
| 10 % | 6 |
| 25 % | 25 |
| 50 % | 88 |
| 75 % | 414 |
| 90 % | 6912 |

Two of the programs do not pay back the load. The computer had other work during this read, so the figures are approximate. The value 64 is near the median.

A program goes back to tier 1 when tier 2 gives no result for most of its runs. The rule needs 16 fallbacks, so a few bad records at the start do not stop tier 2.

**Limits of the default path:**

- The core and the compiler must use the same copy of `@mark1russell7/vex`. A second copy has its own place for a compiler, so its programs stay in tier 1.
- A page with a content security policy that forbids `new Function` stays in tier 1. Each program that gets to the load makes one report of the policy. Such a page does not import the entry.
- A run with a trace uses tier 1 (COMPILE.TRACE). A run with the option `maxWork` uses tier 1 too (WORK.TIERS). Neither run counts toward the load.

The speed gate has a case for the default path (COMPILE.DEFAULT.SPEED). It compares `evaluate` after the load with tier 1, and its limit is 0.25. The record of the share (§10.1) has the runs that tier 2 finishes on the default path.

## 3. The stages

### 3.1 The Vex IR

The IR does not change for the compiler. The front ends, the spec and the interpreter stay as they are. A construct that the compiler does not know makes the program run in tier 1.

### 3.2 Analysis: the typed IR

The IR has no types. The analysis gives each node a **kind**:

- `number`, `boolean`, `string`
- `domain(D)`: a value whose first accepting domain is `D`, for example `domain(Vec2)`
- `list(K)`: the list of an axis, with items of the kind `K`
- `record(fields)`: a record with a kind for each field
- `unknown`: a value of any kind

The kinds come from three sources:

1. A **schema** of the records of the space, with a kind for each field. The formula language and ireko know their schemas.
2. Declared kinds of variables.
3. **Observed** kinds: at run time, a program can start in tier 1 and record the kinds of its values. Then tier 2 compiles for those kinds.

The analysis resolves each op with the rule of the interpreter. The op belongs to the first domain that accepts the receiver and has the op, and else to a free function. An op spec can give the kind of its result in a new optional field `returns`. Without `returns`, the result has the kind `unknown`. A node of the kind `unknown` uses the dispatch of the interpreter at run time, so it is correct but slower.

The analysis also finds the nodes that do not depend on the origin (§7.2), and it estimates the cost of each node.

Phase C1 has no static kinds. Each op site of the runtime keeps the facts of its last receiver instead (§13). The kinds and `returns` move to phase C2.

### 3.3 Lowering: the loop IR

The loop IR is a small language of statements:

- locals, and assignments to locals
- a loop over the targets of an axis, in the order of the axis
- a running value for a reduction: a count, a sum, a minimum
- a direct call of an op function, or a primitive operation on numbers
- a read of a field of a record, by the index of a constant
- a check, with the reason that it fails, and the site of its error (§4.1.1)
- a return

The lowering joins an axis and its reduction into one loop, so it makes no list. A list exists only when the program gives a list. A move of an address becomes a call of a space function of the core (`applyMove`, `axisTargets`). In an array space or a grid, it becomes a computed index.

### 3.4 The back ends

- **JavaScript closures.** Tier 1 stays the `compile` of today. It does not read the loop IR at first. Later, a closure back end of the loop IR can replace it.
- **JavaScript source.** A printer gives the source of a function from the loop IR. At run time, `new Function` makes the function. At build time, the source goes into an ES module (§6).
- **Later back ends.** A shader back end for large grids (the Game of Life on a GPU), and an SQL back end for sheets over a database.

## 4. Exact semantics

### 4.1 Checks and the fallback

The generated code expects the usual case: each field exists, each value has its expected kind, each number is finite, and no op fails. A check guards each of these facts. A failed check ends the program with the error of the interpreter (§4.1.1). Where tier 2 cannot give the result, the generated function gives the value `FALLBACK`. Then the same evaluation runs again in tier 1, and its result is the result.

A failed check ends the program only where the error is the result. In three contexts, the error is not the result:

- In an item of a list op, the error makes an error item. The list op skips it, and with the option `strict`, the list op fails.
- In the first argument of `ifError`, the error gives the second argument.
- In a binding of `let`, the error is an error only where the body reads the name. A flag tells each read.

An exception in an op is the error `#CALC!` of that op, so it follows the same rules. A full call stack (`#DEPTH!`) always stops the program, because no list op and no `ifError` hides it.

An error of an extension follows the same rules (COMPILE.EXT). An extension without a handler and an exception of a handler are errors too. For `#DEPTH!` of an extension, the runtime throws, so tier 1 gives the result. Thus the interpreter and tier 2 have the same rule for an extension and for an op.

Example: `IFERROR(row(-1).closing, 792)` reads a row that does not exist. The cell extension gives `#REF!`, and tier 2 gives 792.

This is the general rule. An error that the program cannot catch wins over each error that it can catch, in each order of the parts. `#DEPTH!` and an exception that stops the program are such errors. Thus the order of evaluation does not change the result. A full call stack in an op is not in this rule, because it depends on the size of the stack.

A failure jumps to the end of its block, but the interpreter still evaluates some later parts. An extension in such a part can give `#DEPTH!`, and then `#DEPTH!` is the result. Before this change, tier 2 gave 0 for `ifError(add(missing, depth), 0)`, where the extension `depth` gives `#DEPTH!` (V-066). Thus where the program catches an error, two rules keep the result of the interpreter:

- **The later arguments.** The interpreter evaluates each argument of an op and each field of a record, also after an error (`#all`). Each argument before the last argument that can use an extension gets a block of its own. A check after the arguments reads the flags.
- **The later items.** The interpreter makes each item of a list before the list op. A failure of the op stops the loop, for example the first error item with `strict`. If the list can use an extension, such a failure stops the program. A failure of the other arguments of the op also stops it. Then tier 1 gives the result.

A function call can use an extension in the body of its function, or in the body of a function of that body.

### 4.1.1 The error results of tier 2

Tier 2 gives the error result of a program itself (COMPILE.ERRORS). The value path does not change: it has no new check, no new flag and no new allocation. Only the failure path has new code.

**The lazy error.** A failed check keeps a small record: its site, the origin, the focus and the runtime operands. The site is a constant of the program. A function of the runtime that fails also records its detail in two variables. The detail is the thrown value, the result that failed its checks, or a foreign error. A record has no text. When the program ends with a lazy error, `take` of the runtime makes the error of the interpreter from it (`materialize`). This step uses the error texts of the core (`errorText`, `errorAt`). So the two tiers have one copy of each message.

The signal stays `FALLBACK`. The generated code puts the lazy error in a slot of the runtime, and it gives `FALLBACK`. `tiered` then reads the slot. An empty slot sends the run to tier 1. An exception also gives `FALLBACK` with an empty slot. Thus `load` keeps its contract.

**A context that drops the error.** An item of a list op and the first argument of `ifError` drop the error, so their checks keep nothing. A binding of `let` keeps its error in the local of its value. Only a failure writes there, and a read of the name tests the flag of the binding.

**A request for tier 1.** A failed check tells one of two things. An error of the program is a failure of the block, so a context that drops the error catches it. A request for tier 1 is no error, so no context can catch it. Such a check has the failure `STOP` in each block (`#decide`). V-071 records the defect of the first design: an empty `reduce` was a check of the first kind, so `ifError(reduce(empty, "add"), -1)` gave -1.

**`#ARGS`.** The interpreter evaluates each argument, also after an error (`#all`). Two errors give `#ARGS`. The value path has no flags for this. Each argument has a block for its failure, and the code after this block is a copy of the next argument that can fail. Thus a failure jumps to the copies of the later arguments, and each argument evaluates once. The order of evaluation is the order of the interpreter, and no extension runs twice.

A copy can read flags, because the value path does not read a copy (`#collect`). So a node in a copy adds no other copy. The size of the code grows with the depth of the failing nodes, not with the number of their paths. `MAX_COPIED` limits the nodes of the copies. Past the limit, a node with two arguments that can fail keeps no error, and tier 1 gives its result. `MAX_CHAINED` limits the arguments of a chain in the same way, because each argument that can fail adds a level of blocks.

**The memo.** An entry of the memo holds a value or the mark of a failure. The error depends on the position and on the child nodes, so the entry has no error. After a read of a failed entry, where the context keeps the error, a copy of the node evaluates at this position. A node of the memo uses no extension, so this has no effect. The value path reads one flag, as before.

**What stays with tier 1.** These results still use `FALLBACK`:

- `#DEPTH!` of an extension and a full call stack, by the rule above.
- An `each` with an error item, because generated code makes no error item.
- The axis `list` over a list with an error item, or over an array with a hole (the paragraph "The axis list").
- An error of an item that a list op on a list value gives with `strict`, and `#DEPTH!` of such an op (the next paragraph).
- `errors` of an array with a hole, because its values have the position of the call (COMPILE.LIST.ARRAY).
- A failed kind check of a schema, because it is no error of the interpreter.
- `reduce` on an empty list, where the result can be the identity of the op. A call cannot give an identity if its op has a literal name, the call has no options, and the identities are not exactly one. For such a call, the check is an error of the program, and a context can drop it.
- A failed test of a data limit, where a test can use an extension. The interpreter evaluates each test, so `#DEPTH!` of a later test comes first.
- An op that fails in a list op, where the list can use an extension or the option `strict` is set. The interpreter makes each item first, so an earlier error item or `#DEPTH!` can come first.
- A failed argument of a list op after its list, because the interpreter evaluates the list first.
- An exception of a getter of a record.
- A node with two failed arguments past `MAX_COPIED`.
- A data limit that is not valid, because its error keeps its cause (ITERATE.LIMIT.ERROR).

**Lists as values.** A list op on an `each` is one loop (`count`, `sum`, `mean`, `min`, `max`, `any`, `all`, `none`, `first`, `values`, `keys`, `errors` and `reduce`). Each other list op, and each list op on another list or on an array, is a call of the site of the op. There, `generic` of the runtime calls `listOps` of the core, which is the code of the interpreter (LIST.OPS, COMPILE.LIST.VALUE, COMPILE.LIST.ARRAY). No second copy of the list ops exists. Thus the value of a list op is the value of the interpreter, for each list.

The rules of a failure:

- An error of the op has the marker path of the runtime. The runtime keeps the error in the record of the failure, and `materialize` gives it the path and the position of the site. So `ifError`, a binding, `#ARGS` and a list op around the site take it as the error of an op.
- A hole of an array is an error item with the marker path, so `strict` gives an error of the op at the site. Only `errors` makes such an item a value, and a site has no position for that value. So `errors` of an array with a hole throws, and tier 1 gives the result.
- `#DEPTH!` throws, and tier 1 gives the result. So the V-066 and V-067 rule holds: the program cannot catch it, and it wins over each other error, in each order of the arguments. The order in the interpreter is in `goodItems`, which the runtime shares.
- An error of an item has another path. It comes from a list of the input with `strict`. It throws too, and tier 1 gives the result.

**The axis list.** Each loop over the axis `list` has the statements of each other loop, with these changes (COMPILE.LIST.AXIS). A data limit is such a loop too, and it counts the targets. Its failures are plain, so tier 1 gives the error of the limit.

- The address evaluates first. Then the list evaluates at the key of the address.
- The runtime function `items` gives the keys, the values and the positions of the items. A value that is not a list gives `FALLBACK`, and the site `listAxis` gives the error, so `ifError` takes it.
- An error item throws, and tier 1 gives the result. The error item can also be under a false test or after the first item, and tier 2 gives no second copy of these rules.
- A key of a list has no index in the space, and it can be outside the space. So the record of a target comes from `get`, not from the array of the records.
- The names `as` are in the scope of the body or the step only. A test of `where` does not see them.
- An array is a list, so the positions are its keys. A hole of an array is an error item.

**A list with an error item.** Generated code makes no error item, because `each` stops the program at one. A list with an error item can only come from the input: a variable, a field or a literal. Tier 2 does not read its items. It gives the list to a list op, and the code of the interpreter skips the error items. Thus such a list stays on the value path, and the shared code is the proof that the result is the same. The differential test `list-values.test.ts` checks it, also with `#DEPTH!` items.

### 4.2 The same bits

A result of tier 2 must have the same bits as the result of the interpreter. ireko compares its layouts byte for byte.

A copy of the arithmetic of an op can change the bits. For example, the length of a vector is `Math.hypot(x, y)`. The spike used `Math.sqrt(x * x + y * y)`. These two differ for 38 % of random vectors.

Thus phase 1 calls the op functions themselves, and copies no arithmetic. Phase 2 inlines arithmetic only from one source: each inline form and its op function come from the same definition (§7.1).

### 4.3 Traces

Generated code makes no trace. `explain` always operates in tier 0, so the question "why is this box here" always has an answer.

### 4.4 Standalone modules

#### The bytes of a committed module (COMPILE.MODULE.BYTES)

A repository can commit a printed module. The committed file then equals its print byte for byte, or the file is not the program that the repository names. The reusable workflow `.github/workflows/module-bytes.yml` takes a commit of vex, prints each module from that commit and compares the bytes with `packages/pilots/scripts/module-bytes.ts`. The commit is the pin: to print a module again, change the commit and start the script with `--write`. A change of the compiler thus reaches a committed file only by a change of the pin. The gate runs on each runner, because the print does not depend on the runner (COMPILE.MODULE.TEXT).

A pin that stays in one place proves only that the files match an old compiler. A repository with committed modules has no dependency on the compiler, so a release does not move the pin. Thus a repository uses the workflow two times. The check of a pull request takes the pin, and its result depends only on that pull request. A daily run takes the word `latest` and prints from the last release. That run fails only when a release changes the output of a module, so a release with the same output gives no alarm. The repository then moves the pin and prints the files again.

The file `packages/pilots/src/ireko-prints.json` keeps the sha256 of the build print of each module (COMPILE.MODULE.BYTES.HASH). A reader hashes the bytes of a committed file and compares the two hashes, with no run of Vex. A change of the compiler that changes a print must also write this file again with `node packages/pilots/scripts/ireko-prints.ts --write`. The test `ireko-prints.test.ts` fails until the file has the new hashes.

#### The text of a copied function (COMPILE.MODULE.TEXT)

A module copies the functions of its domains. JavaScript gives the text of a function, and that text depends on the program that loaded the function. A runner that only removes types keeps the spaces of the types and the parentheses of the source. A runner that compiles can drop parentheses, change a quote and add a call that names a function. Without a rule, two runners print two programs.

The function `functionText` parses the text with `acorn` and prints the tree with `astring`. Each string has double quotes, each number has its decimal form, and the call `__name` of `tsx` goes. Equal trees give equal bytes. A text that is not one expression stays as it is, and the module refuses that copy.

The parser is a runtime dependency, because the option `domains` takes a domain of the caller, and that function exists only at run time. The printer has its own entry, `@mark1russell7/vex-compiler/module`. The root entry does not load the parser, so a program that only runs tiers has no cost.

The test `packages/pilots/src/runner-text.test.ts` prints each module of ireko with Node, with `tsx` and in Vitest, and compares the bytes. The test also has the case `(a && b) || c`, because a formatter keeps these parentheses and `tsx` removes them.

##### A function that reads only its parameters (COMPILE.MODULE.TEXT.CLOSED)

A copy must give the values of its function. So a print runs the function and its copy for each list of samples. An op with four numbers has 2401 lists, and these lists took 3 ms of the print of `shape`.

A function can read only its parameters, their fields, numbers and the words `true`, `false` and `null`. Then its text shows that a copy is the same function. The function `readsOnlyParams` reads the text for this. Such a function runs for `3 × n` lists at most, where `n` is the count of samples of the longest list. Each sample is in one list or more. Two parameters beside each other get samples at the same place, one place apart and two places apart. So a copy with two names in the wrong order gives another value. An op with four numbers runs for 21 lists. A text with another word, a string, a choice, a division or a function inside it keeps all the lists.

#### The growth of a print (COMPILE.GROWTH)

A key of a place holds what each read of an expression means at that place. A table in `scope-key.ts` walks each expression once. It keeps the form of the expression: the number of its structure and a shared list of its reads. A key at a new place reads that list, so its cost is linear in the reads and the binders of the expression.

A form depends on the map `keys` of the nodes of the memo, so the table keeps the forms for each content of that map. The table seals such a map at its first read. A change after that read is a refusal with a reason, and it does not give a wrong key. The other maps of a scope have no copy in the table, because each key reads them as they stand. The tests of `scope-key.test.ts` change a map after a read and show both results.

The gate `bench/growth.ts` runs in the speed gate. It compiles 13 shapes at two legal sizes, each in five fresh processes, as programs from JSON. It reads the exponent of the time and of the bytes against the places. An exponent does not depend on the CPU model. A ratio at one size does not find a return to a quadratic pass.

**The time reads pairs (COMPILE.GROWTH.NOISE).** A pair is process `i` of the small size and process `i` of the large size. The order of the two sizes turns at each pair. Thus a runner that slows down during the read moves both times of a pair. The rule `growthVerdict` of `@mark1russell7/rigor-bench` gives an interval of the growth of the pairs:

- An interval under the limit passes. An interval over the limit fails the gate.
- An interval that holds the limit reads five more pairs, and the rule decides again on all the pairs.
- When the interval still holds the limit, the row says `no read` and the gate writes a warning annotation. A no read does not fail the gate, and it is not a pass.

The row prints the exponent of the median growth of the pairs and its interval. In job 3 of CI run `43632190156`, the small size of `wideorigin` had one slow process. Its exponent of the medians was 1.11, over the limit of 1.1. The other four jobs of that run read 0.96 to 0.98. The pairs of that read give `1.08 (0.98 to 1.16 in 5 pairs)`. That interval holds the limit, so the rule gives no read.

The key lists of `origin` are a limit of the output. Each node of the memo prints a list with one entry for each level around it. So the text of the shape `origin` is quadratic in its levels. The largest legal program has 166 levels and 248,611 bytes. A smaller text needs a change of the bytes of each module. The shapes `origin` and `wideorigin` have their own limits of bytes in `test/growth.ts`, at their measured slopes, so a worse text fails.

A test of the shapes prints the largest size with no gate, because the gate of the keys takes most of its time there. The workflow `growth-gates.yml` holds that size each week and in each pull request. The gate of the keys and the gate of names read each shape. A row gives the time of each part.

The limit of the time exponent is 1.1, and the shape `origin` has its own limit of 1.25. Five reads of CI (run 41912930573) give these limits: the worst read of the shapes plus the largest spread of a shape, 0.12. The worst read is 0.98 for `wideorigin` and 1.13 for `origin`. The time of `origin` follows its text.

**The measure job that stopped on 2026-11-04.** A job of a branch measured the share of the keys in the time of the property tests. It stopped after 49 minutes with no log and no step result (run 41895713690, job 126804531241). GitHub gives this annotation: "The hosted runner lost communication with the server."

The work of the job is not the probable cause:

- The seed was fixed, and the other jobs of the same work ended in 3 to 11 minutes.
- The peak memory of the same work was 1.4 to 1.7 GB on the tree `4e3c1af`. The runner has 16 GB.
- A Node process that uses too much memory stops at the limit of its own heap, and the job then has a log.

So the probable cause is the loss of the machine by the host. The job has no record of its memory, so this is an inference and not a proof. A step with a time limit of 30 minutes and a record of the memory came with `745fcf5e`. The job did not become a part of this repository.

#### The size of the source of tier 2 (COMPILE.SOURCE.SIZE)

Tier 2 gives a string of JavaScript to `new Function`. A line of that string has no indent, so the block nesting of a line does not change its size. The golden files read the form with an indent, `printJs(p, facts, true)`. A property test holds that the two forms differ only in the spaces at the start of a line.

The lowering keeps a map of the functions of a scope, and `#mayExt` keeps one answer for each map. A let with no function keeps the map, so those answers stay. A let that binds a function makes a new map, so a chain of those lets walks its expression again at each catch.

The gate `bench/growth.ts` reads the time and the bytes of tier 2 for each shape. It starts `generate` and `load` in five fresh processes for each size.

**The bytes hold.** A row prints the count of processes with its bytes. The bytes limit of a shape is the exponent of CI run `42021404905`, with 2.5 % more bytes at the large size, rounded up. So the limit is 2.50 % to 2.71 % over that read at the large size. The gate also reads each row with 5 % more bytes at the large size, and it fails if the limit does not find that. The script `scripts/gate-flip.ts` starts the same fault in a child, and a clean copy passes. A row with different bytes in its processes is report only on its bytes, and the gate names that row. The exponent reads a slope: the same rise at both sizes does not move it.

**The time holds.** The gate holds the time exponent of `generate` and of `load` for each shape. The limits come from the recorded reads in `test/growth-reads.json`. They are 97 CI jobs of the speed gate from 2026-11-25 to 2026-12-22, on at least five CPU models. A limit is the worst recorded read plus 0.05, and at most the general limit of 1.25. This table gives the median and the worst read of each part, with its limit.

| Shape | `generate`: median, worst | Limit | `load`: median, worst | Limit |
|---|---|---|---|---|
| `plain` | 0.78, 0.82 | 0.87 | 0.92, 1.04 | 1.10 |
| `constant` | 0.88, 0.93 | 0.98 | 1.06, 1.10 | 1.16 |
| `loop` | 0.91, 0.97 | 1.03 | 1.06, 1.10 | 1.16 |
| `chain` | 0.80, 0.86 | 0.91 | 0.95, 1.00 | 1.06 |
| `wide` | 0.93, 0.98 | 1.03 | 0.93, 0.95 | 1.00 |
| `loopchain` | 0.79, 0.85 | 0.91 | 1.15, 1.24 | 1.25 |
| `wideloop` | 0.80, 0.91 | 0.97 | 1.38, 1.43 | 1.25 |
| `letchain` | 0.90, 0.96 | 1.02 | 0.81, 0.92 | 0.97 |
| `letloop` | 0.94, 1.01 | 1.07 | 1.00, 1.08 | 1.14 |
| `constlet` | 1.00, 1.04 | 1.10 | 1.04, 1.07 | 1.13 |
| `readchain` | 0.96, 1.07 | 1.12 | 1.07, 1.15 | 1.20 |
| `origin` | 1.33, 1.44 | 1.25 | 2.32, 2.42 | 1.25 |
| `wideorigin` | 1.01, 1.05 | 1.10 | 1.29, 1.43 | 1.25 |

An earlier rule held a time only when its small median was over 100 ms. The nesting limit does not let some shapes reach that time: `chain` loads in 13 ms at its largest size. The recorded reads give the noise of each shape directly, so a small time needs no floor. A replay of the 97 jobs gives no fault in 2,522 reads, and 31 of them have no read. With a rise of 0.2 in each exponent, 1,991 reads are faults, and 494 have no read.

**A node in a loop has a function (COMPILE.SOURCE.DEPTH).** The recorded reads of `wideloop`, `origin` and `wideorigin` over 1.25 come from an earlier form of the source. In that form, each level was one loop inside the loop of the level around it. So the block depth grew with the levels, and `new Function` takes the lines times that depth. Each level of `origin` also copied each key of the level around it.

At this time, the code of a memo node in a loop is a function `m0`, `m1` and so on, next to the function `vex`:

- The code around the node reads the memo, and it calls the function only when the memo has no entry. So the depth of the blocks is the same for each number of levels.
- A function has one parameter with the values and the flags of its keys. It reads only the keys that its code uses. The keys of the next level are a `slice` of that parameter, so the text of the keys is linear.
- A failure path copies a node without its memo. The copy calls the same function when the function reads only the space and its keys. So a copy of nested loops has a constant depth too.
- A node outside each loop keeps its code in place.

The largest text of `origin` went from 4.8 MB to 0.45 MB, and the text of `wideloop` went from 8.3 MB to 4.1 MB. The bytes exponents are 1.030 and 1.003. Tests hold the depth and the bytes, and a property compares nested programs with the interpreter.

Five CI reads of run `51570439251` on 4 CPU models have the new source, with Node.js v26.15.0. This table gives the exponents of the shapes that had a worst read near or over the general limit. All reads of the 13 shapes pass.

| Shape | `generate`: median, worst | `load`: median, worst | `load` before: median, worst |
|---|---|---|---|
| `loopchain` | 0.66, 0.69 | 0.73, 0.82 | 1.15, 1.24 |
| `wideloop` | 0.70, 0.75 | 0.97, 0.98 | 1.38, 1.43 |
| `origin` | 0.98, 1.06 | 0.83, 0.87 | 2.32, 2.42 |
| `wideorigin` | 0.98, 1.00 | 1.04, 1.06 | 1.29, 1.43 |

No shape has a time limit over the general limit of 1.25. The earlier source of `wideloop`, `origin` and `wideorigin` fails that limit at its median read.

A size with no source still fails the gate.

Two CI reads, run `42016811553` and run `42021404905`, both on Node 26, give the table. The time and the bytes are the second read.

| Shape | Levels | Places | Bytes | Time | Time exponents | Bytes exponent | Bytes limit |
|---|---|---|---|---|---|---|---|
| `plain` | 14 | 32,767 | 35.2 MB | 2,020 ms | 0.90, 0.88 | 0.899 | 0.911 |
| `constant` | 13 | 32,767 | 28.7 MB | 1,925 ms | 0.98, 0.97 | 1.026 | 1.039 |
| `loop` | 13 | 32,765 | 23.5 MB | 1,449 ms | 0.96, 0.93 | 1.025 | 1.037 |
| `chain` | 499 | 999 | 0.76 MB | 120 ms | 1.03, 0.96 | 1.022 | 1.034 |
| `wide` | 480 | 30,721 | 32.5 MB | 4,494 ms | 1.32, 1.25 | 0.922 | 0.934 |
| `loopchain` | 165 | 661 | 0.41 MB | 69 ms | 0.92, 0.83 | 1.034 | 1.052 |
| `wideloop` | 160 | 10,561 | 8.3 MB | 682 ms | 1.19, 1.15 | 1.024 | 1.042 |
| `letchain` | 240 | 961 | 0.30 MB | 67 ms | 1.10, 0.98 | 1.019 | 1.038 |
| `letloop` | 240 | 1,443 | 0.82 MB | 141 ms | 0.99, 0.96 | 1.017 | 1.035 |
| `constlet` | 240 | 31,203 | 26.9 MB | 2,832 ms | 1.21, 1.21 | 1.031 | 1.049 |
| `readchain` | 480 | 1,923 | 0.72 MB | 112 ms | 0.94, 0.92 | 1.022 | 1.041 |
| `origin` | 166 | 665 | 4.8 MB | 505 ms | 1.71, 1.65 | 1.859 | 1.877 |
| `wideorigin` | 160 | 32,321 | 32.8 MB | 1,910 ms | 1.15, 1.13 | 1.097 | 1.115 |

Before this change, `chain` printed 23 MB at 499 levels and `constlet` printed 266 MB at 240 levels. The table shows the source before the functions of the nodes. The bytes limits of `loopchain`, `wideloop`, `origin` and `wideorigin` are 1.038, 1.021, 1.048 and 1.03.

In those two reads, the bytes of `wide`, `wideloop` and `constlet` are linear, but their time exponents are over 1.1. The collector is not the cause. One job gives 1.25 for `wide` and 1.20 for `constlet` without the time of the collector. The collector is 11.8 % of the time of `wide` at 480 levels and 29.0 % of the time of `plain` at depth 14.

The lowering runs on the call stack. A stack overflow gives tier 1, and the reason of `generate` names the call stack (COMPILE.STACK, V-092). The default stack holds the largest size of each shape, and the gate fails a size with no source. A caller can have less stack than a fresh process. So the gate also prints the last level of `wide` with a source on half of the default stack.

#### The time of a print of each module (COMPILE.MODULE.COST)

The gate `packages/pilots/bench/module-cost.ts` runs in the speed gate. It prints each of the 16 modules of ireko on the branch and on a fixed base commit, 8ae233b. Each print has a fresh process, and each arm has 7 rounds with an A/A arm. The order of the modules turns at each round. The order of the arms comes from `armOrder` of `@mark1russell7/rigor-bench`. Each odd round is the reverse of the round before it. Each even round turns the arms by one more place. So each pair of arms has each order within 1 over the rounds.

**The order effect.** The speed gates of the core and of the compiler have 16 rounds, so each pair has each order 8 times. The order cannot move their ratios. This gate has 7 rounds, so each pair has the counts 4 and 3. Each read prints the line `order effect` for the pair with the branch and for the A/A pair. The size comes from `orderSize` of the home, on the scale of a logarithm.

Twelve reads of CI from 2026-12-24 and 2026-12-25 hold 216 pairs of a module and a read. The median effect of the branch pair is 0.0016, and that of the A/A pair is -0.0034. The effect has the two signs: 8 of the 12 reads of the branch pair are over 0, and 5 of the 12 A/A reads. The counts 4 and 3 move the mean of a pair by a median of 0.0011. The largest value is 0.0143, on `orthogonal`, and 6 of the 216 values are over 0.005. A limit has two decimals, and the rule reads a median. So the order moves no limit of this gate.

Each read writes `module-cost.jsonl`, and the job saves it with its text output (`COMPILE.MODULE.RECORD`). The log also shows the rows of the steps that test the gate, and these rows hold added work. So a read of a cost uses `gateRecords` on the record, and not the log.

Each speed gate also writes its run as a `gate-run/1` record of `@mark1russell7/rigor-bench`: `core-speed`, `compiler-speed`, `compiler-growth`, `module-cost` and `module-cost-day`. The writer is `packages/core/bench/gate-run.ts`. The speed gate and the nightly run upload the records in artifacts with a name that starts with `gate-run`. A record holds the outcome, the value and the limit of each case. A row with a known cost has the kind `catch`, so `gateRows` leaves it out of a comparison of two runs. With no `GATE_RECORD_DIR`, a gate writes no record.

The workflow holds the base as a fixed commit, so the base does not move with main. Only a pull request moves it, with a ruling on its reason and new limits from new reads. A move hides each cost that came since the old base. So the pull request states the ratio of the new base to the old base on the row `build`.

The gate reads each module alone, with no average over the modules. The rule is `tailLimitVerdict` of `@mark1russell7/rigor-bench`. A module has a median limit and a limit for its second pair. The median is the median of the ratios of the rounds, not a ratio of two medians. The second pair is the second largest ratio of one round, so one slow process cannot move it. A second pair is a fault only if it is also over the worst second pair of the A/A arm of the same run. The worst pair is a record. A real cost in 1 round of 7 cannot be told from noise at 7 rounds.

A row can move with no change of the printer. The process imports the source of the compiler before the window opens, and these imports fill a part of the new space of V8. A print that does not fit in the rest pays for a garbage collection in its window. For `bounds` that is 1.1 to 1.6 ms of 20 ms. On 2026-12-22 a set of changes added new source files. The ratio of `bounds` went from at most 1.108 to 1.160, with almost the same calls. The repair was a print with 16 % fewer heap bytes. The same repair cut the heap bytes of `shape` by 40 %, from 24.4 to 14.7 MB. The test `packages/pilots/src/print-alloc.test.ts` holds the heap bytes of both prints, and of the print of `place`.

The last pass (COMPILE.MODULE.SIZE) also has a cost in the first print of a process, because the first run of each function costs a compilation. So one walk of the lines first finds the kinds of statement of the run (`tidyLines` in `module-tidy.ts`). A rule starts only when the lines have its kind of statement. The run of `place` has no such statement, so its print starts no rule.

**A print of a deep program (V-104).** A print near the limit of the nesting walked its lines and its parts again at each level. Two walks were the cause. The rule of the columns searched all the text again for each column that stays, after each column that goes. At 499 levels that was 13,219 reads of a column for 216 columns that go. The check of a column in the printer walked all the parts below each part of the program.

After the repair, one walk counts the reads of all the columns. A column that stays gets a new check only when a move can change its answer. The printer keeps the facts of each part, and the count of the work stops at the limit `COLUMN_WORK`. The gates count steps, not time, so they give one result on each machine. They are in `module-size.test.ts`, and each gate has two sizes of one program. Each binding still copies the names around it, and no gate counts that copy.

A read has no power if the worst second pair of its A/A arm is over the cap `AA_CAP`. Such a read prints `UNDECIDED`. It is not a pass, and it does not count. The gate takes another read, up to 3 reads, and it fails if no read decides.

The target of each module is a median ratio of 1.10 or less, with a second pair of 1.20 or less. The limits come from the reads in `packages/pilots/bench/module-cost-reads.json`: 14 jobs of CI on 6 CPU models, from 2026-12-18 to 2026-12-22. The limit of a module from its reads is the worst read plus the spread of the reads, rounded up. A module with a limit of 1.10 or less from its reads has the target as its limit. Each other module has its own line, with a cap of 1.25. A line holds the cost of today.

A cut of the print of a module makes its old reads too high. The field `laterReads` of that file holds the reads after the cut, and they replace the old reads of the module. The module `shape` has one such read: 0.983 on the 9V74, where its 3 old reads are 1.084 to 1.096. So `shape` no longer had a line, and its limit went from 1.19 to the target of 1.10. The heap bytes do not depend on the CPU model, but the ratio does. Thus the reads of the other models must come from the next jobs.

Four jobs of 2026-12-23 and 2026-12-24 read `grid` at 0.983 to 0.995 and `shape` at 0.895 to 0.916. In one of them, `shape` with the added 20 % read under 1.10, so the test of the gate failed. Thus the table `CATCH_LINES` gives the two modules lower limits. The first limits were 1.05 for `grid` and 1.00 for `shape`. The later cut of the text of an op made `grid` cheaper: 3 jobs on 3 CPU models read it at 0.834 to 0.858. With 1.05, an added 20 % then passed the gate. So the limit of `grid` is 0.95.

A fresh process charges the first run of new code to each module, and that charge is largest on a small module. The row `build` prints the 14 modules with a shared object in one process, in the order of the table. That total is the cost that a build pays. The row `build-no-avoid` leaves out `avoid`, because the total of `build` does not show that each module is cheap.

Each read prints the first row of each round and the times of each row. It also prints the count of false fails: the rule on each A/A arm as a branch, against the A/A arms of the other rows. An A/A pair shows no gain, so a row with a limit under 1 has no read there. The line names those rows.

The rows `build` and `avoid` have a limit under 1, so they hold a gain against the fixed commit 8ae233b.

A limit under 1 holds the gain only on a CPU model of `GAIN_MODELS`. The list has each model with a read of this gate. In 92 jobs from 2026-11-25 to 2026-12-22, the largest median ratio of a job is 0.837 on `build` and 0.751 on `avoid`. The two are reads of the model 9V45.

The model 9V45 was not in the list before. Its first 5 reads had a median of 0.946 on `build` and 0.916 on `avoid`, too near to 1 to hold a limit. A later cut of the print made the gain larger on each model. The 9 reads of today have a median of 0.814 on `build` and 0.730 on `avoid`. The medians of the 4 other models with more than one read are 0.772 to 0.791 and 0.674 to 0.706. So the gain on 9V45 is real, and it is smaller by 0.02 to 0.06. The reads do not give the cause of that difference.

The limits 0.92 and 0.84 come from 22 reads: the 14 jobs of the other limits and 8 older jobs on 9V45. On a model with no reads, the row uses a ceiling and prints `gain not read on this model, ceiling only`. A pass on such a model does not show that the gain holds. Each gain row also prints the fixed commit, the CPU model and the version of Node.js.

The cap `AA_CAP` is 1.18: the third quartile of the 26 reads plus 3 times their interquartile range, rounded up. This formula came after those reads. The rule of the worst read plus the spread gave 1.577, and that value took in the loud read. So `AA_CAP` is a choice from the data, and later reads test it.

The step `The gate fails a known cost` tests the gate. The branch arm adds 20 % of work in `grid` and `shape`, and the step fails if the gate passes either module. The same read adds 11 % in `radial`, near its limit, and it prints that row as a record. The step holds the median clause, and it does not hold the second pair clause. A cost in each round moves the median first.

A pull request reads this step only if it changes a file of the gate. A miss by noise must not block each pull request. A dispatch and the weekly run read it in each rep. With the limits before 2026-12-22, the gate failed each module on 20 of 20 reads at an added 15 %. At an added 20 %, the step failed on 5 of 5 reads of run 41985651921. The limits of today are lower on both modules. A cut of the print can hide the added work under an old limit. On 2026-12-22 `shape` with the added 20 % read 1.162, under its limit of 1.19, and this step failed. The repair was the limit of 1.10. A test holds that the best read of each module, with an added 15 %, is over its limit.

Fifteen jobs of 2026-12-23 and 2026-12-24 on 4 CPU models read `radial` at 0.953 to 1.003. Twelve of them read `straight` at 0.994 to 1.034. The two modules hold the target with their spread, so they have no line. The other 3 jobs are after a second cut of the print, and they read `straight` at 0.850 to 0.873. The field `leftOut` holds them, because they add only the gain to the spread. The same 3 jobs read `measure`, `label`, `bounds` and `between` at 0.938 to 1.062.

The name check of COMPILE.MODULE.NAMES then added work to each print. Five jobs of run 51570439251 on 4 CPU models read the code with that check. They read `bounds` at 1.016 to 1.032 and `between` at 0.960 to 0.994, so the two lines are gone. They read `measure` at 1.039 to 1.080 and `label` at 1.042 to 1.076. Each read is under the target. The worst read plus the spread was 1.13 for `measure` and 1.11 for `label`, so the two modules kept a line until the next cut.

The same check made `radial` and `place` slower: 1.030 to 1.079 and 1.064 to 1.094. These 5 reads alone give each of the two modules a limit of 1.13. They are in the field `leftOut`, because the next cut came after them.

That cut is the text of an op. The printer took the text of each op from a parser. The first run of the parser is a large part of a small print. After the cut, a small op, for example `(a, b) => a + b`, gets its text with no parser (`smallText` in `fn-text.ts`). In 12 of the 16 modules, no op text starts the parser. The heap bytes are 11 % lower for `between` and `place`, and 16 % lower for `bounds`.

Three jobs of 2026-12-25 on 3 CPU models read the code after this cut. They read `measure` at 0.936 to 0.951 and `label` at 1.017 to 1.029. The worst read plus the spread is 0.97 and 1.05, so the median limit of the two modules is the target, 1.10. The table `TAIL_LINES` keeps the second pair limits of the old lines, 1.17 and 1.10, because the limit of the class is looser. They read `radial` at 0.975 to 0.986 and `place` at 0.890 to 0.922, so these modules need no line. The same jobs read `bounds` and `between` at 0.803 to 0.821.

#### The time of a print against the main of the day (COMPILE.MODULE.COST.DAY)

The limits of COMPILE.MODULE.COST read against one fixed commit. An earlier gain gives room under such a limit, and a later loss can use that room. On 2026-12-29 two merges made the print of `measure` 12 % slower, and each merge passed its gate. Only the third request failed, and it had no change of the printer.

The gate `packages/pilots/bench/module-cost-day.ts` reads the branch against the last commit of main. The arms, the turns and the fresh processes are the ones of `module-cost.ts`. The job `modules` of the workflow "Speed gate" starts it.

- **The limit.** The median ratio of each module is 1.03 or less. The A/A arm has the same rounds. When a module of that arm is more than 3 % from 1, the limit of the run is that distance.
- **The looks.** The first look has 16 or 18 rounds, and each of two more looks adds 18. The run stops after a look with no module over 1.03 and a quiet A/A arm.
- **The collection before the time.** Each process collects its heap before the measured part. Without it, the size of the imports decided if the first collection of the young heap was in that part. On 2027-01-01 the imports of a request had 0.3 MB more, and `direction` read 12.5 % slower with the same printed text. With the collection, the ratio of 90 pairs was 1.013.
- **A no read.** A module over 1.03 and under the limit of a loud run does not block. The check shows it as a warning, and the record has no pass for it.
- **The last ten merges.** The first look has one more arm: the tenth merge before the main of the day. The ratio of the two ends is the sum of the ten losses, because the commits between them cancel. The summary shows the sum of each module and the mean. A sum over the limit is a warning. It does not block, because an earlier merge made that loss. A fault of that arm is also a warning, and the look starts again without the arm.
- **A new module.** The main of the day has no time of such a module, so the check shows a warning. The fixed limits hold the module after the next move of the base.

The rounds come from CI. The A/A arms of 49 jobs from 2026-12-24 to 2026-12-29 have 882 rows with 7 rounds. The median distance of a module from 1 was 0.6 % to 1.5 %, and the largest one was 7.2 %. So 7 rounds cannot hold a limit of 3 %. The table gives a simulation that draws its rounds from these reads, with 588 draws for each line.

| Loss of one module | The gate blocks that module | The gate blocks another module | Looks |
|---|---|---|---|
| none | 0 % | 2.6 % | 1.6 |
| 4 % | 82 % | 2.9 % | 2.8 |
| 5 % | 98.6 % | 3.6 % | 3.0 |
| 6 % | 99.8 % | 3.6 % | 3.0 |

The flag `--catch` tests the gate. It adds 6 % of work to `grid` and `shape`, and the gate must fail the two modules. The gate also failed the merge that made the loss. It read #628 against the commit before it, on a local computer with 52 rounds. The ratio of `measure` was 1.130 and the ratio of `shape` was 1.037.

A request can need a larger loss for a good reason. That is a ruling of the owner, as a move of the fixed base is. There is no table of exceptions, because an exception lets the next loss through.

#### The passes of a print

The table gives the time of each pass in ms before #628, after #628, after #630 and after this change. Each value is the median of 31 prints, each in a fresh process on one local computer (AMD Ryzen 9 9950X, Node.js v26.15.0). Compare the values of one line only. A pass can start another pass, so the lines have no sum. The passes with less than 0.2 ms are not in the table.

| Pass | `measure` before | after #628 | after #630 | this change | `shape` before | after #628 | after #630 | this change |
|---|---|---|---|---|---|---|---|---|
| `total` | 20.25 | 23.61 | 23.68 | 21.01 | 38.39 | 39.45 | 40.88 | 38.77 |
| `placesRead` | 0.40 | 0.35 | 0.35 | 0.41 | 0.40 | 0.38 | 0.37 | 0.42 |
| `shapeError` | 0.77 | 0.80 | 0.78 | 0.78 | 0.43 | 0.43 | 0.43 | 0.43 |
| `nestingError` | 0.18 | 0.20 | 0.20 | 0.18 | 0.15 | 0.14 | 0.16 | 0.15 |
| `sizeError` | 0.39 | 0.40 | 0.41 | 0.42 | 7.01 | 6.46 | 6.58 | 6.48 |
| `copied` | 1.14 | 1.16 | 1.15 | 1.27 | 6.18 | 7.09 | 7.57 | 5.88 |
| `functionText` | 0.43 | 0.42 | 0.44 | 0.42 | 4.09 | 4.04 | 4.28 | 4.24 |
| `treeText` | 0.00 | 0.00 | 0.00 | 0.00 | 3.51 | 3.50 | 3.69 | 3.68 |
| `nameFault` | 1.90 | 2.33 | 1.98 | 1.89 | 1.48 | 1.65 | 1.68 | 1.66 |
| `printModule` | 5.06 | 9.02 | 9.03 | 6.51 | 11.12 | 11.78 | 12.38 | 11.42 |
| `tidy` | 2.34 | 5.25 | 5.34 | 3.64 | 7.40 | 8.21 | 8.70 | 7.93 |
| `tidyLines` | 2.06 | 2.18 | 2.18 | 2.16 | 4.61 | 4.75 | 4.66 | 4.37 |
| `deadKeys` | 0.19 | 0.20 | 0.19 | 0.19 | 0.25 | 0.23 | 0.25 | 0.23 |
| `aliases` | 0.80 | 0.85 | 0.84 | 0.82 | 2.02 | 2.07 | 1.94 | 1.85 |
| `deadConstants` | 0.31 | 0.32 | 0.32 | 0.32 | 0.32 | 0.33 | 0.32 | 0.33 |
| `onceCells` | 0.00 | 0.00 | 0.00 | 0.00 | 0.35 | 0.37 | 0.40 | 0.39 |
| `onceColumns` | 0.00 | 0.00 | 0.00 | 0.00 | 0.61 | 0.62 | 0.60 | 0.58 |
| `literals` | 0.20 | 0.21 | 0.21 | 0.22 | 0.00 | 0.00 | 0.00 | 0.00 |
| `stores` | 0.23 | 0.25 | 0.23 | 0.23 | 0.38 | 0.38 | 0.37 | 0.34 |
| `copies` | 0.00 | 0.00 | 0.00 | 0.00 | 0.42 | 0.43 | 0.42 | 0.40 |
| `liveDecls` | 0.10 | 0.11 | 0.11 | 0.11 | 0.56 | 0.35 | 0.35 | 0.31 |
| `keepsLength` | 0.02 | 0.02 | 0.02 | 0.02 | 0.18 | 0.18 | 0.20 | 0.19 |
| `inlineOps` | 0.07 | 0.08 | 0.08 | 0.09 | 1.87 | 1.84 | 1.96 | 1.75 |
| `fieldStates` | 0.00 | 2.71 | 2.69 | 0.22 | 0.00 | 0.95 | 1.35 | 1.13 |

- **`fieldStates`** is the pass that #628 added. It parsed the step of each state with `acorn`. The program `measure` has two states, and the two are numbers. So the pass started the parser for the first time, took 2.7 ms and then refused the two states. This change reads a step by its brackets and its signs, and a step with no record ends the pass at once.
- **`copied`** ran an op with four numbers for each of its 2401 lists of samples. COMPILE.MODULE.TEXT.CLOSED cut that.
- **`inlineOps`** made a pattern for each op on each line. This change makes a pattern only for a line with a call of the op.
- **`tidy` of `measure`** still reads 1.3 ms over the first column. That is one garbage collection at another place. With a new space of 32 MB, the total is 20.05 ms before #628 and 20.12 ms with this change.

That computer also read the two modules against the fixed base in 60 paired rounds. The ratio of `measure` was 0.925 before #628, 1.070 after #630 and 0.950 with this change. The ratio of `shape` was 0.913, 0.966 and 0.927. The A/A arm read 0.993 and 1.006.

Eleven CI jobs read the same two modules against the fixed base. Five jobs of run `52663509649` read this change before its merge, and six jobs read it after the merge, one of them on main. The ratio of `measure` was 0.92 to 0.97, and the ratio of `shape` was 0.86 to 0.92. In the same five jobs, the gate of the day failed `grid` and `shape` with the added cost.

The text of each of the 16 modules is the same byte for byte as after #630, with each value of `faults`. So the finished modules keep their speed. The gate of the heap bytes (`print-alloc.test.ts`) holds each of the three cuts, because a count of bytes has almost no noise.

#### What the gate holds

`Speed gate OK` states that no module has a slowdown over its limit. It does not state that a module is not slower. The limits are 0.95 to 1.10, and the gain rows `build` and `avoid` have 0.92 and 0.84 on the models of `GAIN_MODELS`. The gate catches an added 15 % or more on `grid` and `shape`.

A line holds the cost of today. In the 14 reads, the median read of each module is at most 1.083. Three reads are over 1.10: one of `shape` (1.112), one of `bounds` (1.108) and one of `between` (1.105). The read of `shape` is from before the cut of its print. Six modules did not hold the target with their spread. Later reads removed the line of each of them, so each module holds the target at this time. Only `grid` and `shape` have a line, and it is under the target.

**The version of Node.js moves these ratios.** On 2026-12-18, CI went from Node.js v26.13.1 to v26.15.0, with no change of the compiler. On each of the 5 CPU models with reads of both versions, the base arm of `bounds` got slower and the branch arm got faster. The median ratio of `bounds` went from 1.172 (7 reads from 2026-12-08) to 1.079, and that of `label` from 1.151 to 1.034. Thus a part of the cost over the base is a property of the engine. After an update of Node.js, read the limits again from new jobs.

The step `The gate fails a known cost` holds the median clause only. The step `The gate fails a cost in 2 rounds` holds the second pair clause. The branch arm adds 70 % of work in `grid` and `shape` in the first 2 of the 7 rounds. The ratio is against the fixed base, so a cheaper print needs a larger share to come over the second pair limit. With 40 %, 4 of the 6 reads after the last cut were no reads. A test holds the share against the best read of each module. The read of the gate in the same job is the clean copy.

**The read sets up its own case (ROUNDMARGIN).** The step tests the clause in a module only when the rounds of that module set up the case:

- The clean rounds keep the median under its limit. With the 2 rounds of the cost as the largest ratios, the median is at most the clean round at the rank of the median. That round must be at most the median limit.
- Each round of the cost is over the second pair limit and over the A/A second pair of the run.

When both conditions hold, the step fails if the second pair clause does not fail the module alone. When a condition does not hold, the noise of the read decides the clause. The module is then a no read with a warning, and a no read is not a pass. The function is `roundReads`.

The 57 reads of this step in CI from 2026-11-05 to 2026-11-14 show the reason. These reads are on 43 commits and 6 models. The clean round of `shape` at the rank of the median reads up to 1.192, against its limit of that time, 1.19. The worst read plus the spread of the reads is over that limit on 5 of the 6 models. On the 9V45 the worst read plus the spread is 1.313. Thus no module of this read has a margin on each model. The old rule failed 3 of the 57 reads by noise. The new rule fails none of them, and it gives 3 no reads of one module. In each of those 3 reads, the other module passes.

`emitModule` is a tool of a build. A caller on a request path keeps the printed module. This table gives the median of 5 reads of run 41985651921, against the base 8ae233b. The Module cost jobs had the models 8573C, 9V74 and 7763, so this table has no read on 9V45. The rows `build` and `build-no-avoid` read the modules in one process. The limits are those of today, and the ratios are older than the last cuts of the print.

| Module | Base ms | Branch ms | Ratio | Median limit | Second pair limit |
| --- | --- | --- | --- | --- | --- |
| `grid` | 37.89 | 39.84 | 1.051 | 0.95 | 1.20 |
| `radial` | 56.00 | 57.44 | 1.044 | 1.10 | 1.20 |
| `layers` | 110.94 | 112.43 | 1.008 | 1.10 | 1.20 |
| `tree` | 125.44 | 123.63 | 0.986 | 1.10 | 1.20 |
| `shape` | 72.79 | 79.42 | 1.088 | 1.00 | 1.20 |
| `place` | 17.49 | 18.88 | 1.080 | 1.10 | 1.20 |
| `measure` | 36.11 | 39.99 | 1.108 | 1.10 | 1.17 |
| `straight` | 27.61 | 29.19 | 1.060 | 1.10 | 1.20 |
| `orthogonal` | 33.64 | 36.81 | 1.094 | 1.10 | 1.20 |
| `avoid` | 206.09 | 172.48 | 0.833 | 0.84 | 1.09 |
| `direction` | 15.65 | 15.88 | 1.038 | 1.10 | 1.20 |
| `label` | 24.51 | 26.14 | 1.061 | 1.10 | 1.10 |
| `obstacles` | 40.24 | 44.95 | 1.082 | 1.10 | 1.20 |
| `overlap` | 61.18 | 64.99 | 1.062 | 1.10 | 1.20 |
| `bounds` | 25.97 | 29.83 | 1.149 | 1.10 | 1.20 |
| `between` | 32.23 | 35.26 | 1.068 | 1.10 | 1.20 |
| `build` | 463.74 | 428.00 | 0.929 | 0.92 | 1.19 |
| `build-no-avoid` | 310.20 | 318.80 | 1.016 | 1.10 | 1.20 |

5 reads separate 1.0 % to 2.4 %, by row (2.8 x the spread of the A/A arm of the row / sqrt 5). A ratio under that of its row is read against the limit, not as a change. The rows `layers` and `tree` are under their size, and `build-no-avoid` is at its size of 1.6 %. These sizes pool the CPU models.

#### The limit of the places of a program (COMPILE.PLACES)

A place is a node at one position of the tree of a program. A program can use one object at many places, so a small object can have an exponential count of places. The compile takes time at each place, and tier 2 prints code at each place. The count comes first, and its walk visits each object once, so the refusal takes little time at each depth.

A program with shared objects and the same program from JSON have the same places, so tier 2 gives the same source for both. An older read gave 369 ms for the shared form of one doubling program and 460 ms for its JSON form. The program has 8,191 places. That difference is not a gain of the shared form. In nine processes of each form, in turns, the medians are 316 ms and 311 ms. The collector takes the largest part of the time, with the most spread. The older read did not take the forms in turns.

A module and tier 2 refuse a program with more than 32,768 places. The interpreter runs such a program, and `tiered` gives tier 1. This is a stated difference: a module refuses a program that the interpreter runs.

The limit comes from a measure of doubling programs on a CI runner, with a heap of 2,048 MB. The rule counts places, because the limit counts places. The largest program of each shape under the limit stays under 1,024 MB, half of the heap. At 4 times the places, at least one shape goes over that line.

This table gives the worst sample of five fresh processes, with the limit removed. Each program has its count of places.

| Shape | Places | Tier 2 memory | Tier 2 compile | Module memory | Module compile |
| --- | --- | --- | --- | --- | --- |
| plain, depth 14 | 32,767 | 560 MB | 938 ms | 154 MB | 291 ms |
| constant, depth 13 | 32,767 | 566 MB | 922 ms | 195 MB | 565 ms |
| loop, depth 13 | 32,765 | 489 MB | 812 ms | 194 MB | 930 ms |
| plain, depth 16 | 131,071 | 1,661 MB | 4,154 ms | 243 MB | 1,058 ms |
| constant, depth 15 | 131,071 | 1,699 MB | 3,996 ms | 283 MB | 2,242 ms |
| loop, depth 15 | 131,069 | 1,469 MB | 3,094 ms | 327 MB | 3,958 ms |

The largest module of `ireko` has 2,138 places, so the limit is 15 times that program.

The workflow `places-gate.yml` holds the rule. It removes the limit and compiles each row in five fresh processes. It fails if the largest program of a shape under the limit goes over the line. It also fails if each row at 4 times the places stays under the line.

A row at 2 times the places is a record only, because a program there can fall on each side of the line. So the gate does not find a limit that is one doubling too low. That limit refuses more programs, so it is safe. The gate also checks with `placesOf` that each row is the largest program of its shape, so a change of the count fails the gate.

This table gives the lowest and the highest worst sample of three runs, each of five fresh processes, on the commits `758319b`, `46fc20d` and `4f9bace`. The spread of a row is the difference. The margin is the distance from the nearest value to the line of 1,024 MB.

| Row | Part of the gate | Readings | Spread | Margin |
| --- | --- | --- | --- | --- |
| plain, depth 14 | under the line | 552 to 562 MB | 10 MB | 462 MB |
| constant, depth 13 | under the line | 557 to 566 MB | 9 MB | 458 MB |
| loop, depth 13 | under the line | 486 to 491 MB | 5 MB | 533 MB |
| plain, depth 16 | over the line | 1,584 to 1,661 MB | 77 MB | 560 MB |
| constant, depth 15 | over the line | 1,675 to 1,699 MB | 24 MB | 651 MB |
| loop, depth 15 | over the line | 1,459 to 1,473 MB | 14 MB | 435 MB |
| plain, depth 15 | record | 893 to 930 MB | 37 MB | 94 MB |
| constant, depth 14 | record | 920 to 1,065 MB | 145 MB | none |
| loop, depth 14 | record | 790 to 881 MB | 91 MB | 143 MB |

Each row of the gate keeps a margin of at least 3 times the widest spread of the gate rows. 

**The cause of the spread is the garbage collector on its own threads.** V8 marks the heap at the same time as the compile runs. The timing of these threads decides at which size of the heap the last major collection starts. The program and the hash seed are not the cause: the same program gives a different memory in each process.

This table gives the peak memory of fresh processes on Node 26.15.0, on one Linux machine, for the shape `constant` on tier 2. The limit was removed, and the flags are flags of V8.

| Flags | Depth 13 | Depth 14, 10 processes | Major collections at depth 14 |
| --- | --- | --- | --- |
| none | 471 to 487 MB | 706 to 838 MB, a spread of 132 MB | 3, the last one starts at 411 to 701 MB |
| `--single-threaded-gc` | a spread of 19 MB | 840 to 864 MB, a spread of 24 MB | 2 |
| `--no-concurrent-recompilation` | a spread of 27 MB | 753 to 858 MB, a spread of 105 MB | 3 |
| both | 461 to 463 MB | 851 to 860 MB, a spread of 9 MB | 2, at the same sizes |
| `--single-threaded` | a spread of 3 MB | 852 to 859 MB, a spread of 7 MB | 2, at the same sizes |

At depth 14, the collector gives most of the spread. The compile of V8 on its own thread gives the rest. At depth 13, one flag alone does not remove the spread, and the two flags together do.

The row of constant depth 14 sits at the line, and the noise of the row is wider than the margin. Its last reading of 1,006 MB is 18 MB under the line, which is 1.8 %. One reading of this row decides nothing. If this row becomes a gate, start its processes with the two flags of the table. The spread is then 9 MB. The numbers of these flags are not the numbers of a default run, so the line needs a new measure.

#### The names of a module (COMPILE.MODULE.NAMES)

A read of a name with no declaration is always a defect of the printer. It is not an error of the data. In a run, it gives a `ReferenceError`. A catch of the module makes the value of Vex from it, so the module gives a wrong value with no exception. The option `faults` finds such a defect only in a test. Thus the printer reads the names of each module before it gives the text.

`emitModule` and `emitSheetModule` refuse a module with such a read. The result is `{ ok: false, reason }`. The reason starts with `a defect of the printer:` and gives the name. A host that uses the interpreter after a refusal then gives the correct values. The check examines two cases:

- A name has no declaration, and it is not a global of the process.
- A function reads a name before its declaration in the same function.

The check has two parts. The first part (`quickNames` in `module-names.ts`) goes through the tokens one time and makes no tree. It is sure only about the forms that the printer writes. The second part parses the text (`text-names.ts`). It starts only when the first part is not sure, and only the second part refuses a module. Thus a limit of the first part refuses no correct module. A gate holds that no module of ireko and no module of the corpus starts the parser.

A copy of a function of a domain can read a name of its host. That read is not a defect of the printer, so the check permits it. The check misses a read through a closure before the declaration has its value. It also misses each fault that is not a fault of a name. For those faults, use `faults` at `throw` in a test.

The check adds no byte to a module. It adds 188000 to 313000 bytes to the heap of a first print (`print-alloc.test.ts`).

#### The faults of a module (COMPILE.MODULE.FAULT)

A catch of a module holds an exception of a function of a domain, because the interpreter gives an error for it. The same catch also holds a fault of the printed code. Then a defect of the printer is a value, and only a differential test finds it.

The start of an exception tells the two cases, not its class. A `TypeError` of an op is an error of Vex, and a `TypeError` of the printed code is a fault. With `faults` at `throw`, each copy of a function of a domain has the wrapper `FW`. Each other catch calls `FK`, which rethrows each value that is not the error of Vex.

Each test of the compiler and of the pilots that compares values runs with `throw`. The file `packages/compiler/test/module-fault.setup.ts` sets the option. A test of the text of a module sets `value`.

The file `packages/pilots/src/ireko-modules.ts` holds the input of each module of ireko. The script `scripts/ireko-module.ts` and the value tests read the same rows, so a value test prints the module of a build with `throw`. The six committed modules are `measure`, `place`, `shape`, `grid`, `radial` and `tree`. The other 10 rows have no committed file, and their value tests use the table too.

This check examines the print of the compiler at the same commit. It does not examine the text of a committed file, because that text can be an older print. A fault that an older print holds stays in that file until the next build.

The default stays `value`, because the form with `throw` costs more than the limit of the decision. The limit was 2 % of the minified module. The module of `NODE_SHAPE` grows by 142 bytes after `esbuild --minify` and `gzip -9`, from 2336 to 2478, which is 6.08 %. Without minification, it grows by 92 bytes, from 3629 to 3721. The tree module grows by 182 bytes, which is 5.04 %. The form also adds a call of the wrapper to each call of an op, and it keeps each op as a declaration. This record has no measure of the time of these calls.


A module of the build can operate without the interpreter. Then a failed check throws a `VexContractError` that names the check, because no fallback exists.

A host that guarantees the kinds of its input uses standalone modules. ireko gives its strategies only finite numbers and plain rectangles. Thus ireko uses them. A module with the fallback imports the interpreter.

A declaration `returns` tells the kind of each value of an op. An op with a declaration can also give `undefined`, `null` or a number that is not finite. The interpreter gives an error for each of these results (CALL.RESULT), and the law checker takes them. Thus a kind does not replace this check (COMPILE.MODULE.RESULT, V-070). The module prints `k_value` around such an op, with these exceptions:

- The check of a number finds each such result.
- A check `valid` that refuses each such result needs no other check. The printer starts the check on these five values at the time of the build.
- The text of an op can prove a value. The proof reads the expression body of an arrow function. A comparison, a negation, `&&` and `||` of these and an object literal are proofs. A quote, a regular expression and a comment stop the proof, because they can hide a bracket.

The ops of a band are such proofs, so the shapes module of ireko has no new check. An inline form with the check is not safe, so a loop over it keeps its `try`. A search (COMPILE.MODULE.SCAN) reads a test of a key with no check, so a test without a proof does not use the search.

An op with a value of another kind breaks KIND.RETURNS, and the law checker refuses it. A module has no tier 1, so it does not find such a value.

A standalone module gives each list of its input and of its result as a `vex.list`. With the option `lists: "plain"`, these lists are plain arrays, with `VEX_ERROR` for an error item (COMPILE.MODULE.LIST.PLAIN, §13.3).

A module with `fuse` also has a last pass that removes the code that a run does not need (COMPILE.MODULE.SIZE, §13.3).

## 5. Safety of generated code

A formula of a user goes into generated code. A name that goes into the code as text can become code. Thus:

- The generated code reads each name and each literal from a list of constants, by its index. No name or literal goes into the source as text.
- The same IR and the same options always give the same source. A module of the build is stable, and its diff is easy to examine.
- A page that does not permit `new Function` operates in tier 1. The result is the same, and only the speed changes.

## 6. Compile at build time: ireko

ireko is a layout engine with a size budget of 15 kB gzip, no runtime dependencies, and output that is the same byte for byte. Its strategies become Vex programs. Its build compiles each program into a standalone module (§4.4), and the published package contains only the generated code. Thus:

- ireko has no runtime dependency on Vex, and its size stays in the budget.
- The speed is the speed of hand-written loops.
- Vex is the source of the strategies: their spec, their tests and their traces.

A property test of ireko compares each generated strategy with the interpreter on random trees. The golden SVG files of ireko do not change.

## 7. Speed after phase 1

### 7.1 Arithmetic in locals

A domain can give an **inline form** for an op: the arithmetic on the components of its values. Then a vector lives in two local numbers, and the code makes no object. The inline form and the op function come from one definition, so they have the same bits.

### 7.2 Work that does not depend on the origin

`AVERAGE(all.Score)` is the same at each row. The interpreter computes it at each row, so the cost is O(n²). A program keeps the value of such a node for each space. Thus a run at each row computes it once, and the cost is O(n) (§13.2).

### 7.3 Aggregates by group

"The width of a column is the largest width in the same column" is a group. The node reads the origin only through its column, so its column is the key of the memo. Thus the node evaluates once for each column, not once for each row (§13.2).

### 7.4 Sheets

A sheet whose cell references have fixed addresses has a fixed order of evaluation. The compiler gives straight-line code in that order, like the calculation chain of a spreadsheet. A recurrence over `row(-1)` becomes one forward loop.

The first form of this is done (§13.2). `SheetRun.fill` evaluates the cells in a static order, and each cell reference finds a finished cell. A standalone module of a sheet reads the cells of each column as an array, without the extension (§13.3).

### 7.5 Recalculation

After a change of one record, only the cells that depend on it change. This is for a live editor and for the drag of a box.

The first form of this is done for a sheet run (`SHEET.CHANGE`). `SheetRun.change` takes the new space and gives a new run. The new run keeps the result of each cell that the change does not reach. The search reads the formulas, not the evaluations. Thus it is the same for each tier, and a run without a change pays nothing. It goes back along each read: from a changed key to its children for a read of the parent, for example. A cell of an extension of the host evaluates after each change, because its reads are not known.

A module of a sheet still evaluates each cell in each run. A change of a formula, of the keys or of the edges also makes a new run without results.

### 7.6 Fusion of list ops

This section is the design of the roadmap item COMPILE-FUSE (`REVIEW.md` §11). Steps 1 to 11 are done, but the bench result of step 9 is open. They are the option `fuse` (COMPILE.MODULE.FUSE.OFF), the facts of the lists (COMPILE.MODULE.FUSE.FACTS) and the clean form (COMPILE.MODULE.FUSE.CLEAN). The fourth step fuses `flat` over `each` (COMPILE.MODULE.FUSE, COMPILE.MODULE.FUSE.ITEM). The fifth step fuses the chains of `append`, and `sortBy` sorts a fresh array in place (COMPILE.MODULE.FUSE). The sixth step lets `AO` take a fresh first list (COMPILE.MODULE.FUSE.ADOPT). The seventh step gives one frozen `vex.list` for each run (COMPILE.MODULE.FUSE.OUT). The eighth step gives a small sort in place an insertion sort (COMPILE.MODULE.FUSE.SORT). The tenth step removes the keys that no code reads (COMPILE.MODULE.FUSE.VALUES). The eleventh step fuses the maps, so a chain of filter, map, `append` and `sortBy` is one loop (COMPILE.MODULE.FUSE.PIPE).

The test `spec-coverage.test.ts` fails for each ID of `spec/README.md` without a test. Thus an ID stayed in this section until its test existed. Then it moved to the spec.

#### The cost of a chain of list ops

Each list op of a module makes a new array of `[key, value]` pairs. The next op reads that array once, and then no part reads it again. Before a list op reads a list, the helper `V` scans the list for the error sentinel `E`.

The shapes module of ireko (`NODE_SHAPE`, the file `shape.generated.js` on the branch `vex-shapes` of ireko) has many such chains. For example, `fill` gives one band, `append` joins it to the bands of the children, and `flat` makes one list. Then `sortBy` sorts the cut points, and the list envelope `LO` gives the value of the run.

The workflow `shapes-bench.yml` of ireko measured vex-compiler 0.17.2 on a tree of 1111 nodes. The module call takes 2.76 times the time of the hand code of ireko. A full layout takes 1.58 times, and the gate of a full layout is 1.1. A CPU profile of the module before 0.17.2 gave these shares of its self time:

| Group | Share | Hot lines and parts |
|---|---|---|
| alloc | 0.47 | `AP` (append) 21 %, `V` 7 %, `FL` (flat) 4 %, `FI` (fill) 2.5 %, the pushes of pairs, the garbage collector |
| envelope | 0.32 | `LO` (the list envelope) 8 %, `LI`, `G`, `CT`, `VW`, the checks `k_*` and `v_*`, the tests of the sentinel |
| dispatch | 0.14 | `SK` (sortBy) 9 %, the loops of the bodies, `Q` and `L` |
| bandops | 0.07 | The ops of `BandDomain` |

The groups are the groups of `profile-summary.mjs` of ireko. That script puts `V` in alloc, because `V` is mainly a copy of a list. Three facts make most of this cost unnecessary:

- Most lists exist only between two ops. Such a list needs no array of its own.
- The value of `append`, `flat`, `drop`, `take`, `setNth`, `without`, `sortBy` and `fill` has no error items. `V` removes each error item or raises the error. The next op does not know this fact, so `V` scans the list again.
- The value of the shapes module does not depend on the key. The host reads only the value at the key 0, but `LO` makes the envelope again at each key.

The module already makes one loop for an aggregate over an `each` (the method `#list` of `Printer`). These aggregates are `count`, `sum`, `mean`, `min`, `max`, `any`, `all`, `none`, `first` and `reduce`. Fusion extends that loop to the ops that build a list.

#### The roles of the ops

A chain has a source, zero or more stages and one sink. A source is an array that exists before the chain. A stage reads each item once, in order, and gives zero or more items. A sink takes the items and gives the value of the chain.

| Op | Role in a chain |
|---|---|
| A name, a constant of the run, a column, a cell, a list of the input | A source. The chain reads its array. |
| `each` over the records or over an axis of the space | A source. Its loop gives the targets. |
| `each` over the axis `list`, also with `where` and `as` (map) | A stage. It gives the value of the body for each item with a value. A false test of `where` gives no item. |
| `fill(n, v)` | A source of `n` items with the value `v`. In a body, `fill(1, v)` is one item. |
| The empty literal and a list literal | A source of fixed items |
| `flat` | A stage. It gives the items of each list item, in order. |
| `append(a, b)` | A stage. It gives the items of `a`, then the items of `b`. A chain of appends has one output. |
| `if(c, a, b)` with two lists | A stage. It gives the items of the branch that `c` selects. |
| Filter: `flat` over `each` with the body `if(c, fill(1, x), empty)` | A stage. Vex has no op `filter`, so the shapes pilot has this form. It gives `x` when `c` is true. |
| `sortBy`, also with `by` | A sink. It collects the items into its buffer and sorts them. The sorted buffer is the source of the next chain. |
| `count`, `sum`, `reduce` and the other aggregates | A sink with a running value, as in the module of today |
| `fold` and `iterate` over the axis `list` | A sink in a later step. In the first steps, the list of a fold is a source. |
| The list envelope (`LO`) | A sink. The loop makes the items of the `vex.list`. |
| `get`, `indexOf`, `nth`, `setNth`, `without`, `drop`, `take`, `reverse` of `each` | A barrier in the first steps. The chain stops before the op, and the op reads an array. |

#### The rule of a fusion

A list fuses into the op that reads it when each of these conditions is true:

- The op that makes the list is a source or a stage, and the op that reads it is a stage or a sink.
- The program reads the list at one place, one time. A name that the program reads twice is a source, also the list of a node of the memo. A list that a loop reads at each step is a source too.
- The list does not escape. It is not the value of a name of a loop, a cell, a column or a field of a record. It is also not an argument of an op, an argument of a call or the value of a call. The value of the run is the one exception (COMPILE.MODULE.FUSE.OUT).
- The two ops are in the same body. A fusion does not cross the body of a function, the `try` block of `ifError`, or the body of `L`, `Q` or `T`.
- The option `strict` of each op of the chain is a literal. Thus the printer knows the mode of each op.

The list of the body of an `each` fuses into `flat` of that `each` by the same rule. Then the body pushes its items into the output of `flat`, and the `each` has no list of its own. A chain that obeys the rule becomes one loop over its source. Each stage becomes code in the body of that loop. The sink holds the one output: an array, a sort buffer or a running value.

The shapes module shows the limit of the rule. The list of the cut points (`b25`) has three readers, so it is a source. Each of the three filters over it fuses, and so does the append of their three outputs.

#### Error items stay correct

The interpreter is the reference. A fused chain gives the values and the errors of the interpreter for each program (property P17). A module has one sentinel `E` for each error, so the order of two failures does not change the value. Each op of a module is pure: it gives a value or it throws, and it changes nothing. Thus a stage that starts earlier gives the same items. These rules keep the semantics:

- **Lenient by default.** An item that fails in a stage gives no item downstream. A list op of the interpreter skips the error item of that stage in the same way (LIST.LENIENT).
- **Strict.** With `strict` on the op that reads the stage, a failure raises the error with `F()`. Thus the whole chain gives the sentinel, as the strict op of the interpreter gives the error.
- **No part of a failed item.** The loop keeps the length of the output before the code of each item. A failure sets the length back. Thus a body that pushes one item and fails at the second adds no item. In the interpreter, the whole value of that body is one error item.
- **Error items of a source.** An error item of a list of the input or of a cell stays where the interpreter meets it. The loop skips it, or with `strict` it raises the error with `F()`.
- **Sinks.** `sortBy` collects only the items with values, so it sorts the items of the interpreter. An error of its op `by` stays the error of the chain.
- **Barriers keep the errors in place.** `ifError` is a barrier, so a fusion moves no failure into its `try` block or out of it.
- **The stack.** The fused code calls fewer functions, so it uses less of the call stack. The budget of the stack of a sheet (`SH`) counts its own frames, so the budget does not change.

#### The type proof: lists without error items

The printer keeps the facts of each list in `ListInfo`. Fusion adds the fact `clean`: no item of the list holds the sentinel. `inner` keeps the fact for each level of a list of lists.

The kind of an item alone cannot prove the fact, because a list of each kind can hold the sentinel. But the printer checks each value with `G` or a check `k_*` before it stores the value in a list. Only two places put the sentinel into a list: the catch of an item of `each`, and an error item of the input (`LI`). A cell of a column of lists holds the list of another formula, and the first steps do not keep its facts. Thus these rules prove the fact `clean`:

- The value of `append`, `flat`, `drop`, `take`, `setNth`, `without` and `sortBy` is clean, because `V` removes each error item or raises the error.
- The value of `fill` is clean, because its value is a checked value. A list literal is clean when it has no error items. The printer puts `E` at the place of an error item of a literal (LIST.LITERAL).
- The value of an `each` is clean when its body is `safe`, the fact of the printer for code that cannot throw.
- A fused chain gives a clean list, because it pushes only items with values.
- A name of a loop is clean when its first value is clean and each step gives a clean list.
- The printer prints the first values of a loop before it knows the facts of the steps. Thus it examines the form of each step before the loop. The forms are a clean op, a literal without error items, `if`, `ifError`, `let`, an inner loop and the names.
- A name of a `let` in a step has the fact of the form of its binding. The value of an inner loop has the fact of the form of its result, with the facts of its own names.
- First, each name with a clean first list has the fact. Then the printer removes the fact from each name whose step does not prove it. It stops when no name changes. The items of a name of a loop do not keep the facts.
- A list of the input and a cell of a column of lists are not clean.
- With `fuse`, the fact `clean` of each list argument is a part of the signature of a function (COMPILE.MODULE.LIST.CALL). Thus the parameter of `merge` in the shapes module is clean. The facts of the items of a list of lists and the fact `fresh` are not a part of it.
- A function for a list that is not clean also serves a clean list. Thus a call takes the function of its exact signature, else that function, else it prints a new one. A function prints at most two times for one set of kinds, and the shapes module prints `merge` once.
- A key of the memo is not clean. In the shapes module, no node of the memo has a list key, and a part of the structure of the memo makes more nodes.
- With `fuse` false, the signature is the signature of step 2, so the printed code does not change.

The fact `fresh` tells that no other part of the code holds the array of the list. Only the value of `fill` is fresh in step 2, and a fused chain is fresh in step 4. A read of a name, the value of a call, a column of the run, a memo node and an item are not fresh. A branch of `if` is fresh only when both branches are fresh.

The printer also counts the reads of each list node, from the form of the program (`readCounts` of `module.ts`). The parent of a node reads its value once. A branch of `if` and of `ifError`, the body of a `let` and the result of a loop give their value to the parent. Thus they get the count of the parent.

A binding gets the count of the reads of its name. An argument of a call gets the count of the reads of its parameter. A read in the body of an `each` or of a function, in a test or in a step counts `Infinity`. The first values and the steps of a loop also get `Infinity`. The printer gives `Infinity` to each constant of the run, column of the run and node of the memo that it prints. The function `listFactsOf` of `module.ts` gives the facts of each list node to the tests.

The fact `clean` removes the envelope where it holds (step 3, COMPILE.MODULE.FUSE.CLEAN). Each clean helper has the name of its helper and the last letter `C`:

- `V(l, s)` of a clean list is `l`, so `SBC`, `SKC`, `TKC`, `DRC`, `WOC` and `IXC` have no scan and no option `strict`. The append of two clean lists is `concat`, and `AOC` appends into the list of its name.
- `flat` prints `FLC` only when the list and its items are clean. An op with two lists prints the clean form only when both lists are clean.
- A loop over a clean list has no test `A[q][1] === E`. Thus a loop whose body cannot throw has no `try`.
- A reduction over a clean list has no test of the sentinel.
- `count` of a clean list is its `length`, and `first` and `nth` are `FSC` and `NTC`. They read the array with no `VW`. Thus no property `vw` goes on the array, which was the cost of 0.17.1.
- `LOC` and `LVC` do not test the sentinel at each item. Each level of a list of lists must be clean.
- `get` has no clean form, because `GT` has no scan of `V`.

The clean form does not move a part of the code. Thus each part evaluates in the order of the plain form, and the order of the reads of the cells does not change.

#### What a fusion emits

- One loop for each source, and one output array for each sink. A fused chain uses no `FI`, `AP`, `FL` or `V`.
- `fill(1, v)` in a stage prints one push of `[0, v]`. `fill(n, v)` with a computed count prints the check of `FI` and a loop.
- An append of several parts pushes each part into one output, in order. A part that is a source prints a loop that pushes its items.
- `sortBy` with `by` collects the items in the loop of the stage before it. `SKI` and `SKN` keep the sort values in an array of their own, so they make no pair for an item. After the sort, the next stage reads the buffer. This removes the copy of `V`, the `map` before the sort and the `map` after it.
- `LO` of a fused chain makes the items of the `vex.list` in the loop.
- **Adoption (COMPILE.MODULE.FUSE.ADOPT).** `AO` takes a fresh list as its own array, so the first append of a loop makes no copy. A fresh list is the output of a fused chain or of `fill`, and no other part holds it. The last append to a name after its loop pushes into the array of the loop when no part reads the name after it. An append of `fill(1, x)` into that array pushes the item directly. The rules of the adoption follow this list.
- **One envelope for each run (COMPILE.MODULE.FUSE.OUT).** A value of the run that does not depend on the key gets one `LS` for each run. Each key gets that object. The printer tests the levels of the value: a value with no levels reads no key. The `L` of the envelope evaluates on the first read, so a run with no keys makes no envelope. An error stays the error of each key. `LS` and `LSC` give a frozen list, because the keys share the object. They keep no object on the array. `LO` and `LOC` give a list of one key, and they print no freeze. Thus a module with no shared list has no freeze of a list.
- **The cheap sort (COMPILE.MODULE.FUSE.SORT).** `SBI` uses an insertion sort for a list of 64 items or fewer, and it calls no comparator function. The test `>` moves an item only past a larger value, so equal values keep their order. A longer list uses the stable sort of the engine. With `by`, `SKI` and `SKN` call no comparator function. The next part of this list tells how they sort. The check of the kinds of the sort values comes before each sort. `SKN` is `SKI` with no such check, because each sort value has the kind `number` and the check of that kind. The limit counts the items at the sort, because a fresh list has no error items. Only the sort in place changes. `SB`, `SK`, `SBC` and `SKC` keep the sort of the engine.
- **The sort values (COMPILE.MODULE.SORT.KEYS).** With `by`, the module prints a loop at the sort. It puts the sort value of each item into a new array, and the helper gets the two arrays. Before, the helper called a function for each item. V8 can not inline that call, because each sort of a module gives another function to one helper. For 48 items or fewer, `SKI` and `SKN` use an insertion sort of the two arrays. For a longer list, they find the sorted runs one time and merge them in pairs. Each pass halves the number of runs, and a sorted list needs no merge. Of two equal values, the item of the first run comes first.
- **Values without keys (COMPILE.MODULE.FUSE.VALUES).** A list is an array of the values of its items when no code of the module reads a key. Else it is an array of pairs. The two forms come from one print, as the next part tells.
- **The input without a copy (COMPILE.MODULE.FUSE.INPUT).** `LA` checks each item of a plain list. In a module with lists of values, it gives the array of the host itself. An op changes only an array that the module made, so it does not change the input. `VW` and `GT` keep a note on the array of a list, so a module with one of them makes a copy of each list. The checker of the lists marks no list of the input as fresh, so a result is a copy.
- The fused code uses no new global, so the test of `MODULE_GLOBALS` (V-060) does not change. It makes no own property on an array.

#### Values without keys

The printer knows only at its end if a part of the module reads a key. Thus the text of a list has marks, and `itemsAs` writes the marks in one of two forms. A second print has a cost (COMPILE.MODULE.COST), and one form with marks has only the cost of the replacement.

- Three marks stand for the start of a pair, the end of its key and its end. One more mark stands for the read of the value of an item. Another one stands for the read of its key. The marks are control characters. `JSON.stringify` escapes each control character of a text of the program, so no text of a program holds a mark. The copy of a function of a domain keeps its text.
- A helper that shows a key needs the pairs. These are `GT`, `WO`, `LO`, `LS`, `LV` and their clean forms. The columns of lists of a sheet need them too. A print with such a helper takes the pairs.
- A loop over a list reads the key of each item. The last pass removes that read when no code uses it (COMPILE.MODULE.SIZE.KEY). A read that stays has the text `NO_KEY` in the form of values. Then the printer takes the pairs.
- The choice is for the full module, so all parts of a module use one form.
- A clean and fresh list of values with no inner list is the plain result itself, and the module prints no `LPC` for it.

With the default `envelope`, a module whose result is a list shows its keys. Thus the gain is for a module with `lists: "plain"`, or for a module whose lists stay inside.

#### The rules of the adoption

The variable `w` of a name of a loop holds the array of the last append (COMPILE.MODULE.APPEND.OWN). `AO` pushes into its list only when the list is `w`. Each other list gets a copy. Step 6 changes only the first value of `w` and the appends that use it:

- The step of the name has the form of COMPILE.MODULE.APPEND.OWN, so no other part of the loop reads the name after the push (COMPILE.MODULE.APPEND.READ).
- The first list of the name must be clean and fresh. Then `w` starts with that list, and the first append pushes into it. Each other first list starts `w` with `null`, as before.
- These lists are not fresh: a read of a name, a literal, a constant of the run and a node of the memo. A column, a cell, the value of a call and a list of the input are not fresh too. A list that can hold error items is not clean.
- After the loop, an append of the result can push into `w`. The result is a read of the name, an `append` of such a form, an `if` of two such forms or a `let`.
- No other part of the result reads the name. Thus no part reads the old list after the push.
- A `let` of the result can bind such a form to a new name, as `out2` for the last list of a sweep. Then the body is a form of the new name, and no other binding reads the name of the loop.
- An `ifError` of the result is not a form. Thus its fallback reads the list without the items of the failed append.
- The check `l !== w` stays at run time. It covers a loop with no step and a first list that is not fresh.

With these rules, no other part holds the array of `w` at a push. An error of a step stops the loop, so no part reads the array after the error. The value of the loop is not fresh, so the next op does not change the array.

Step 6 also removes the list of one item of an append into `w`. These rules apply to the direct push:

- The right list must be `fill(1, x)`, with the literal count 1 and two arguments. `fill` builds that list at the place of the append.
- Then the append prints `l.push([0, x])`, with the key 0 of the interpreter. It makes no list of `FI` and uses no `AOC`.
- The code of `x` throws on an error, so the pushed item is not an error item at any time. An error of `x` stops the loop, as before.
- The name must take its first list, and no `let` on the path of the form binds the name again. Then the list of each append is `w`.
- When a `let` can bind the name to another list, or the first list is not fresh, the push goes through `AIC` or `AI`. Each helper has the check `l === w`. When the check fails, the helper copies the list into a new array and pushes the item into the copy (COMPILE.MODULE.APPEND.PUSH).
- A list of more than one item, a literal, a constant of the run and a list that a binding holds keep `AOC`. A literal of one item is a constant of the run, so it keeps `AOC` too.
- `FI` is in the module only when a part prints it. A direct push, `AIC` and `AI` do not use `FI`.

In `NODE_SHAPE`, the names `out` of the sweep and `acc` of the pairs start with `fill(0, x)`, so they take their first lists. Their steps push in place, and so do the appends of their results. Each append pushes its item directly, as the hand edit of ireko does. The name `open` also takes its first list (COMPILE.MODULE.APPEND.OTHER). Its list can be a filter, so its append goes through `AWC` with the check `l === w`. `fill` makes no list for it.

The chain of the cut points of the shapes module is an example. The program is `flat(each(list(p), if(sized(y), append(fill(1, y), fill(1, end(y))), empty)))`. Before the fusion, each band makes three arrays and three pairs, and `V` scans three lists:

```js
const A = G(p);
const L = [];
for (let q = 0; q < A.length; q++) {
  const j = A[q][0];
  let x;
  try {
    if (A[q][1] === E) F();
    const y = A[q][1];
    x = op_sized(y) ? AP(FI(1, y), FI(1, k_domain_Band(op_end(y))), false) : G(c22);
  } catch {
    x = E;
  }
  L.push([j, x]);
}
const b = FL(L, false);
```

After the fusion, the chain is one loop with one output. `p` is the value of `append`, so it is clean, and the loop has no test of the sentinel:

```js
const A = G(p);
const o = [];
for (let q = 0; q < A.length; q++) {
  const y = A[q][1];
  const m = o.length;
  try {
    if (op_sized(y)) {
      o.push([0, y]);
      o.push([0, k_domain_Band(op_end(y))]);
    } else {
      const z = G(c22);
      for (let i = 0; i < z.length; i++) o.push(z[i]);
    }
  } catch {
    o.length = m; // flat is not strict: the item that failed adds no item
  }
}
const b = o;
```

With `strict` on `flat`, the `catch` block is `F()`. The check of a band (`k_domain_Band`) stays, because a band of NaN gives an error in the interpreter too.

#### What does not fuse

- A list with more than one read. Such a list is a source, as the list of a node of the memo or of a name of a loop is.
- A list that escapes. It goes into a cell, a column, a field, an argument of an op or a call, or the value of a call.
- A chain across the body of a function, across `ifError`, or across the body of a constant of the run or a column.
- The barriers `get`, `indexOf`, `nth`, `setNth`, `without`, `drop`, `take` and `each` with `reverse`. `GT` keeps its index on the array, so `get` needs the array.
- A chain with an option `strict` that is not a literal.
- A list of the input, with its check `LI`. The check comes before the run, and it throws a `VexContractError`.
- `fold` and `iterate` over the axis `list`, in the first steps. Their steps read the list in order, so they can be sinks later.
- Tier 2 of the run time (`tiered`). Its lowering has its own fusion of the aggregates (`#fused` of `lower.ts`).

#### Requirement IDs

`COMPILE.MODULE.FUSE.OFF`, `COMPILE.MODULE.FUSE.FACTS` and `COMPILE.MODULE.FUSE.CLEAN` moved to `spec/README.md` with steps 1 to 3. `COMPILE.MODULE.FUSE` and `COMPILE.MODULE.FUSE.ITEM` moved with step 4. Step 5 added the chains of `append` and the sort in place to `COMPILE.MODULE.FUSE`, with no new ID. `COMPILE.MODULE.FUSE.ADOPT` moved with step 6, and `COMPILE.MODULE.FUSE.OUT` moved with step 7. Step 7 added the frozen form of a shared list to `COMPILE.MODULE.LIST.RESULT`. `COMPILE.MODULE.FUSE.SORT` moved with step 8, and `COMPILE.MODULE.FUSE.VALUES` came with step 10.

#### Measure before a release

A release that claims a speed gain carries its bench result in the pull request. The work measures in this order:

1. Profile the module of 0.17.2 again with `shapes-bench.yml` of ireko. The shares above are from before 0.17.2.
2. Edit the generated module of ireko by hand on the branch `vex-shapes`, as the bench-only commit `6aacd40` did.
3. Start `shapes-bench.yml` three times, and record the medians of the module call and of the full layout.
4. Continue only if the module call takes at least 25 % less time. Else, change this design first.
5. Make the release only after the bench of the generated module gives the result of the hand edit.

#### The steps of the work

Each step is one pull request. P17 and the golden files check each step, and the step changes no value. Step 7 changes no value too, but its list is frozen.

1. Add the option `fuse` (COMPILE.MODULE.FUSE.OFF) with no effect, and a bench case for `SHAPE_COLUMNS` in `bench/gate.ts`. Done.
2. Add the facts `clean`, `fresh` and the count of the reads of each list node (COMPILE.MODULE.FUSE.FACTS). Do not change the printed code. Done.
3. Print the clean form (COMPILE.MODULE.FUSE.CLEAN). Remove `V`, the test of the sentinel and `VW` where the facts hold. Done.
4. Fuse `each` with `flat`, also the filter form and `fill(1, v)` in a body (COMPILE.MODULE.FUSE, COMPILE.MODULE.FUSE.ITEM). Done.
5. Fuse the chains of `append`, and make `sortBy` a sink. Done. A chain fuses only when a part pushes its items, because a copy loop costs more than `concat`. An `each` next to an array also keeps `concat`, but not in a `sortBy`, because the sort then needs no second array. In a sheet with a search, a chain that reads a cell keeps its arrays. The interpreter reads each cell of an append also after an error, and the fused chain stops at the first error.
6. Make `AO` take a fresh list, and the last append after a loop push in place (COMPILE.MODULE.FUSE.ADOPT). Done. A literal is not fresh, so a loop that starts with the empty literal keeps its first copy. That copy has no items, so its cost is small. Then an append of `fill(1, x)` into the array pushes its item directly, with no `FI` and no `AOC`.
7. Make one frozen envelope for each run (COMPILE.MODULE.FUSE.OUT), in a MINOR version (§7.6, the open questions). Done. Only a list that one object serves to more than one key is frozen, with its array of items and its nested lists. The helpers `LS` and `LSC` print this form. Each other list of a result is not frozen, as in version 0.17.2. These lists are a value that reads a key, a column of lists of a sheet and each list of a module of `fuse` false. Thus the option `fuse` changes the frozen state of a list that reads no key, and it changes no value. With `fuse` false, each key keeps its own envelope, so a bench can compare the two forms. A plain array stays one array for each key, and it is not frozen. The decision covers only the `vex.list`, and a host can change an array. A column of a sheet keeps one list for each cell, so no two keys share a list, and the list is not frozen. A list in an argument or in a field stays frozen (`LV`, `LVC`), as in version 0.17.2 (COMPILE.MODULE.LIST.ARG, COMPILE.MODULE.LIST.FIELD). The array keeps that object, so more than one key can read it.
8. Make the sort in place cheap for small lists (COMPILE.MODULE.FUSE.SORT). Done. A list of 64 items or fewer gets an insertion sort, with the results of the interpreter. This step has no bench result, so it claims no speed gain.
9. Run P17 with `fuse` on and off, and the mutation lane of the compiler in CI. Then make the release with its bench result. The random properties of each space use the two forms of `fuse`. The mutation lane and the releases have the fusion. The bench result against the hand code is open.
10. Remove the keys of the lists when no code reads a key (COMPILE.MODULE.FUSE.VALUES). Done. The modules `tree` and `avoid` of ireko are smaller by 2 %. Their speed needs the bench of ireko in CI, so this step claims no speed gain.
11. Fuse `each` over the axis `list` as a stage (COMPILE.MODULE.FUSE.PIPE). Done. The loop of a list goes into the loop of the `each` that reads it. The items of an `each` go into the output of `append` or into the buffer of `sortBy`. An `each` over the list of an `append` or of a `sortBy` keeps a loop of its own. An append can have more than one loop, and a sorted buffer is an array. A list of a reversed axis, of a `fold`, of a name, of the memo and of a column keeps its array. A constant of the run keeps its array when its reader reads the key, because each key makes the list again without it. A chain that is a constant in full is one loop. So does each list of a sheet with a search. The property P17 of `module-fuse-pipe.test.ts` compares random chains with the interpreter, with `fuse` on and off. This step has no bench result, so it claims no speed gain.

These golden files change. The files in `packages/core/src/__golden__` do not change, because they are the IR and the traces of tier 1:

| Step | Golden files of `packages/compiler/src/__golden__` |
|---|---|
| 1, 2 | None |
| 3 | `module-list-build.js`, `module-list-loops.js`, `module-list-values.js`, `module-tree.js`, and a new file `.off.js.txt` with the text of `fuse` false for each one |
| 4 | `module-list-build.js`, and a new `module-fuse.js` with the chains of `NODE_SHAPE` |
| 5 | `module-fuse.js`. The programs of the other files have no chain of `append` with a part that pushes. |
| 6 | `module-fuse.js`, also for the direct push. The loops of the other files start with a literal, a name or a list of the input, so they do not take their first lists. |
| 7 | `module-fuse.js`, the one golden file of a module whose value is a list. The two hashes of the modules of `fuse` false in the tests change only by the text of `LO`. |
| 8 | `module-fuse.js` and `module-plain.js`, only by the text of `SKI`. No other golden file prints `SBI` or `SKI`. The two hashes of the modules of `fuse` false do not change. |
| 10 | `module-plain.js` and `module-tree.js` have no keys. The files of the modules that give a `vex.list` keep their pairs. |
| 11 | `module-list-build.js`, `module-list-loops.js` and `module-list-values.js`. The two hashes of the modules of `fuse` false do not change. |

#### Open questions

- **The form of one envelope for each run (decided 2026-10-29).** The value of the run is one frozen `vex.list` for each run, as `LV` gives, and each key gets that object. These facts support the decision:
  - The interpreter is the reference, and its `vexList` is frozen (`packages/core/src/list.ts`). The `LO` before step 7 gave a list that was not frozen, so the frozen form agrees with the reference.
  - The memo of a module already gives the same object at each origin (§13.2, the memo of each space). Thus the identity of a value is not a part of the contract.
  - The host of ireko only reads the value (`valuesOf` in `shape-vex.ts`).
  - A host that changes the value of the run gets a `TypeError` in strict code, or no change. The project treats this as a breaking change. Thus step 7 goes into a MINOR version (0.18.0 or later), with a changeset that tells the change.
- **Only a shared list is frozen (decided 2026-11-03).** The first form of step 7 froze each list of a result. A freeze protects only an object that two keys share, so a list of one key pays for the freeze and gains nothing. A paired measure on one runner compared three forms of the shapes case. The ratio is the time of the module over the time of the hand code, so a lower ratio is better. Each freeze gave 1.92. A freeze of each `vex.list` but not of its items gave 1.87. No freeze gave 1.76. `LO` makes a new `vex.list` at each key, with new nested lists. Thus a change of a list of one key changes no result of another key.
- **Values without keys (decided 2026-12-22).** Step 10 gives a list of values with no keys (COMPILE.MODULE.FUSE.VALUES). The work feared two texts for each helper. The marks of the printer give the two forms from one text.
- **The model of the full layout.** The model `1 + 0.26 × (module ratio - 1)` gives 1.46 for 2.76, but CI measured 1.58. The difference is approximately 0.12, and the wrapper `shape-vex.ts` of ireko is the probable cause. Thus the gate of 1.1 can also need a change of the wrapper.

### 7.7 Sums over the packs of columns

This section is the first step of the roadmap item RADIALGAP. The angle sum of the radial pilot adds a term for each child at each radius. In the old module, each term called a function, and each call read a column through its memo. Each item also had a try of its own.

A module prints a fast loop for a list op that obeys these rules:

- The op is `sum`, `mean`, `min` or `max`, without `reduce`. The step of these ops cannot throw.
- The axis is `all`, with no test, no address and no reverse order. The order of a sum of numbers is a part of its value.
- The term is a number. It has no loop, no cell, no node of the memo and no function of its own. Each function that it calls is at the start of a run, and the body of that function obeys the same rules. A part of the term that is a column counts as one read.
- The code of the term reads a column of the run, in the term or in a function that it calls.

Then the printer prints the term again. The body of each call is at the place of the call, as the body of a `let`. Each read of a column of the run at the item reads the **pack** of the column. A pack is an array with the value of the column at each record. The first loop of a run that reads it makes it, with the helper `QA`. Each later loop of that run, and each parameter, reads the same array.

A part of the term that is a column of the run is the read of its pack, so its calls do not print again. The second print puts at most 64 calls at their place. Thus a chain of calls costs a linear time.

The term must read the record only through packs. If it reads the record in another way, the loop keeps its first code. The loop also keeps its first code if the second print needs a new column or more than 64 calls. Where a rule does not apply, the module is the same as before.

The fast loop gives the values of the interpreter (P17):

- The pack holds the error sentinel of an error value, as the column does. Thus each read of a pack gives the value of a read of its column. A column catches each error, so a pack that evaluates all the records changes no value.
- One try covers all the items. An item that throws stops the inner loop, and the outer loop continues at the next item. Thus an error item is skipped. With `strict`, the try is outside the loop, and the first error item is an error of the op.
- The step comes after the value of the item, so an error item adds nothing. An empty collection, or a parameter that makes each item an error, gives the sum 0. The mean, the min and the max of no item are errors.

The unit tests are in `packages/compiler/src/module-pack.test.ts`. A change of the emitted code for a program that obeys the rules is a change of the code, not of the semantics. Its golden files change for that reason only.

### 7.8 The pair test: packs in a fold and an exit

This section is the second step of the roadmap item RADIALGAP. The pair test of the radial pilot is a `fold` in a `fold`. The name `ok` of each fold has the step `and(ok, ...)`. In the old module, each child called the functions of its angle step, of its radius and of the distance. The loops also went to the last child after the first pair that was too close.

The first part is the **exit** of a fold (COMPILE.MODULE.EXIT). A name whose step is `and(name, ...)` stops at false. A name whose step is `or(name, ...)` stops at true. After its stop, each step of the name gives the same value and evaluates no other argument. When each name with a stop stops, the loop leaves:

- When the steps of the other names cannot throw and the result does not read them, the loop leaves at once with `break`. The checks and the tests of the targets must not throw too.
- Otherwise a second loop goes on from the next target, in the order of the loop. It runs the checks, the tests and the steps of the other names only. Then it leaves.
- A fold with an append into its own list (COMPILE.MODULE.APPEND.OWN) has no exit.

The exit gives the values of the interpreter (P17). The interpreter evaluates the names of each step in order, and the first error is the value of the fold. After the stop, a name with a stop cannot give an error. Thus only the other names, the checks and the tests can give an error, and the second loop evaluates all of them in their order. For example, an angle that overflows after the first pair that is too close is still the error of the pair test.

The second part reads the **packs** in a fold (COMPILE.MODULE.PAIRS). A fold over `all`, with no test, no address and no reverse order, prints its steps again when no name holds a list. In this print, each read of a column at the focus of the fold reads the pack of the column, as in §7.7. Each read at the focus of a loop in the steps reads a pack too. A column of a call of the function that the printer prints has a pack too. Each call of the function makes its pack again, at the first loop that reads it.

Each call at such a focus is the body of its function at the place of the call. The rules of §7.7 for the second print apply. Where the second print fails, the fold keeps its first print. A fold whose first print reads no column that can have a pack has no second print.

A pack evaluates its column at each record, also at a record that the loop does not reach. Thus a pack costs more than a column when the loop leaves early. A column catches each error, so a pack changes no value and no error.

The unit tests are in `packages/compiler/src/module-pairs.test.ts`. They compare the module with the interpreter on error items after a stop, an overflow after a stop, empty collections and collections of one record. They also check the radial pilot on small rings.

## 8. Bounded iteration

The fixed point `fix` of step B is in tier 2 and in modules (COMPILE.FIX, COMPILE.FIX.MODULE). Both lower a column to an array with a value for each key, in the order of the keys, and to a loop of rounds:

- The rows of `init` fill the array. Each round makes the array of the next values. A round without a change ends the loop and keeps the old array, as tier 1 does. Thus a round that moves 0 to -0 changes no row.
- `last` reads the array at the index of the focus. In a loop over the keys, the index of the loop is that index. At the key of a list, tier 2 looks up the index, and a key outside the space gives the error of FIX.LAST.
- Tier 2 evaluates each row in a block of its own, as a binding does. A row with an error does not stop the next rows, so each extension of a round evaluates. After the loop, one error is the error of the node. Two or more errors go to `worstRow` of the core, and then to `#ARGS` with their causes (FIX.ERROR). `#DEPTH!` of an extension goes to tier 1, as in each other node.
- A module has one error sentinel, so the first row that fails stops the column. The exception is a row that reads a cell. A flag holds its failure until the end of the loop, so the search of a sheet sees each read.
- A read of a row has the level `ROUNDS` in a module. A value with this level is not a constant or a column of the run, because a row changes in each round. A column that reads no key is a lazy constant of the run. It evaluates on its first read, as a branch of the interpreter does.

The rules of the kinds and of the limit come from the core (`fixRounds`, `fixValueError`, `joinKind`, `worstRow`), so each tier has one copy of them. One case stays refused. A module has no record at a key of a literal or of `fill`. Thus a column at such a key gives the reason of the axis `list` (LIST.LITERAL). P17 tests random columns in tier 1, tier 2 and the module (`arbFixProgram`).

Vex has no loop, so each program ends. The language keeps this property, and it gets **bounded** iteration:

- `fold(axis, init, step)`: a reduction in the order of the axis, with an accumulator in an expression.
- `iterate(n, init, step)`: `n` steps of an expression. A fixed point stops at a stable value or at a limit.
- **Domain kernels**: ops of a domain for the algorithms of data structures. Vex composes them.

`packages/pilots` has these strategies of ireko as programs:

| ireko | In Vex |
|---|---|
| `tree`, the tidy tree | A `fold` over the children, with lists of bands as names (`ireko-tree.ts`) |
| `layers`, the layers | `iterate` loops with lists as names, for the search, the longest path and the eight passes (`ireko-layers.ts`) |
| `avoid`, the router | A heap and a search in `iterate` loops (`ireko-route.ts`). The kernel op `aStar` can replace the search (§8.2). |

Each new construct goes through each stage. The stages are the interpreter, `explain`, `deps`, JSON, the builder, the formulas, the reference interpreter of the test kit and the compiler.

### 8.1 The design of `fold` and `iterate`

Each construct is a new kind of expression. It binds names for its steps, as `let` binds names for its body.

| Kind | JSON | Children, in order |
|---|---|---|
| `fold` | `{ "tag": "fold", "axis", "init", "step", "result", "at"? }` | the values of `init`, the values of `step`, the tests of `where`, the expressions of the address, `result` |
| `iterate` | `{ "tag": "iterate", "limit", "init", "step", "until"?, "result" }` | the values of `init`, the values of `step`, `until`, `result` |

`init` is a record of names and expressions: the names of the loop and their first values. `step` is a record of some of these names and an expression for the next value of each. Each step evaluates all its expressions with the values before the step, and then all the names get their new values. A name without a step keeps its value. `result` evaluates at the node with the last values, and it gives the value of the construct.

A value of a loop is a value of a name, not a field of a record. Thus a bisection holds two numbers, `lo` and `hi`, and the compiler holds each name in a local variable, as a loop of ireko does.

A fold evaluates `init` at the node. Then it evaluates `step` at each target of the axis, in the order of the axis. The focus of a step is the target. A target that a test of `where` removes has no step. The first error of a value, of a test or of `result` is the value of the fold.

An iteration evaluates `init` at the node, and then `step` up to `limit` times, at the same position. `limit` is a whole number from 0 to 100000 in the expression, or a data limit. Thus each program ends.

A data limit (ITERATE.LIMIT.DATA) names an axis, and the limit is the number of targets of that axis. It is the first construct of step B. The limit is not a free expression, for these reasons:

- A count is a whole number from 0, so a data limit has no negative or fractional case to check at run time.
- A count is finite in each run, because the space and each list are finite. So the language stays total.
- `iterate` over a data limit makes the steps of a `fold` over the same axis. So LOOP.SIZE needs no new rule, and a limit that reads a list of an outer loop counts as a use of it.
- The axis `list` gives the count of a list. A number that is not a count needs a free expression, and that stays out of step B at this time.

The cap of 100000 stays. A loop can make heavy steps, so a large input must fail with a defined error and not take a long time. A count above the cap gives `#NUM!` of the kind `limit` (ITERATE.LIMIT.ERROR). The same error wraps each failure of the axis, so a host reads one error for each cause.

Tier 2 counts the targets in a loop, and a test of `where` that fails goes to tier 1 as each failure does. A module uses the strict `count`, so an error item stops the count there too. A count that reads no key is a constant of the run, so a module counts one time for each run (COMPILE.MODULE.LIMIT.ONCE). A walk over a list of the nodes then costs its steps at each key, and tier 2 still counts at each key. Neither tier reads a limit that is a number at run time, so such an `iterate` keeps its code and its speed.

Without `until`, the iteration makes `limit` steps. With `until`, the test evaluates before each step and after the last one. A true test stops the iteration, and with no true test the value is `#NUM!`. The first error of a value, of the test or of `result` is the value of the iteration.

A step is a function of the values before it. Thus a step that gives the same values again gives them at each later step, and an implementation can stop there.

These constructs give the full ring of `radial`. The code of ireko adds the angles one after another, so a fold gives the same bits. It finds the radius with a loop that doubles it until a test is true, and then with 50 steps of a bisection. These are an iteration with `until`, and an iteration with the limit 50.

Each stage has the loops. The formulas have `ITERATE(limit, name, first, step, ..., result, UNTIL test)` and `FOLD(axis WHERE test, name, first, step, ..., result)` (FORMULA.ITERATE, FORMULA.FOLD), and the Vex view of a formula shows them as calls of the builder. Tier 2 has a local for each name and a labeled loop. A new value of another kind stops the program, and tier 1 evaluates it. A module has a `let` for each name and a `for` loop. Each name has a level of its own, so a part of a step that reads a name stays in the loop. A loop that reads no key of the run is a constant of the run. Thus the bisection of a ring evaluates once for each run, not once for each child.

### 8.2 The design of domain kernels

A kernel is a domain whose values are data structures. Two examples are the bands of the shape of a subtree and the index of a sweep over boxes. Its ops run the algorithms. A value of a kernel does not change: an op gives a new value. Vex composes the ops: a fold builds a structure, and an op reads it.

- **Kinds.** A value of a domain without a primitive type has the kind `domain:Name`. An op with `returns: "domain"` gives this kind, and a parameter `domain` takes it. Thus a site on such a value is static (KIND.STATIC) when each domain before its domain has a primitive type.
- **Modules.** A module copies the function of each kernel op, as for each other op. A kernel domain gives `samples`: values for the check of each copy. An op that reads a name outside itself gives a reason, not code.
- **Schema.** A field of the records can have the kind of a domain. The module checks it with the copy of `is` of the domain.
- **Scans.** A fold over the keys before the origin evaluates at each origin again, so a run costs O(n²). A scan gives each prefix in one pass, so the run costs O(n). The angles of `radial` and the packing of `tree` are such folds. A module prints the angles of `radial` as a scan (COMPILE.MODULE.SCAN).

The first kernels are the bands of ireko for `tree`, and a sweep over boxes for the check `OVERLAP`.

Two searches are kernel ops too: `depthFirst` and `aStar` of `DigraphDomain`. A search with `iterate` makes a new list for each step, and each step is a set of nodes of the program. A kernel op writes into arrays that no other code sees, so it stays a pure function. The specification fixes the order of ties (DIGRAPH.DFS, DIGRAPH.ASTAR.TIES). The back arcs give the same layers as the search of the strategy `layers` of ireko, and a property test holds this.

The router `avoid` keeps its program. Its costs need the direction of the last step, so a node is a pair of a point and a direction. The op finds a route of equal cost, but not always the route of ireko (§13.3).

The kinds of domains are done (KIND.DOMAIN): a module holds the values of a kernel, also through a fold. Three needs of the kernels are decisions of the owner:

- **Functions.** Vex has no functions, so the test of a radius of `radial` is in the program four times. Its module is 2.6 kB, and the code of ireko is 1.1 kB.
- **Lists as values.** A test of a radius needs the angle of each child. Without a list, a fold over the pairs computes each angle again for each pair. The sweep of `OVERLAP` also needs all the boxes as one value.
- **The reverse order.** The strategy `tree` packs the row from the last child to the first, too. An axis of Vex has one order, so that packing is not a fold.

### 8.3 Proposals for the three needs

Each proposal keeps the programs total: each evaluation ends, and it gives a value or an error value. The owner decides each one.

| Need | Proposal | Size | It unblocks |
|---|---|---|---|
| Functions | A `let` binds a function: the new node `fn` with names of parameters and a body. The new node `call` applies a bound function to arguments. A function cannot call itself, so each call ends. `deps` reads the body with the arguments. A module prints one JavaScript function, and tier 2 puts the body at each call. | Large | The radial module prints its test of a radius once, so it gets smaller than 2.6 kB. |
| Lists as values | A `let` binds a list of `each`, and the new axis `axes.list(v(name))` has the items of that list as targets, in their order. The list ops `sortBy`, `take` and `at` give new lists. A module keeps a list as an array. | Large | The sweep of `OVERLAP`: the boxes in one sorted list. The angles of the children once for each node. |
| The reverse order | The new axis `axes.reverse(axis)` has the targets of an axis in the reverse order. A fold over it starts at the last target. A module prints a loop from the end. | Small | The packing of `tree` from the last child. |

The recommended order is the reverse axis first, because it is small. Then the functions, because the module of each strategy gets smaller. Then the lists, because only `OVERLAP` and the angles need them.

The status on 2026-10-17:

- The reverse axis is done (AXIS.REVERSE). A module prints a loop from the end.
- Functions are done in the interpreter, in `deps`, in tier 2 and in a module (FN.BIND, FN.CALL, FN.TOTAL, FN.ARGS and FN.VALUE). Tier 2 puts the body at each call. A module prints one JavaScript function for each function and each set of kinds of its arguments. With functions, the radial module went from 2940 B to 1960 B of minified gzip.
- Lists as values are done in the interpreter (LIST.VALUE, AXIS.LIST, LIST.SORT, LIST.TAKE and LIST.NTH). The op of the proposal `at` has the name `nth`, because the builder has the method `at(key)`. Tier 2 has them too (COMPILE.LIST.VALUE, §4.1), with the axis `list` (COMPILE.LIST.AXIS). A module keeps each list as an array of pairs of a key and a value, and an error item holds the error sentinel. A list of the run, for example the sorted boxes, evaluates once for each run. A list is a value only in a binding, as the head of a list op and as the list of the axis list.
- The list ops that build lists are done in the interpreter (LIST.DROP, LIST.APPEND, LIST.WITHOUT, LIST.FLAT and LIST.BUILD). They are the first block of design E of the study of recursion. Tier 2 gives them with the code of the interpreter (COMPILE.LIST.VALUE).
- `setNth` is done in the interpreter, tier 2 and a module (LIST.SETNTH, LOOP.SIZE.SETNTH, COMPILE.MODULE.SETNTH). A step replaces one item of a list without an `each`. The size rule counts the list and the value one time each. A `rec` of the fields of one old record is valid (LOOP.SIZE.PART). A `rec` of two whole old records stays refused.
- Arrays as lists are done in the interpreter (LIST.ARRAY, LIST.INDEXOF and LIST.FILL). An array of a field or of a name is a list where a list op or the axis `list` needs one. Its keys are its positions. A domain or a function of the host with the op comes first, so each earlier result stays. Tier 2 gives `indexOf`, `includes`, `fill`, `distinct`, `group` and `join` (COMPILE.LIST.VALUE). Tier 2 gives a list op on an array with the code of the interpreter (COMPILE.LIST.ARRAY), so the two tiers give the same result (P17). A module has `indexOf` over a list since block 3, and `fill` since 2026-10-27 (COMPILE.MODULE.FILL, §13.3), but not `includes`, `distinct`, `group` or `join` yet (LIST.INCLUDES, LIST.DISTINCT, LIST.GROUP, LIST.JOIN). An array is not a list of a module, so the kinds of an array do not decide an op of a module.
- Lists as the state of a loop are done in the interpreter (LOOP.LIST, LIST.GET, LIST.LITERAL and BUILD.LIST.LOOP). They are the second block of design E of the study of recursion. A name of `fold` or `iterate` holds a list, and a step reads the old value at a key with `get(list, key)`. Tier 2 has them (COMPILE.LIST.VALUE).
- Lists in modules are done (COMPILE.MODULE.LIST, block 3 of design E, 2026-10-25). A module has the ops of the two blocks, `get`, `indexOf`, list literals and lists as names of loops. Thus force layouts and the engine of ireko can be modules. The module prints plain loops and arrays, with no call to the interpreter.
- Graph spaces and `reduce` in modules are done (COMPILE.MODULE.GRAPH and COMPILE.MODULE.REDUCE, 2026-10-26). Thus the force pilot is a module with plain loops (§13.3, "Graph spaces and reduce"). Its ops came from `XYDomain`, because a module could not copy the methods of `Vec2Domain` at that time (COMPILE.MODULE.FORM changed this).

The decisions of the third block:

- A key of a module list is a number for the position of a record, or a text for a key of a literal. `get` and `without` compare the text of each key. Thus a read of the focus stays fast.
- `get` keeps an index of the keys on the array of the list. The array does not change after the op that makes it. Thus a step that reads each key of a list of `n` items costs O(n), as in the interpreter.
- A list op over a `let` with literal options is the list op over the body of the `let`. A builder sheet prints `sum(let($0 = 0, each(…)))`. Thus the `each` stays one loop with a running value.
- The first list of a name of a loop fixes the kind of its items. Each step must give a list of the same kind. The empty literal fits each list, but its items have no kind. Thus the step of the name decides that kind (COMPILE.MODULE.LOOP.EMPTY). When no step decides it, an op on a `get` of the name gives a reason.
- The focus of the axis `list` is the position of a record. A key of a literal is not such a position. Since COMPILE.MODULE.FILL, the axis `list` over such keys gives a reason only when it reads a record at a target.
- Since 2026-10-27, a loop over the axis `list` can name its items with `as` (COMPILE.MODULE.LIST.ITEM, §13.3, "The names of the items").
- Other constructs give a reason too. These are `flat` over a list of values and `append` of a list of lists and a list of values. An array as a list gives a reason. Since 2026-10-26, the value of a program and the branches of `if` and `ifError` can be lists ("Lists in cells" below). Since 2026-10-26, a module has graph spaces and `reduce`, so the force pilot is a module ("Graph spaces and reduce" below).

The decisions of the second block:

- The op has the name `get`. The domain `NDVector` has `get(name)` for the value at a key of a vector, and a `Map` of JavaScript has `get(key)`. The builder has the method `at(key)`, and `lookup` suggests the `LOOKUP` of a spreadsheet, with the key first.
- A key that no item has gives `#N/A`, as a missing field does (REF.MISSING). An error item is not an item of its key, as LIST.LENIENT tells for each list op.
- Two items can have one key (LIST.APPEND). `get` gives the value of the first one, so `append(new, old)` puts the new values before the old values.
- `get` takes the key as a value. Vex has no read of the key of the focus. Thus a record that a step reads by key keeps its key in a field, for example `id`. The force pilot does this. A read of the key of the focus is a new kind of expression for each stage. Thus it waits for a need that a field cannot meet.
- A list literal is the JSON form of the list, because a list is plain data. Thus a document writes the empty list as `{ "kind": "vex.list", "items": [] }`. A literal has fixed keys. A list with a computed key comes from an axis, for example `where`.
- The interpreter keeps an index of the keys of each list that `get` reads. Thus a step that reads each key of a list of `n` items costs O(n), not O(n²).

Tier 2 puts the bodies of functions in at most 10000 places in one program (`MAX_CALLS`). A function that calls another function twice doubles its body. Thus a chain of 15 such functions puts the first body in 16384 places. Over the limit, tier 1 evaluates the program. A module prints each function once, so it has no limit.

The printed functions of a module:

- A parameter can hold the error of its argument, as a name of a let can. A read of it checks for the error. Thus one function serves each call with arguments of the same kinds.
- The function takes the focus and the origin of the call only if its body reads them.
- A function that reads a name of the place of its binding is at that place in the code. Each other function is at the start of a run, so a constant of the run and a column of the run can call it.
- A key of a constant of the run has the number of the binding of each function that it calls. Before, two functions with one name made two calls with the same text. The calls shared one constant, and the second call gave the value of the first.

### 8.4 Recursion: decided

A function cannot call itself (FN.TOTAL). Thus each call ends, and each program stays total. This section gives the first options for a function that calls itself. The study of recursion compared them with the calculations of ireko.

The decision of 2026-10-24: the vex session decided the four questions of the study with its recommended answers, by the rule of the owner. The owner can change them.

- The engine of ireko is in scope, with its strategies. Thus tree spaces and sheets go into modules (design D).
- Functions keep FN.TOTAL (option A). No calculation of ireko needs a function that calls itself.
- List ops build lists, and a list can be the state of `iterate` (design E). Design E comes first.
- The engine uses sheets as they are, with no self node. A sheet column already reads itself at the children or at the parent.

The status on 2026-10-25: design D is done (§13.3). Tree spaces are in modules (COMPILE.MODULE.TREE). The formula columns of a sheet are in modules too (COMPILE.MODULE.SHEET). On 2026-10-26, the place pass of the engine became a sheet module with no search (§13.3).

The current language already has two forms of recursion:

| Recursion | The form of Vex | Why it ends |
|---|---|---|
| A loop: a function that calls itself as its last step | `iterate` with a limit and `until` | The limit. At the limit, a test `until` that is not true gives `#NUM!`. |
| A calculation over the levels of a tree: the size of a node from the sizes of its children | A sheet: a formula column that reads the same column at the children | A tree is finite, and a cycle of cells gives `#CYCLE!`. |

The options for more:

| Option | The design | Cost | Risk |
|---|---|---|---|
| A. No recursion | Keep FN.TOTAL. The docs show the translation to `iterate` and to a sheet. | None | A calculation that needs a stack has no form, for example a walk of a nested value. |
| B. Recursion with a depth limit | The new node `letrec` binds functions that see each other. Each call counts a depth, and a depth over a limit gives `#NUM!`, as `iterate` does. | Medium. Tier 2 cannot put the body at each call, so it needs real functions with a counter, as a module has. | A limit in the program is a number that the author must choose. A deep tree gives `#NUM!`, not a value. |
| C. Recursion over the structure | A function can call itself only at a key of an axis that goes down: `children` or `descendants` of a tree. The call moves the focus to the child. | Large. It needs a check that each recursive call goes down. | A graph has no direction that always goes down, so a graph needs `#CYCLE!` as a sheet does. |

The first recommendation was A at this time, and C only when a program of ireko needs it. The strategies of ireko calculate one container from its children, and the engine of ireko walks the tree. Thus no strategy needs recursion. Option C keeps the idea of Vex: a value at a position from the values at other positions. Option B adds a limit that the data does not decide.

## 9. Packages

- `@mark1russell7/vex-compiler` is a new published package. It has the analysis, the lowering, the back end of JavaScript source, the tiers, and `emitModule` for builds. The core stays small, because a page that does not compile does not load the compiler.
- The core gets the optional field `returns` of an op spec. It also exports the functions that generated code calls: the space functions and the dispatch of an op.
- The API of the compiler:

| Function | What it does |
|---|---|
| `generate(expr, options)` | The loop IR and the JavaScript source of a program, with its constants. The source is for the domains of the options. It is pure, so a build can use it. |
| `load(generated)` | A program of tier 2, made with `new Function`, for the options of the source |
| `tiered(expr, options)` | Tier 2 when it can, and else tier 1. After a failed check, tier 1 does that evaluation again. |
| `emitModule(programs, options)` | An ES module for a build, standalone or with the fallback. It comes in phase C3. |

Each program has the `Program` interface of the core (`run`, `explain`), so each tier can replace another tier.

## 10. Tests

- **Property P17**: on random programs and random spaces, `tiered` gives the result of the interpreter. Since decision D13 of `REVIEW.md`, both also give the result of the reference interpreter of the kernel of coeval. The test also reports the share of programs in tier 2, so a fallback cannot hide a gap.
- **Golden files** of the generated source for fixed programs. A change of the generated code shows in the diff.
- **The speed gate** of the nightly workflow: generated code against the hand-written loops for the programs of the speed lane, with no fallback. In phase C1, each limit is approximately twice the measured ratio. Phase C2 sets the limit 1.2.
- **Standalone modules**: a test imports a generated module and compares it with the interpreter.
- The mutation lane covers the compiler package at 95 % or more.

### 10.1 The record of the share of tier 2

The file `packages/pilots/share-record.json` keeps the share of tier 2 for each source of real programs (roadmap item CORPUSGATE). Each row has these counts:

- the programs and the programs of tier 2, and the program share,
- the runs, the runs with a value, the values of tier 2, and the value share,
- the reasons of the programs of tier 1, by count,
- the site and the reason of each value that tier 1 gave for a program of tier 2, by count (`fallbackSites`),
- the runs that tier 2 finishes on the default path (§2.2), and their share of the runs (`defaultShare`).

`defaultShare` is lower than the other shares, because the first 64 runs of each program stay in tier 1. The cases of the record start many programs only a few times.

The public sources are the pilots, the example sheets and each corpus file in `packages/pilots/corpus`. A corpus file holds programs with the input of the tool `vex_evaluate`, and a line on each program. The test `share-record.test.ts` computes the public rows again with a fixed seed. It fails when a share is lower than its record, or when a fallback has a new site.

A row with `ci: false` comes from a private source. Its counts come from a local computer, and CI does not compute them.

To update the record:

1. Start `pnpm --filter @vex/pilots run share-record`. The script writes the public rows again and keeps each row with `ci: false`.
2. Examine the diff of the record. A lower share needs a reason in the pull request.
3. To add a corpus, put its file in `packages/pilots/corpus` and start the script again.

### 10.2 The scale ladder

The file `ladders/vex.json` is the scale ladder of Vex, in the format `rigor-ladder/1` of rigor-bench. It has the rungs 10, 100, 1,000 and 10,000. Each rung gives a size in three dimensions, and each dimension has one program:

| Dimension | Program | Reads of the fields of one record |
| --- | --- | --- |
| `records` | the share of each value in the total | 2 |
| `tree-nodes` | the three columns of the bill of materials | 4 |
| `grid-cells` | one step of the diffusion of heat | 9 |

The budgets are counts, not times:

- One record has at most 9 reads of its fields, at each size. The interpreter reads each record of the table one time for each key, so it goes over this limit at 10 records.
- No value differs from plain TypeScript.
- No run goes back to the interpreter.

The counts are the same on each machine. The test `packages/pilots/src/scale-ladder.test.ts` runs each rung in each pull request, and `ladderVerdict` decides. Each rung is locked, so a rung over a budget is a failure. The time of the programs is not in the ladder: the speed gate holds it.

To add a rung, put it in the file. To add a dimension, also add its program to `SCALE_RUNS`.

## 11. Decisions of the owner

The owner made these decisions on 2026-10-13:

1. The compiler is a new stage after the IR (option 2). The interpreter stays as it is, and properties prove that the compiler gives its results.
2. The architecture has the stages of §2 and the tiers of §2.1. The build and the run time use one compiler.
3. Vex is the source of the strategies of ireko, compiled at the build of ireko.
4. Vex has only bounded iteration (§8), so each program ends.

The owner made these decisions on 2026-10-16:

5. The moves `key` and `index` take an expression (NAV.COMPUTED). Thus `deps` knows only that such a read goes to some key.
6. The size budget of the core of ireko can go up for the generated strategies.
7. Phase C4 comes after the computed moves.

## 12. Roadmap

| Phase | Deliverables | Done when |
|---|---|---|
| C1 The compiler | The package, the loop IR, the back end of JavaScript source, `tiered`, the checks and the fallback, P17, golden files, the speed gate | Done on 2026-10-13 (§13). P17 passes, and the speed lane is 2.3 and 1.6 times the loops. |
| C2 Speed | The fast path of each op site in the source, the records of a space by index (SPACE.RECORDS), the memo of work that does not depend on the origin (COMPILE.MEMO), aggregates by group (COMPILE.GROUP), sheets with fixed addresses | The speed lane is within 1.2 times the loops. A run at each key costs O(n) for work that does not depend on the origin, and O(n times the groups) for an aggregate by group. These are done (§13.2), also the compiled formulas of a sheet run and the static order of its cells. |
| C3 ireko | The kinds (§3.2) and `returns` on the ops of the built-in domains, then the inline forms (§7.1), `grid` as a Vex program, standalone modules in the build of ireko, then the closed form of `radial` and the audits | The golden files of ireko do not change, and its benchmarks hold |
| C4 Iteration | `fold`, `iterate`, domain kernels, then `tree` and `layers` of ireko | Each construct passes each stage, and the layouts of ireko do not change |
| C5 Later | Cell reads in the generated code (§7.4), other back ends, recalculation (§7.5) | A decision of the owner |
| C6 Fusion | The fusion of list ops in modules (§7.6): one loop for a chain, lists without error items, one envelope for each run | P17 passes with the option `fuse` on and off (`P17 COMPILE.MODULE.FUSE.PIPE` in `module-fuse-pipe.test.ts`), and the module of the shapes of ireko is at 1.4 times the hand code or less. The part of P17 is done. The part of the 1.4 is open, because no bench proves it |

A separate item: the mutation score of the test kit was 95.47 %, near the gate of 95 %. Tests for its survivors gave it 99.5 % (2026-10-15). Note of 2026-11-05: this score counts a time-out of the clock as a stopped mutant. A re-read follows the lane PR.

## 13. Record

### 13.1 Phase C1

Phase C1 is done. The package `@mark1russell7/vex-compiler` has the loop IR (`loop.ts`), the lowering (`lower.ts`), the printer of JavaScript (`js.ts`), the runtime (`runtime.ts`) and the tiers (`tiers.ts`). The spec has the requirements COMPILE.TIERED, COMPILE.FALLBACK, COMPILE.TRACE and COMPILE.SOURCE.

The tests:

- P17 compares `tiered` with `evaluate` on three generators: the whole grammar, the chains of the builder, and list ops over axes. Tier 2 gave approximately 97 %, 85 % and 90 % of the values. The gate of the share is 50 %.
- The work put ten defects into the lowering, one at a time. P17 found each of them.
- The unit tests alone cover each statement and each branch of the package. The golden files hold the source of five programs.
- The mutation score is 100 % (997 mutants). Note of 2026-11-05: this score counts a time-out of the clock as a stopped mutant. A re-read follows the lane PR. Seven comments disable 30 equivalent mutants, each with its reason. Two tests count the reads of the host, so they find a cache that does not operate.

The speed, measured by `bench/gate.ts` on one machine:

| Program | Hand-written loops | Tier 1 | Tier 2 |
|---|---|---|---|
| The nearest other box, 60 boxes | 1 | 80 | 2.3 |
| One step of the Game of Life, 16 by 16 | 1 | 120 | 1.6 |

Two caches of the runtime give most of the speed:

- Each op site keeps the method of its last receiver. At each call, a read of the property must give the same method, so a changed prototype gives the new method. (§14.4 of the review did not add a cache without this read.)
- Each costly axis keeps its targets for each space and focus. A space does not change, so the targets do not change.

The rest of the time goes into the reads of the space and into the checks that the semantics need, for example `valid`. Phase C2 removes this time with the kinds and the inline forms.

These cases operate in tier 1: an `each` with an error item, and the axis `list` over an error item. Each exception that is not an error of an op also operates in tier 1. Since COMPILE.EXT, an error of an extension operates in tier 1 only where it is the result (§4.1).

An item for the owner: npm trusted publishing needs the package on npm. Before the next release, the owner publishes `@mark1russell7/vex-compiler` once, or adds its trust, as for the other packages.

### 13.2 Phase C2: the speed lane

The first part of phase C2 is done. Two changes give the speed:

- **The fast path of each op site is in the source.** The options give the facts of each site: the domain whose op comes first, and the kinds and the lifts of its parameters (`facts.ts`). The printer writes a guard and the call of the op for each site, and each failed guard goes to the dispatch of the runtime. Before this change, all sites shared the code of the runtime. Thus the engine saw each op and each receiver at one place, and it did not optimize the calls.
- **A loop reads the records by index.** Each space of the core has `records`, in the order of its keys (SPACE.RECORDS). A loop over the keys reads `records[i]`, and the targets of an axis come with the index of each target.

The rules of exactness do not change. A guard uses `is` of a domain outside the `try` of the op. Thus an exception of `is` stops the program, and tier 1 gives the result. The interpreter counts such an `is` as `false`, so tier 1 is necessary there.

The speed, measured by `bench/gate.ts` with alternate samples on one machine:

| Program | Phase C1 | Phase C2 |
|---|---|---|
| The nearest other box, 60 boxes | 2.3 | 1.0 to 1.1 |
| One step of the Game of Life, 16 by 16 | 1.6 | 1.05 to 1.13 |

These figures are from a local machine. The runners of CI measure 1.5 to 1.66 for the nearest box and 1.2 to 1.3 for the Game of Life (2026-10-14 to 2026-10-19). Until 2026-10-19, each step of the gate sent its output into `tee` without `pipefail`, so a failed gate did not fail the nightly job. From that day, the steps use the shell `bash`, which sets `pipefail`. The limit of the nearest box is 2, and the limit of the Game of Life stays 1.5. C1 measured 2.3, so a loss of the fast paths still fails the gate.

From 2026-11-02, `bench/gate-processes.ts` starts each case of the gate in 11 fresh processes of its own (GATENOISE). The cases measured before a case changed its heap and its JIT state. In one process with all cases, V8 tenured an allocation site in the tree case. That arm stayed slow for the rest of the process. The nested radial case gave 2.7 there, and 3.85 alone. The header of `bench/gate.ts` gives the limits for each CPU model and the 10 CI runs that set them. Since 2026-11-18, `processVerdict` of rigor-bench decides each case. Each process prints one read line as JSON (`bench/gate-reads.ts`), and a wrong tier, a fallback or other limits block the case.

The shapes case has a large spread of its process ratios: 1.41 to 1.77 in one CI job (41572269874). Three inputs of a dispatch of `speed-gate.yml` help to find the cause (GATEGC):

- `case` gives the cases of the gate of the compiler, from 0. Case 5 is shapes. With a case, the core gate does not start.
- `node_flags` gives flags of Node.js to each process, for example `--max-semi-space-size=64`.
- `gc` makes each process count the garbage collections in each timed measurement of each arm (`bench/gc.ts`). The summary gives the medians of each case.

Without these inputs, the gate does not make the observer of the garbage collector, so no time changes.

The input `alloc` of `profile.yml` measures the allocations of one case, and it starts no CPU profile (TREEALLOC). The script is `bench/alloc.ts`. It has no timing and no limit, so the load of the machine does not change its numbers.

- Each process runs one arm: the module, the hand loops, or tier 2 in the tree case.
- The regime `warm` gives the numbers of the arm. A fixed count of runs goes first, and `--single-threaded` makes the optimizer part of each run.
- The regime `split` is `warm` with no inlining, so each helper keeps its frame in the attribution.
- The regime `cold` has no optimizer, so it shows each allocation of the source.
- The heap counters give the bytes over a window with no garbage collection. The sampling heap profiler, at an interval of 1 byte, gives the objects, their sizes and the path of functions.

The artifact keeps the JSON record of each process.

An app does not give each program its own process. Thus `bench/in-app.ts` runs all cases of the gate in one process, in the gate order, and repeats that in 11 processes. The record gives the count of slow processes of each case. A process is slow when its ratio is above the slow line of the gate. This is a record, not a gate.

The plan had the kinds (§3.2) and the inline forms (§7.1) in this phase. A spike measured each change: the fast paths and the records by index give the target without them. The kinds are necessary for a module without a runtime, so they move to phase C3. The inline forms change the API of the domains, and they give more speed than the target, so they moved to phase C5. Later they moved to phase C3, after the kinds: a value in its components needs its kind.

#### The memo of each space

A node with a loop whose value depends only on the space has the same value at each origin. Such a node reads no focus and no origin, and no name from outside it. It also uses no table and no extension (`memo.ts`).

The program keeps a memo for each such node, with an entry for each space (COMPILE.MEMO). An entry holds the value of the node, or the fact of an error. Thus a run at each key of a space evaluates the node once. A space does not change, so the entry stays correct.

The memo needs no new API: the usual run at each key gets the gain. A value from the memo is the same object at each origin. The interpreter makes a new value at each origin, but the two values are equal and frozen.

The gate measures the share of each value in the total. The run at each of 1000 keys costs 2.0 times the run at each of 500 keys, so the cost is O(n). The cost of the interpreter grows 4 times, because it is O(n²).

Phase C2 adds three tests. A property gives many runs of one program on the same spaces. A test counts the calls in a node of the memo. A test gives the nodes of the memo for each kind of expression.

The mutation score of the compiler is 100 % of 1364 mutants. Note of 2026-11-05: this score counts a time-out of the clock as a stopped mutant. A re-read follows the lane PR. Comments disable 68 equivalent mutants, each with its reason. Most of them are labels of a `case` that gives the same value as a missing case.

#### Aggregates by group: the keys of the memo

A node can read the origin through a few values only: its keys. "The largest width in the column of the origin" reads the origin only through the column of the origin. Then the value of the node depends only on the space and its keys. The memo has an entry for each space and each value of the keys (COMPILE.GROUP).

The analysis (`memo.ts`) gives the keys of each node. A key reads the origin or a name from outside the node, and nothing that the node binds or reads at its own targets. A loop that reads the origin is a part of the node, not a key.

The program evaluates the keys where the node is. Inside the node, the value of each key replaces the key, also when the key has an error. Thus each error stays at its place. The node needs no new declaration from the domains, because the entry of a value of the keys is the value of the node itself. Each column evaluates once, so an aggregate by group costs O(n times the groups), not O(n²).

The memo keeps no entry whose keys hold an object or a function. Each run can make a new object, so such entries only fill the memo. The keys 0 and -0 have different entries, because an op can tell them apart.

The plan had a different solution: one pass for all groups. That needs an `eq` op with the equality of JavaScript, and a domain does not declare this. The keys of the memo need no such declaration.

#### Sheets: compiled formulas in a run

A `SheetRun` takes the option `compile`, for example `tiered` (SHEET.COMPILE). The run then evaluates each formula of a column with its compiled program. A cell reference stays an extension, so the search of the run does not change. An error of a cell reference, for example `#CYCLE!`, is an error of tier 2 (COMPILE.EXT). Where the error is the result, tier 1 evaluates the formula again, and the run gives the result of tier 1.

A formula compiles once for each compiler and its options, also across runs. A compiled program reads the cells of the active run, so it does not depend on one run. The formula of a single cell evaluates once in a run, so the run does not compile it.

The sheet app keeps the IR of each formula while its text and its context stay the same. Thus a change of a value compiles no formula again. With the compiler, the examples of the app take approximately 0.8 times the time of the interpreter. A property compares a run with `tiered` and the recursive reference, with each budget of the stack.

#### Sheets: the order of the cells

`SheetRun.fill` evaluates each cell of a table in a static order (SHEET.FILL). Each column comes after the columns that it reads. The keys of a column follow its reads from itself:

- A read of an earlier row gives the key order, and a read of a later row gives the reverse order.
- In a tree, a read of the children puts each child before its parent. A read of the parent puts each parent first.
- A read of the sibling after reverses the order of the siblings.

In a fill, a cell reference only looks for a finished cell. Thus the fill has no search and no recursion. A cell that reads a cell that is not finished goes to the search, so a cycle still gives `#CYCLE!`. The order only changes the speed, not a result.

The results of the finished cells are in a map for each column, by key. Before, one map had a text id for each cell. A key of an array space finds its record by its position.

| 20000 rows: a running total and a column that reads it | Time |
|---|---|
| The search, before | 160 ms |
| The search, with the new maps | 55 ms |
| A fill with the interpreter | 26 ms |
| A fill with `tiered` | 13 to 20 ms |

The sheet app and `table()` of the builder fill the table first. The remaining time is in the extension of each cell reference and in the maps. A standalone module of a sheet reads the cells of a column as an array (§13.3). A `SheetRun` with `compile` still reads each cell with the extension. That is an open item of phase C5.

### 13.3 Phase C3: ireko

#### The grid pilot

`@vex/pilots` has the strategy `grid` of ireko twice: `gridArrange` copies the arithmetic of ireko, and `GRID_PROGRAM` is one Vex program that evaluates at each child. Column widths and row heights are aggregates by group (COMPILE.GROUP). The start of a column is a sum over the earlier columns, in the order of the additions of ireko. A property compares the two on random layouts. The bits are the same in the interpreter and in tier 2, with no fallback.

#### The kinds

A domain can declare `primitive`: the JavaScript type of its values (KIND.PRIMITIVE). An op can declare `returns`: the kind of its result (KIND.RETURNS). The law checker of the test kit checks both declarations on random values. The scalar domains declare them.

`generate` takes a `schema`: the kind of each field of the records and of each variable. The lowering knows the kind of each literal, of each read of the schema, and of each result of an op with `returns`. The kinds go through `if`, `ifError`, the bindings, the list ops and the memo. When the kinds of the values of an op site decide its op, the site uses that op with no guard (KIND.STATIC). A read against the schema, or a result against `returns`, stops the program, and tier 1 evaluates it. A property compares such programs with the interpreter, also on records that break the schema.

#### The size of the generated code

ireko has a budget of 15 kB of minified gzip for its core, and its core uses 13.72 kB. Thus a generated strategy must fit in approximately 1.3 kB.

| The source of `GRID_PROGRAM` (376 nodes) | Bytes | Gzip |
|---|---|---|
| Tier 2, without a schema | 156909 | 24375 |
| Tier 2, with a schema: each op site is static | 135044 | 20539 |

The source of tier 2 has approximately seven lines for each node: the checks of each read, the blocks of the memo and the bindings. The kinds remove the guards, but most lines remain. Thus a standalone module has another printer.

#### Standalone modules

`emitModule` prints a program as an ES module with no import of Vex (COMPILE.MODULE). The module checks the schema once, at the start of a run, and an input against the schema throws a `VexContractError`. The module has statements and loops, as a person writes them:

- A binding is a variable, and a list op is a `for` loop with a running value.
- An error of Vex is a thrown sentinel. A binding, `ifError` and an item of a list op catch it, as in the interpreter. A key with an error gives `VEX_ERROR`.
- Each op is the text of the function of its domain. Thus the module has the bits of the interpreter. The printer gives samples of their kinds to each function and to its copy. A function that reads a name outside itself gives a reason, not code.
- An op whose function is one expression of operators, numbers, its parameters and the functions of `Math` is inline, with no call. An assignment, a call of a value and a quote stop the inline form.
- A part that depends on no key of the space is a constant of the run. It evaluates once, before the loop over the keys.
- A node of the memo with a loop of its own is one function of its keys. Two nodes with the same expression share the function.
- A node whose key is only in one test of a list op keeps its items. One pass gives the items, and each lookup uses them. With the test `===`, the lookup is a map of the groups. With `<` and values that do not decrease, the lookup is a binary search on the prefixes.

The printer takes a part of the language. It takes an array space, a tree space, a graph space or a space of named records. It takes the fields and the variables of the schema, and the axes `all`, `others` and `window`. A tree space also has the move `parent` and the axes of a tree ("Tree spaces" below). A graph space has the axes of a graph ("Graph spaces and reduce" below). Each op site must have a static op, and another construct gives a reason.

A property compares random programs with the interpreter, and the grid pilot compares the module with the code of ireko. The golden files `__golden__/module-*.js` keep the text of some modules, so a change of the text shows in review.

| The strategy `grid` | Bytes | Gzip |
|---|---|---|
| The module of `GRID_PROGRAM` | 9440 | 2768 |
| The module, minified | 4360 | 1851 |
| `grid.ts` of ireko, minified | 2615 | 1186 |

The module is a part of the core of ireko, so its helpers are small. The helper of a node that keeps its items has only the parts that the nodes of the module use. Only the checks before the run throw a `VexContractError`, so each catch of the run gives the sentinel directly. A count of all the items, whose body cannot fail, is the count of the records.

A branch of ireko (`vex/grid-module`, not merged) uses the module in the strategy `grid`. The 213 tests of ireko pass, also its golden SVG files. The size check of its core gives 14.97 kB of 15 kB. Before the module, it gave 13.72 kB.

#### The speed of a module

The first printer made one expression with closures for each node. Its module was approximately 15 times slower than the code of ireko. In the benchmark of the engine of ireko, the trees of 111 nodes were approximately 2.2 times slower. The printer of statements and loops replaced it.

| One run of the grid | The code of ireko | The module |
|---|---|---|
| 10 children | 1.2 to 1.6 µs | 4.5 µs |
| 100 children | 4.2 to 6.7 µs | 32 µs |

A run of the module is still slower than the code of ireko. Each lookup of a node of the memo goes through a map. But the grid is a small part of a layout. In the benchmark of the engine, four runs alternated between ireko and the module. The two are in the noise of the machine:

| The benchmark of the engine, layouts each second | ireko | The module |
|---|---|---|
| 111 nodes, nested | 1051 and 1537 | 1733 and 1610 |
| 111 nodes, linked | 1018 and 1378 | 1345 and 1390 |
| 1111 nodes, nested | 77 and 117 | 119 and 112 |
| 11111 nodes, nested | 4.7 and 6.5 | 7.7 and 5.8 |

Thus the benchmarks of ireko hold. The branch of ireko waits for a decision of the owner.

#### The radial pilot

The strategy `radial` of ireko puts the children on a ring. Three cases have a closed form: one child, a part of a ring, and a full ring of more than 256 children. A full ring of 2 to 256 children finds its smallest radius with a bisection. That search needs `iterate`, so it comes in phase C4.

`radialArrange` copies the closed form of ireko, and `RADIAL_PROGRAM` is one Vex program that evaluates at each child. `radialClosed` tells if an input has a closed form. A property compares the program with the copy in the interpreter, in tier 2 and in the module. The bits are the same. For this pilot, `NumDomain` has the ops `sin`, `cos`, `asin` and `hypot`.

| The strategy `radial` | Bytes | Gzip |
|---|---|---|
| The module of `RADIAL_PROGRAM` | 3996 | 1291 |
| The module, minified | 2054 | 931 |
| The module, minified, after the module of `grid` | | 637 more |
| `radial.ts` of ireko, minified, after the module of `grid` | 2527 | 1144 more |

The module has no search, so ireko keeps its own code for most rings. The module adds approximately 600 bytes to the core, and the core has 30 bytes free. Thus ireko does not use the module before phase C4. Then one module can replace all of `radial.ts`.

| One run of `radial` | The code of ireko | The module |
|---|---|---|
| 10 children, a half ring | 0.6 to 1.1 µs | 1.3 to 1.8 µs |
| 300 children, a full ring | 17 to 50 µs | 37 to 93 µs |

The module is approximately two times slower. A module without the checks of finite numbers and without the `try` blocks in its loops has the same speed. Thus the cause is elsewhere.

#### The full ring (phase C4)

With `fold` and `iterate`, `RADIAL_PROGRAM` has each case of `radial`, also the search. The test of a radius is a fold over the children, with a fold over the later children in each step. Thus each angle comes from the same sums as in ireko. The bisection holds the test of the middle in the name `good`, so each step tests once. The bits are the same in the interpreter, in tier 2 and in the module.

A constant of the run with a loop is lazy in a module: it evaluates on its first read. Before, the module evaluated each constant before the run, also a loop in a branch that the run does not take. A constant that reads a lazy constant, or calls a function with a loop, is lazy too (V-055). Before, the midpoint of the bisection of `radial` read the two ends of the search, so each run did the search.

A part of a loop over the targets can depend only on the target and on the constants of the run. Then it is a column of the run. The module computes it once for each record, on its first read, with the helper `Q`. Two parts with the same structure share one column.

A part with little work is not a column. Its work counts its nodes, and a node of the memo or a constant of the run counts as one node. A call also counts the nodes of the body of its function, because the body evaluates at each call. A body that is a column itself counts as one node, so its call is not a second column. A node of the memo with keys keeps its costly part for each key already, so a part with one is not a column. Thus the module of `grid` is the same.

| The full module of `radial` | Bytes | Gzip |
|---|---|---|
| Before the columns, minified | 23289 | 4335 |
| With the columns | 23124 | 4914 |
| With the columns, minified | 8433 | 2939 |
| With the columns, minified, after the module of `grid` | | 2628 more |
| With functions (FN.*), minified | 4691 | 1960 |

| A full ring, one run | The code of ireko | Before the columns | With the columns |
|---|---|---|---|
| 6 children | 6 to 14 µs | 190 to 250 µs | 29 to 30 µs |
| 30 children | 23 to 42 µs | 1.2 to 2.1 ms | 124 to 131 µs |
| 120 children | 141 to 372 µs | 11.6 to 15.1 ms | 1.05 to 1.11 ms |

The module is approximately five times slower than ireko, and approximately 1.5 kB larger. Vex has no functions, so the test of a radius is in the program four times. Each copy of the fold over the pairs is a loop of its own. The angle of a child depends on the radius under test, so it is not a column. Thus the fold over the pairs computes it again for each pair. A column with keys keeps a value for the last values of some names. It made the module slower, because most of its keys change at almost each read. Functions or lists in Vex are the better fix.

With functions, `RADIAL_PROGRAM` binds the test of a radius and its parts once, and the module prints each of them once: nine JavaScript functions. The bits stay the same in each stage.

The engine benchmark of ireko in CI (2026-10-18, the nightly runs 39154433914 and 39154435929) measured this module. A layout with the strategy `radial` was 2.0 to 2.2 times slower than ireko. The cause was a defect of the printer. The work of a call counted one node, not the nodes of the body. Thus the call of `need` was not a column. The test of a radius computed `need` again for each pair, with its loop over the next child. The module before functions had the body at each call, so the body was a column. The fix: the work of a call counts the body of its function (V-054).

After the fix, the nightly runs 39155509334 and 39155511159 measured radial at 1.06 to 1.17 times the time of ireko. In the same runs, grid and tree took 0.73 to 0.91 of their time on main. Thus the machine of the branch was faster, and radial is approximately 1.3 times slower. The angle of a child is a running sum, so the test of a radius still computes each step again for each pair. The code of ireko computes all the angles once for each radius.

Two more changes make the module faster. First, take a part of a loop in a loop of a function. It can read its target, the parameters, the origin and the bindings at the root of the body. If it reads a parameter, it is a column of the call. A part without a parameter can have the structure of a part of another function, so it does not get a column of the call. The function keeps the column for each target, from the start of each call. Thus the test of a radius computes the step of each child once for each radius. A body with one loop reads each part once in a call, so its parts are no columns of the call. Second, the bisection of the smallest radius computed its test of the middle in two names, so each step tested twice. The name `small` holds the test, as the name `good` does in the search of the radius.

A local branch of ireko (`vex/radial-module`, after `vex/grid-module`) uses the module in the strategy `radial`. The 213 tests of ireko pass, also its golden SVG files. The core is 16.58 kB, so the branch sets the limit to 17 kB. The benchmark of the engine alternated between ireko and the branch, two times each:

| The benchmark of the engine, layouts each second | ireko | The branch |
|---|---|---|
| 111 nodes | 1881 to 2072 | 1343 to 1599 |
| 1111 nodes | 148 to 169 | 106 to 143 |
| 11111 nodes | 11.8 to 14.7 | 10.1 to 12.3 |

A layout with the strategy `radial` is 15 % to 28 % slower, so the benchmarks of ireko do not hold for `radial` yet.

The gate case of the nested ring of 60 children was 3.85 times the hand code (RADIALGAP). The angle of each child was a fold over the children before it, so a run did n² steps. The hand code adds the angles in one loop. A count of the loops of the module gave these iterations of the fold of the angles:

| Children | The fold at each child | The scan | The hand code |
|---|---|---|---|
| 12 | 144 | 11 steps, 46 tests of the search | 12 |
| 60 | 3600 | 59 steps, 358 tests of the search | 60 |
| 120 | 14400 | 119 steps, 834 tests of the search | 120 |

The module prints such a fold as a scan (COMPILE.MODULE.SCAN). The helper `PF` evaluates the value `T` of each target once, when the run reads the first angle. When the values do not decrease, a binary search finds the prefix of each origin, and each prefix keeps its state. Other values use the loop once for each origin. The other counts of the module are the counts of the hand code, with a small number more of `asin` calls. These are 4439 against 4200 at 60 children.

The per-case gate measured the scan in run 41455264352, with 5 runs on three CPU models. The nested ring of 60 children went from 3.42 to 4.06 down to 2.77 to 3.03. The linked ring of 12 children went from 2.75 to 3.29 down to 2.58 to 2.96. The target is 2.0, so a fixed cost of the module stays. No count shows that cost, so a profile in CI is the next step.

#### The audit pilot

After a layout, the audit of ireko gives two checks. `ESCAPE` finds each node that is not inside its container, the nearest ancestor in the nested mode. `OVERLAP` finds each pair of boxes that overlap.

`ESCAPE_PROGRAM` evaluates at each node, and `escapes` copies the code of ireko. A property compares the two in the interpreter, in tier 2 and in the module. The results are the same. `OVERLAP` is a sweep over the sorted boxes, in O(n log n). A program over the axis `others` costs O(n²). Thus `OVERLAP` waits for the domain kernels of phase C4.

A node of ireko has the index of its container. The first program had only fixed moves, so it found the container with the test `i = c` over all the nodes. The module made a map of the groups for this test, one map for each field of the container. The owner then accepted the computed moves (NAV.COMPUTED): `index(e)` and `key(e)` take the position or the key from an expression, as `INDEX` of a spreadsheet. The program reads each field of the container at `index(c)`, and the module reads `R[I(c, n)]`.

| `ESCAPE` for each node | The code of ireko | The module, the test `i = c` | The module, `index(c)` |
|---|---|---|---|
| 111 nodes | 0.6 to 1.0 µs | 43 to 50 µs | 6.4 to 9.0 µs |
| 11111 nodes | 58 to 161 µs | 9.2 to 11.5 ms | 0.65 to 0.68 ms |

The module is still approximately ten times slower than ireko. It reads the container five times, and it checks the schema of each record. A layout of 11111 nodes takes approximately 150 ms, so the check adds less than 1 % to it.

#### Computed moves

The key of `key` and the position of `index` can be an expression. The expressions of an address evaluate first, at the node, and then the moves apply. Each stage has them:

- The interpreter, `explain` and the reference interpreter of the test kit evaluate them. The random programs of the test kit have them.
- `deps` keeps the expression in the address, and it gives the reads of the expression too. Only a run knows the key.
- JSON keeps the literals of the expression in their JSON form.
- The builder takes a chain in `.index()` and `.to()`. The formulas have `index(e).` before a name.
- Tier 2 evaluates the expressions and gives their values to `addr` of the runtime. The memo counts their reads as reads of the node.
- A module uses the helpers `I` and `K`, which check the position or the key.

A cell reference is data of an extension, not an expression, so its data has only fixed moves. With a computed move, `cell` gives the one item of the axis `window(0, 0)`, whose address has the computed move (SHEET.CELL.COMPUTED).

The column of such a read is static, so the order of the columns sees it. Its key is known only in the run. A read of a finished column reads the array of that column. Another read goes through the search, which finds the edge when the read happens. Thus the module and `SheetRun` make the same reads in the same order. A computed read is the same as a chain of `if` over fixed reads, so the argument of SHEET.ORDER stays. The module has a loop and a list for the window. A program that needs more speed reads a run constant.

The interpreter and tier 2 evaluate each expression of an address before the first move. The code of an address in a module has each expression after the moves before it. Thus a read of a cell in an expression goes into a variable first when a move before it can fail.

#### Tree spaces (design D)

The engine of ireko walks a tree of nodes. Thus a module takes a tree space too (COMPILE.MODULE.TREE). With the option `space: "tree"`, the run takes a third argument: the position of the parent of each record, or -1 for a root. The key of a record is the text of its position, as in an array space.

The run checks the parents once, before the loop over the keys. A parent that is not -1 or a position, or a cycle of parents, throws a `VexContractError`. The interpreter throws a `TypeError` for the same parents when it makes the space.

Before the loop over the keys, the run makes only the parts of the tree that the program reads:

| Part | Helper | For |
|---|---|---|
| The parent of each record, in an `Int32Array` | `PT` | Each tree |
| The children of each record and the roots, in key order | `CH` | `children`, `successors`, `reachable`, and the part below |
| The siblings of each record with the record itself, and its position among them | `SG` | `siblings`, `window` and the offsets |
| The keys depth first, and the position and the size of the subtree of each key, in `Int32Array` | `PR` | `descendants`. It reads only the parents, so a program with only this axis has no `CH` |

Thus the targets of each axis are a range of an array, and the loop over them is a `for` loop over that range. The reverse order is the same loop from the end.

- `children` and `successors` are the children of the focus. `siblings` are the siblings of the focus, and the loop skips the focus.
- `ancestors` in the forward order are a walk up the parents, with no array (COMPILE.MODULE.TREE.ALLOC). The reverse order reads the array of `AN`. A walk reads each parent once, and the array read each parent and then its own slot. Thus a deep tree costs no more time than before. A chain of `n` keys still has `n` times `n` reads over all the keys.
- `descendants` are the keys after the focus in the order depth first, as many as the subtree of the focus has under it.
- `window(from, to)` is the range of the siblings from the position of the focus plus `from` to its position plus `to`.
- `ancestors` and `reachable` make an array for each loop. `predecessors` is the parent, or no target for a root.
- The move `parent` is the helper `UP`, and an offset is the helper `SO`. Each one gives the error of Vex outside the tree.

A property compares random programs over random trees with the interpreter (P17). A random order of the keys gives each key a parent before it in that order. Thus a parent can come after its child in the key order. The programs read the parent, the siblings and each axis of a tree, also in the reverse order and from an address. The text of a module of a tree is in the golden file `__golden__/module-tree.js`.

The speed gate of the compiler has a tree case. It gives the cost of the team and the depth of each of 1000 nodes, against loops with a stack. The header of `bench/gate.ts` gives its limit.

#### Sheets in modules (design D)

The engine of ireko uses sheets as they are, so a module also takes the formula columns of a sheet (COMPILE.MODULE.SHEET). `emitSheetModule(columns, options)` takes the columns of a `SheetRun` and the options of a module. Its options also take the formulas of cells, the kinds of the columns and the budget of the stack. The run gives an object with an array for each column: the result at each key, or `VEX_ERROR`.

The run fills the columns in the static order of `SheetRun.fill` (§13.2). The text of the module has this order: one `for` loop for each column. The loop goes forward or in reverse, or over the keys of a tree in the order of the helper `KO`. A read of a finished cell is the read of an array.

A read of a cell that is not finished starts the search of `SheetRun`, in the helper `SH`. The search has the same budget of the stack and the same costs. Thus each cell on a cycle gives `VEX_ERROR`, as `#CYCLE!` of the run. A long chain of cells pauses and continues, as SHEET.DEEP tells.

Many sheets need no search (COMPILE.MODULE.SHEET.DIRECT). The compiler examines each read of a cell. A read of a column before its own column in the order reads a finished cell. A read of its own column reads a finished cell in three forms:

- the parent, in a tree that the fill visits in pre-order,
- each child, in an axis `children` from the key, in a tree that the fill visits in post-order,
- one earlier key, with a negative offset, in an array that the fill visits forward.

When each read of the sheet reads a finished cell, the module has no helper `SH`. Each loop puts the value of the formula into the array of its column. A read starts no search and changes nothing, so the parts of a node keep the order of the source. A read in a function, a read in an axis from another key and a sheet with formulas of cells keep the search.

A module with no search has no function for a column (COMPILE.MODULE.ONCE). The code of each formula is in the loop over the keys, so a run makes no function of a column and starts none. Columns that follow each other in the order share one loop when they have the same order of the keys. Then the loop evaluates each of these columns at a key before the next column at that key. Thus a column can share the loop only in one case. It must read the earlier columns of the loop at the key itself or in the three forms above. A read of such a column at another key starts a new loop.

The search decides the cycles, and each read of a cell can start it. Thus a module with the search reads each cell that the interpreter reads, in the same order. Before a part of a node reads a cell, the module evaluates the parts that come before it. A list op that can stop at an item evaluates each item first, as the interpreter does.

- A column without a kind in `kinds` takes the kind of its first formula. A formula that reads a column before that formula gives a reason, so that column needs its kind in `kinds`.
- A test of the axis of a fold that reads a cell gives a reason. The interpreter evaluates each test before the first step, and the module does not have that order.
- The tables of SHEET.TABLES and the axis `table` are not in modules.

A property compares the results of a module with `SheetRun` on random sheets over arrays and trees, with each budget of the stack (P17). The fixed sample of the property has cycles in many sheets, deep trees and parents after their children. A second property compares the sheets of a generator with many forms of reads, with and without the search. The golden file `__golden__/module-sheet.js` keeps the text of the module of the sheet of the engine, with no search. The golden file `__golden__/module-sheet-search.js` keeps a sheet with the search.

#### Graph spaces and reduce (the force pilot)

The force pilot moves the nodes of a graph. Thus a module takes a graph space too (COMPILE.MODULE.GRAPH). With the option `space: "graph"`, the run takes a third argument: for each record, an array of the positions of the ends of its edges. The key of a record is the text of its position, as in the other spaces.

The run checks the edges once, before the loop over the keys. Edges that are not an array of positions for each record throw a `VexContractError`. Before the loop, the run makes only the parts of the graph that the program reads:

| Part | Helper | For |
|---|---|---|
| The successors of each record, in the order of its edges, with no second edge to one record | `GR` | Each graph |
| The predecessors of each record, in key order | `GI` | `predecessors` |
| The search breadth first from the focus | `RB` | `reachable`, an array for each loop |

Thus the loop over the targets of an axis is a `for` loop over an array, as in a tree. The reverse order is the same loop from the end. The search of `reachable` starts at the focus, and the loop skips it. A graph has no offsets and no tree, so an offset and the move `parent` give the error of Vex. A window and the axes of a tree give a reason.

A module also has `reduce` with the op of a domain (COMPILE.MODULE.REDUCE). The force pilot adds its forces with `reduce("add", { domain: "XY" })`. The loop keeps a running value, as the other list ops do:

- The first item is the first running value. Each later item goes into the op, with the static site of the kinds of the items. The op must give a value of that kind, or the printer gives a reason.
- No items give the identity of the op in the one domain that has one, or in the domain of the option `domain`. The module copies the identity. Another case gives the error of Vex, as in the interpreter.
- An error item is skipped (LIST.LENIENT), and the option `strict` gives the error. A name of the op that is not a literal text gives a reason.

Two domains of plain objects share a module when each declares `fields` (KIND.FIELDS). Without this declaration, the compiler cannot prove that one domain refuses the values of the other. The law checker tests each declaration, so a false claim fails a test. A number at a lifted position goes through a copy of `fromScalar` (KIND.LIFT). `InsetsDomain` uses both. Tier 2 keeps the dispatch of the runtime for this site, because its kinds are primitive.

`forceProgram` of the pilot uses `XYDomain`, the plain data with the arithmetic of `Vec2`. It uses `dot(gap, gap)` in place of `lengthSq`, which gives the same bits. A list was not a value of a module, so the program gives the last position of each node with `get(…, id)`. The list of the loop is a constant of the run, so the run computes it once.

A property compares random programs over random graphs with the interpreter (P17). The graphs have cycles, edges to their own record and two edges to one record. The programs read each axis of a graph, also in the reverse order and from an address, and `reduce` with each option. The force pilot compares the module with `layoutReference` on random graphs, with the same bits. The text of a module of a graph is in the golden file `__golden__/module-graph.js`.

A rough local timing on 2026-10-26 used 10 steps on a busy machine. With 20 nodes, the module takes 0.6 ms, tier 1 takes 11 ms and `layoutReference` takes 0.3 ms. With 60 nodes, the module takes 3.1 ms, tier 1 takes 74 ms and `layoutReference` takes 1.9 ms. Thus the module is approximately 20 times faster than tier 1. It is approximately 1.7 times slower than the plain loops.

#### The place pilot (the engine)

The engine of ireko has two passes over its tree of nodes. The measure pass uses the strategies of each node, from the leaves to the root. A strategy is code of the user, or `tree` and `layers` of ireko. These are not Vex programs yet, so the measure pass starts them in its own loop. The fit after each strategy is a module (the measure pilot, below).

The place pass is a sheet over the tree. It visits each node after its parent, and it composes the placements into absolute positions and scales. It also finds the nested container of each node. `PLACE_COLUMNS` of `@vex/pilots` has eight columns, and each column reads the cells of its node and of the parent. Thus its module has no search.

A property compares the module with `placeTree`, a copy of the loop of ireko, on random trees of up to 60 nodes. A second property compares `SheetRun` with `placeTree`. The bits are the same, also for `-0` and a chain of 20000 nodes.

A branch of ireko (`feat/vex-engine`) uses the module in its place pass. The 217 tests of ireko pass, also its golden SVG files. The core is 16.7 kB, so the branch sets the limit of the core to 17 kB. The limit of `layout` stays at 16 kB, with 15.97 kB.

The first module of the pass had the search, and it was approximately 1.6 times slower than the loop of ireko. The module with no search is approximately 1.2 times slower. These times are approximate, on a shared machine:

| The place pass | ireko | The module |
|---|---|---|
| 111 nodes | 51 µs | 65 µs |
| 1111 nodes | 1.16 ms | 1.40 ms |
| 11111 nodes | 12.2 ms | 14.7 ms |

The place pass is a small part of a layout. A layout of 11111 nodes takes approximately 64 to 73 ms with each of the two.

#### The measure pilot (the engine)

The measure pass of ireko visits each node after its children. For each node with children, it starts the strategy of the node. Then it fits the arrangement into the box of the node:

- In the linked mode, the extent of the node is the union of its own box with the placed subtrees of its children. Each child keeps the offset from the strategy.
- In the nested mode, the content is the union of the placed subtrees, with the content area of the strategy. The box holds the content, the padding and the header. The fit `grow`, `scale` or `clip` decides the size, the scale and the start of the content.

The strategies are code of the user, so the pass keeps its loop. It starts the module of the fit once for each node with children.

`MEASURE_COLUMNS` of `@vex/pilots` is a sheet over a small tree. The node is the root, and its children are the leaves. The columns of the node read the children with `fold` over the axis `children`. The columns of a child read the cells of the node with the move `parent`. Thus the module has no search.

The union of ireko starts each step from the last union. Thus the fold keeps the start and the size of the union, as ireko does. The bits are the same. A sheet over an array of the children can read the union at the last child with a computed move (SHEET.CELL.COMPUTED). A test of the pilot gives the same bits. The node stays the root of the tree for two reasons. A node with no children has no key in an array. The columns of the node have one value for each node.

A property compares the module with `fitNode`, a copy of the code of ireko, on random nodes with up to 30 children and each fit. A second property compares `SheetRun` with `fitNode`. A branch of ireko (`feat/vex-measure`) uses the module in its measure pass. The 217 tests of ireko pass, also its golden SVG files.

The module adds approximately 1.1 kB after gzip to the core of ireko. A rough local timing on 2026-10-26, on a busy machine, gave these times for full trees with the strategy `grid`. The measure pass includes the strategies.

| The measure pass | ireko | With the module |
|---|---|---|
| 111 nodes, nested | 77 µs | 134 µs |
| 1111 nodes, nested | 0.9 ms | 1.35 ms |
| 11111 nodes, nested | 9.7 ms | 20 ms |
| 11111 nodes, linked | 18 ms | 29 ms |

Thus the measure pass is approximately 1.4 to 2 times slower, and a full layout is approximately 1.1 to 1.4 times slower. Each run of the module checks its input and makes its arrays and functions again. The next section removes the functions. These parts of the measure pass stay in ireko:

- The strategies `tree` and `layers`, and the strategies of the user. A sheet over the tree that starts a strategy at each node needs a list of offsets as the value of a cell. Before COMPILE.MODULE.SHEET.LIST, a module gave the reason "a list is a value of the program". The strategies are still not Vex programs.
- The shapes of the children. A shape is a list of bands on each axis ("Lists in cells" below tells what a shape still needs).
- The size of each node from the function `measure` of the user, and the checks of the options with their findings.
- The edges between the children of each node: a search for the lowest common ancestor of the ends of each edge.

#### One loop for the columns (COMPILE.MODULE.ONCE)

The measure pilot found the cost of a run of the module. A run made a function for each of the 20 columns, and it started that function at each key. The first idea was to make the functions once, when the module loads. A test of that form on 2026-10-26 gave approximately 10 % less time. The starts of the functions stayed, so the cost stayed.

Thus a module with no search has the code of each formula in its loop over the keys, with no function (COMPILE.MODULE.ONCE). The columns of the fit read only the cells of the key and of the parent, so all 20 columns share one loop. The run still checks its input, makes its arrays and starts the constants of the run. This work depends on the input, so it stays in each run.

| The module | Bytes before | Gzip before | Bytes after | Gzip after |
|---|---|---|---|---|
| `measure`, minified | 6194 | 1821 | 5486 | 1760 |
| `place`, minified | 2800 | 1120 | 2526 | 1070 |
| `grid` and `radial` | no change | | | |

The modules of `grid` and `radial` are programs, not sheets, so their text does not change. A rough local timing on 2026-10-26, on a busy machine, gave these times for one run of `measure`:

| One run of `measure` | `fitNode` | Before | After |
|---|---|---|---|
| 3 children | 0.05 µs | 1.5 µs | 0.7 µs |
| 10 children | 0.2 µs | 3.0 µs | 1.4 µs |
| 100 children | 1.5 µs | 23 to 30 µs | 11 to 28 µs |

Thus a run is approximately two times faster. It is still approximately seven times slower than `fitNode`, because the sheet evaluates each of the 20 columns at each key. `fitNode` computes the node once and three values for each child.

The four folds of `MEASURE_COLUMNS` are two pairs. In each pair, the two folds have the same steps and give a different name. The module does not share the loop of a pair. A test of a shared loop gave approximately 5 % less time and 19 bytes less after gzip.

A shared fold must evaluate before the formula of its first column, outside the `try` block of that formula. Then a fold in a branch that the interpreter does not take evaluates at each key. Thus the gain does not pay for the risk.

#### Lists in cells (COMPILE.MODULE.SHEET.LIST)

The measure pilot found that a cell of a module cannot hold a list. Thus a sheet cannot send the shapes or the lists of the children from one node to the next. The interpreter has lists as values of cells, so the module has them too.

- A column of a sheet module can hold a list (COMPILE.MODULE.SHEET.LIST). Its array has the array of the list at each key, or the sentinel of an error. A list does not change after the op that makes it, so two cells can share one array.
- A read of a cell of such a column is a list. A formula reads it with the list ops, `get`, `indexOf`, the axis `list`, a `let` and the names of a loop. A formula can also give it to an op as an argument (COMPILE.MODULE.LIST.ARG).
- A column of lists that a formula reads before its own formula needs its kind in `kinds`. The kind is a `ListKind`, for example `{ list: "number" }` or `{ list: { list: "number" } }`. The option `texts` lets a key of an item be a key of a list literal.
- Each formula of the column must give a list that fits the kind of the column, as a step of a loop does (LOOP.LIST). The empty literal fits each column of lists.
- The first formula of a column without a kind gives the kind. An empty list of that formula does not tell that the other cells are empty, so the items of such a column have no kind.

The value of a program can be a list too (COMPILE.MODULE.LIST.RESULT). Before, `emitModule` gave a reason for it. The run gives each list as a `vex.list`, as the interpreter does, with the keys as text. The module keeps only the sentinel of an error, so an error item has the error `VEX_ERROR`. Thus a list with an error item is not a list for `isVexList`. The run of a sheet gives a `vex.list` in each cell of a column of lists.

`if` and `ifError` can have lists as branches at a place that takes a list. Thus a formula can start a list at a root and read the list of the parent at each other node. A list in only one branch gives a reason, because the module must know the kind of each value.

A property compares random sheets with lists over arrays and trees with `SheetRun` (P17). The column of lists of each sheet reads itself at the parent, the children or the siblings. Thus some modules have the search. The lists have error items, empty lists and lists of lists. A second property compares random programs whose value is a list with the interpreter.

`nth` keeps the items with values on the array of its list, as `get` keeps its index (COMPILE.MODULE.NTH.INDEX). Thus a loop that reads each item of a list of `n` items with `nth` costs O(n), not O(n squared). `count` and `first` of a list read the same items. Thus a step of a loop that counts a list costs O(1) after the first count. The list of a `let` can be a key of a node of the memo. Thus a loop over the records can read it with `nth`.

A list op reads the items with values of a list from the same array (COMPILE.MODULE.LIST.SHARE). A list without error items is its own array of items with values, so `append`, `flat` and `sortBy` do not copy it first. `V` scans the list for an error item, and it does not keep a cache on the list. In 0.17.1 it kept the cache of `VW`, and the property on each new list made the shapes module of ireko slower. Without the cache, the module call on a tree of 1111 nodes takes 2.73 times the time of the hand code. With the copies, it took 3.45 times. `sortBy` sorts a copy, and an append into the list of a loop reads a fixed count of items.

#### Appends to the list of a loop (COMPILE.MODULE.APPEND.OWN)

A list is an array that does not change after the op that makes it. Thus `append` copies its two lists, and a fold with one `append` at each step costs O(n squared). The shapes pilot has such folds, and its module was 44 to 55 times slower than the code of ireko on big trees.

A step of a name of a loop can append to the list of the name. The module then adds the items to an array of the loop, and it does not copy the list again. The form of such a step is one of these:

- a read of the name, for example `acc`
- `append(step, X)`, also with the option `strict`
- `if(c, step, step)`
- a `let` with such a step as its body
- a `let` that binds such a step to a new name (COMPILE.MODULE.APPEND.LET)

No other part of the loop can read the name. These parts are `X`, `c`, the bindings of a `let`, the steps of the other names and the test `until` of `iterate`. COMPILE.MODULE.APPEND.READ gives the one exception. The tests of a fold read only the names outside the fold. Another step gives the old helper `AP`, which copies the two lists.

The helper `AO` gets the array `w` of the last append of the name in this run of the loop. When the list is not `w`, `AO` is `AP`: the first append copies the list, and the copy has no error items. When the list is `w`, `AO` adds the items with values of `X` to it. `V` checks `X` before the first push, so an error item of `X` with `strict` does not change the array. The variable `w` starts at `null` before each run of the loop. Thus a list literal, a list of the input and the list of an earlier run do not change.

Each step gives the values and the errors of `AP`. An error item of the first list is not in the copy, or with `strict` it is the error of the first append. An error of a step is the error of the loop, so a loop does not continue after an append that fails. No part reads `w` during the loop. Thus `nth`, `count`, `first` and `get` cannot keep a stale view of it. A function of the program can share a node with a step. The module then uses `AP` in the body of the function, because the name in that body is another name.

#### A let of the append (COMPILE.MODULE.APPEND.LET)

The function `pack` of the tree pilot keeps its packed bands in a fold. Its step appends the new bands, and a long list then becomes a shorter list:

```
packed: if(c, packed, let({ all: append(packed, X) }, if(gt(count(all), 256), merge(all), all)))
```

The body reads the new name `all` two times, so the form of COMPILE.MODULE.APPEND.OWN did not hold, and each step copied the list with `AP`. The CPU profile of a row of 1000 children had 573 ms in `AP`.

A `let` of a step can bind a form of the name to a new name. These rules apply:

- One binding reads the name, and that binding is a form of the name. The other bindings do not read the name.
- The body does not read the old list. A binding of the name itself hides the old list, so then the body can read the name.
- The body can read the new name in each way. It reads the array of the push, which holds the items of the interpreter.
- The value of the body can be another list. Thus such a step is not `sure`, and a push of one item keeps the check `l === w`.

An array that the body gives to another part stays safe. The loop pushes into `w` only when the list of the name is `w`. After a value that is another list, the next append copies, and `w` gets the copy. Thus an old array of `w` gets no push after this step.

A read of the body can keep a cache on the array of `w` (V-096). These caches are the index of the keys of `get` (`GT`) and the `vex.list` of an argument or a field (`LV`, `LVC`). The body can then give `w` as its value, and a later step pushes into `w`. Before this fix, such a read gave the old items, and a fold could take a wrong branch.

A push only adds items at the end of the array, so each cache keeps the count of the items that it read. `GT` adds the new items to its index. `LV` and `LVC` make a new object when the count differs. A push has no added cost, and each read of a cache has one more compare.

An error of the body after the push is the error of the step. An error of a step is the error of the loop, so no part reads the array after it.

#### Reads before the step (COMPILE.MODULE.APPEND.READ)

The step `place` of `pack` reads the packed bands in a fold over the axis `list`, before the step `packed` appends to them. A step of another name can read the name when two rules hold:

- The step comes before the step of the name in the order of the steps. The printer prints the steps in this order, and each step finishes before the next step starts. Thus each read ends before the push of the same step of the loop.
- Each read of the name is the list of `count`, `nth` or `first`, or the list of the axis `list` of a fold. These values are numbers, items or the names of the fold, so no value holds the array. A function that reads the name, a `reverse` or `where` axis, an `each` and each other read keep the copy.

The value of `count`, `nth` and `first` can keep a view of the array of the list (COMPILE.MODULE.NTH.INDEX). The array of `w` has no error items, so its view is the array itself. Thus a later push changes the view too, and no view is stale. A read in `until` and a read in the same step keep the copy. With `fuse`, COMPILE.MODULE.APPEND.LATE moves a step of the name after its readers.

The module of the tree pilot then appends the moved bands in place in both prints of `pack`:

| Line of the module | Before | After |
|---|---|---|
| The array of the loop | none | `let w101 = l58;` |
| The append of the moved bands | `b101 = AP(l58, L99, false);` | `b102 = (w101 = AO(l58, L99, false, w101));` |

The merge of a long row gives another list, so the next append after a merge copies the list one time.

#### Another list in a branch (COMPILE.MODULE.APPEND.OTHER)

The sweep of the merge keeps its open bands in the name `open`. At each band, the step binds `base` to the open list or to a filter of it. Then the step appends the band to `base` at a start event. The filter is another list, so COMPILE.MODULE.APPEND.LET does not apply. Before this rule, each start event copied the open list into a new array. A row of n bands then cost O(n squared).

With `fuse`, a step of the name can have this wide form:

- One branch of an `if` is a form of COMPILE.MODULE.APPEND.OWN. The other branch can be another list, and it can read the name in each way.
- A `let` can bind such an `if` to a new name. Its body can then be a form of the new name, with its own branches of other lists.
- The step has at least one append of the form. The test of each `if` does not read the name.
- Each step of another name reads the name only by the reads of COMPILE.MODULE.APPEND.READ.

Each append of the form keeps the check `l === w`. A push goes into `w` only when the list of the append is `w`. A branch of another list gives an array that is not `w`, so its append copies it one time, and `w` gets the copy. The items of the right list go into the array of the push, with no list between them (COMPILE.MODULE.APPEND.PUSH). A branch evaluates before each push of its step, so it reads the old array before a push changes it. No other part holds an array of `w`.

#### Reads after the step (COMPILE.MODULE.APPEND.LATE)

The steps `emit` and `seg` of the sweep read the count of the old open list. They come after the step `open`, so COMPILE.MODULE.APPEND.READ does not apply to them. Each step of a loop reads the old values of the names, so the order of the steps does not change the values. Thus with `fuse`, the printer prints the step of the name after the other steps. Each read of the old list then ends before the first push.

The new order must keep each read of each other owner before the step of that owner. The printer adds the owners one at a time, in the order of the steps. An owner that breaks the order of an earlier owner keeps its copy. A read in `until` and each read that is not a read of COMPILE.MODULE.APPEND.READ also keep the copy.

The module of the tree pilot then appends the open bands in place:

| Line of the module | Before | After |
|---|---|---|
| The array of the loop | none | `let w173 = l137;` |
| The append at a start event | `const z158 = G(b156);` and a loop that copies each item into `o157` | `(w173 = AIC(G(b172), [0, y146], w173))` |
| The order of the steps | `open` before `emit` and `seg` | `emit`, `seg` and the other steps before `open` |

With `fuse` false, the module keeps the print of the version before fusion (COMPILE.MODULE.FUSE.OFF).

#### An each of the same list (COMPILE.MODULE.EACH.SAME)

The tree pilot reads the subtree of a child as `items(nth(subtrees, floor(t / 2)))`. The function `items` of `ireko-layers.ts` is `each(list(l), $item)`. It tells the checker that the value is a list. Before this rule, each such read copied the list item by item into a new array. The tree module had four such loops, and the layers module had five.

The interpreter gives each item of the axis `list` with its key and its value, and an error item stays an error item (AXIS.LIST.ITEM). Thus an `each` whose body is the name of the item gives its list again. With `fuse`, the printer then gives the array of the list as the value of the `each`. These conditions apply:

- The axis is `list`, with no `where` and no `reverse`.
- The `each` has no address. An address keeps its reason, as before.
- The body is a read of the first name `as`. The check of the document refuses two names `as` that are the same name, so this read is the value of the item. A body that reads the index or another name keeps its loop.
- A list that is an error gives the error, as the loop gives it.
- In a search, the list of a name that starts empty gives the reason of each other read of its items (COMPILE.MODULE.LOOP.EMPTY).

The facts of the value are the facts of the list. The value is clean only when the list is clean. The texts of the keys stay the texts of the list, so a loop over the keys of a literal keeps its reason.

The value is not fresh, because another name can hold the same array. Thus no op changes the array in place:

- `sortBy` sorts only a fresh list in place (COMPILE.MODULE.FUSE), so it sorts a copy.
- An append into the list of a loop takes only a fresh first list (COMPILE.MODULE.FUSE.ADOPT). Each other first list starts `w` with `null`.
- When the list is the array `w` of a loop, the `each` is a read of the name that is not a form of COMPILE.MODULE.APPEND.OWN. Such a read can occur only where COMPILE.MODULE.APPEND.OTHER and COMPILE.MODULE.APPEND.LET let the step read the name in each way. There the value is another list, so its append copies it one time, and `w` gets the copy. A read of the old array ends before the next push of the step.

The tests of `module-each-same.test.ts` compare each form with the interpreter, with `fuse` on and off. They also start each module two times with the same input and check that the input does not change. With `fuse` false, the module keeps the copy (COMPILE.MODULE.FUSE.OFF).

The module of the tree pilot then reads the subtree with no copy:

| Line of the module | Before | After |
|---|---|---|
| The subtree of an even step | `const A66 = NTC(G(p53), ...);` and a loop that copies each item into `L69` | `b65 = NTC(G(p53), ...);` |

#### The items of the right list go into the array (COMPILE.MODULE.APPEND.PUSH)

Before this rule, an append of COMPILE.MODULE.APPEND.OTHER made the right list as an array. Then `AOC` or `AO` copied the left list and that array into a third array. In the sweep of the shape module, `FI` made a list of one item at each start event. That list was garbage at once, and the gate of the shapes measured the cost.

With `fuse`, an append into the array of a name makes no array for its right list when a fused loop can push its items. These rules apply:

- The right list is `fill(1, x)` of COMPILE.MODULE.FUSE.ADOPT. Then the append pushes the item `[0, x]`. When the step is not `sure`, `AIC` or `AI` does the push.
- Each other right list that the fused loop can push gets a target first. The target is `w` when the step is `sure`. Otherwise `AWC` or `AW` gives the target.
- `AWC` and `AW` give `w` when the left list is `w`. For another list, they copy its items into a new array. `AW` reads the list through `V`, as `AP` does. With `strict`, an error item fails. Otherwise, the copy has no error items.
- Then the loop of the right list pushes its items into the target, with the keys of the interpreter. The target becomes `w`.
- In a sheet that searches, a right list that reads the cells keeps its array, as in COMPILE.MODULE.FUSE.ADOPT.

The copy of another list has the same cost as the copy of `AOC`. The push into `w` makes no array. Thus the rule applies to each left list, also to a list that is not `w` at any time. `AIC` and `AWC` are the clean forms. `AI` and `AW` keep the check of `strict`.

The sweep of the shape module then prints `(w87 = AIC(G(b86), [0, y60], w87))`, and the module has no `FI`. The tree module prints `(w173 = AIC(G(b172), [0, y146], w173))`.

#### A filter of the list in place (COMPILE.MODULE.APPEND.KEEP)

The sweep of the shape module binds `base` to the open list or to a filter of it. Before this rule, the filter pushed each kept band into a new array. Then `AIC` copied that array, because it was not `w`. Each filter thus made two arrays.

With `fuse`, a branch of another list of COMPILE.MODULE.APPEND.OTHER can be a filter of the name. These conditions apply:

- The branch is `flat` over an `each` over the axis `list` of the name, with no `where` and no `reverse`.
- The body of the `each` does not read the name.
- Each value of the body has at most one item. The body is `fill(0, x)`, `fill(1, x)`, a literal of at most one item or an `if` of such lists. `fill` is the op of the language.

The output of the filter is the array of its list when that array is `w`. Each other list gets a new array, as before. The loop puts each kept item at the position `n`, and `n` then increases. Each item puts at most one item, at its end, so a put does not come before the read of the item at its position. `KS` drops the items after the position `n` when the loop ends. It uses `pop`, because a write of a shorter length goes to the runtime of V8 at each call.

These rules keep the values of the interpreter:

- An item of `fill(1, y)` keeps its pair when its key is 0, because the pair `[0, y]` is the same. Each other item gets a new pair.
- A value that can fail increments `n` after the put. Thus an item that fails puts no item, and the filter needs no undo.
- With `strict`, an error item fails the filter. The step then fails, and no part reads `w` again.
- `KS` removes the caches of `GT` and `LV` on the array, because a push brings back the count of items.
- The output is not fresh, and no fused loop around it can push into it.

The tests of `module-append-other.test.ts` compare each form with the interpreter, with `fuse` on and off. The filter keeps none, some or each item. The forms have error items, `strict`, a filter of another list and a read of the old list after the filter. With `fuse` false, the module keeps the print of the version before fusion (COMPILE.MODULE.FUSE.OFF).

The sweep of the shape module then filters its open bands in place:

| Line of the module | Before | After |
|---|---|---|
| The output of the filter | `const o93 = [];` | `const o93 = l61 === w94 ? l61 : [];` and `let n95 = 0;` |
| The kept band | `o93.push([0, y92]);` | `o93[n95++] = l61[q91][0] === 0 ? l61[q91] : [0, y92];` |
| The undo of an item | `const m94 = o93.length;` and `o93.length = m94;` | none |
| The end of the filter | none | `KS(o93, n95);` |

The append after the filter is `(w94 = AIC(G(b97), [0, y70], w94))`. With this rule, it pushes into `w94` with no copy. The tree module prints `const o157 = l125 === w158 ? l125 : [];` for its open bands.

#### The caches of a module

A cache keeps a value on an object. If the object changes after the cache, a read of the cache can give an old value (V-096). This table lists each cache of a module and of the compiler, and the reason that it stays right. The line numbers are of `packages/compiler/src/module.ts`, unless the row names another file.

| Cache | Key | Changes of the key | Reason that the cache stays right |
|---|---|---|---|
| `GT`: `l.ix`, the index of `get` (line 727) | the array of a list | a push into `w` (`AO`, `AOC` and the push of one item), and a filter in place (`KS`) | The index keeps its count of items, and it adds only the new items. `KS` removes the index. The tests `V-096` and the P17 of `module-lists.test.ts` read it. |
| `LV`, `LVC`: `l.vl`, the `vex.list` of an argument or a field (lines 895, 1003) | the array of a list, and each inner array | a push into `w`, and a filter in place (`KS`) | The object has the count of its items. Another count makes a new object. `KS` removes the object. No list holds `w` as an item during the loop (COMPILE.MODULE.APPEND.READ), so an inner array gets no push. The same two tests read it. |
| `VW`: `l.vw`, the items with values (line 603) | the array of a list | a push into `w`, and a filter in place (`KS`) | `w` has no error items, because `V` removes them before a push, and a filter puts only items with values. Thus its view is the array itself, and a push or a filter changes the view too. |
| `SBI`, `SKI`, `SKN`: a sort in place (line 4486) | a fresh array | the sort | A sort in place gets only a fresh array. No other part holds that array, so it has no cache. Each read of a name clears the fact `fresh` (`heldList`, line 210). |
| The undo of a fused `each`: `o.length = m` (line 4263) | the array `o` of the `each` | the undo and the next pushes | The code reads `o` only after its loop. Thus no cache is on `o` when the undo shrinks it. A filter in place has no undo (COMPILE.MODULE.APPEND.KEEP). |
| `DO`, `LC`, `LCP`: the cells of a sheet (lines 881, 1014, 1016) | a column of a sheet | the change after the fill | These helpers run after the fill, and no cache is on a column. `SN` and `SNC` change a copy (lines 627, 990). |
| `L`, `Q` (`m[j]`), `M`, `M1`, `S`, `PF` and the columns of a call | a key, a node or a list of the run | none | Each run makes its tables again. A memo node is not in a loop or in a function (`memo.ts`, line 314). Thus no key is `w`, and only `w` gets a push after its op. |
| `LOOPS` (line 1740), `ORIGINALS` (`unshared.ts`, line 9) and the maps of the printer | a node of the program | none | The compiler does not write to a node. `LOOPS` stays from one call to the next. It keeps the rule of the cache of the interpreter (`core/src/evaluate.ts`, line 238): a program does not change after a call. |
| The maps of tier 2 (`runtime.ts`, lines 423, 448 and 508) | a space | none | A space does not change (COMPILE.MEMO). |
| The index of `get` of the interpreter (`core/src/evaluate.ts`, line 331) | a `vex.list` | none | `vexList` freezes the list and its items (`core/src/list.ts`, line 18). |

The P17 of `module-lists.test.ts` makes loops whose list grows in place while a step reads it. A step pushes into the list, and a `let` gives the new list to a body. The body reads the list in each form: `get`, an argument, a call, `nth`, `count`, an `each` and a fold. Then it gives the list or another list. The result of the loop reads the list again, also in a field.

Without the fix of V-096, this property fails for each of the seeds 1 to 10 at 200 runs. The property without these loops passes for each of these seeds, and for 10000 runs at the seed 1.

#### A range of fill (COMPILE.MODULE.FILL.RANGE)

The functions `pack` and `merge` of the tree pilot make a list with `fill` only for its positions. `pack` folds over the positions of `fill(2 * n, 0)`, and `merge` loops over `take` of a `fill`. Before this rule, `FI` made an array of pairs for each such list, and the loop then read only the length of that array.

With `fuse`, the printer gives a range for such a list. A range is a count, and no array. These rules apply:

- The list is `fill(n, v)` with two arguments, or `take(range, k)` with no option. The count `n` is not the literal 0, because COMPILE.MODULE.SIZE.FILL prints that list.
- Only `count` with no option or the axis `list` of a loop reads the list. Each other place keeps `FI`. Examples are a name of a `let`, `sum`, `nth`, a value of the program and a key of a node of the memo.
- No domain and no function of the host has the op `fill`.

The helper `FN(n, v)` gives the count of `fill(n, v)` with the check of `FI`. The helper `TN(n, k)` gives the count of `take` with the check of `TK`. Each helper gives `F()` where its helper of the array gives `F()`. A sum with 0 changes -0 to 0, as the length of an array does. A literal count from 1 to 100000 with a value that cannot fail needs no check, so the code of the count is the literal.

The loop over a range counts from 0 to the count. The key of each item is its position, and its value is `v`. A literal number, text or boolean is its own code. Each other value evaluates once into a name, after the count, as in `FI`.

The statements of the range can fail, so the count is safe only when they cannot fail. A part of the range can be a constant of the run. It evaluates once, before the loop over the keys, as the list of the axis `list` does.

The module of the tree pilot then has no `FI` in `pack` and `merge`. The lists of one item keep `FI`, because an append reads them. The sweep of the merge appends its open bands in place (COMPILE.MODULE.APPEND.OTHER).

#### Bands (COMPILE.MODULE.BAND)

A shape of ireko is two lists of bands. `BandDomain` of the pilots holds one band as plain data: the four numbers `from`, `to`, `min` and `max`. Each op is a function that reads no name outside itself, so a module copies it (§8.2).

- The op `band` of `BandNumDomain` makes a band from four numbers. The ops `from`, `to`, `min` and `max` give the fields.
- `move` adds an offset along the axis and an offset across it, as `moveShape` and the two moves of `tree` do.
- `flip` mirrors a band across the row, as `flip` of `tree` does.
- `join` gives the band that covers two bands, as `coarsen` and the sweep of `mergeBands` do.
- `overlaps` is the test of `pack` of `tree`: two bands overlap when each one starts before the other one ends.
- A field of a band can be `Infinity` or `-Infinity`, as on a band of ireko that overflows. The check `valid` refuses only `NaN`. An op that gives an infinite field as a number gives `#NUM!` (CALL.RESULT).
- The ops `sized`, `end`, `side`, `place`, `aligned`, `outlasts`, `hull`, `cut`, `continues` and `extend` are the steps of the sweep of `mergeBands`. They compare the ends inside the op, so the merge keeps the infinite ends.
- `hull` covers two bands across the axis, as `widen` does. It gives one of the two bands when that band covers the other. Thus a wide shape makes few new bands.
- The op `nothing` of `BandNumDomain` gives a band with no size, and each other band replaces it in `hull`. A loop holds it before its first band, so the loop has no flag.
- A list of bands is a value of a module, as the rows of a shape are. `nth` and `get` read a band of it, and `reduce` with `join` covers all of it.

The domain is in the private pilots. Thus the API of `vex-domains` does not change, and a generated module of ireko holds the copies of the ops. A test compares the modules of programs over bands with the interpreter, also for errors.

The merge of the bands of a shape sorts the bands by `from`. Thus `sortBy` has the option `by` (LIST.SORT.BY, COMPILE.MODULE.SORT.BY). `sortBy(bands, { by: "from" })` sorts the items by the result of the op `from` on each value:

- The kind of the items gives the static site of the op, and the module copies its function, as for each other op. The helper `SK` applies the op to each item with a value.
- The sort values follow LIST.SORT, and the items keep their keys and values. An error of the op is the error of the module.
- A `by` that is not a literal text, or items without one kind, give a reason. An empty list applies no op.

An infinite sort value gives `#NUM!` (CALL.RESULT). Thus the merge sorts only the events at a finite position. The events at `-Infinity` come before them, and the events at `Infinity` come after them.

#### Lists in arguments and in fields (COMPILE.MODULE.LIST.ARG, COMPILE.MODULE.LIST.FIELD)

The shapes pass of ireko gives shapes to ops, and a shape keeps two lists of bands. Before, a module gave the reason "a list is a value of the program" for a list in an argument of an op or in a field of a record. The interpreter has both, so the module has them too.

- An argument of an op after its receiver can be a list (COMPILE.MODULE.LIST.ARG). The function of the op gets a `vex.list`, as in the interpreter. The keys are text, and the list and its items are frozen.
- The helper `LV` makes the `vex.list` from the array of the list. The array keeps it, so a constant list costs one conversion for each run, not one for each key. The array of a loop can get a push after the read (COMPILE.MODULE.APPEND.LET). Thus an object with another count of items than the array is old.
- The static site of the op takes the positions of the lists. A list fits a parameter `any`. A parameter of a primitive type gives the error of the interpreter. A parameter `domain` of a domain without a primitive type gives a reason, because its test `is` can accept a list.
- The check of the copy of an op takes three samples of each list. The samples have no items, values of the kind of the items, or an error item. An op with a list has no inline form.
- An argument of a call can be a list. The facts of the list are a part of the signature of the call, so each kind of list has its own function.
- A field of a record can be a list (COMPILE.MODULE.LIST.FIELD). The record holds a `vex.list`. Thus a record in the value of the run, in a list or in an argument has the form of the interpreter.

The module keeps only the sentinel of an error. Thus an error item of such a list has the error `VEX_ERROR`, as in a list of the value of the run. An op that reads the error of an item gets `VEX_ERROR`, not the error of the interpreter.

These parts are not in a module with the default `dispatch: "print"`. The first three, other than the list op `errors`, are in a module with `dispatch: "run"` (COMPILE.MODULE.DISPATCH):

- A list as the receiver of an op that is not a list op of the module gives a reason. The list ops `keys`, `values` and `errors` give a reason too.
- The value of an op of a domain is not a list in a module. The kind of a result cannot tell a list, so the module does not know the facts of its items. Such an op gives the reason "the op "spread" does not declare the kind of its result", with the name of the op.
- Vex has no op that reads a field of a record. Only an op of a domain reads the lists of a record, and a record is not the receiver of an op in a module.
- A body of the axis `list` reads the record at the key of each item, not the value of the item. Thus a loop over a list of bands reads each band with `nth`.
- The strategies `grid`, `radial`, `layers` and `tree` of ireko are four separate programs. No sheet holds the whole measure pass yet.
- A field of a list kind takes only a `vex.list`. A plain array in such a field is against the schema, although the interpreter takes a plain array as a list (LIST.ARRAY).

#### The shapes pilot (the engine)

The measure pass of ireko gives a shape to each subtree that a tidy strategy reads. A leaf and a nested node have the shape of their box. A linked node with children joins its box with the moved shapes of its children. The join merges the bands with a sweep over the cut points, and `coarsen` keeps at most 64 bands on each axis.

`SHAPE_COLUMNS` of `@vex/pilots` is a sheet over the tree with all of this pass. The column `need` reads the parent, so the fill visits the tree from the root. The column `shape` holds the two lists of bands and reads the children, so the fill visits the tree from the leaves. The columns `rows` and `cols` read the two lists of `shape`. Thus the module has no search.

`shapesTree` copies `engine/shape.ts` of ireko and the shapes part of `engine/measure.ts`. A property compares the module with `shapesTree` on random trees, also with negative zeros and small limits. A second property compares `SheetRun` with `shapesTree`. The bits are the same.

The merge is a chain of folds over lists. It gives the ends of the valid bands, sorts them and removes the repeated cuts. Then it gives one band for each cut with an active band, and it joins neighbor bands with the same interval. Last, it halves the list until the limit holds. The comparisons keep the first of two equal values, as the comparisons of ireko do. Thus a negative zero has the bits of ireko.

The printer takes the kind of the items of a name that starts with the empty literal from the step of the name (COMPILE.MODULE.LOOP.EMPTY). The program keeps `fill(0, value)` as its first list, because this first list is fresh, so the steps of the name push in place (COMPILE.MODULE.FUSE.ADOPT). With the empty literal, six appends of `NODE_SHAPE` copy their lists in each step, and the module of the sheet gets more bytes after gzip. `fill(0, value)` is an empty list whose items have the kind of the value. `fill(1, value)` makes the list of one value (COMPILE.MODULE.FILL). Before, the axis `window(0, 0)` made it.

The body of the axis `list` cannot read the value of an item. Thus a map over a list is a fold with `append`. Before COMPILE.MODULE.APPEND.OWN, each step copied the list. Before COMPILE.MODULE.LIST.CALL, the module of the sheet had approximately 45 kB and 9.5 kB after gzip, before a minifier. A rough local timing on 2026-10-27 on a busy machine gave 0.24 ms for 13 nodes and 1.15 ms for 111 nodes. `shapesTree` took 0.06 ms and 0.11 ms. Thus the module is approximately 4 to 10 times slower.

ireko does not use the module yet. The strategy of a node reads the shapes of its children before it gives their offsets, and a shape needs the offsets. Thus one sheet for the tree needs the strategies as Vex programs. A module for one node is the other way: it takes the shapes of the children as input ("Lists in the input" below).

#### The layers pilot (the strategies)

The strategy `layers` of ireko puts the children of a box in layers, as a flowchart. `LAYERS_PROGRAM` of `@vex/pilots` is one program that evaluates at each child. A depth-first search turns around the edges that close a cycle. The longest path gives the layer of each child. Eight passes order each layer by the mean place of the neighbors. The sizes of the layers then give the offsets.

`layersArrange` copies `strategies/layers.ts` of ireko. Properties compare it with the module, with tier 2 and with the interpreter, on random graphs with cycles, loops and ends outside the children. Fixed cases hold the offsets that the function of ireko gave. On 2026-11-04 a one-time run compared the module and the copy with the function of ireko on 6000 seeded inputs. The bits were the same.

The program differs from ireko in three ways, and these ways keep the result:

- The search is one `iterate` loop. Two list names hold the columns of the stack, and each step finishes one child or follows one edge.
- A loop of relaxation replaces the queue of Kahn. The longest path of a graph with no cycle has one value.
- The name `order` replaces the array `place` of ireko. The place of a child is its position in the order of its layer.

The result differs from ireko in two rare cases:

- A sum that is not finite gives an error at each child. ireko keeps the offsets that stay finite, for example with the alignment `start`.
- Each loop has at most 100000 steps. A graph that needs more steps gives an error, for example a chain of 12501 children.

The pilot found these gaps:

- A list op cannot take `nth` of a list of lists in a module. The reason is `the list op "count"`. The program puts `each` over the axis `list` around the value.
- A variable of the schema cannot be a list. Thus the first record holds the edges in the fields `froms` and `tos`.
- The program changes one item of a list with `setNth`. Each change of a state copies the list, so the search costs O(k(k + E)) where ireko costs O(k + E). On 1000 children and 1500 edges, the module takes 11.9 times the time of ireko. On 4000 children and 6000 edges, it takes 23.2 times. These are medians of 9 processes in CI. `setNth` took 24 % from the time of the module at 4000 children, against the `each` that it replaces.
- The node `fix` has no module until the change of tier 2 and modules merges. Thus the longest path uses `iterate`.
- The fields of the edges are arrays, and a list op on an array goes to tier 1 (V-064). Thus a run of tier 2 with an edge gives the value of tier 1.

The source of the module has approximately 20 kB, with `lists: "plain"` and `input: "trust"`. ireko does not use the module yet. It needs a decision about its size budget, a speed check in CI and a wrapper that puts the edges in the first record.

#### The tree pilot (the strategies)

The strategy `tree` of ireko puts the children of a node in one row, on one side of the node. It packs the subtrees by their shapes, so a small subtree fits under the edge of a large subtree. It packs the row from the first child to the last, and from the last child to the first. The mean of the two packings gives the place of each child.

`TREE_PROGRAM` of `@vex/pilots` is one program that evaluates at each child. A function `pack` gives the places of a row. The program calls it on the bands of the children, and on the mirrored bands in the reverse order. Past 256 bands, `pack` uses the merge of the shapes pilot, with a limit of 128 bands. `treeRun` makes the records and the variables, and `treeOutput` makes the list of offsets of ireko. The direction of the edges stays in ireko, in the table that three of its strategies share.

The test `ireko-tree.test.ts` holds a copy of `strategies/tree.ts` of ireko. Properties compare the copy with the module, with tier 2 and with the interpreter on random rows. Some rows go past the limit, and some rows have infinite numbers. Fixed cases hold the offsets that the function of ireko gave, and a stair of bands pins the limits of the merge. On 2026-11-04 a one-time run compared the module with the function of ireko on 7300 seeded inputs, 280 of them past the limit. The bits were the same. A second run used 20000 inputs with infinite numbers. It gave the bits of ireko for each finite result, and an error at each child for each other result.

The program differs from ireko in three ways, and these ways keep the result:

- A fold has two steps for each child. The first step finds the place, and the second step keeps the place and the moved bands.
- The op `clear` of `BandDomain` holds the `Math.max` of `pack`. Thus a clearance of `-Infinity` leaves the place, as in ireko. The op `max` of numbers gives `#NUM!` for it.
- The op `move` adds 0 on the other axis, so a field -0 becomes 0. The sign does not reach a place, because each place is a maximum with a place that starts at 0.

The result differs from ireko in four rare cases:

- An offset that is not finite gives an error at each child. ireko keeps the offsets that stay finite. Its check then fails, and the engine uses `grid`.
- A band with a field `NaN` gives an error at each child, also where ireko ignores the band. In 20000 inputs with one `NaN`, the module gave no finite offset where ireko gave `NaN` or `Infinity`.
- A list of no children gives a list of no offsets. ireko throws a `RangeError`.
- A row of more than 50000 children gives an error, because `fill` has at most 100000 items (LIST.FILL).

The pilot found these gaps:

- LOOP.SIZE refuses a step that copies a list of the loop item by item. The merge gives at most 128 bands, but the check cannot read this limit. Thus the step copies the merged bands again in a loop with a literal limit. The op `same` gives a copy of a band. The check knows the size of a value from an op of a domain with a fixed size.
- A step of a fold has no name for all its names. Thus a value that two names need takes a second step.
- `nth` and `count` skip the error items of a list, so an error item moves the items after it. Thus each map of the program is a strict `flat` of an `each` with `fill(1, x)`. It gives the first error for the whole row, and the compiler prints it as one loop with a push.
- A list op cannot take `nth` of a list of lists in a module, as in the layers pilot.
- The fields of the bands are arrays, and a list op on an array goes to tier 1 (V-064). Thus a run of tier 2 with a shape gives the value of tier 1.

The source of the module has approximately 15 kB, with `lists: "plain"` and `input: "trust"`. The module packs the row one time for all the children. The committed file of ireko is `tree.generated.ts`, and `module-bytes.ts` prints it.

Each step below made the module smaller on 2026-12-22. The strict maps let the two calls of `pack` share one print, because the two lists have the same facts.

| The step | Bytes of the source |
|---|---|
| Before | 23168 |
| Lists of values with no keys (COMPILE.MODULE.FUSE.VALUES) | 22630 |
| Strict maps in the program | 18818 |
| Columns at their one read (COMPILE.MODULE.SIZE.COLUMN), and lists of the input with no copy | 18050 |
| No check of the input (COMPILE.MODULE.INPUT) | 15851 |
| The rules LITERAL, STORE, HELD, KEEP and FILL.ONE of COMPILE.MODULE.SIZE, and the op `same` | 14904 |
| No direction in the value of the program | 14789 |

#### The route pilot (the engine)

The route pass of ireko makes the edges of a layout and asks a router for the points of each edge. `@vex/pilots` has its calculations as programs in `ireko-route.ts`:

- `STRAIGHT_PROGRAM` and `ORTHOGONAL_PROGRAM` evaluate at each edge. They are the routers without a search.
- `EDGE_DIRECTION_PROGRAM` gives the direction of an edge, with the function `forward` of ireko.
- `LABEL_BOX_PROGRAM` gives the box of the label of a container.
- `OBSTACLES_PROGRAM` evaluates at the nodes in the pre-order, and it gives the obstacles of one edge.
- `AVOID_PROGRAM` evaluates at the boxes of one edge, and it gives the route of the router `avoid`.

The rest of the pass is control, and it stays in the host. This part is the loop over the edges, the unique names and the issues. It is also the use of a router of the user, the catch of its throw and the check of its points. The use of `straight` after a failure is control too.

The router `avoid` is an A* search over a sparse grid. The program is one `iterate` with a phase. The phase 4 takes the first state of the heap. The phases 0 to 3 are the steps from that state that make a cost lower. Other steps have no phase, so the limit of 100000 phases holds the search of each input that the tests have. The heap is the binary heap of ireko, because its order of ties decides the route. Thus a fixed point of the costs does not give the route of ireko, and the program does not use `fix`.

The test `ireko-route.test.ts` holds a copy of each function of ireko. Properties compare the copies with the modules, with tier 2 and with the interpreter on random inputs. Some inputs are on a coarse lattice with many ties. Fixed cases hold the points that the functions of ireko gave.

On 2026-11-04 a one-time run compared the modules with the real route pass of ireko on 9747 edges. A second run compared the module of `avoid` with the real router on 4000 more edges. The bits were the same for each router, each direction and each list of obstacles. A run of the interpreter and of tier 2 on 120 edges gave the same bits.

The program differs from ireko in these ways, and these ways keep the result:

- A list holds the cost and the previous state of each state as one `XY` value. A cost of -1 is the `Infinity` of ireko.
- Each change of an item makes a new list with `each`.
- The grids of free points and open steps are maps over the grid. ireko writes the cells of each box into arrays.
- A second start at one state has no test of its cost. Two starts share a state only for a size below 0.

The result differs from ireko in rare cases:

- A value that is not finite gives an error. Thus a ratio of `borderPoint` that overflows gives an error, where ireko keeps the other ratio.
- A search of more than 100000 phases gives an error. A grid of more than 50000 points also gives an error (LIST.FILL). ireko has no limit.

The pilot found these gaps:

- A module takes only one domain of objects. The program `add(from(band(0, 1, 0, 1)), x(xy(1, 2)))` gives no module with `BandDomain` and `XYDomain`. Thus the ranges of the boxes are lists of `XY` values.
- A step of a loop changes one item of a list with `setNth`. This op copies the array of the list for each change, and the code of ireko writes into its array.

On 4000 seeded edges with up to 34 obstacles, the module takes 8.6 times the time of ireko. This is the median of 9 processes in CI, with arms in one process, and the worst process gives 9.8. The A/A arm gives 1.002. With an `each` for each change, the module took 103 times the time of ireko. One local profile gives shares only: 16 % of the time for the copy of `setNth` and 7 % for the garbage collector. The other time has no single large part, so an update in place does not bring the module near to ireko. The hand-written router of ireko stays.

A move of the search to the kernel op `aStar` does not keep the routes. `ireko-star.ts` makes the graph of the search and calls the op, and each route has the cost of the route of ireko. But ireko breaks a tie by the order of its heap, and the op breaks a tie by the lower node (DIGRAPH.ASTAR.TIES). On the 4000 seeded edges, the op finds a path for 1822 edges, and 29 of these routes have other points. A module of ireko must give the same bits, so the program keeps its search. The nightly bench `avoid-speed.ts` times the module, the op with its graph and the op alone against ireko. 

The nightly run `51568135477` read that bench on 2026-12-24, on an EPYC 7763 with Node.js v26.15.0 and 4000 edges:

| Arm | Time against the hand code of ireko |
|---|---|
| The module of the program | 8.373 |
| The op `aStar` with its graph | 1.179 |
| The hand code against itself | 1.001 |

**The router of ireko keeps its search.** The target of a move is 1.10, and the op with its graph has 1.179. The op alone had a prediction of 0.330, so the graph of each edge takes most of the time. Also, 29 of the 1822 routes have other points. A move needs a faster graph first, and then a change of the golden files of ireko.

The source of the module of `avoid` has approximately 41 kB, with `lists: "plain"` and `input: "trust"`. The modules of `straight` and `orthogonal` have approximately 4 kB and 7 kB. ireko does not use the modules yet. It needs a decision about their size budget and a speed check in CI.

#### Lists of calls (COMPILE.MODULE.LIST.CALL)

The shapes pilot found that the value of a call cannot be a list in a module. Before, a module gave the reason "a list is a value of the program" for such a call. Thus the sheet had the merge of the bands two times, once for each axis. The interpreter has calls whose value is a list, so the module has them too.

- The body of a function is a place that takes a list. The printed function gives the array of the list, or it throws the sentinel of an error.
- The place of the call takes the list as a list: a list op, the axis `list` and a fold over it. A field and an argument of an op get a `vex.list` (COMPILE.MODULE.LIST.ARG, COMPILE.MODULE.LIST.FIELD).
- The printer must know where a list flows before it prints the call. Thus the static test of a list reads the body of the function, with the lists of the arguments.
- The facts of the list of the body depend on the arguments. Each kind of the arguments already has its own function (COMPILE.MODULE.LIST.ARG), so each function has one set of facts.
- A list of a call at a place that takes no list gives the reason "a list is a value of the program", as each other list does.

`SHAPE_COLUMNS` has one function `merge`, and the formula of the column `shape` calls it for the rows and for the columns. The column holds a list of the two lists. The sizes and the times are from 2026-10-27, measured on a busy machine at commit 1b78937 and after the change:

| The module of `SHAPE_COLUMNS` | Bytes | Gzip |
|---|---|---|
| Before, with the merge two times | 44932 | 9475 |
| After, with one function `merge` | 29879 | 7029 |

A tree of 111 nodes with three children for each node took approximately 5.3 ms before and 3.7 ms after. A tree of 13 nodes took approximately 0.08 ms in both. A test of one more function for the whole axis gave 27810 bytes, but 7117 bytes after gzip. Thus the pilot keeps only the function `merge`.

#### setNth (COMPILE.MODULE.SETNTH)

`setNth` replaces one item of a list (LIST.SETNTH). Tier 2 needs no change: a list op goes through the generic call of the list ops, also on an array (COMPILE.LIST.ARRAY). A module has two helpers:

- `SN` removes the error items with `V`, copies the array and puts a new pair at the position. `SNC` has no scan, for a list that the facts prove clean (COMPILE.MODULE.FUSE.CLEAN).
- The copy costs one array of pairs at each call. The pairs of the other items are shared, because no helper changes a pair.
- The value of `setNth` is clean, because `V` removes each error item and the printer checks the new value. It is not `fresh`: a later change can make this fact true.
- The new item has the kind of the value. The facts join it with the kinds of the items, so another kind leaves the kind of the items unknown.
- A chain stops before `setNth`, because the op reads an array.

#### fill (COMPILE.MODULE.FILL)

The shapes pilot made each list of one value with the axis `window(0, 0)`, because a module did not have `fill`. The reason was "the kinds of the values of "fill" do not decide its op". The interpreter has `fill` (LIST.FILL), so the module has it too.

- The interpreter takes `fill` of a domain first. `own` of the facts tells that no domain and no function of the host has the op. Then the kinds of the values do not change the op.
- The helper `FI` gives `n` items with the value and the keys 0 to `n - 1`. A count that is not a whole number from 0 to 100000, or a missing value, gives the error of the interpreter.
- The value can be a list, so `fill` can give a list of lists. Each item shares the array of the list.
- A step of a loop with `fill` can give a list to a name that starts with the empty literal. A step with a list literal can too.
- With a domain that has `fill`, a place of a list gives a reason, for example "a list op on a value that is not a list".

The keys of `fill` are not the keys of records, as the keys of a literal are not. Before, the axis `list` over a list with the keys of a literal gave a reason. Since this change, the axis gives a reason only when a part of the loop reads a record at a target. The reason is "the axis "list" reads a record at a key of a literal or of "fill"". A part reads at a target when its levels of keys have the level of the target. The loops of the shapes pilot read only names and `nth`, so they take the lists of `fill`.

The sizes and the times are from 2026-10-27, measured with the same script on a busy machine at commit 838f00d and after the change. The script prints the module of `SHAPE_COLUMNS` and gives its bytes and its bytes after gzip with the default level. The trees have three or ten children for each node:

| The module of `SHAPE_COLUMNS` | Bytes | Gzip | 13 nodes | 111 nodes |
|---|---|---|---|---|
| Before, with `window(0, 0)` | 29879 | 7029 | 0.12 ms | 1.05 ms |
| After, with `fill` | 17049 | 4412 | 0.10 ms | 0.76 to 0.85 ms |

The module of the axis `window(0, 0)` in a tree reads the siblings of each node. `fill` reads no part of the tree, so the module has no siblings and no window loop.

#### Lists in the input (COMPILE.MODULE.LIST.INPUT)

The measure loop of ireko measures one node at a time. A module for one node needs the shapes of the children as input. Before, a field of the schema could have only the kind of a value. A program that used such a field as a list gave the reason "the kinds of the values of "count" do not decide its op". The interpreter reads a `vex.list` in a field as a list, so the module does too.

- A field of the schema can have a `ListKind`, for example `{ list: "domain:Band" }` or `{ list: { list: "number" } }`. The type `Schema` of `@mark1russell7/vex-compiler` takes such a kind.
- The record holds a `vex.list`. The check of the run reads each list once with the helper `LI`, into the array of the list of the module. An error item holds the sentinel.
- `LI` checks the shape of `isVexList`, the depth of the kind and the kind of each item. A primitive kind has a test of the JavaScript type, and a domain has the copy of its `is`.
- Another value, an item of another kind, an item without a value or an error item of `#DEPTH!` throws a `VexContractError`. A list op of the interpreter does not skip `#DEPTH!`, but the sentinel of the module does. Thus the check refuses it.
- With the default form of the lists, a plain array is against the schema. The interpreter gives a plain array to an op and to a record as it is, but the module gives a `vex.list`. The option `lists: "plain"` reads plain arrays (COMPILE.MODULE.LIST.PLAIN).
- The keys of the input are text, so the axis `list` over such a list cannot read a record at its keys. The reason is "the axis "list" reads a record at a key of a literal or of "fill"". The body of the axis has the focus at a key of an item, so a name outside the loop holds the list.
- An item of the run has the error `VEX_ERROR`, not the error of the input. A list of the input in the value of the run is a new `vex.list`, not the object of the input.
- Tier 2 does not check the kind of a field of a list kind. Thus it keeps the semantics of the interpreter.

`NODE_SHAPE` of `@vex/pilots` is the shapes pass for one linked node with children. Each record is a child, with its offset and the two lists of bands of its shape. The variables are the box of the node and the limit. A property compares the module with `joinShapes` of ireko, with the same bits. The module has 13481 bytes and 3666 bytes after gzip with the default level, before a minifier (2026-10-27).

The `Set` of the cuts of ireko turns -0 into 0, and the program keeps -0. A shape of ireko has no end -0, so the property gives no such end.


#### Lists of lists (COMPILE.MODULE.LIST.NESTED)

A pilot found that a module refused `count(nth(each(all, each(all, a)), 0))`, and that the interpreter and tier 2 took it. The printer has two sources for a list. The facts of a printed value tell its levels, and the static test `listy` tells where a list flows before the printer prints it. The facts knew that `nth` gives the inner list, but `listy` did not. Thus the op `count` took its generic path, and a list as its receiver gave the reason `the list op "count"`. A `let` of the item worked, because a name keeps the facts.

- `listy` takes the count of the levels: 1 for a list, and 2 for a list of lists. `nth`, `first` and `get` ask their list for one level more.
- `fill` asks its value for one level less, and `flat` asks its list for one level more. The other list ops keep the levels of their list.
- A list literal has one level, because a module has no literal with lists as items. An empty literal in `append` takes the levels of the other list.
- A name, a parameter and a name `as` of an item find their levels from the expression that they hold.
- An item of a list of values stays a value. The reason of such a program does not change.

A fold that starts from an empty literal and appends lists gives the reason `"append" of a list of lists and a list of values`. The name of the fold holds a list of values at its start. Start such a fold from `fill(0, row)`.

#### Lists in the variables (COMPILE.MODULE.LIST.VAR)

A pilot needed a list for all records of a run, and a variable of the schema took no list. Thus it put the list in a field of the first record. A variable of the schema takes the `ListKind` of a field, and a variable of a value stays the same:

```ts
emitModule(program, { domains, schema: { fields: { x: "number" }, vars: { froms: { list: "number" } } } });
```

- The run reads the list with the helper of a list field (`LI`, or `LA` with `lists: "plain"`). The check of the variables reads it once and keeps its array, so the program reads no `vex.list` at each key.
- A list against its kind fails the check of the variables, also for a list that the program does not read.
- A list of the variables has the keys of the input as text. A field of a record has no such key, so the axis `list` over it gives a reason without names `as`.
- Tier 2 takes such a schema too. It has no check for a variable of a list.
- The tool `vex_module` takes only names of kinds in its schema, so it does not take a `ListKind`.

#### Lists of ops (COMPILE.MODULE.LIST.OP)

An op of a domain can declare the kind `list:<Kind>` (KIND.RETURNS.LIST), for example `codePoints` of `TextDomain` (TEXT.CODEPOINTS).

- The function of the op gives a `vex.list` in each tier, so the value of a program does not depend on the tier. Thus the function reads no name of Vex, and a module copies it.
- The module reads the result with the helper `LI` of the input, into the array of pairs of the module. `LI` gives `undefined` for a result that is not such a list, and the code then calls `F`.
- A list costs two passes before the fold in a module: the op makes the `vex.list`, and `LI` makes the pairs.
- The scan `listy` runs before the print, so it does not know the kinds of a site. It reads the declaration of each domain with the op. An earlier domain with the same op name makes the place of a list give a reason.

#### An input that the caller promises (COMPILE.MODULE.INPUT)

A run of a module compares each record, each list and each variable with the schema. For a small input, this check is a large part of the run. A caller that makes its records in typed code knows that they keep the schema. With `input` at `trust`, the run has no such check.

- The caller also promises that no list has an error item. Thus each list of the input is clean, and no op on it looks for an error.
- With lists of values, each list is the array of the caller (COMPILE.MODULE.FUSE.INPUT). In each other module, only a list that the code reads has a conversion, and this conversion keeps its check.
- The parents, the edges and the keys keep their checks. A wrong parent can give a loop with no end, and that is not a wrong value.
- A plain list that reads no key is one array for all the keys of a run. The caller promises that it does not change that array. For the shape of a node with 200 children, this removes 199 copies.
- An input that breaks the promise gives a wrong value or an exception. It does not give a `VexContractError`.
- With `dispatch` at `run`, the code reads the kinds of its input. Thus that option refuses `trust`.

Each module of ireko has `trust`, with two exceptions: `place` and `measure`. Their committed files have the checks, so these two prints change only in one step with the pin of ireko.

Ten of these modules have no caller in ireko at this time. Their value tests also run the form with `check`, so the records of these tests keep the schema. The code that calls such a module must keep the promise. For example, an edge with no direction has the empty text as `dir`, and not `undefined`. To test the calling code, print the module with `npx tsx scripts/ireko-module.ts <module> <file> check`. That form throws a `VexContractError` for a wrong input. The error gives the position of a wrong record, but not the field.

#### Plain lists (COMPILE.MODULE.LIST.PLAIN)

The CPU profile of the module of `NODE_SHAPE` in ireko had 12 % in `LOC` and 6 % in `LI`. `LOC` makes the `vex.list` of each list of the result, and `LI` reads the `vex.list` of each list of the input. The wrapper of ireko also makes the envelopes of the input and reads the envelopes of the result. The code of ireko uses plain arrays.

`emitModule` and `emitSheetModule` have the option `lists`, with the default `"envelope"`. The default prints the same module as before, so the golden files and the hashes do not change. With `lists: "plain"`, the lists at the boundary of the run are plain arrays:

- A field of the schema with a `ListKind` holds an array of the values of the items. A list of lists holds arrays to the depth of its kind.
- The key of an item of the input is the text of its position: "0", "1" and on. This is the key that `listOf` of the wrapper of ireko gives. The interpreter gets the same list as a `vex.list` with these keys. Thus `get(xs, "1")` reads the second item.
- The value `VEX_ERROR` of the module is an error item of the input, at each depth. The check compares the object itself, before the test of the kind. Thus a domain whose `is` accepts each object still gets an error item. An object `{ vexError: true }` that is not `VEX_ERROR` is a value.
- The helper `LA` reads the input. Another value, an item of another kind, an item `undefined` or a hole throws a `VexContractError`, as for `LI`. A `vex.list` is against the schema.
- The value of the run at a key is an array of the values of the items, in the order of the list. A list of lists gives arrays to the depth that `LOC` gives. A column of lists of a sheet gives an array in each cell.
- The result has no keys. Each list of the result keeps the order of the interpreter, so a host that needs only the values reads them directly. A host that needs the keys uses the default form.
- An error item of the result is `VEX_ERROR` itself, at its place in the array. An error of the value at a key is `VEX_ERROR` too. A value of the program is not `VEX_ERROR`, and a list is an array. Thus the host can tell each error from a value. The module does not change an error into a value.
- A list in a record and a list in an argument of an op stay a frozen `vex.list` (COMPILE.MODULE.LIST.FIELD, COMPILE.MODULE.LIST.ARG). The interpreter gives them so, and the ops of the domains read them so.
- The helper `LP` gives the result, and `LPC` is its clean form (COMPILE.MODULE.FUSE.CLEAN). The helper `LCP` gives a column of lists of a sheet.
- The function `emitModuleTypes` gives the types of the input (COMPILE.MODULE.TYPES). The host declares the types of the result: `T[]` for a list of `T`, and `T | typeof VEX_ERROR` for an item that can be an error.

In the module of `NODE_SHAPE`, `LA` reads the two lists of the input in the place of `LI`. `LPC` gives the result in the place of the one envelope of the run (COMPILE.MODULE.FUSE.OUT). The value at each key is `[rows, columns]`, two arrays of bands. No code of the plain module reads a key, so its lists hold no keys (COMPILE.MODULE.FUSE.VALUES). The plain module has 8599 bytes. The golden file `module-plain.js` keeps its text.

A test compares the plain module with the interpreter (P17), with `fuse` on and off. The test gives the plain input to the interpreter as `vex.list` values with the keys of the positions. Then it changes the result of the interpreter to the plain form. The programs have error items, empty lists, lists of lists and lists with keys of texts. A property of the pilots compares the plain module of `NODE_SHAPE` with the interpreter and with `joinShapes` of ireko.

#### Names that start empty (COMPILE.MODULE.LOOP.EMPTY)

The printer prints the first value of a name before its step, and the empty literal has no kind of items. A program with `sortBy` and the option `by` over such a name needs that kind. Thus the printer can print a program more than one time.

1. The first print uses the facts of the first lists. A program that it can print keeps this text, so its size and its speed do not change.
2. After a reason, searches start. In a search, a name that starts empty counts as an empty list, because an empty list fits each list. Thus the list of the step shows the kind of the items. The search keeps this kind, by the expression of the step.
3. A later search uses the kinds that it has, so a step can take the kind of another such name. The searches stop when one finds no new kind.
4. In a search, a part that the printer cannot print gives an empty list. For example, a filter of the name reads the items, and an `append` adds items of the kind. The search keeps no text.
5. The last print gives each such name its kind. The check `fits` of each step proves the kind by induction: the first list has no items, and each step gives items of the kind. A step with another kind gives the reason that the list does not fit.

A program that no step decides gets the reason of its first print. A name that holds its first list in each step gives no kind, and two kinds in one step give no kind. A read of the items in a search does not decide a kind, so a step that only reads its own items stays refused.

The test `module-empty-start.test.ts` compares these modules with the interpreter, with and without fusion (P17). It also pins each case that stays refused.

#### The keys of the records (COMPILE.MODULE.KEYS)

In a module, the key of a record is the text of its position. A host keys its nodes by its own ids. Thus `get(list, id)` found an item only when each id was that text. The interpreter reads the keys from its space, so the option `keys` gives the keys to the run.

- With `keys: true`, the run takes an array of texts as its last argument, after the parents or the edges. Each record has one text, and the texts are different. The helper `KC` checks them and makes a map of each key to its position.
- A pair of a list holds the key of its record, not its position. `GT`, `WO` and `LO` read a pair as text, so these helpers have no change. A key of a literal and of `fill` stays that key. Thus `fill(1, x)` keeps its key `"0"`, also when the record at the position 0 has another key.
- The axis `list` over a list of records reads the position of each key from the map. A list with keys of a literal or of `fill` keeps its target, as before.
- The move `key` reads the map with the helper `KP`. A value that is not a key of the space fails, as NAV.KEY tells.
- The printer prints each program one time. A print with no read of a key is the module. Thus its text is the text without the option, and the run ignores its last argument. A read of a key is `get`, `without`, a `vex.list` of a result, a field or an argument, and the move `key`. After a read, the printer prints the program again with the keys. The second print adds the argument only when a pair or a move uses the keys.
- The reference of an array space with keys is a record space, and a record space has no offsets. Thus an offset or the axis `window` in such a print gives a reason. A tree and a graph keep their moves. A program that reads no key keeps its offsets, because its results do not depend on the keys.
- A formula of a cell has its key at the time of the build, and the keys come at the time of the run. Thus `keys` with `cells` gives a reason.
- With `lists: "plain"`, a list of the input keeps the text of each position, and the result has no keys. Thus only `get`, `without` and the moves read the keys there.

The order of the keys is the order of the records. `Object.entries` puts a key that is a whole number first. Thus a test with such keys needs a space that keeps its order.

The test `module-keys.test.ts` compares each form with the interpreter over a space with the same keys (P17). It also pins the text of the programs that read no key.

#### Named records (COMPILE.MODULE.NAMED)

A host can hold its records in an object, for example the state of each part of a system by its name. A condition on such a state reads a record with `key("power.grid")`. The option `keys` takes the names in a second array, so the host changed its object before each run. With `space: "record"`, the run takes the object.

- The run reads the keys and the records of the object one time each. The order is the order of `space.record`, so a key that is a whole number comes first.
- The names are the keys of the space. Thus the printer has the two steps of the option `keys`. A program that reads no key makes no map of the keys. The keys of an object are different texts, so the run does not check them.
- The result is an object with the value of each key. Its keys are own properties, for example a key `__proto__`.
- A space of named records has no offsets, so an offset gives an error at each key. The axis `window` gives a reason.
- A module of a sheet and the option `dispatch` at `run` do not take this space, and they give a reason.

#### Fields that a record can be without (COMPILE.MODULE.OPTIONAL)

The interpreter gives `#N/A` where a program reads an absent field. The check of a module refused the whole run for one such record. Thus a host gave each field a value, and a false value is not an absent one. The list `optional` of the schema names the fields that a record can be without:

```ts
emitModule(program, { domains, schema: { fields: { stopped: "boolean", hours: "number" }, optional: ["hours"] }, space: "record" });
```

- The check of a record accepts an absent optional field: no value, `undefined` or `null`. The interpreter reads each of these as an absent field. A value of another kind is against the schema, as before.
- The helper `OF` reads an optional field. It calls `F` for an absent value, so the read is code that can throw. Thus `ifError`, the loops and the constants of the run keep the errors of the interpreter.
- A field that the list does not name keeps its code, so a module without the list keeps its text.
- Tier 2 has the error of an absent field for each field, so it does not read the list.

#### The types of a module (COMPILE.MODULE.TYPES)

`emitModuleTypes(options)` gives the text of a declaration file for the module of the same options. A build writes the two files side by side. The type of a record has a `?` at each optional field, so the type check of the host says which field can be absent. The function reads only the options. Thus the value at a key has the type `unknown`, and a value of a domain has the type `unknown` too.

The test `module-record.test.ts` compares random programs over random records with the interpreter (P17). Each optional field is present in some records and absent in others. The seeds come from `@mark1russell7/rigor-generators`. The test `module-types.test.ts` loads a module with its golden types, so the type check of the tests fails when the types are wrong.

#### The domain of an op in the run (COMPILE.MODULE.DISPATCH)

The printer above needs the kind of each value, because it selects the domain of each op when it prints. The value of a field of a JSON document has no kind at that time. Thus the schema roll-up of a set of documents had no module. Its ops give lists of records, and `field` gives a value of each kind.

With `dispatch: "run"`, a second printer makes the module (`module-dispatch.ts`). It asks for no kinds.

```ts
const m = emitModule(SCHEMA_PROGRAM, {
  domains: SCHEMA_DOMAINS,
  schema: { vars: { docs: "any" } },
  dispatch: "run",
});
```

- The module has one function for each op and each count of arguments. The function reads the first argument. A list goes to the list op. Then the first domain with the op that accepts the value gives the result. An array goes to the list op after the domains (LIST.ARRAY).
- The function of a domain keeps the lift, the checks of its parameters and the check of its result, also `valid`. Each copy of a function passes the check of the samples, as in the other modules.
- A list is an object with an array of keys and an array of values. A domain, a record and the host get a `vex.list`. The module keeps the pair of the two forms in a map for the run. Thus a list that goes into a record and comes back costs no new list.
- The kind `any` in the schema takes each value (COMPILE.MODULE.DISPATCH.ANY). A record is a value too (COMPILE.MODULE.DISPATCH.RECORD).
- The op of `reduce` and the option `by` of `sortBy` are literals, because the printer prints a function for each op.
- An error item has the error `VEX_ERROR`. `concat` makes no text from a list with an error item: the interpreter and the module give an error.

| The schema roll-up of 20 documents of 30 fields | Time for each run |
|---|---|
| The interpreter | 4.5 ms |
| The module, 15.4 kB with no minifier | 0.77 ms |
| The hand-written walk | 0.11 ms |

These times are from one local process on 2026-12-22. A case of the speed gate holds the module at 0.6 of the time of the interpreter or less (COMPILE.MODULE.DISPATCH.SPEED). Use the default `print` where the kinds are known. Its module has no search of a domain and no object for a list.

The option does not have trees, graphs, sheets, the option `keys`, plain lists, `errors` or `fix`. Each of them gives a reason (COMPILE.MODULE.DISPATCH.REASON). The test `module-dispatch.test.ts` compares random programs over values of each kind with the interpreter. The test `schema-module.test.ts` of the pilots compares the schema roll-up.

#### The names of the items (COMPILE.MODULE.LIST.ITEM)

The field `as` of `each` and `fold` names the value and the index of each item of the axis `list` (AXIS.LIST.ITEM). Before this change, a module gave the reason "the program has a loop that names its items with "as", and a module does not have these names yet". Tier 1 evaluated the program. Since 2026-10-27, the module has the names.

- The loop of the axis `list` reads the pair of each item from the array of the list. The check of the sentinel comes first. Then a constant holds the value of the item, and another constant holds its index.
- An error item throws at its check, so the names bind nothing. In `each`, the item is an error item. A list op skips it, or with `strict` it is the error of the op. In `fold`, the error is the value of the fold.
- The index counts the items with a value, as `nth` does. In the order of the list, it counts up from 0. Under `reverse`, it counts down from the number of these items. A test of `where` that is false does not change the count.
- Only the body of `each` and the steps of `fold` read the names (AXIS.LIST.SCOPE). The tests of `where`, the list, `init` and `result` read the names outside the loop. Thus a name of `as` hides a name of a `let` or of a loop only in the body and in the steps.
- The names have a level of their own. Thus a part that reads them stays in the loop. A read of a name is not a read of the target. Thus a loop over the keys of a literal or of `fill` can read the names.
- The value of an item keeps the facts of its list. Thus an item that is a list is a list in the body. The printer knows these facts only in the loop. So a list op over such an `each` goes over its array when the body can give a list.
- A name of `as` is not a name of `init` (the check of the document). Thus a step that appends to its own list and reads a name of `as` keeps the append of COMPILE.MODULE.APPEND.OWN.
- Tier 2 gave a reason for each program with the axis `list` until COMPILE.LIST.AXIS.

#### The smaller form of a module (COMPILE.MODULE.SIZE)

The ireko bundle must stay small, and `NODE_SHAPE` and `SHAPE_COLUMNS` are its largest modules. Fourteen rules make their code smaller, and the rule COMPILE.MODULE.FIELDS makes it allocate less. The rule COMPILE.MODULE.FIELDS.HELD is a part of that rule. Three rules operate in the printer. The file `module-tidy.ts` holds the others, and `module-fields.ts` holds COMPILE.MODULE.FIELDS. They are a last pass over the lines of the module. With `fuse: false`, no rule operates, so that text stays the same (COMPILE.MODULE.FUSE.OFF).

| Rule | The result | The limit of the rule |
|---|---|---|
| COMPILE.MODULE.SIZE.FILL | `fill(0, x)` prints `[]`, and a branch with this list prints no block | The count is the literal 0. The code of `x` cannot fail, or tier 1 gives the empty list for a value with only literals and ops. |
| COMPILE.MODULE.SIZE.FILL.ONE | `fill(1, x)` prints `[x]`, with no call of `FI` | The value `x` has a known kind. |
| COMPILE.MODULE.SIZE.KEY | A loop has no `const j = A[q][0];` that no code reads | The line is the first line of the loop, and the head of the loop reads the same array. |
| COMPILE.MODULE.SIZE.ALIAS | `const a = b;` is not printed, and each read reads `b` | The form is `const`. No line of the block writes `b`, or binds a second `b`. A write outside the block stops the rule when a function of the block can run after it. |
| COMPILE.MODULE.SIZE.ONCE | A lazy cell prints its value at its read | The cell has one `return` and one read `G(c())`. The read is not in a loop or in a function, other than a lazy cell. |
| COMPILE.MODULE.SIZE.COLUMN | A column of the run prints its value at its read | The column has one read `G(col(j))`. The read is in the loop over the targets, in a block that runs once, or in another column of the same target. A column with statements goes before a statement that only keeps its value. |
| COMPILE.MODULE.SIZE.LITERAL | `const t = 0;` is not printed, and each read is `0` | The value is `true`, `false` or a number with only digits. A second declaration of the name in the block stops the rule. |
| COMPILE.MODULE.SIZE.STORE | A fresh name that carries a value to `x` is not printed, and the statement writes to `x` | The write is the last step of each way through the statement. No other code reads the fresh name. |
| COMPILE.MODULE.SIZE.HELD | A value in a `try` prints at its read `G(b)` | The value has one read, in the next statement and not in a loop or a function. The value and the statement change no list. The module has no search for the cycles of a sheet. |
| COMPILE.MODULE.SIZE.COPY | A loop pushes into the list of the loop around it, with no list between the two | The first list has only pushes and writes of its length. The code between does not read the second list, and it does not leave the loop. Each `try` between restores the length of the second list first. |
| COMPILE.MODULE.SIZE.KEEP | A filter in place ends with `while (a.length > n) a.pop();` | No declaration of the module keeps a note on an array. |
| COMPILE.MODULE.SIZE.INLINE | An op with one call prints its body at the call | Each argument is a name. The body is an expression that reads only its parameters and globals, and it has no assignment or function. |
| COMPILE.MODULE.FIELDS | A fold that makes a new record at each item keeps the fields of the record in names, and the rule parses no expression | Each value of the state is the first value, the state or a record with the same fields. No other code reads the whole state, in the loop or after it. The step is an op with one call (COMPILE.MODULE.SIZE.INLINE). |
| COMPILE.MODULE.FIELDS.HELD | A step tests only the parts of the check that read a changed field | The first value and each step passed the same check. The code shows a call of the check for the first value. |
| COMPILE.MODULE.NAMES | The printer refuses a module that reads a name with no declaration | The result is `{ ok: false }` with the name in its reason. A read before the declaration in the same function is a refusal too. A name that a copy of a function of a domain reads from its host is not a refusal. |
| COMPILE.MODULE.FAULT | With `faults` at `throw`, a fault of the printed code leaves the run | Each copy of a function of a domain has a wrapper that gives the error of Vex for each exception. Each other catch rethrows each value that is not the error of Vex. No op prints at its call. |
| COMPILE.MODULE.BYTES | A committed module equals its print | The workflow `module-bytes.yml` prints each module from a pinned commit and compares the bytes. |
| COMPILE.MODULE.BYTES.HASH | `ireko-prints.json` has the sha256 of the print of each module | A test hashes the build print of each module and compares the hashes with the file. |
| COMPILE.PLACES | A compile refuses a program with more than 32,768 places | The count visits each object once, before each other walk. The interpreter runs such a program, and `tiered` gives tier 1. |
| COMPILE.MODULE.TEXT | The text of a copied function does not depend on the runner | The compiler parses the text and prints the tree. A text that is not one expression stays as it is. |
| COMPILE.MODULE.SIZE.FLAT | `LI` and `LA` have no argument for the depth | Each list field has the depth 0. |
| COMPILE.MODULE.SIZE.DEAD | A helper, an op or a constant of the run that no code reads is not printed | A constant has a form that catches each failure. |

The reasons for the limits are these:

- A `fill` with a value that fails is an error of the list, also with the count 0. So the rule for a value that can fail must read the result of tier 1. Tier 1 can read only a value with no input, so each other such value keeps `FI`.
- A read of a key can throw when the array is not the array of the loop. So the rule reads the head of the loop.
- A lazy cell that a key loop reads stays, because each key must read one shared object (COMPILE.MODULE.FUSE.OUT). `G` stays, because the value of the cell can be `E`.
- A column that a loop over the keys reads stays, because each key can read the same target. Its array then saves work. The rule of the columns counts the loops around the read, not the work of the column.
- A literal with a sign stays a `const`, because a minus sign before it gives the operator `--`.
- A function above a declaration can read its name. Thus each rule counts a name in the whole block, not only after its declaration.
- A held value with a push or a count can have half of its effect before it throws. Thus such a value stays in its `try`.
- A read of a cell in a sheet with the search finds the cycles. So it must start also after another argument that fails, and a held value stays in such a module.
- The printer pushes into the list around a loop itself where it can (COMPILE.MODULE.FUSE). A column that prints at its one read gives the other copies, and only the last pass can see them.
- A loop can fail after some of its pushes. With two lists, those items do not reach the second list. Thus a `catch` must restore the length of the second list before each other statement.
- A parameter can have two reads. A name as the argument has no effect and cannot fail, so the number of reads and their order stay the same.
- The pass counts the words of a line with no parser. A word in a text counts too. This count is too large at most, so it can only stop a rule.
- The check of the option `name` reads the code after the pass. So a name of a helper that the pass removed keeps the short form of the export.

| Bytes, after minify and gzip level 9 | Before | After |
|---|---|---|
| `NODE_SHAPE` | 2611 | 2336 |
| `SHAPE_COLUMNS` | 3051 | 2841 |

A smaller merge of the bands and the rule COMPILE.MODULE.SIZE.COPY came on 2026-12-23. These are the numbers with esbuild and gzip level 9:

| Module | Before | After |
|---|---|---|
| `NODE_SHAPE` | 2256 | 2058 |
| `SHAPE_COLUMNS` | 2769 | 2629 |
| The build print of `NODE_SHAPE` | 1706 | 1533 |
| The build print of the tree module | 2656 | 2489 |

The merge has these changes:

- The sweep holds the band `nothing` in the place of a flag and a band. The last segment closes at the event of that band, so the result does not join it again.
- Two stable sorts by `place` and `side` give the order of the events. Before, three filters and two appends gave that order.
- The step from one open band to the next uses `hull`. Before, each open band after the first one made a new band.
- A cut at -0 gives a start of 0, as the `Set` of ireko does. Before, the program kept -0.

The script `packages/pilots/bench/shape-speed.ts` gave these times on one runner of CI (AMD EPYC 9V74, Node 26, 12 rounds). A time is a ratio to the code of ireko, so lower tells faster. The A/A pair was between 1.003 and 1.006.

| Children of the node | Before | After | After divided by before |
|---|---|---|---|
| 3 on one level | 0.973 | 1.057 | 1.09 |
| 12 on one level | 1.107 | 1.064 | 0.96 |
| 200 on one level | 1.325 | 1.211 | 0.91 |
| 200 on different levels | 1.317 | 1.000 | 0.76 |

Thus the new merge is faster for a wide node. A node with three children takes 9 % more time.

#### The module of the shape against code by hand (COMPILE.MODULE.SHAPE.SPEED)

There are two versions by hand, and they give different answers:

- `joinShapes` is the code of ireko that the module replaces. The gate `shape-speed.ts` holds the module at 0.9 times its time or less. The limit was 1.4 until 2027-01-01.
- `nodeShapeByHand` is a version for speed only. It has one list for each axis, and it sorts that list in place. The target is at most 1.4 times its time. The bench prints the ratio and a verdict, and this verdict is report only.

Five nightly runs from 2026-12-24 to 2026-12-28 gave the first ratio, before the repair below. Each cell is the median of 6 rounds in fresh processes.

| Processor | 3 children | 12 children | 200 on one level | 200 on different levels |
|---|---|---|---|---|
| AMD EPYC 7763 | 1.047 | 1.058 | 1.172 | 0.969 |
| AMD EPYC 7763, a second run | 1.050 | 1.049 | 1.194 | 0.970 |
| AMD EPYC 9V74 | 1.052 | 1.079 | 1.226 | 0.992 |
| Intel Xeon 6973P-C | 1.087 | 1.072 | 1.200 | 1.017 |
| Intel Xeon Platinum 8573C | 1.060 | 1.097 | 1.317 | 1.000 |

With the rule of the gate, each case of these runs is within 1.4, other than 200 children on one level on the 6973P-C. That case has too much noise at 6 rounds.

The speed gate of the compiler reads the module of the whole sheet of the shapes on 1,111 nodes. Its base is the pass of ireko. Before the repair, the medians of the same five nightly runs were 1.164 to 1.426. The highest one is on the 8573C, over 1.4. The gate `shape-speed.ts` has a tree of 1,111 nodes too, with the module of one node.

Eight CI jobs of 2026-12-30 and 2027-01-01 gave the second ratio. It is 1.28 to 1.53 for 200 children on one level, and 1.41 to 1.68 for the tree. So the module does not hold the target of 1.4 in each case.

A profile of the lines of the module shows where the time goes. No single part is the cause:

- The sort of the events and of the bands takes approximately 37 % of a node with 12 children. A sort with insertion, a sort of numbers and a test for a sorted list gave no gain.
- The loop of `hull` over the open bands takes approximately 25 % of a node with 200 children on different levels. Each step makes a band or tests one. The code by hand keeps the four numbers of the band in names.
- The largest line was the end of the filter in place, `o56.length = n58;`, with 8 % of a node with 12 children. V8 sends each write of a shorter length to its runtime.

The repair is the rule COMPILE.MODULE.SIZE.KEEP: a filter in place pops its last items. The rule is for each filter in place, not for this module only. In local runs, the module took 8 % to 19 % less time, and it is 8 bytes larger with gzip. A filter that drops nearly all of 100,000 items is slower: the pops took 0.06 ms where one write of the length took 0.001 ms. The loop of that filter took 0.16 ms.

##### The records of a fold (COMPILE.MODULE.FIELDS)

On a wide node, one fold made the module slower than the code by hand, because of its memory. For each child, the module folds the bands that are open at the same time into one band. The code by hand keeps the four numbers of that band in names. The module made a new record at each step. The state lives from one step to the next, so V8 can not remove these records.

Its first value made each record larger. The first value was the empty band `{ from: Infinity, to: -Infinity, min: Infinity, max: -Infinity }`. V8 gives one hidden class to all the records with these fields. One field with `Infinity` makes each number of each band a separate object on the heap.

The repair has two parts:

- The rule COMPILE.MODULE.FIELDS keeps the fields of such a state in names. A state that a line reads as a whole stays a record.
- The program of the shape has an empty band with finite numbers, `{ from: 0, to: -1, min: 0, max: -1 }`. The op `hull` takes the other band when `max` is less than `min`.

The table gives the heap bytes of one call in relation to the code of ireko. The children are on one level. The last column has the bytes for each child at 800 children.

| Module | 3 | 25 | 100 | 200 | 400 | 800 |
|---|---|---|---|---|---|---|
| Before the repair | 1.48 | 1.69 | 1.71 | 1.72 | 1.66 | 1.69 |
| After the repair | 0.73 | 0.80 | 0.82 | 0.82 | 0.87 | 0.83 |

The ratio is almost the same at each count, so the loss was a cost for each child. It was not a constant cost, and it was not a change of the tier of V8. The bytes are from Node 26 in a process with one thread. They are the same in each run, so the test `packages/pilots/src/shape-alloc.test.ts` holds them in CI. Its limit is 0.95.

A print with `faults` at `throw` has no such rule, because it prints no op at its call. The op `hull` makes a band at each step there, and before the repair it returned one of its two bands when it could. For children on one level, that print makes 16 % fewer bytes than before. For 25 and 100 children on different levels, it makes 1.33 and 1.80 times the bytes. The interpreter also makes a band at each step.

The bytes are not a time. A local run on an AMD Ryzen 9 9950X gave these times in relation to the code of ireko. The run has the inputs of the bench of ireko, 9 paired rounds and an A/A ratio of 1.002. A local run is not a basis for a limit.

| Module | 25 | 200 | 800 |
|---|---|---|---|
| The module in ireko on 2026-12-29 | 0.93 | 1.06 | 1.07 |
| The same module, with only the fold changed by hand to keep its fields in names | 0.89 | 0.98 | 0.99 |
| The print before this repair | 0.86 | 0.98 | 0.99 |
| The print after this repair | 0.72 | 0.81 | 0.88 |

The second row shows the cause: the change of the fold alone removes the loss. The CI reads of the print of today are in the part "The loss of a wide node, and its limit".

The gate `shape-speed.ts` reads the time in CI. Its reads before this repair were of a print with `faults` at `throw`. That print has a wrapper for each function of a domain, and it prints no op at its call. The build of ireko has `faults` at `value`, so the gate reads that print. The ratios in the table of the nightly runs are of the print with `throw`.

##### The differences from the code by hand

After COMPILE.MODULE.FIELDS, the module still took 1.4 to 1.8 times the time of `nodeShapeByHand`. Two sorts of the events took 37 % to 50 % of a call. Each row below is one difference between the printed module and the code by hand. The numbers are the ratio to the code by hand before and after a change of that difference only.

| Difference | 3 | 12 | 200 on one level | 200 on different levels | 1,111 nodes |
|---|---|---|---|---|---|
| Each sort value came from a call that V8 can not inline, and each merge looked for the runs again | 1.81 → 1.65 | 1.65 → 1.40 | 1.58 → 1.40 | 1.40 → 1.45 | 1.83 → 1.70 |
| Each step of the fold tested the unchanged fields of its band again | 1.65 → 1.63 | 1.40 → 1.31 | 1.40 → 1.41 | 1.45 → 1.27 | 1.70 → 1.70 |
| The event `nothing` came first, so the second sort got a list that was not sorted | 1.63 → 1.42 | 1.31 → 1.20 | 1.41 → 1.33 | 1.27 → 1.25 | 1.70 → 1.53 |
| A short list used the merge, and the copy of the result called a function for each item | 1.42 → 1.24 | 1.20 → 1.19 | 1.33 → 1.30 | 1.25 → 1.27 | 1.53 → 1.34 |

These numbers are from one local run with 11 rounds, and each arm had its own process. A difference of 0.05 is noise. The run gives the order of the differences only, and it is not a basis for a limit.

The repair of each row is COMPILE.MODULE.SORT.KEYS, COMPILE.MODULE.FIELDS.HELD, a change of the program, and COMPILE.MODULE.SORT.KEYS with COMPILE.MODULE.LIST.COPY. In the program, `nothing` is the last event, and the op `place` puts it after each other event. Thus the second sort gets a sorted list, unless a band has an infinite start.

| Print of `NODE_SHAPE` | Bytes | Bytes with gzip |
|---|---|---|
| Before | 7,404 | 2,442 |
| With the sort values at the sort | 7,739 | 2,550 |
| With the shorter check of the fold | 7,687 | 2,542 |
| With the event `nothing` at the end | 7,726 | 2,560 |
| With the insertion sort and the copy by the engine | 7,956 | 2,632 |

These differences are left. Each number is the part of the time of the code by hand, in local runs:

- The copy of the result takes at most 0.08 for 3 children. A proof that no array of the result is an array of the input removes it.
- The columns of the two input lists take approximately 0.04 for 3 children and for the tree. A read of the list at the record removes them.
- The check of each new band takes at most 0.05.
- One sort with two sort values, a sort of the places, and typed arrays gave no gain.

##### The loss of a wide node, and its limit

The bench of ireko has the case `shape-200`: one node with 200 children on one level. With the print that ireko holds, the module took 1.00 to 1.12 times the time of the code of ireko. The ratio was different on each processor. Two parts of the print took that time:

- The fold over the open bands made a record at each step. COMPILE.MODULE.FIELDS removed these records.
- The sort got each sort value from a call, and each merge looked for the runs again. COMPILE.MODULE.SORT.KEYS removed the two.

The table shows each part. An edit by hand puts one part of the new print into the print that ireko holds. These are medians of 7 rounds in fresh processes on an AMD Ryzen 9 9950X, with an A/A ratio of 1.01. A difference of 0.05 is noise.

| Module | Time in relation to the code of ireko |
|---|---|
| The print that ireko holds | 1.08 |
| With the new fold only | 0.99 |
| With the new sort only | 0.95 |
| With the two | 0.91 |
| The print of today with the earlier sort | 0.80 |
| The print of today | 0.68 |

Eight CI jobs read the print of today with the same input. Each ratio is the median of a job with fresh processes, and lower is better. The file `packages/pilots/bench/shape-speed-jobs.json` has the run and the reads of each job.

| CPU model | Jobs | 200 children on one level | The largest bound of the five cases |
|---|---|---|---|
| AMD EPYC 7763 | 1 | 0.666 | 0.707 |
| AMD EPYC 9V74 | 4 | 0.697 to 0.699 | 0.763 |
| AMD EPYC 9V45 | 1 | 0.685 | 0.750 |
| Intel Xeon 8370C | 1 | 0.725 | 0.758 |
| Intel Xeon 6975P-C | 1 | 0.739 | 0.770 |

The limit 0.9 is between these bounds and the ratios of the earlier print. With the limit 1.4, a return of the whole loss passed the gate. The limit does not catch the return of the sort alone, because that print takes approximately 0.80.

These steps are open:

- Each of the two Intel models has one job. The Intel Xeon 8573C had the largest loss, and it has no job with the print of today.
- ireko holds the earlier print, so its bench still shows the loss. Its patch `notes/vex-modules-pin.workflow.patch` gives it the print of today.
- After that patch, the entry of `shape-200` in `CASE_LIMITS` of the bench of ireko can go.

###### The module of the whole sheet (COMPILE.MODULE.SHEET.SPEED)

The compiler gate also has the shapes module as a sheet, over a tree of 1,111 nodes. The code by hand gives arrays of bands. The case `shapes` prints the module with list envelopes. So the module makes a key and a result object for each band, in three columns. The code by hand does not do this work.

The case `shapesPlain` prints the same sheet with `lists: "plain"`. Then both arms give arrays of bands, and the limit is the goal of 1.4. The table has the medians of 7 local runs, and the heap bytes of one call. It is not a basis for a limit.

| Form | Before | After | Heap bytes of a call |
|---|---|---|---|
| List envelopes (`shapes`) | 1.09 | 1.01 | 12.9 MB |
| Plain lists (`shapesPlain`) | 0.76 | 0.63 | 8.5 MB |
| The code by hand | 1 | 1 | 5.5 MB |

The machine of these runs has a large cache, so an allocation costs less there than on a runner of CI. One nightly job on an Intel Xeon 8573C gave 1.43 for `shapes` before these changes. The local ratio of that print was 1.09. So the local ratios do not show that a case is under its limit on a runner.

Thirteen CI jobs give the ratios of the new module on a runner. Each ratio is the median of 11 processes, and lower is better.

| CPU model | Jobs | List envelopes (`shapes`) | Plain lists (`shapesPlain`) |
|---|---|---|---|
| AMD EPYC 7763 | 3 | 1.03 to 1.04 | 0.68 to 0.72 |
| AMD EPYC 9V74 | 5 | 1.07 to 1.12 | 0.67 to 0.72 |
| AMD EPYC 9V45 | 2 | 1.07 to 1.12 | 0.68 to 0.69 |
| Intel Xeon 6975P-C | 1 | 1.16 | 0.73 |
| Intel Xeon 8370C | 1 | 1.04 | 0.70 |
| Intel Xeon 8573C | 1 | 1.02 | 0.67 |

The limits of `shapes` come from these jobs: 1.18 on the 9V74 and 1.35 on each other model. The limits before them were 1.67 to 2.05. Each of the 40 jobs that gave those limits fails the new ones. These jobs end on 2026-12-20, so they measure a module that is older than the last changes. The module just before the last change had medians of 1.16 to 1.43. So the limit 1.35 does not catch the loss of that one change on each model. With each model held out in turn, no good job fails.

The reads of the two cases are in `packages/compiler/bench/shapes-jobs.json`. Two jobs are of main. The other jobs are of pull requests that did not change the printed text of the module. Five more jobs, of branches with other code, gave 0.96 to 1.17, and the file does not have them.

Three Intel models have one job each, and the Intel Xeon 6973P-C has no job. That model takes the limit 1.35 until it has five jobs.

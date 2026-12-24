in progress: #300 merged, and a whole run of the parts of the core and the domains is in CI

This file is the list of the open items of Vex. The Status page of the site reads its tables. The plan and its reasons are in [`REVIEW.md`](./REVIEW.md) §11.

Change an item here first, then on the tracker. An item that is done goes out of this file. The history of the items is in the git log and in the changelogs of the packages.

## The steps of Vex (decision of 2026-11-02)

Mark chose a ladder of steps with a setting.

- Step A is a total formula language: each loop has a fixed count. Step B adds limits from the data and fixed points through monotone steps. Step C adds functions that call themselves, with a budget.
- The checker gives the lowest step that a program needs. The host option `maxStep` sets the highest step that it accepts. A document cannot raise its own step.
- A setting changes which programs the host accepts. It does not change the value of an accepted program at any time. Thus the size rule, EVAL.PURE and P17 hold at each step, and the test P17 examines each step.
- `vex_check` gives the step and its reason. A refusal names the step that the program needs. `explain` shows the step at the root.
- FN.TOTAL is the rule of A and B. Design E (a list as the state of `iterate`) is an A construct with its constant limit. B adds limits from the data next to it.
- A fixed point is an explicit construct. A cycle of cells without it gives `#CYCLE!` at each step, so the step does not change its value.
- The ladder of steps is generic, so it goes into coeval (D13). Vex declares the step of each construct.

## In progress

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|
| CATCHFAULT | A print-time refusal of a fault that a catch can hide. The printer refuses a module that reads a name with no declaration (COMPILE.MODULE.NAMES), so a catch cannot make a value of that defect. The runtime check is dropped, and #278 is closed. | compiler | P1 | done | |
| COMPILE-FUSE | The compiler joins each chain of list ops into one loop, with no lists between the ops. | compiler | P1 | in progress: steps 1 to 8 merged, step 10 (values without keys) done. The proof is the bench of the shapes against the hand code in the CI of ireko | |
| ENGINE | The passes of the ireko engine as Vex modules: place, measure, shapes, layers, tree, audit and route. | ireko | P1 | in progress: place and measure merged. The modules of the shapes, the grid and the radial strategy trust their input, and the module of the tree has its committed file. Layers, audit and route are left: their modules do not fit the size limits of the entries of ireko | |
| V-089 | The time of `load` of tier 2 grew faster than the places, because the parse of `new Function` takes the lines times the depth of the blocks. Pull request #342 keeps that depth constant, except for loops inside loops. The gate holds `generate` and `load` for each shape, with limits from 97 CI jobs. Three shapes stay over linear: `wideloop` (1.38, one loop for each level), `origin` (2.32, the key lists grow with the square of the levels) and `wideorigin` (1.29). A linear `load` for them needs a form of nested loops with a constant depth. | compiler | P1 | in progress | |
| NIGHTLY1103 | The Nightly is green again. A test file that does not load fails the lane, and the lane loads each setup file of a package (V-090, V-091). | quality | P1 | in progress: #293 | |
| LANETIME | Each part of the lane finishes in its time limit. The weekly runs of 2026-12-19 stopped `core.base.8`, `core.base.9` and `core.base.10`. The new cut uses the measured time of a full run, with 15 parts of `core.base`. The proof is the next weekly run. | quality | P1 | in progress: the next weekly run | |
| SHAPETREESWAP | The tree strategy of ireko runs on the Vex tree module in the entry `ireko/shapes`. The draft is ireko #73, and its entry is 2.05 kB over its limit. | ireko | P1 | blocked | TREESPEED |
| TREESPEED | The Vex tree module runs at the speed of the hand tree of ireko. The 95 % interval of each ratio must hold 1.0 or be below it. | compiler | P1 | in progress: the strict maps, the columns at their read and the trusted input are done, and the module is 32 % smaller. The proof is the tree bench in the CI of ireko | |
| V-094 | A loop local that holds an argument that is not a plain name goes out of its scope, and the module has a fault of a name. | compiler | P1 | in progress: #308 merged. The Weekly lost 4 of 5 jobs to the heap of the test spies (V-095, #314). The proof is the next Weekly | |
| V-093 | The check of a copy does not see `Infinity`, `NaN` or `undefined` inside data. One import line of the fix costs 2 to 6 % on two rows, and its cause is open. | compiler | P2 | in progress: #303 | |
| ASTAROP | The router of ireko on the kernel op `aStar`. The speed job of the nightly workflow compares the two on 4000 seeded edges. The op gives another route of equal cost for 1.6 % of the found routes, so the router keeps its search until ireko accepts that. | compiler | P2 | in progress: the first nightly run gives the times | |
| MUTATIONMOVE | The lane of `tools/mutation` goes to the shared lane `@mark1russell7/rigor-mutation`. The shared lane needs `copies` for the tests of a different package, and a check of the setup files. | quality | P2 | blocked: the release of the shared lane with `copies` | |
| GATEFLIP | A flip test for each gate of a measure: an added fault fails the check, and a clean copy passes in the same job. By 2026-11-12. | quality | P1 | in progress: the speed gates of the core and the compiler are merged | |

## Next

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|

## Later

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|
| BOUNDSCOST | Bring the print of the six modules with a line in the gate under the target of 1.10, and remove the line: `between`, `bounds`, `straight`, `measure`, `label` and `radial`. Find the cause of the 1.3 ms of `bounds` outside `emitModule`. A timed run needs a dispatch in CI. | compiler | P1 | in progress | |
| ROUNDCOST | Let the bench add a cost in chosen rounds, as the control of the second pair clause. | compiler | P2 | later | |
| STEPC | Step C: functions that call themselves, with a budget of steps. Vex builds it only when a real consumer needs it. | core | P3 | later | |
| COLUMNSCOPE | A column of a sheet can apply to some rows of a tree. At this time, a column runs at each row, and the user pays for cells that nobody reads. | core | P2 | later | |
| LISTWHERE | The `where` test of a list loop can read the names of the item. | core | P2 | later | |
| XEONLINE | A speed line for a Xeon from 5 runs of main. | ci | P2 | later | |
| C5 | The later phase of the compiler: a `SheetRun` with `compile` reads its cells without the extension, a module of a sheet updates only the cells that a change reaches, and a second back end. Each part waits for a consumer that needs it. | compiler | P3 | later | |
| DDSYNTAX | The formula syntax of Vex as a syntax profile of coeval. | kernel | P3 | in progress | `FORMULA_SYNTAX` of `@vex/formula` waits for a decision: with the kit, the sheet component is above its size limit of 340 kB |

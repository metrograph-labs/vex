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
| CATCHFAULT | A print-time refusal of a fault that a catch can hide. The runtime check is dropped, and #278 is closed. | compiler | P1 | later: after 0.18.0 | |
| COMPILE-FUSE | The compiler joins each chain of list ops into one loop, with no lists between the ops. | compiler | P1 | in progress: steps 1 to 8 merged, the size of the printer is #242 | |
| ENGINE | The passes of the ireko engine as Vex modules: place, measure, shapes, layers, tree, audit and route. | ireko | P1 | in progress: place and measure merged | |
| V-089 | The time of `load` of tier 2 grew faster than the places, because the parse of `new Function` takes the lines times the depth of the blocks. Pull request #342 keeps that depth constant. Its CI run 42478066584 gives `load` exponents of 0.73 to 1.05 for most shapes, so the gate holds `load` for `plain` and `constlet`. Three shapes stay open: `wideloop` (1.39, one loop for each level), `origin` (2.19, the key lists grow with the square of the levels) and `wideorigin` (1.33). | compiler | P1 | in progress | |
| V-092 | A stack overflow in the lowering of tier 2 gives tier 1 with no message to the caller. The gate prints the depth on half of the default stack. | compiler | P2 | later | |
| NIGHTLY1103 | The Nightly is green again. A test file that does not load fails the lane, and the lane loads each setup file of a package (V-090, V-091). | quality | P1 | in progress: #293 | |
| LANETIME | Each part of the lane finishes in its time limit. The weekly runs of 2026-12-19 stopped `core.base.8`, `core.base.9` and `core.base.10`. The parts are now cut by the measured time of a full run, with 15 parts of `core.base`. The proof is the next weekly run. | quality | P1 | in progress: the next weekly run | |
| SHAPETREESWAP | The tree strategy of ireko runs on the Vex tree module in the entry `ireko/shapes`. The draft is ireko #73, and its entry is 2.05 kB over its limit. | ireko | P1 | blocked | TREESPEED |
| TREESPEED | The Vex tree module runs at the speed of the hand tree of ireko. After #313, it takes 1.07 to 1.80 times the hand time. The 95 % interval of each ratio must hold 1.0. | compiler | P1 | in progress: the count of the open list, then the copy in the merge sweep | |
| V-094 | A loop local that holds an argument that is not a plain name goes out of its scope, and the module has a fault of a name. | compiler | P1 | in progress: #308 merged. The Weekly lost 4 of 5 jobs to the heap of the test spies (V-095, #314). The proof is the next Weekly | |
| V-093 | The check of a copy does not see `Infinity`, `NaN` or `undefined` inside data. One import line of the fix costs 2 to 6 % on two rows, and its cause is open. | compiler | P2 | in progress: #303 | |
| GATEFLIP | A flip test for each gate of a measure: an added fault fails the check, and a clean copy passes in the same job. By 2026-11-12. | quality | P1 | in progress: the speed gates of the core and the compiler are merged | |

## Next

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|
| WEEKLYREDERIVE | A job after the Weekly reads the properties with no read. It dispatches their record runs and opens the pull request of the new minimums, so a new property needs no hand step. | quality | P2 | next | |

## Later

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|
| PLACESSPREAD | Find the cause of the spread of the rows of the places gate. | compiler | P3 | later | |
| WEEKLYGATE | The Weekly gate reads a run count at a fixed time budget, so it also measures the speed of the runner. Measure the runs that catch a stated fault in a property, and read if the budget reaches them on the slowest CPU model, by 2026-11-21. Add the flip and the cost of the budget stops. | testkit | P2 | later | 0.18.0 |
| SHARE49 | Find the cause of the share job that stopped after 49 minutes on 11-04. The cause stays open. | compiler | P3 | later | |
| BOUNDSCOST | Bring the print of each module over 1.10 of the base under 1.10 and remove its line in the gate, by 2026-11-12. Find the cause of the 1.5 ms of `bounds` outside `emitModule`. Find why `layers` went from 5 of 5 reads over its A/A arm to 0 of 5. The cause stays open: one read on a 7763 separates 5.5 %, and 2 % needs 8 reads there. | compiler | P1 | in progress | |
| MODELGAIN | Find why the gain of `build` and `avoid` does not read on the CPU model 9V45, by 2026-11-19. Compute the limits again at 20 reads of that model. | compiler | P2 | later | |
| ROUNDCOST | Let the bench add a cost in chosen rounds, as the control of the second pair clause. | compiler | P2 | later | |
| D12GAIN | Find why tier 2 of the base is faster at `shared plain d12` only, by 2026-11-12. Keep the gain on the branch if it is real. | compiler | P2 | later | |
| GRADIENT | The derivative of a program against a variable, as a transform of the program. | core | P3 | later: #270 | |
| DFSOP | A kernel op for a depth-first search, with the order of ties in the spec. | domains | P2 | later | |
| ASTAROP | A kernel op for the A* search, with the order of ties in the spec. It gives the `avoid` router of ireko after 0.18.0. Its prediction has a target ratio over the same 4000 seeded edges, with hand code and an A/A arm. | domains | P2 | later | 0.18.0 |
| STEPC | Step C: functions that call themselves, with a budget of steps. Vex builds it only when a real consumer needs it. | core | P3 | later | |
| TIERDEFAULT | A program of `@mark1russell7/vex` gets tier 2 by default, with no new dependency of the core. The pilots get tier 2 for 94 % of their programs, but the programs that sessions write get it for 43 % to 78 %. | compiler | P2 | later | LISTVALUES |
| COLUMNSCOPE | A column of a sheet can apply to some rows of a tree. At this time, a column runs at each row, and the user pays for cells that nobody reads. | core | P2 | later | |
| INAPPRECORD | Each night, all cases of the compiler gate run in one process, and the record gives the count of slow processes. | ci | P2 | later | |
| MODELLIMITS | A script derives the gate limits from the recorded gate runs, with a row for each CPU model with 5 runs. The limit of other models is the worst run plus the largest spread in one model. | ci | P2 | later | |
| TYPED-SCRIPTS | The JavaScript scripts become TypeScript, and the plugin launcher gets a TypeScript source. | ci | P2 | later | |
| LISTWHERE | The `where` test of a list loop can read the names of the item. | core | P2 | later | |
| MODULE-VALUES | Standalone modules for ops that give lists, for values of each kind and for records. | compiler | P2 | later | |
| GATEPERCPU | A limit of the speed gate for each CPU model. | ci | P2 | later | |
| XEONLINE | A speed line for a Xeon from 5 runs of main. | ci | P2 | later | |
| GXY | The frame ops and `swap` in the XY domain. | domains | P2 | later | |
| DDCODEC | One encoding of the literals, the same as in coeval. | kernel | P2 | later | coeval |
| TIER2L | Lists in tier 2. | compiler | P3 | later | |
| C5 | The later phase of the compiler. | compiler | P3 | later | |
| DDSYNTAX | The formula syntax of Vex as a syntax profile of coeval. | kernel | P3 | later | DDCODEC |

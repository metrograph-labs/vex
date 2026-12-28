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
| ENGINE | The passes of the ireko engine as Vex modules: place, measure, shapes, layers, tree, audit and route. | ireko | P1 | in progress: ireko has the modules of place, measure, the shapes, the grid, the radial strategy and the tree. Layers, audit and route are left: their modules do not fit the size limits of the entries of ireko | |
| MUTATIONMOVE | The lane of the four published packages uses the shared lane `@mark1russell7/rigor-mutation`, with `mutation.json` and the shared workflow of the template. The folder `tools/lane` holds the rules of the copies. One full weekly run must give scores that are not lower than the last scores of the old lane. | quality | P2 | next: the first weekly run | |

## Next

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|

## Later

| ID | Item | Area | Priority | Status | Needs |
|---|---|---|---|---|---|
| BOUNDSCOST | Bring the print of each module with a line in the gate under the target of 1.10, and remove the line. Each line over the target is gone: 5 reads in CI removed those of `bounds` and `between`, and 3 reads after the last cut removed those of `measure` and `label`. In these 3 reads, the largest ratio of the two modules is 1.029. These two modules keep their old limit of the second pair, because the one of the class is looser. Two more reads in CI end the row, because it asks for 5 reads. | compiler | P1 | in progress | |
| C5 | The later phase of the compiler: a `SheetRun` with `compile` reads its cells without the extension, a module of a sheet updates only the cells that a change reaches, and a second back end. Each part waits for a consumer that needs it. | compiler | P3 | later | |

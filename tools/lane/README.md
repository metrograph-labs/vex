# The mutation lane

The lane runs Stryker on the four published packages: `@mark1russell7/vex` (`core`), `@mark1russell7/vex-domains` (`domains`), `@mark1russell7/vex-testkit` (`testkit`) and `@mark1russell7/vex-compiler` (`compiler`). It is the shared lane of [`@mark1russell7/rigor-mutation`](https://github.com/mark1russell7/rigor). The README of that package tells how the lane makes the parts, the scores and the gates. This file tells only the rules of this repository.

| File | Contents |
|---|---|
| `mutation.json` | The packages of the lane, their copies, their parts, their gate and their limits |
| `mutation-costs.json` | The cost of each segment of each file, for the cut of the parts |
| `mutation-disables.json` | Each disabled mutant, with its reason |
| `tools/lane/` | The folder that Stryker starts, with the tests of the four packages in one place |
| `tools/lane/entries.ts` | The rules of the copies that the shared lane cannot know |
| `tools/lane/parts.ts` | The check that the parts mutate each source file one time (`LANE.PARTS`) |
| `tools/lane/golden.ts` | The check of the golden files of the copies (`LANE.GOLDEN`) |
| `tools/lane/compare.ts` | The compare of a full run with the last scores of the old lane (`LANE.COMPARE`) |

## The copies

The tests of one package also find the mutants of a different package. So the lane copies the sources of the four packages to `tools/lane/work/`, and each package of the lane has the same copies. A test imports `@mark1russell7/vex` by its name, and the Vitest plugin `vex-entries` gives it the copy.

The folders `tools/lane/{pilots,testkit,compiler}` hold copies that Stryker does not mutate. The setup files of the tests come from them, and so do the domains of a test that prints a module.

Each package of the lane has its own Vitest config, for example `vitest.core.config.ts`. That config has only the test files whose imports reach a mutated file of the package (`testsOf`). The gate reads the test files of each package, so a test of a different package must not be in its config.

`packages/pilots/src/mutation-lane.test.ts` holds the rules of `entries.ts` in the normal test run. It fails for each of these faults:

- a relative import or a read of a file that finds no file of the lane (V-072, V-103)
- an import of a package that the lane does not have (V-090, V-102)
- a setup file of a package that the lane does not load (V-091)
- a setup file of the lane that reaches a mutated file, or a test file that no package starts (`LANE.FILES`)
- a test that the rule of the two copies cannot classify (`LANE.PLAIN`)
- a package of `mutation.json` whose copies are not the copies of the first package
- a source file or a line in no part or in two parts (`LANE.PARTS`)
- a golden file in a part, and a golden file that is missing or changed in the copy (`LANE.GOLDEN`)

## The runs

| Workflow | Run |
|---|---|
| `mutation-weekly.yml` | Each part, on Saturday, with the gate of 95 % for each package (`LANE.GATE`) |
| `nightly.yml` | The changed files of the last 25 hours. A score of a night fails nothing (`LANE.DELAY`). |
| `lane-dry-run.yml` | The first test run of each part, for a change of the lane (`LANE.DRYRUN`) |

A dispatch of `mutation-weekly.yml` can name packages or parts in the input `selections`, for example `domains testkit`.

The weekly run also writes two artifacts for a person to commit:

- `costs` has new cost maps. Commit them after a large change of a file or of its tests. `pnpm lint` fails when the estimate of a part is over 85 minutes. Then increase the `count` of its group in `mutation.json`.
- `mutation-test-counts` has the count of the tests of each part (`LANE.TESTS`). The first good run gives this file, and the compare starts after its commit.

After a change of a disable, start `pnpm exec rigor-mutation disables --write` and examine the diff.

### The workflow changes that wait

`notes/mutation-weekly.workflow.patch` changes three workflows. A person with the right to change workflows starts `git apply notes/mutation-weekly.workflow.patch` and deletes the patch in the same commit. The patch does these steps:

- It moves the last pins of the template to the commit that the other workflows use.
- It states 43 jobs and 3000 job minutes for the weekly run of 40 parts.
- It starts `compare.ts` after each full weekly run (`LANE.COMPARE`).
- It starts `rigor-mutation load-check --collect` in the dry run, in place of `vitest list`. This check also refuses a test file with no test and a test file that no part starts.
- It writes new cost maps only when each part has a plan. With a missing plan, the lines of that part get the cost 0.
- It adds the two faults of the dry run to `LANE.DRYRUN` of the spec, and it removes this section.

## Static mutants

Code outside a test, for example an emit in the body of a `describe`, gives a static mutant. A static mutant starts each test, so its cost is the time of all tests. Move such code into a test, a `beforeEach` or a function. `staticLimits` of `mutation.json` has the limits (`LANE.STATIC`): 600 in `module.ts`, 350 in `kernel.ts` and 200 in `list.ts`. The static runs of `kernel.ts` and `list.ts` come from tables that the core exports, so they stay.

## The two copies of the domains

A standalone module copies the text of each op function of a domain. A mutated domain has the code of Stryker in that text, so the module refuses the op. Thus each test file of the compiler that prints a module gets `@mark1russell7/vex-domains` from the copy that Stryker does not mutate. These tests stop no mutant of the domains.

`printsModule` follows the relative imports of the test file. A test prints a module if those imports reach `module.ts`. A new test file needs no change: its imports classify it. The walk does not follow an import of a package, and no gate holds this limit.

`plainFaults` refuses each file that the rule cannot classify:

| The file | The reason |
|---|---|
| A test of the compiler with a computed import that `computedImports` of `mutation.json` does not name | The rule cannot read what the import loads. |
| A test of the compiler that names `emitModule`, and its imports do not reach `module.ts` | The printer comes by another path. |
| A test outside the top folder of the compiler that reaches the printer | The rule gives the plain copy only in that folder. |
| A test that reads the pilots and does not print a module | The test reads two copies of the domains. |
| A file that is not a test, outside the domains and the pilots, that imports the domains | A test that prints a module then reads two copies. |

## The golden files

A test compares its output with a golden file: a file in a folder `__golden__`. Stryker prints each file that it mutates again, with other line breaks. So a golden file with a name such as `module-record.d.ts` must stay out of the mutated files. The glob `!work/*/__golden__/**` in `mutation.json` leaves out these files (`LANE.GOLDEN`).

`vitest.config.ts` also compares each golden file of its folder with the file of the repository. Stryker loads this config in its own copy. A fault stops the part before its first test, and the error names each file as `missing` or `changed`.

## The files that the lane does not mutate

`NOT_MUTATED` of `parts.ts` has this list. The check of the parts fails for a source file on the disk that is not in the list and in no part (`LANE.PARTS`).

| File | Reason |
|---|---|
| `*.test.ts`, `core/test-support.ts`, `testkit/fc-setup.ts`, `testkit/repo-root.ts` | These files are tests and test setup. |
| `*/index.ts` | These files only export other files. |
| `testkit/arbitraries.ts`, `testkit/builder-model-arbitraries.ts`, `testkit/sheet-arbitraries.ts` | These files generate test data. A mutant changes the distribution of the data, not a behavior that a test can check. |

A mutant at the top level of a module can make the module throw when it loads. Then no test of the file starts, and Stryker reports a survivor. Thus `core/load.test.ts` loads the modules of the core inside a test.

## A local run

A local run mutates one package at a time, with two workers:

```sh
pnpm exec rigor-mutation config domains --concurrency 2 --out reports/stryker.json
cd tools/lane
pnpm exec stryker run ../../reports/stryker.json
cd -
pnpm exec rigor-mutation scores domains
```

## The change of the lane on 2026-12-25

Before this date the lane had its own scripts in `tools/mutation`. The parts, the gate of 95 % and the two copies are the same. These rules changed:

- A part that reaches its stop of 140 minutes is a no read, and the gate fails. The old lane gave the score of the other parts one time.
- The count of the parts is a fixed number in `mutation.json`. The old lane calculated it from the measured minutes of the last runs.
- The limits of the static runs fail the weekly run. In the old lane they failed the dry run.

### The last scores of the old lane

The first full run of the shared lane must give each package a score that is not lower than these scores. They come from the [last run of the old lane](https://github.com/metrograph-labs/vex/actions/runs/51950526009) on 2026-12-26. That run failed, because each score is under the gate of 95 %.

| Package | Score | Mutants found |
|---|---|---|
| `core` | 91.41 % | 9,689 of 10,599 |
| `domains` | 92.60 % | 3,003 of 3,243 |
| `testkit` | 92.50 % | 1,271 of 1,374 |
| `compiler` | 91.29 % | 13,930 of 15,259 |

Four parts reached the stop of 140 minutes: `core.kernel.1`, `core.base.2`, `compiler.rest.5` and `compiler.rest.8`. Thus the scores of `core` and `compiler` do not include all the mutants of these parts.

To compare a full run with these scores, download its reports and give their folder to `compare.ts`. The exit code is 1 when a package is lower or has no read.

```sh
gh run download <run> --pattern "mutation-*" --dir reports/parts
node tools/lane/compare.ts reports/parts
```

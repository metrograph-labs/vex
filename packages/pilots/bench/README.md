# The speed of the schema pilot

The pilot EXAMPLE.SCHEMA gives the schema of a collection from sample documents. The target is 5 ms or less for one sample of 20 documents of 30 fields. The speed job of the nightly workflow starts two scripts:

- `schema-speed.ts` measures the warm interpreter. Each case runs 40 times after 10 runs, and the script gives the median.
- `module-cost.ts` is the gate of the time of a print of each module of ireko against a fixed base commit (COMPILE.MODULE.COST). The speed gate runs it.
- `module-cost-day.ts` is the gate of the same time against the main of the day, with a limit of 3 % for each module (COMPILE.MODULE.COST.DAY). It also gives the sum of the losses of the last ten merges.
- `schema-cold.ts` measures the first sample in 10 new processes. It gives the median and the range of each part: `import`, `compile`, `first` and `second`.

The job puts the numbers into the artifact `bench-report`, in `bench.txt`, `schema-speed.json` and `schema-cold.json`.

## The two forms of a search

`search-speed.ts` compares two forms of a search in lists (LIST.SETNTH): `setNth` and an `each` that makes the list again. Both forms run in one process, with the order turned each round. An A/A copy gives the noise floor. A ratio is the time of `setNth` divided by the time of `each`, so lower tells faster. No workflow starts this script, and no gate reads it.

## The search of the router `avoid`

`avoid-speed.ts` compares the router `avoid` of ireko with three forms, over 4000 seeded edges with up to 34 obstacles:

- `module` is the standalone module of the program of the router.
- `star` makes the graph in plain TypeScript, then calls the kernel op `aStar`.
- `search` is only the call of `aStar`, over graphs that are ready. It is the prediction of the best case for a program that uses the op.

An A/A pair gives the noise floor. The script prints the prediction divided by the target 1.1, and the count of the routes that differ from ireko. The speed job of the nightly workflow starts it, and `avoid-speed.json` holds each round.

## The shape of one node

`shape-speed.ts` is a gate (`COMPILE.MODULE.SHAPE.SPEED`). The build print of `NODE_SHAPE` takes at most 0.9 times the time of `joinShapes`, the code of ireko that it replaces. The nodes have 3, 12 and 200 children on one level, and 200 children on different levels. The last case is a tree of 1,111 nodes, where each of the 111 inner nodes has 10 children. A ratio is the time of an arm divided by the time of ireko, so lower tells faster.

| Arm | The code | Its use |
|---|---|---|
| `ireko` | `joinShapes` | The base, and the A/A pair |
| `module` | The build print of `NODE_SHAPE` | The gate: at most 0.9 |
| `unfused` | The same print with fusion off | The catch: it must be beyond 0.9 in each case |
| `fast` | `nodeShapeByHand`, a version by hand for speed only | A ratio against the module on the limit 1.4, report only |
| `base` | The print of another version | A ratio, only with `BASE=<file>` |

- Each arm runs each case in a fresh process, and the order turns each round. An A/A pair gives the noise floor, and each record has the model of the processor.
- The first read has 10 rounds. A case with too much noise gets one second read with two times the rounds.
- When the noise stays too high, the script prints `no verdict` as a warning, and the exit code is 0. This is not a pass: the record of the run has the outcome `no read`.
- The limit comes from the CI reads in `shape-speed-jobs.json`. Two comments in the workflow files still name the earlier limit of 1.4. The patch `notes/shape-gate-limit-comments.patch` corrects them.
- `FUSE=off` turns the fusion off in the arm `module` too. The gate must then fail with the exit code 1.
- The speed job of the nightly workflow starts it, and `shape-speed.json` holds each round. A person can start that workflow by hand on a branch.

`shape-alloc.ts` counts the heap bytes of one call of the build print, or of `joinShapes`. The test `shape-alloc.test.ts` starts it on Node 26 or later and holds the ratio of the two at 0.95 or less (`COMPILE.MODULE.FIELDS`).

## How to read the numbers

The runners of CI are not all of the same speed. The same code gave a warm median of 21.6 ms on one run and 29.7 ms on the next run. Thus obey these rules:

1. Compare a case with the references of the same run, not with the numbers of a different run.
2. For a change of speed, use the column `per calibration`. `calibration` is a fixed work of plain JavaScript. Its time follows the speed of the runner.
3. Give the median of the ratio over 5 nightly runs or more. Do not give the ratio of one run as a result.
4. For each number, tell if it is warm or cold, and if it is a median or a mean.
5. The column `per TypeScript` compares a case with the reference in plain TypeScript. That reference takes less than 1 ms, and its noise is high. Do not use it to measure a change.
6. The code of the reference in plain TypeScript changed on 2026-11-04. Do not compare its time or the column `per TypeScript` across this date. Each record gives the date in `referenceSince`.

## Cold and warm time

A process pays the cold time when it evaluates the pilot for the first time. A faster op does not make `import` or `compile` faster. If `import` is most of the cold time, a host can load and run the pilot one time when it starts. Then each sample of a user gets the warm time.

## How to get the numbers of the nightly runs

```sh
gh run list -R metrograph-labs/vex --workflow nightly.yml --limit 5 --json databaseId
gh run download <id> -R metrograph-labs/vex -n bench-report -D reports/<id>
```

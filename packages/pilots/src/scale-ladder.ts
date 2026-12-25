/**
 * The scale ladder of Vex, as a run. The ladder is `ladders/vex.json`, in the format `rigor-ladder/1` of
 * `@mark1russell7/rigor-bench`. A rung is a size of the data in three dimensions, and each dimension
 * has one program:
 *
 * - A table: the share of each value in the total.
 * - A tree: the three columns of the bill of materials (bom.ts).
 * - A grid: one step of the diffusion of heat (heat.ts).
 *
 * The run gives three counts and no time (`ScaleRead`). The counts are the same on each machine, so a test holds each
 * rung in each pull request. A program with a cost of n x n reads each field n times, so it goes over the limit at the first large rung.
 */
import { app, axes, each, ref, space, type CompileFn, type Program, type Result } from "@mark1russell7/vex";
import { tiered, type TieredProgram } from "@mark1russell7/vex-compiler";
import { NumDomain } from "@mark1russell7/vex-domains";
import type { Rung, RungRecord } from "@mark1russell7/rigor-bench";
import { BOM_COLUMNS, BOM_FORMULAS } from "./bom.ts";
import { runFormulas } from "./formula-run.ts";
import { heatReference, heatStep } from "./heat.ts";

/** The counts of one program at one size. */
export interface ScaleRead {
  /** The largest count of the reads of the fields of one record. */
  readonly reads: number;
  /** The count of the values that differ from plain TypeScript. */
  readonly wrong: number;
  /** The count of the runs that did not use the generated code. */
  readonly fallbacks: number;
}

/** The measure of each count, as the budgets of `ladders/vex.json` name it. */
export const SCALE_MEASURES: Readonly<Record<keyof ScaleRead, string>> = {
  reads: "field reads of one record",
  wrong: "values that differ from plain TypeScript",
  fallbacks: "runs with no generated code",
};

/** This function gives the default compiler of a run: generated code, with a return to the interpreter. */
const generated: CompileFn = (expr, options) => tiered(expr, options);

/** This function gives the records `values` with a count of the reads of the fields of each record. */
function counted<R extends object>(values: readonly R[]): { readonly records: readonly R[]; readonly most: () => number } {
  const reads = new Float64Array(values.length);
  const records = values.map((value, i) => {
    const out = {};
    for (const [name, v] of Object.entries(value)) {
      Object.defineProperty(out, name, {
        enumerable: true,
        get: (): unknown => {
          reads[i] = (reads[i] ?? 0) + 1;
          return v;
        },
      });
    }
    return out as R;
  });
  return { records, most: () => reads.reduce((a, b) => Math.max(a, b), 0) };
}

/** This function gives the compiler `make` with a count of the runs that did not use generated code. */
function watched(make: CompileFn): { readonly make: CompileFn; readonly fallbacks: () => number } {
  const programs: { readonly program: Partial<TieredProgram>; runs: number }[] = [];
  return {
    make: (expr, options) => {
      const program = make(expr, options);
      const entry = { program, runs: 0 };
      programs.push(entry);
      return {
        run: (r) => {
          entry.runs++;
          return program.run(r);
        },
        explain: (r) => program.explain(r),
      } as Program;
    },
    fallbacks: () => programs.reduce((sum, { program, runs }) => sum + (program.tier === 2 && program.stats !== undefined ? program.stats.fallbacks : runs), 0),
  };
}

/** This function counts the results of `got` that are not the value of `want` at the same place. */
const differ = (got: readonly Result<unknown>[], want: readonly number[]): number =>
  want.reduce((n, w, i) => {
    const r = got[i];
    return r?.ok === true && r.value === w ? n : n + 1;
  }, 0);

/** This function computes the share of each of `n` values in their total. */
export function tableRead(n: number, compile: CompileFn = generated): ScaleRead {
  const values = Array.from({ length: n }, (_, i) => ({ x: (i % 7) + 1 }));
  const { records, most } = counted(values);
  const w = watched(compile);
  const program = w.make(app("divide", ref("x"), app("sum", each(axes.all, ref("x")))), { domains: [NumDomain] });
  const s = space.array(records);
  const got = [...s.keys].map((origin) => program.run({ space: s, origin }));
  const total = values.reduce((sum, v) => sum + v.x, 0);
  return { reads: most(), wrong: differ(got, values.map((v) => v.x / total)), fallbacks: w.fallbacks() };
}

/** The number of children of each part of the tree. */
const FANOUT = 3;

/** This function gives the place of the parent of the part `i`. */
const up = (i: number): number => Math.floor((i - 1) / FANOUT);

/** This function computes the columns of a bill of materials with `n` parts. */
export function treeRead(n: number, compile: CompileFn = generated): ScaleRead {
  const values = Array.from({ length: n }, (_, i) => ({ qty: (i % 3) + 1, cost: (i % 11) + 1 }));
  const { records, most } = counted(values);
  const w = watched(compile);
  const names = values.map((_, i) => `p${String(i)}`);
  const s = space.tree(Object.fromEntries(names.map((k, i) => [k, records[i] as { readonly qty: number; readonly cost: number }])), Object.fromEntries(names.map((k, i) => [k, i === 0 ? null : (names[up(i)] ?? null)])));
  const cells = runFormulas(s, ["qty", "cost"], BOM_FORMULAS, w.make);
  const got = BOM_COLUMNS.flatMap((column) => names.map((k) => cells(k, column)));
  // The numbers are whole, so the order of a sum does not change its value. A child comes after its parent in the list.
  const rolled = values.map((v) => v.cost);
  const need = values.map(() => 1);
  const below = values.map(() => 0);
  for (let i = 1; i < n; i++) need[i] = (values[i]?.qty ?? 0) * (need[up(i)] ?? 0);
  for (let i = n - 1; i > 0; i--) {
    const { qty } = values[i] as { readonly qty: number };
    rolled[up(i)] = (rolled[up(i)] ?? 0) + qty * (rolled[i] ?? 0);
    below[up(i)] = (below[up(i)] ?? 0) + qty * Math.max(1, below[i] ?? 0);
  }
  return { reads: most(), wrong: differ(got, [...rolled, ...need, ...below.map((b) => Math.max(1, b))]), fallbacks: w.fallbacks() };
}

/** This function computes one step of heat on a square grid with `n` cells. A count that is not a square throws. */
export function gridRead(n: number, compile: CompileFn = generated): ScaleRead {
  const side = Math.sqrt(n);
  if (!Number.isInteger(side)) throw new RangeError(`a grid of ${String(n)} cells is not a square`);
  const cells = Array.from({ length: n }, (_, i) => ({ t: (i * 13) % 32 }));
  const { records, most } = counted(cells);
  const rowsOf = <T>(list: readonly T[]): readonly (readonly T[])[] => Array.from({ length: side }, (_, i) => list.slice(i * side, (i + 1) * side));
  const w = watched(compile);
  const program = heatStep(0.25, w.make);
  const s = space.grid(rowsOf(records));
  const got = cells.map((_, i) => program.run({ space: s, origin: `${String(Math.floor(i / side))},${String(i % side)}` }));
  return { reads: most(), wrong: differ(got, heatReference(rowsOf(cells.map((c) => c.t)), 0.25, 1).flat()), fallbacks: w.fallbacks() };
}

/** The dimensions of the ladder, each with the run of its program at a size. */
export const SCALE_RUNS: Readonly<Record<string, (n: number, compile?: CompileFn) => ScaleRead>> = { records: tableRead, "tree-nodes": treeRead, "grid-cells": gridRead };

/**
 * This function runs the programs of a rung, and it gives the record of the rung for `ladderVerdict`. Each program is one
 * drill, so a budget holds the largest count of the programs. A dimension with no program throws.
 */
export function rungRecord(rung: Rung, stamp: { readonly commit: string; readonly at: string }, compile: CompileFn = generated): RungRecord {
  const reads = Object.entries(rung.at).map(([dimension, n]) => {
    const run = SCALE_RUNS[dimension];
    if (run === undefined) throw new RangeError(`the dimension ${dimension} has no program`);
    return run(n, compile);
  });
  return {
    rung: rung.name,
    ...stamp,
    real: ["the compiler, the interpreter and the spaces of Vex"],
    synthetic: ["records from a formula, with a count at each field"],
    evidence: (Object.keys(SCALE_MEASURES) as (keyof ScaleRead)[]).map((k) => ({ kind: "worst", measure: SCALE_MEASURES[k], values: reads.map((r) => r[k]) })),
  };
}

/**
 * A program does not change after its first use (EVAL.FIXED). The interpreter keeps a compiled program for each object,
 * and the compiler keeps facts for each node. These tests give one frozen program to each of them, then a new object
 * for a changed program.
 */
import { app, axes, evaluate, explain, fold, iterate, let_, lit, ref, SheetRun, space, v, type Expr, type Result } from "@mark1russell7/vex";
import { BoolDomain, NumDomain } from "@mark1russell7/vex-domains";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { emitModule } from "./module.ts";
import { tiered } from "./tiers.ts";

const DOMAINS = [NumDomain, BoolDomain];
const RECORDS = [{ n: 1 }, { n: 5 }, { n: 3 }];
const SPACE = space.array(RECORDS);
const dir = mkdtempSync(join(tmpdir(), "vex-fixed-"));
let files = 0;

/** This function freezes a value and each object in it. */
function frozen<T>(x: T): T {
  if (typeof x === "object" && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const y of Object.values(x)) frozen(y);
  }
  return x;
}

/** This function makes a program with a fold, a let and a loop. The loop adds `step` three times to the sum of `n`. */
const program = (step: number): Expr =>
  let_({ total: fold(axes.all, { s: lit(0) }, { s: app("add", v("s"), ref("n")) }, v("s")) }, iterate(3, { x: v("total") }, { x: app("add", v("x"), lit(step)) }, v("x")));

const valueOf = (r: Result<unknown>): unknown => (r.ok ? r.value : r.error.code);

/** Each reader of a program: it gives the value of the program at the first record. */
const READERS: readonly (readonly [string, (e: Expr) => unknown])[] = [
  ["evaluate", (e) => valueOf(evaluate(e, { space: SPACE, origin: "0", domains: DOMAINS }))],
  ["explain", (e) => valueOf(explain(e, { space: SPACE, origin: "0", domains: DOMAINS }).result)],
  ["a sheet", (e) => valueOf(new SheetRun(new Map([["c", e]]), { space: SPACE, domains: DOMAINS }).cell("c", "0"))],
  ["a sheet with tiered", (e) => valueOf(new SheetRun(new Map([["c", e]]), { space: SPACE, domains: DOMAINS, compile: tiered }).cell("c", "0"))],
  ["tiered", (e) => valueOf(tiered(e, { domains: DOMAINS }).run({ space: SPACE, origin: "0" }))],
  [
    "a module",
    async (e) => {
      const made = emitModule(e, { domains: DOMAINS, schema: { fields: { n: "number" } } });
      if (!made.ok) throw new Error(made.reason);
      const file = join(dir, `m${files++}.mjs`);
      writeFileSync(file, made.source);
      const module = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { run: (records: unknown, vars: unknown) => readonly unknown[] };
      return module.run(RECORDS, {})[0];
    },
  ],
];

describe("EVAL.FIXED: a program does not change after its first use", () => {
  it.each(READERS)("EVAL.FIXED: %s reads a frozen program two times and leaves it as it is", async (_name, read) => {
    const e = frozen(program(2));
    const before = JSON.stringify(e);
    expect(await read(e)).toBe(15);
    expect(await read(e)).toBe(15);
    expect(JSON.stringify(e)).toBe(before);
  });

  it.each(READERS)("EVAL.FIXED: %s gives the value of a changed program from a new object, and the first object keeps its value", async (_name, read) => {
    const first = program(2);
    expect(await read(first)).toBe(15);
    // The new object shares each node that did not change.
    if (first.tag !== "let" || first.body.tag !== "iterate") throw new Error("the program has another shape");
    const changed: Expr = { ...first, body: { ...first.body, step: { x: app("add", v("x"), lit(10)) } } };
    expect(await read(changed)).toBe(39);
    expect(await read(first)).toBe(15);
  });
});

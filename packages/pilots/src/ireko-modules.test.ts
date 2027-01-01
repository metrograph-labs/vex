import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitChild, GRID_LINKED, measureVars, NODE_FIXED_KIDS, placeTreeInput, plainRecord, RADIAL_TWO, treeInput } from "./inputs.ts";
import { gridRun } from "./ireko-grid.ts";
import { measureRecords } from "./ireko-measure.ts";
import { fileText, IREKO_COMMITTED, IREKO_FILES, IREKO_MODULES, IREKO_NOT_COMMITTED, irekoCheckedRun, irekoName, irekoSource, isIrekoModule, loadModule, moduleDrift, type IrekoModule } from "./ireko-modules.ts";
import { radialRun } from "./ireko-radial.ts";
import { treeRun } from "./ireko-tree.ts";

/** One input of a module: the arguments of its function. */
type Args = readonly unknown[];

/** This function gives the arguments of a run of a sheet from its records and variables. */
function sheetArgs(records: readonly { readonly p: number }[], vars: unknown): Args {
  return [records, vars, records.map((r) => r.p)];
}

/** This function gives one value of a generator, with a fixed seed. */
async function one<T>(values: fc.Arbitrary<T>): Promise<T> {
  const [value] = await fc.sample(values, { seed: 20261104, numRuns: 1 });
  if (value === undefined) throw new Error("The generator gave no value.");
  return value;
}

/** This function gives the input of the arguments of the module of a strategy. */
function strategyArgs(run: Pick<ReturnType<typeof treeRun>, "space" | "vars">): Args {
  return [run.space.records, run.vars];
}

/** This function gives a valid input for each committed module. It is not a table of functions, so the check of the awaits can follow each call. */
async function inputOf(which: IrekoModule): Promise<Args> {
  switch (which) {
    case "measure":
      return sheetArgs(measureRecords(await one(fc.array(fitChild, { minLength: 1, maxLength: 3 }))), await one(measureVars));
    case "place": {
      const { records, vars } = await one(placeTreeInput(4));
      return sheetArgs(records, vars);
    }
    case "shape":
      return [NODE_FIXED_KIDS.map(plainRecord), { w: 100, h: 20, limit: 2 }];
    case "grid":
      return strategyArgs(gridRun(GRID_LINKED));
    case "radial":
      return strategyArgs(radialRun(RADIAL_TWO));
    case "tree":
      return strategyArgs(treeRun(await one(treeInput(4, 3))));
    case "avoid":
    case "between":
    case "bounds":
    case "direction":
    case "label":
    case "layers":
    case "obstacles":
    case "orthogonal":
    case "overlap":
    case "straight":
      return [];
  }
}

/** This function gives the text with a fault of the printed code in the first catch of the function of the module. */
function withFault(source: string, name: string): string {
  const at = source.indexOf("try {", source.indexOf(`function ${name}(`));
  if (at < 0) throw new Error(`The function ${name} has no catch.`);
  return `${source.slice(0, at)}try { printedFault();${source.slice(at + "try {".length)}`;
}

describe("the bytes of a committed module (COMPILE.MODULE.BYTES)", () => {
  it("COMPILE.MODULE.BYTES: equal bytes give no message", () => {
    expect(moduleDrift("a.js", "a\nb\n", "a\nb\n")).toBeUndefined();
  });

  it("COMPILE.MODULE.BYTES: the message names the first line that differs and the command that prints the file", () => {
    const message = moduleDrift("a.js", "a\nb\nc\n", "a\nx\nc\n");
    expect(message).toContain("a.js differs from its print at line 2.");
    expect(message).toContain("committed: x");
    expect(message).toContain("printed:   b");
    expect(message).toContain("module-bytes.ts <path of this repository> --write");
  });

  it("COMPILE.MODULE.BYTES: a file that ends early, or a print that ends early, is a difference", () => {
    expect(moduleDrift("a.js", "a\nb", "a")).toContain("at line 2.");
    expect(moduleDrift("a.js", "a", "a\nb")).toContain("printed:   (end of the file)");
    expect(moduleDrift("a.js", "a\n", "a")).toContain("committed: (end of the file)");
  });

  it("COMPILE.MODULE.BYTES: one space is a difference, and each committed module has a path", () => {
    expect(moduleDrift("a.js", "a b", "a  b")).toContain("at line 1.");
    expect(IREKO_COMMITTED.map((which) => IREKO_FILES[which])).not.toContain(undefined);
    expect(IREKO_COMMITTED).toHaveLength(6);
  });
});

describe("the text of a committed module", () => {
  it("COMPILE.MODULE.BYTES: a TypeScript file has the types of its two exports of values, and a JavaScript file is the print", () => {
    const source = irekoSource("tree", "value");
    expect(fileText("a.js", source)).toBe(source);
    const typed = fileText("a.ts", source).split("\n");
    expect(typed[0]).toBe("// @ts-nocheck -- The print has no types. The code that calls this module gives them.");
    // Each other line stays the line of the print.
    const changed = typed.slice(1).filter((line, k) => line !== source.split("\n")[k]);
    expect(changed).toStrictEqual([
      "export const VEX_ERROR: { readonly vexError: true } = Object.freeze({ vexError: true });",
      "export function treeOf(records: readonly any[], vars: any): any[] {",
    ]);
  });
});

describe("the standalone modules of ireko (COMPILE.MODULE.FAULT)", () => {
  it("COMPILE.MODULE: each row prints a module with no import, and the list of the committed modules names each row", () => {
    expect([...IREKO_COMMITTED, ...IREKO_NOT_COMMITTED].every((which) => !irekoSource(which, "throw").includes("import"))).toBe(true);
    expect(["grid", "layers", "measure", "place", "radial", "shape", "tree"].every(isIrekoModule)).toBe(true);
    expect(isIrekoModule("other")).toBe(false);
  });

  // The code that calls a module promises the schema, so these checks are only bytes in the bundle of ireko. `place` and
  // `measure` keep them until the pin of ireko moves: a print that changes alone makes its committed file old.
  it("COMPILE.MODULE.INPUT: only the modules place and measure check their input", () => {
    const checks = IREKO_MODULES.filter((which) => irekoSource(which, "value").includes("the records are not an array"));
    expect(checks.toSorted()).toStrictEqual(["measure", "place"]);
  });

  it("COMPILE.MODULE.INPUT: the run of a value test refuses a record that does not keep the schema", () => {
    for (const which of IREKO_NOT_COMMITTED) expect(() => irekoCheckedRun(which)([null], {})).toThrow(/do(es)? not keep the schema/);
  });

  it.each(IREKO_COMMITTED)("COMPILE.MODULE.FAULT: the module %s has the form with throw, and a build prints the other form", (which) => {
    expect(irekoSource(which, "throw")).toContain("function FK(");
    expect(irekoSource(which, "value")).not.toContain("function FK(");
  });

  it.each(IREKO_COMMITTED)("COMPILE.MODULE.FAULT: a fault of the printed code leaves the run of the module %s, and a build hides it", async (which) => {
    const name = irekoName(which);
    const args = await inputOf(which);
    const thrown = loadModule(withFault(irekoSource(which, "throw"), name), name) as (...a: Args) => unknown;
    const hidden = loadModule(withFault(irekoSource(which, "value"), name), name) as (...a: Args) => unknown;
    expect(() => thrown(...args)).toThrow(ReferenceError);
    expect(() => hidden(...args)).not.toThrow();
  });
});

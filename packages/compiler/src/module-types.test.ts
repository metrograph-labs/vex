/**
 * The types of a standalone module (COMPILE.MODULE.TYPES). The golden module and its golden declaration file come from
 * the same options. This file loads the module with the golden types, so the type check of the tests fails when the types
 * do not say which field is optional. The run of the module shows that it takes each record that the types take.
 */
import { app, key, ref, v } from "@mark1russell7/vex";
import { BoolDomain, NumDomain, XYDomain } from "@mark1russell7/vex-domains";
import { describe, expect, expectTypeOf, it } from "vitest";
import type * as golden from "./__golden__/module-record.d.ts";
import { type DispatchModuleOptions, emitModule, type ModuleOptions } from "./module.ts";
import { emitModuleTypes } from "./module-types.ts";

const OPTIONS: ModuleOptions = {
  domains: [NumDomain, BoolDomain],
  schema: { fields: { hours: "number", stopped: "boolean", "zone of time": "string" }, vars: { limit: "number" }, optional: ["hours", "zone of time"] },
  space: "record",
};
/** The condition of the golden module: the grid is off for more hours than a limit. */
const PROGRAM = app("and", ref("stopped", [key("power.grid")]), app("gt", ref("hours", [key("power.grid")]), v("limit")));

type ModuleRecord = golden.ModuleRecord;
type ModuleVars = golden.ModuleVars;

/** This function gives the text of the golden module. */
function goldenSource(): string {
  const m = emitModule(PROGRAM, { ...OPTIONS, faults: "value" });
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function gives the text of the types of options, and fails the test for options that have a reason. */
function typesOf(options: ModuleOptions | DispatchModuleOptions): string {
  const m = emitModuleTypes(options);
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function gives the reason of options, or "" for options that have types. */
function reasonOf(options: ModuleOptions | DispatchModuleOptions): string {
  const m = emitModuleTypes(options);
  return m.ok ? "" : m.reason;
}

describe("COMPILE.MODULE.TYPES: the declaration file of a module", () => {
  it("COMPILE.MODULE.TYPES: the golden module and its types come from the same options", async () => {
    await expect(goldenSource()).toMatchFileSnapshot("./__golden__/module-record.js.txt");
    await expect(typesOf(OPTIONS)).toMatchFileSnapshot("./__golden__/module-record.d.ts");
  });

  it("COMPILE.MODULE.TYPES: the type of a record says which field is optional, and the run takes each record of the type", async () => {
    const url = `data:text/javascript;base64,${Buffer.from(goldenSource()).toString("base64")}`;
    const { run, VEX_ERROR, VexContractError } = (await import(/* @vite-ignore */ url)) as typeof golden;
    expectTypeOf<ModuleRecord>().toEqualTypeOf<{ readonly hours?: number | null | undefined; readonly stopped: boolean; readonly "zone of time"?: string | null | undefined }>();
    expectTypeOf<ModuleVars>().toEqualTypeOf<{ readonly limit: number }>();
    expectTypeOf(run).toEqualTypeOf<(records: Readonly<Record<string, ModuleRecord>>, vars: ModuleVars) => Record<string, unknown>>();
    const full: ModuleRecord = { hours: 30, stopped: true, "zone of time": "UTC" };
    expect(run({ "power.grid": full, water: { stopped: false } }, { limit: 24 })).toStrictEqual({ "power.grid": true, water: true });
    for (const less of [{ stopped: true }, { stopped: true, hours: null }, { stopped: true, hours: undefined }] satisfies readonly ModuleRecord[]) {
      expect(run({ "power.grid": less }, { limit: 24 })).toStrictEqual({ "power.grid": VEX_ERROR });
    }
    // @ts-expect-error -- the field stopped is not optional.
    expect(() => run({ "power.grid": { hours: 30 } }, { limit: 24 })).toThrow(VexContractError);
    // @ts-expect-error -- an optional field keeps its kind.
    expect(() => run({ "power.grid": { hours: "30", stopped: true } }, { limit: 24 })).toThrow(VexContractError);
  });

  it("COMPILE.MODULE.TYPES: each space and the option keys give the arguments of the run", () => {
    const schema = { fields: { n: "number" } } as const;
    const runOf = (options: Partial<ModuleOptions>): string => typesOf({ schema, ...options }).split("\n").at(-2) as string;
    expect(runOf({})).toBe("export declare function run(records: readonly ModuleRecord[], vars: ModuleVars): unknown[];");
    expect(runOf({ space: "tree", name: "sizes" })).toBe("export declare function sizes(records: readonly ModuleRecord[], vars: ModuleVars, parents: readonly number[]): unknown[];");
    expect(runOf({ space: "graph", keys: true })).toBe("export declare function run(records: readonly ModuleRecord[], vars: ModuleVars, edges: readonly (readonly number[])[], keys: readonly string[]): unknown[];");
    expect(runOf({ space: "record" })).toBe("export declare function run(records: Readonly<Record<string, ModuleRecord>>, vars: ModuleVars): Record<string, unknown>;");
  });

  it("COMPILE.MODULE.TYPES: a list has the type of its form, and a kind without a type of its own is unknown", () => {
    const schema = { fields: { tags: { list: "number" }, deep: { list: { list: "string" } }, size: "domain:XY" }, optional: ["tags", "size"] } as const;
    const domains = [XYDomain];
    const envelope = typesOf({ domains, schema });
    expect(envelope).toContain("export interface ModuleList<T> {");
    expect(envelope).toContain("  readonly tags?: ModuleList<number> | null | undefined;\n  readonly deep: ModuleList<ModuleList<string>>;\n  readonly size?: unknown;\n");
    const plain = typesOf({ domains, schema, lists: "plain" });
    expect(plain).not.toContain("ModuleList");
    expect(plain).toContain("  readonly tags?: readonly (number | typeof VEX_ERROR)[] | null | undefined;\n  readonly deep: readonly (readonly (string | typeof VEX_ERROR)[] | typeof VEX_ERROR)[];\n");
    expect(typesOf({ schema: { vars: { list: { list: "number" } } } })).toContain("  readonly list: ModuleList<number>;");
    expect(typesOf({ schema: {} })).toContain("export type ModuleRecord = object;");
    // A record can be without a field of the kind any, and a variable of the kind any must be there.
    const open = typesOf({ dispatch: "run", schema: { fields: { a: "any" }, vars: { b: "any" } } });
    expect(open).toContain("  readonly a?: unknown;");
    expect(open).toContain("  readonly b: unknown;");
  });

  it("COMPILE.MODULE.TYPES: options with a bad value give the reason of the module", () => {
    const schema = { fields: { n: "number" } } as const;
    for (const bad of [{ schema, space: "grid" as never }, { schema, name: "a b" }, { schema, name: "VEX_ERROR" }, { schema, name: "class" }, { schema, space: "record", keys: true }, { schema: { ...schema, optional: ["m"] } }] satisfies readonly ModuleOptions[]) {
      const m = emitModule(ref("n"), bad);
      expect(reasonOf(bad)).toBe(m.ok ? "a reason" : m.reason);
    }
    // These options are good without the dispatch at the run, so only the check of the dispatch gives their reason.
    for (const other of [{ space: "record" }, { space: "tree" }, { space: "graph" }, { lists: "plain" }, { keys: true }, { space: "record", name: "class" }] satisfies readonly Partial<ModuleOptions>[]) {
      const bad: DispatchModuleOptions = { schema, ...other, dispatch: "run" };
      const m = emitModule(ref("n"), bad);
      expect(m.ok).toBe(false);
      expect(reasonOf(bad)).toBe(m.ok ? "a reason" : m.reason);
    }
    // A kind that no domain has: in a field, in a list and in a variable, with each way to find a domain.
    for (const open of [{ fields: { n: "number", size: "domain:XY" } }, { fields: { n: "number", sizes: { list: "domain:XY" } } }, { fields: { n: "number" }, vars: { size: "domain:XY" } }] satisfies readonly ModuleOptions["schema"][]) {
      for (const rest of [{}, { dispatch: "run" }, { input: "trust" }] satisfies readonly Partial<ModuleOptions | DispatchModuleOptions>[]) {
        const bad = { domains: [NumDomain], schema: open, ...rest } as ModuleOptions | DispatchModuleOptions;
        const m = emitModule(ref("n"), bad);
        expect(reasonOf(bad)).toBe(m.ok ? "" : m.reason);
        expect(reasonOf({ ...bad, domains: [NumDomain, XYDomain] })).toBe("");
      }
    }
  });
});

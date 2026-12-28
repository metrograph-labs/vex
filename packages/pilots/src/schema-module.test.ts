/**
 * The schema roll-up as a standalone module (docs/COMPILER.md §4.4, COMPILE.MODULE.DISPATCH). The module has no import
 * of Vex, and it gives the records of the interpreter and of the plain walk.
 */
import { emitModule, type ModuleOptions } from "@mark1russell7/vex-compiler/module";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SCHEMA_DEEP, SCHEMA_EXAMPLE, SCHEMA_ODD_KEYS, schemaDocs, schemaSample } from "./inputs.ts";
import { schemaReference } from "./schema-reference.ts";
import { SCHEMA_DOMAINS, SCHEMA_PROGRAM, schemaOf } from "./schema.ts";

type Run = (records: unknown, vars: unknown) => readonly unknown[];

/** This function gives the source of the module of the schema roll-up. */
function source(): string {
  const m = emitModule(SCHEMA_PROGRAM, { domains: SCHEMA_DOMAINS, schema: { vars: { docs: "any" } }, dispatch: "run", faults: "throw" });
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** This function loads the module. */
function load(): Run {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  return (new Function(`${source().replaceAll(/^export /gm, "")}\nreturn run;`) as () => Run)();
}

describe("EXAMPLE.SCHEMA: the schema roll-up as a module (COMPILE.MODULE.DISPATCH)", () => {
  it("gives the records of the interpreter for the examples and for 20 documents of 30 fields", () => {
    const run = load();
    for (const docs of [[], SCHEMA_EXAMPLE, SCHEMA_DEEP, SCHEMA_ODD_KEYS, schemaSample()]) expect(run([{}], { docs })).toEqual([schemaOf(docs)]);
  });

  it("gives the records of schemaReference for random JSON documents", async () => {
    const run = load();
    await fc.assert(
      fc.property(schemaDocs, (docs) => {
        expect(run([{}], { docs })).toEqual([schemaReference(docs)]);
      }),
      { numRuns: 200 },
    );
  });

  it("has no import, and a program with the option at print gives a reason", () => {
    expect(source()).not.toMatch(/\bimport\b|\brequire\b/);
    const m = emitModule(SCHEMA_PROGRAM, { domains: SCHEMA_DOMAINS, schema: { vars: { docs: "any" } } } as unknown as ModuleOptions);
    expect(m).toEqual({ ok: false, reason: 'the schema gives "docs" the kind any, which needs the option "dispatch" at "run"' });
  });
});

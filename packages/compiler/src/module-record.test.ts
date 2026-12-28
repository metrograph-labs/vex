/**
 * A standalone module over named records, and the fields that a record does not have.
 */
import { app, evaluate, key, lit, ref, space, type Expr } from "@mark1russell7/vex";
import { BoolDomain, NumDomain } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { emitModule, type ModuleOptions } from "./module.ts";

const DOMAINS = [NumDomain, BoolDomain];
const op = (name: string, ...args: Expr[]): Expr => app(name, ...args);

/** A condition over a named record, as a page of steps has it. */
const LONG_STOP = op("and", ref("stopped", [key("power.grid")]), op("gt", ref("hours", [key("power.grid")]), lit(24)));

describe("a module over named records with an absent field, before the space record", () => {
  it("refuses the space, and the run of an array refuses the record", () => {
    const records = { "power.grid": { stopped: true } };
    const schema = { fields: { stopped: "boolean", hours: "number" } } as const;
    expect(evaluate(LONG_STOP, { space: space.record(records), origin: "power.grid", domains: DOMAINS })).toMatchObject({ ok: false, error: { kind: "missing-field" } });
    expect(emitModule(LONG_STOP, { domains: DOMAINS, schema, space: "record" } as unknown as ModuleOptions)).toEqual({ ok: false, reason: 'the space "record" is not "array", "tree" or "graph"' });
    const m = emitModule(LONG_STOP, { domains: DOMAINS, schema, keys: true });
    if (!m.ok) throw new Error(m.reason);
    // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from the printer, as in a build.
    const { run } = new Function(`${m.source.replaceAll(/^export /gm, "")}\nreturn { run };`)() as { readonly run: (...args: readonly unknown[]) => unknown };
    expect(() => run(Object.values(records), {}, Object.keys(records))).toThrow("the record 0 does not keep the schema");
  });
});

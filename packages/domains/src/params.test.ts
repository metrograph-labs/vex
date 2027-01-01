/**
 * The parameters of the ops (CALL.COUNT). Each op of a domain declares its parameters, so a call with another number of
 * arguments is an error and not a number.
 */
import { app, evaluate, lit, space, type AnyDomain, type OpSpec } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import * as all from "./index.ts";
import { QuantityDomain } from "./quantity.ts";

const DOMAINS: readonly AnyDomain[] = [...Object.entries(all).flatMap(([name, x]) => (name.endsWith("Domain") ? [x as AnyDomain] : [])), QuantityDomain];

/** A value of each domain whose ops are methods, to read the length of a method. */
const SAMPLES: Readonly<Record<string, object>> = {
  Vec2: new all.Vec2(1, 2),
  Angle: new all.Angle(1),
  Color: new all.Color(1, 2, 3),
  Date: all.LocalDate.of(2026, 10, 27),
  NDVector: new all.NDVector({ a: 1 }),
  "NDVector(lifted)": new all.NDVector({ a: 1 }),
  Maybe: all.Maybe.top(1),
  Fn: new all.Fn(() => 1),
};

/** This function gives the number of the parameters that the function of an op has after the receiver. */
function parametersOf(d: AnyDomain, name: string, spec: OpSpec<unknown>): number {
  if (spec.fn !== undefined) return spec.fn.length - 1;
  const method = (SAMPLES[d.name] as Readonly<Record<string, unknown>> | undefined)?.[name];
  if (typeof method !== "function") throw new Error(`no method ${name} of ${d.name}`);
  return method.length;
}

/** This function gives the value of an op, or the code and the message of its error. */
const run = (self: unknown, op: string, ...args: readonly unknown[]): unknown => {
  const r = evaluate(app(op, lit(self), ...args.map((a) => lit(a))), { space: space.record({ A: {} }), origin: "A", domains: DOMAINS });
  return r.ok ? r.value : `${r.error.code} ${r.error.message}`;
};

describe("the parameters of the ops", () => {
  it("V-108 CALL.COUNT: each op declares its parameters, and its function has as many", () => {
    expect(DOMAINS).toHaveLength(17);
    const open: string[] = [];
    for (const d of DOMAINS) {
      for (const [name, raw] of Object.entries(d.ops)) {
        const spec = raw as OpSpec<unknown>;
        if (spec.params === undefined) {
          open.push(`${d.name}.${name}`);
          continue;
        }
        const count = parametersOf(d, name, spec);
        expect(count, `${d.name}.${name}`).toBeLessThanOrEqual(spec.params.length);
        expect(count, `${d.name}.${name}`).toBeGreaterThanOrEqual(spec.params.length - (spec.optional ?? 0));
      }
    }
    // A function wrapper calls a function of any number of arguments.
    expect(open).toEqual(["Fn.invoke"]);
  });

  it("V-108 CALL.COUNT: a call with a wrong number of arguments gives #VALUE!, and a call without an optional argument gives a value", () => {
    expect(run(2, "add")).toBe('#VALUE! "add" takes 1 argument after its receiver, not 0');
    expect(run(2, "add", 3, 4)).toBe('#VALUE! "add" takes 1 argument after its receiver, not 2');
    expect(run(2.6, "round", 1)).toBe('#VALUE! "round" takes 0 arguments after its receiver, not 1');
    expect(run(new all.Vec2(1, 2), "clamp", 1)).toBe('#VALUE! "clamp" takes 2 arguments after its receiver, not 1');
    expect(run("Vex", "slice")).toBe('#VALUE! "slice" takes 1 to 2 arguments after its receiver, not 0');
    expect(run("Vex", "slice", 1)).toBe("ex");
    expect(run(new all.Angle(0), "toVec2")).toEqual(new all.Vec2(1, 0));
    expect(run(new all.Color(300, -5, 0), "clamp")).toEqual(new all.Color(255, 0, 0));
  });
});

import { app, axes, each, ext, fail, lit, ok, ref, space, vexError } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { pilotCases } from "./fallback-cases.ts";
import { measureShare } from "./fallback-share.ts";
import { siteProbe, TOP } from "./fallback-sites.ts";

const s = space.record({ A: { x: 1, fr: [1, 2] }, B: { x: 0, fr: [] }, C: {} });
const options = { domains: [NumDomain] };

/** This function gives the sum of the counts of a list. */
const sum = (list: readonly { readonly count: number }[] | undefined): number => (list ?? []).reduce((n, r) => n + r.count, 0);

describe("the probe of the sites of the fallbacks (FALLBACKOPS)", () => {
  it("gives no probe for a program of tier 1", () => {
    expect(siteProbe(app("sum", each(axes.all, ref("x"), undefined, ["y"])), options)).toBeUndefined();
  });

  it("gives the value of tier 2 when no check fails", () => {
    const probe = siteProbe(ref("x"), options);
    expect(probe?.run({ space: s, origin: "A" })).toStrictEqual({ value: 1 });
    expect(probe?.site({ space: s, origin: "A" })).toStrictEqual({ site: "the probe gave a value", context: TOP });
  });

  it("names the check of a field and the op of a failed op", () => {
    expect(siteProbe(ref("x"), options)?.site({ space: s, origin: "C" })).toStrictEqual({ site: "a field", context: TOP });
    const divide = siteProbe(app("divide", lit(1), ref("x")), options);
    expect(divide?.site({ space: s, origin: "B" })).toStrictEqual({ site: "an op: divide", context: TOP });
  });

  it("names an exception of the runtime", () => {
    // The error item of a hole has the position of the call, so tier 1 gives `errors` of the array (COMPILE.LIST.ARRAY).
    const probe = siteProbe(app("count", each(axes.all, app("errors", ref("fr")))), options);
    const holes = space.record({ A: { fr: [1, null] } });
    expect(probe?.site({ space: holes, origin: "A" }).site).toBe("an exception: tier 1 gives the errors of an array");
    // An array without a hole has no error items, so tier 2 gives the value. The record C has no field.
    expect(probe?.run({ space: s, origin: "A" })).toStrictEqual({ value: 2 });
  });

  it("names the error of an extension, and ifError catches it in tier 2 (COMPILE.EXT)", () => {
    const extensions = {
      "t.missing": () => fail(vexError("out-of-bounds", "no row")),
      "t.depth": () => fail(vexError("depth", "too deep")),
      "t.throw": () => {
        throw new Error("no table");
      },
      "t.one": () => ok(1),
    };
    const probe = (e: Parameters<typeof siteProbe>[0]) => siteProbe(e, { ...options, extensions });
    expect(probe(ext("t.missing", null))?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an extension: t.missing gave #REF!", context: TOP });
    expect(probe(app("ifError", ext("t.missing", null), lit(5)))?.run({ space: s, origin: "A" })).toStrictEqual({ value: 5 });
    expect(probe(ext("t.throw", null))?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an extension: t.throw threw", context: TOP });
    // EVAL.DEPTH: ifError does not hide #DEPTH! of an extension, so tier 2 stops with an exception.
    expect(probe(app("ifError", ext("t.depth", null), lit(5)))?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an exception: an extension gave #DEPTH!", context: TOP });
    expect(probe(ext("t.one", null))?.run({ space: s, origin: "A" })).toStrictEqual({ value: 1 });
    expect(siteProbe(ext("t.none", null), options)?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an extension: t.none, no handler", context: TOP });
  });

  it("names the item of a list op", () => {
    const extensions = { "t.missing": () => fail(vexError("out-of-bounds", "no row")) };
    // A list op skips an error item in tier 2. A strict list op gives the error of the item, and tier 1 gives it.
    expect(siteProbe(app("count", each(axes.all, ext("t.missing", null))), { ...options, extensions })?.run({ space: s, origin: "A" })).toStrictEqual({ value: 0 });
    const strict = siteProbe(app("sum", each(axes.all, ext("t.missing", null)), lit({ strict: true })), { ...options, extensions });
    expect(strict?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an extension: t.missing gave #REF!", context: "in an item of a list op" });
  });

  it("names the failed check of a memo, in this run or in an earlier run", () => {
    // The sum does not depend on the origin, so a memo keeps it for the space.
    const strict = app("sum", each(axes.all, app("divide", lit(1), ref("x"))), lit({ strict: true }));
    // An item of a list as a value keeps no error, so the entry of the memo stops the program.
    const probe = siteProbe(each(axes.all, strict), options);
    const context = "in an item of a list op";
    expect(probe?.site({ space: s, origin: "A" })).toStrictEqual({ site: "a value of the memo, after an op: divide", context });
    expect(probe?.site({ space: s, origin: "B" })).toStrictEqual({ site: "a value of the memo, after an error of an earlier run", context });
    // Where the error is the result, a copy of the node gives the error of this position, so the probe names the op.
    expect(siteProbe(strict, options)?.site({ space: s, origin: "A" })).toStrictEqual({ site: "an op: divide", context });
  });

  it("names the check in the function of a node, and not the call of that function (COMPILE.SOURCE.DEPTH)", () => {
    // The sum of the inner loop has a function of its own. The field of the record B is a text, against the schema.
    const wrong = space.record({ A: { x: 1 }, B: { x: "no" } });
    const nested = app("sum", each(axes.all, app("add", app("sum", each(axes.all, ref("x"))), lit(1))));
    const probe = siteProbe(nested, { ...options, schema: { fields: { x: "number" } } });
    expect(probe?.site({ space: wrong, origin: "A" })).toStrictEqual({ site: "a field of the schema", context: "in an item of a list op" });
    expect(probe?.run({ space: space.record({ A: { x: 1 }, B: { x: 2 } }), origin: "A" })).toStrictEqual({ value: 8 });
  });

  it("gives the same counts with the probe, and a site for each fallback", async () => {
    const cases = pilotCases({ seed: 7, scale: 0.1 }).filter((c) => c.name === "loan" || c.name === "invoice");
    const off = await measureShare(cases);
    const on = await measureShare(cases, { sites: true });
    expect(off.totals.valueSites).toBeUndefined();
    expect({ ...on.totals, valueSites: undefined, errorSites: undefined }).toStrictEqual({ ...off.totals, valueSites: undefined, errorSites: undefined });
    const values = on.totals.fallbackReasons.find((r) => r.reason === "tier 1 gave a value")?.count ?? 0;
    expect(sum(on.totals.valueSites)).toBe(values);
    expect(sum(on.totals.errorSites)).toBe(on.totals.fallbacks - values);
    // COMPILE.EXT: IFERROR around the cell of the row before the first row stays in tier 2, so no fallback gives a value.
    expect(values).toBe(0);
    expect(on.totals.valueSites).toStrictEqual([]);
    // COMPILE.ERRORS: tier 2 gives the error of a cell at the result. A strict list op over cells stays in tier 1.
    expect(new Set(on.totals.errorSites?.flatMap((r) => r.programs.map((x) => x.reason)))).toEqual(new Set(["invoice.linesSum"]));
    expect(on.totals.tier2ErrorRuns).toBeGreaterThan(0);
    for (const p of on.programs) expect(sum(p.valueSites) + sum(p.errorSites)).toBe(p.fallbacks);
  });
});

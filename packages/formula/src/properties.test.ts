import { SheetRun, type Addr, type Expr, type Move, type Names } from "@mark1russell7/vex";
import { fromCore, fromReference, referenceEvaluate } from "@mark1russell7/vex-testkit";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compileAst, compileFormula, FORMULA_DOMAINS, highlightFormula, type FormulaContext } from "./index.ts";
import { arbAst, arbTable, printAst, TABLE_COLUMNS } from "./testing.ts";

const VALUE_COLUMNS = TABLE_COLUMNS;

const outcome = (r: ReturnType<typeof compileAst>): unknown => (r.ok ? { expr: r.expr, reads: r.reads } : { error: r.error.message });

describe("properties of the formula language", () => {
  it("FORMULA.HIGHLIGHT and FORMULA.ERROR: for each text, the highlighter keeps each character, and the compiler gives a result", async () => {
    const ctx: FormulaContext = { valueColumns: ["a", "b"], formulaColumns: ["f"] };
    const texty = fc.oneof(fc.string({ unit: "binary" }), fc.stringMatching(/^[=a-z0-9 +\-*/^&<>(),."[\]]{0,20}$/));
    await fc.assert(
      fc.property(texty, (text) => {
        expect(highlightFormula(text).map((p) => p.text).join("")).toBe(text);
        const r = compileFormula(text, ctx);
        expect(r.ok || (r.error.span.start >= 0 && r.error.span.end <= text.length && r.error.span.start <= r.error.span.end)).toBe(true);
      }),
    );
  });

  it("FORMULA.ROUND-TRIP: the text of a syntax tree gives the same expression as the tree", async () => {
    const ctx: FormulaContext = { valueColumns: [...VALUE_COLUMNS], formulaColumns: ["f"] };
    await fc.assert(
      fc.property(arbAst([...VALUE_COLUMNS, "f"]), (ast) => {
        expect(outcome(compileFormula(printAst(ast), ctx))).toEqual(outcome(compileAst(ast, ctx)));
      }),
    );
  });
});

/** This function replaces each cell reference to `name` without an address by the expression `by`. */
function inline(e: Expr, name: string, by: Expr): Expr {
  // The expressions of the computed moves of an address are expressions too (NAV.COMPUTED).
  const at = (moves: Addr | undefined): Addr | undefined =>
    moves?.map((m): Move => (m.t === "index" && typeof m.i !== "number" ? { ...m, i: inline(m.i, name, by) } : m.t === "key" && typeof m.key !== "string" ? { ...m, key: inline(m.key, name, by) } : m));
  switch (e.tag) {
    case "ext": {
      const d = e.data as { column?: unknown; at?: readonly unknown[] };
      return e.kind === "vex.cell" && d.column === name && d.at?.length === 0 ? by : e;
    }
    case "app":
    case "call":
      return { ...e, args: e.args.map((x) => inline(x, name, by)) };
    case "fn":
      return { ...e, body: inline(e.body, name, by) };
    case "each": {
      const moves = at(e.at);
      return { ...e, body: inline(e.body, name, by), axis: e.axis.t === "where" ? { ...e.axis, test: inline(e.axis.test, name, by) } : e.axis, ...(moves === undefined ? {} : { at: moves }) };
    }
    case "ref": {
      const moves = at(e.at);
      return moves === undefined ? e : { ...e, at: moves };
    }
    case "let":
      return { ...e, bind: Object.fromEntries(Object.entries(e.bind).map(([k, v]) => [k, inline(v, name, by)])), body: inline(e.body, name, by) };
    case "rec":
      return { ...e, fields: Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, inline(v, name, by)])) };
    case "fold": {
      const moves = at(e.at);
      const names = { init: inlineNames(e.init, name, by), step: inlineNames(e.step, name, by) };
      const axis = e.axis.t === "where" ? { ...e.axis, test: inline(e.axis.test, name, by) } : e.axis;
      return { ...e, ...names, axis, result: inline(e.result, name, by), ...(moves === undefined ? {} : { at: moves }) };
    }
    case "iterate": {
      const loop = { ...e, init: inlineNames(e.init, name, by), step: inlineNames(e.step, name, by), result: inline(e.result, name, by) };
      return e.until === undefined ? loop : { ...loop, until: inline(e.until, name, by) };
    }
    case "fix":
      return { ...e, init: inline(e.init, name, by), step: inline(e.step, name, by) };
    case "lit":
    case "var":
    case "last":
      return e;
  }
}
const inlineNames = (names: Names, name: string, by: Expr): Names => Object.fromEntries(Object.entries(names).map(([n, x]) => [n, inline(x, name, by)]));
const hasCellWithAddress = (e: Expr): boolean => JSON.stringify(e).includes('"kind":"vex.cell"') && /"column":"f1","at":\[[^\]]/.test(JSON.stringify(e));

describe("the sheet evaluation of compiled formulas", () => {
  it("FORMULA.SHEET: a formula of value columns gives the result of the reference evaluator at each row", async () => {
    const ctx: FormulaContext = { valueColumns: [...VALUE_COLUMNS], formulaColumns: [] };
    await fc.assert(
      fc.property(arbTable, arbAst(VALUE_COLUMNS), (t, ast) => {
        const r = compileAst(ast, ctx);
        fc.pre(r.ok);
        if (!r.ok) return;
        const run = new SheetRun(new Map([["f", r.expr]]), { space: t, domains: FORMULA_DOMAINS });
        for (const k of t.keys) {
          expect(fromCore(run.cell("f", k))).toEqual(fromReference(referenceEvaluate(r.expr, { space: t, origin: k, domains: FORMULA_DOMAINS })));
        }
      }),
    );
  });

  it("FORMULA.SHEET: a read of a formula column gives the result of that formula, for a formula that does not read the origin", async () => {
    const ctx1: FormulaContext = { valueColumns: [...VALUE_COLUMNS], formulaColumns: [] };
    const ctx2: FormulaContext = { valueColumns: [...VALUE_COLUMNS], formulaColumns: ["f1"] };
    await fc.assert(
      fc.property(arbTable, arbAst(VALUE_COLUMNS), arbAst([...VALUE_COLUMNS, "f1"]), (t, ast1, ast2) => {
        const f1 = compileAst(ast1, ctx1);
        const f2 = compileAst(ast2, ctx2);
        fc.pre(f1.ok && f2.ok);
        if (!f1.ok || !f2.ok) return;
        // A cell reference evaluates its formula at the row of the reference. An inline copy evaluates with the
        // origin of the reader. Both are the same for a formula that does not read the origin.
        fc.pre(!JSON.stringify(f1.expr).includes('"t":"origin"') && !hasCellWithAddress(f2.expr));
        const run = new SheetRun(new Map([["f1", f1.expr], ["f2", f2.expr]]), { space: t, domains: FORMULA_DOMAINS });
        const inlined = inline(f2.expr, "f1", f1.expr);
        for (const k of t.keys) {
          expect(fromCore(run.cell("f2", k))).toEqual(fromReference(referenceEvaluate(inlined, { space: t, origin: k, domains: FORMULA_DOMAINS })));
        }
      }),
    );
  });
});

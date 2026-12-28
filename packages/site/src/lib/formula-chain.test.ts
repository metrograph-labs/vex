import { app, call, fix, fn, iterate, last, let_, lit, ref, SheetRun, v, vex, type AnyDomain, type Expr, type Space } from "@mark1russell7/vex";
import { fromCore } from "@mark1russell7/vex-testkit";
import { compileAst, compileFormula, FORMULA_DOMAINS, toVexChain, type FormulaContext } from "@vex/formula";
import { arbAst, arbTable, TABLE_COLUMNS } from "@vex/formula/testing";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseChain, programOf, runChain } from "./chain-parser.ts";

const DOMAINS: readonly AnyDomain[] = FORMULA_DOMAINS;
const VALUES: FormulaContext = { valueColumns: [...TABLE_COLUMNS], formulaColumns: [] };
const WITH_F1: FormulaContext = { valueColumns: [...TABLE_COLUMNS], formulaColumns: ["f1"] };

/** This function reads the chain text of an expression with the Lab reader, over the space of a table. */
const readChain = (text: string, s: Space): Expr => programOf(runChain(parseChain(text), { root: vex(...DOMAINS).over(s) }), text);

/** The Vex view of a formula over the columns cost, qty and name, and the formula column total. */
const chain = (text: string): string => {
  const r = compileFormula(text, { valueColumns: ["cost", "qty", "name"], formulaColumns: ["total"] });
  if (!r.ok) throw new Error(r.error.message);
  return toVexChain(r.expr);
};

describe("the Vex view of a formula", () => {
  it("FORMULA.CHAIN FORMULA.FIX: a column has a chain of the method fix, with a parameter for its last round", () => {
    expect(chain("FIX(r, OR, FALSE, LAST(r))")).toBe('root.start(0).fix("r", "or", false, (v0) => v0)');
    expect(chain("FIX(x, MAX, 1, MIN(LAST(x), 2))")).toBe('root.start(0).fix("x", "max", 1, (v0) => v0._.min(2))');
    // The first value of an inner column is outside it, so it reads the outer column.
    expect(toVexChain(fix("x", "or", lit(false), fix("x", "or", last("x"), last("x"))))).toBe('root.start(0).fix("x", "or", false, (v0) => root.start(0).fix("x", "or", v0, (v1) => v1))');
    // A step ends with its column, so a read after it has no parameter.
    expect(toVexChain(app("or", fix("x", "or", lit(false), last("x")), last("x")))).toBe('root.start(0).fix("x", "or", false, (v0) => v0)._.or(root.start(null))');
    expect(toVexChain(last("x"))).toBe("root.start(null)");
  });

  it("FORMULA.CHAIN: the Lab reader reads the chain of a formula, and the chain gives the same result at each row", async () => {
    await fc.assert(
      fc.property(arbTable, arbAst(TABLE_COLUMNS), arbAst([...TABLE_COLUMNS, "f1"]), (t, ast1, ast2) => {
        const f1 = compileAst(ast1, VALUES);
        const f2 = compileAst(ast2, WITH_F1);
        fc.pre(f1.ok && f2.ok);
        if (!f1.ok || !f2.ok) return;
        const text = toVexChain(f2.expr);
        // The Lab reader reads at most 6000 characters.
        fc.pre(text.length <= 6000);
        const run = new SheetRun(new Map([["f1", f1.expr], ["f2", f2.expr], ["chain", readChain(text, t)]]), { space: t, domains: DOMAINS });
        for (const k of t.keys) expect(fromCore(run.cell("chain", k))).toEqual(fromCore(run.cell("f2", k)));
      }),
    );
  });

  it("FORMULA.CHAIN: examples of the Vex view", () => {
    expect(chain("= cost * qty")).toBe('root.from("cost")._.multiply(root.from("qty"))');
    expect(chain("row(-1).total + cost")).toBe('root.start(root.ext("vex.cell", { column: "total", at: [{ t: "offset", d: [-1] }] }))._.add(root.from("cost"))');
    expect(chain("SUM(children.cost)")).toBe('root.start(0).children((c) => root.from("cost")).sum({ strict: true })');
    expect(chain("COUNT(parent.children WHERE cost > this.cost)")).toBe(
      'root.start(0).parent().children((c) => root.start(true), { where: (c) => root.from("cost")._.gt(root.start(0).origin().from("cost")) }).count({ strict: true })',
    );
    expect(chain('IF(cost > 1e-7, name & "!", "say ""hi""")')).toBe('root.from("cost")._.gt(1e-7)._.if(root.start(root.lit(""))._.concat(root.from("name"))._.concat(root.lit("!")), root.lit("say \\"hi\\""))');
    // String(-0) is "0". The chain keeps the sign of -0.
    expect(chain("-0")).toBe("root.start(-0)");
    // NAV.COMPUTED: a computed position is a chain, and a formula column at that row is the one item of a window.
    expect(chain("index(qty).cost")).toBe('root.start(0).index(root.from("qty")).from("cost")');
    expect(chain("index(1).total")).toBe('root.start(0).index(root.start(1)).window(0, 0, (c) => root.start(root.ext("vex.cell", { column: "total", at: [] }))).first({ strict: true })');
    // LOOP.NAMES: a loop is a call of the builder, and the names are the fields of the parameter of its arrows.
    expect(chain("ITERATE(5, x, 1, x * 2, x, UNTIL x > cost)")).toBe(
      'root.start(0).iterate(5, { x: 1 }, (v0) => ({ x: v0.x._.multiply(2) }), (v0) => v0.x, { until: (v0) => v0.x._.gt(root.from("cost")) })',
    );
    expect(chain("FOLD(children WHERE cost > 1, s, 0, s + cost, s)")).toBe(
      'root.start(0).children((c) => root.start(0), { where: (c) => root.from("cost")._.gt(1) }).fold({ s: 0 }, (v0) => ({ s: v0.s._.add(root.from("cost")) }), (v0) => v0.s)',
    );
    expect(chain("ITERATE(1, x, ITERATE(2, x, 1, x + 1, x), x * 2, x)")).toBe(
      "root.start(0).iterate(1, { x: root.start(0).iterate(2, { x: 1 }, (v0) => ({ x: v0.x._.add(1) }), (v0) => v0.x) }, (v0) => ({ x: v0.x._.multiply(2) }), (v0) => v0.x)",
    );
    expect(chain("RANK(qty)")).toBe('root.start(0).others((c) => root.start(true), { where: (c) => root.from("qty")._.gt(root.start(0).origin().from("qty")) }).count({ strict: true })._.add(1)');
  });

  it("FN.CALL: the view puts the body of a function at each call, and a call without a function has no chain", () => {
    const twice = fn(["x"], app("multiply", v("x"), lit(2)));
    expect(toVexChain(let_({ twice }, call("twice", ref("cost"))))).toBe('root.from("cost")._.multiply(2)');
    // The body sees k of the place of its binding, and a name of a loop hides the function.
    const plusK = fn(["x"], app("add", v("x"), v("k")));
    expect(toVexChain(let_({ k: lit(1) }, let_({ plusK }, let_({ k: lit(100) }, call("plusK", lit(5))))))).toBe("root.start(5)._.add(1)");
    expect(toVexChain(let_({ twice }, iterate(1, { twice: lit(1) }, { twice: call("twice", lit(3)) }, v("twice"))))).toBe("root.start(0).iterate(1, { twice: 1 }, (v0) => ({ twice: root.start(null) }), (v0) => v0.twice)");
    expect(toVexChain(call("twice", lit(1)))).toBe("root.start(null)");
    expect(toVexChain(let_({ twice }, call("twice")))).toBe("root.start(null)");
  });
});

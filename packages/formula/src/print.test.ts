import { app, cell, each, axes, lit, MAX_NESTING, offset, ref, type Expr } from "@mark1russell7/vex";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compileFormula, formulaText, OP_NAMES, type FormulaContext } from "./index.ts";

const NAMES = ["Qty", "Price", "unit cost", "all", "TRUE", "B2", "Größe", "x-y"];
const CTX: FormulaContext = { valueColumns: NAMES, formulaColumns: ["Cost"] };
const [qty, price] = [ref(["Qty"]), ref(["Price"])];

/** This function gives the program of a text, or the message of its error. */
const back = (text: string): unknown => {
  const r = compileFormula(text, CTX);
  return r.ok ? r.expr : r.error.message;
};

/** The ops with an operator or a function of a known count of arguments. Each program of them has a text. */
const KNOWN: readonly (readonly [string, number])[] = [
  ...["eq", "lt", "lte", "gt", "gte", "add", "subtract", "multiply", "divide", "pow", "concat", "ifError", "min", "max"].map((op) => [op, 2] as const),
  ...["not", "negate", "abs", "upper", "x", "year"].map((op) => [op, 1] as const),
  ["if", 3],
  ["and", 3],
  ["date", 3],
];

const leaf: fc.Arbitrary<Expr> = fc.oneof(
  fc.oneof(fc.integer(), fc.double({ noNaN: true, noDefaultInfinity: true })).map(lit),
  fc.string({ unit: "binary", maxLength: 6 }).map(lit),
  fc.boolean().map(lit),
  fc.constantFrom(...NAMES).map((n) => ref([n])),
  fc.constant(cell("Cost")),
);
const program = (node: (tie: fc.Arbitrary<Expr>) => fc.Arbitrary<Expr>): fc.Arbitrary<Expr> => fc.letrec<{ e: Expr }>((tie) => ({ e: fc.oneof({ depthSize: "small", maxDepth: 5, withCrossShrink: true }, leaf, node(tie("e"))) })).e;

describe("formulaText", () => {
  it("FORMULA.TEXT: a program has the text that a person writes, with only the necessary parentheses", () => {
    const cases: readonly (readonly [Expr, string])[] = [
      [app("multiply", qty, price), "Qty * Price"],
      [app("multiply", app("add", qty, lit(1)), price), "(Qty + 1) * Price"],
      [app("subtract", app("subtract", qty, price), lit(1)), "Qty - Price - 1"],
      [app("subtract", qty, app("subtract", price, lit(1))), "Qty - (Price - 1)"],
      [app("pow", lit(-2), lit(2)), "-2 ^ 2"],
      [app("negate", lit(2)), "NEGATE(2)"],
      [app("not", app("eq", qty, price)), "Qty <> Price"],
      [app("concat", app("concat", lit(""), qty), lit('"')), 'Qty & """"'],
      [app("if", app("gt", cell("Cost"), lit(10)), lit("High"), ref(["unit cost"])), 'IF(Cost > 10, "High", [unit cost])'],
      [ref(["all"]), "[all]"],
      // FORMULA.ROUNDING: a program keeps its op, so the text has the name of the function with that op.
      [app("floorMod", qty, lit(3)), "MOD(Qty, 3)"],
      [app("mod", qty, lit(3)), "TRUNCMOD(Qty, 3)"],
      [app("roundHalfAway", qty), "ROUND(Qty)"],
      [app("round", qty), "ROUNDHALFUP(Qty)"],
    ];
    for (const [expr, text] of cases) {
      expect(formulaText(expr)).toBe(text);
      expect(back(text)).toEqual(expr);
    }
  });

  it("FORMULA.TEXT: each program of the operators and the functions compiles back from its text", async () => {
    const known = program((e) => fc.constantFrom(...KNOWN).chain(([op, n]) => fc.array(e, { minLength: n, maxLength: n }).map((args) => app(op, ...args))));
    await fc.assert(
      fc.property(known, (expr) => {
        const text = formulaText(expr);
        expect(text).toBeDefined();
        expect(back(text ?? "")).toEqual(expr);
      }),
    );
  });

  it("FORMULA.TEXT: a text of any op with any count of arguments compiles back, or there is no text", async () => {
    const ops = [...OP_NAMES.values(), "if", "ifError", "rank", "pmt", "unknown"];
    const any = program((e) => fc.tuple(fc.constantFrom(...ops), fc.array(e, { maxLength: 4 })).map(([op, args]) => app(op, ...args)));
    await fc.assert(
      fc.property(any, (expr) => {
        const text = formulaText(expr);
        expect(text === undefined ? expr : back(text)).toEqual(expr);
      }),
    );
  });

  it("FORMULA.TEXT: another program has no text", () => {
    let deep: Expr = lit(1);
    for (let i = 0; i <= MAX_NESTING * 40; i++) deep = app("abs", deep);
    const others: readonly Expr[] = [deep, lit(null), lit(Number.NaN), ref(["pos", "x"]), ref(["Qty"], [offset(1)]), cell("Cost", [offset(1)]), ref(["a.b"]), ref(["a]"]), ref([""]), each(axes.all, qty), app("abs", each(axes.all, qty)), app("abs")];
    expect(others.map(formulaText)).toEqual(others.map(() => undefined));
  });
});

import { checkSyntax, parse, print } from "@mark1russell7/coeval";
import { app, axes, cell, dataLimit, each, fix, fold, index, iterate, key, last, lit, MAX_NESTING, offset, origin, parent, ref, SheetRun, space, v, type Expr, type Result } from "@mark1russell7/vex";
import { Vec2 } from "@mark1russell7/vex-domains";
import { describe, expect, it } from "vitest";
import { BUILT_IN_NAMES, compileFormula, FORMULA_DOMAINS, FORMULA_SYNTAX, FUNCTIONS, highlightFormula, MAX_LENGTH, OP_NAMES, toVexChain, type FormulaContext, type GridCellKind, type GridContext } from "./index.ts";

// fruit ─┬─ apple
//        └─ pear
// tools ─── saw
// extra
const RECORDS = {
  fruit: { name: "fruit", cost: 1, qty: 1, active: true, pos: new Vec2(0, 0), size: new Vec2(3, 4), "Unit price": 9, children: 7 },
  apple: { name: "apple", cost: 2, qty: 3, active: true, pos: new Vec2(1, 1), size: new Vec2(1, 1), "Unit price": 2, children: 0 },
  pear: { name: "pear", cost: 5, qty: 1, active: false, pos: new Vec2(2, 2), size: new Vec2(1, 1), "Unit price": 5, children: 0 },
  tools: { name: "tools", cost: 4, qty: 2, active: true, pos: new Vec2(5, 5), size: new Vec2(2, 2), "Unit price": 4, children: 0 },
  saw: { name: "saw", cost: 3, qty: 1, active: true, pos: new Vec2(6, 6), size: new Vec2(1, 1), "Unit price": 3, children: 0 },
  extra: { name: "extra", cost: "x", qty: 1, active: false, pos: new Vec2(9, 9), size: new Vec2(1, 1), "Unit price": 1, children: 0 },
};
const TABLE = space.tree(RECORDS, { apple: "fruit", pear: "fruit", saw: "tools" });
const VALUES = ["name", "cost", "qty", "active", "pos", "size", "Unit price", "children"];

const compile = (text: string, formulas: readonly string[] = []): Expr => {
  const r = compileFormula(text, { valueColumns: VALUES, formulaColumns: formulas });
  if (!r.ok) throw new Error(`${r.error.message} at ${r.error.span.start}`);
  return r.expr;
};
const show = (r: Result<unknown>): unknown => (r.ok ? r.value : r.error.code);

/** The kind of a value cell of a test grid: a number or a text. */
const kind = (u: string | number): GridCellKind => (typeof u === "number" ? "number" : "text");

/**
 * The results of the formulas of a grid. `filled` gives the values of the cells, and `formulas` gives the formulas,
 * by address. The function compiles each formula with the context of the grid, and evaluates it with a sheet run.
 */
function grid(filled: Readonly<Record<string, string | number>>, formulas: Readonly<Record<string, string>>, rowCount = 10): Record<string, unknown> {
  const columns = ["A", "B", "C"];
  const rows = Array.from({ length: rowCount }, (_, i) => `r${i + 1}`);
  const cells = new Map<string, GridCellKind>([...Object.entries(filled).map(([a, u]) => [a, kind(u)] as const), ...Object.keys(formulas).map((a) => [a, "formula"] as const)]);
  const ctx: FormulaContext = { valueColumns: [], formulaColumns: columns, grid: { columns, rows, cells } };
  const programs = new Map<string, Map<string, Expr>>();
  const put = (address: string, e: Expr): void => {
    const [, letter = "", row = "0"] = /^([A-Z]+)(\d+)$/.exec(address) ?? [];
    programs.set(letter, new Map([...(programs.get(letter) ?? []), [`r${row}`, e]]));
  };
  for (const [a, u] of Object.entries(filled)) put(a, lit(u));
  for (const [a, f] of Object.entries(formulas)) {
    const r = compileFormula(f, ctx);
    if (!r.ok) throw new Error(`${a}: ${r.error.message}`);
    put(a, r.expr);
  }
  const run = new SheetRun(new Map(), { space: space.tree(Object.fromEntries(rows.map((k) => [k, {}])), {}), domains: FORMULA_DOMAINS, cells: programs });
  return Object.fromEntries(Object.keys(formulas).map((a) => {
    const [, letter = "", row = "0"] = /^([A-Z]+)(\d+)$/.exec(a) ?? [];
    return [a, show(run.cell(letter, `r${row}`))];
  }));
}

// Two tables: orders, and the products that the orders read.
const ORDERS = space.array([{ Item: "Pens", Qty: 3 }, { Item: "Ink", Qty: 2 }, { Item: "Pads", Qty: 1 }]);
const PRODUCTS = space.tree({ p1: { Name: "Pens", Price: 1.5, Kind: "office" }, p2: { Name: "Ink", Price: 12, Kind: "office" }, p3: { Name: "Tea", Price: 4, Kind: "food" } }, {});
const PRODUCTS_CTX = { valueColumns: ["Name", "Price", "Kind"], formulaColumns: ["Double"], rowNames: new Map([["Pens", ["p1"]], ["Ink", ["p2"]], ["Tea", ["p3"]]]), nameColumn: "Name" };
const productsContext = (formulas: readonly string[] = []): FormulaContext => ({ valueColumns: ["Item", "Qty"], formulaColumns: formulas, tables: new Map([["Products", PRODUCTS_CTX]]) });

/** This function compiles a formula with the context `c`, and throws for an error. */
function compileIn(text: string, c: FormulaContext): Expr {
  const r = compileFormula(text, c);
  if (!r.ok) throw new Error(`${text}: ${r.error.message}`);
  return r.expr;
}

/** The results of formulas of the orders, at each order. The products have the formula column Double = Price * 2. */
function withProducts(formulas: Readonly<Record<string, string>>): Record<string, unknown[]> {
  const names = Object.keys(formulas);
  const ctx = productsContext(names);
  const double = compileIn("Price * 2", { valueColumns: PRODUCTS_CTX.valueColumns, formulaColumns: ["Double"] });
  const run = new SheetRun(new Map(names.map((n) => [n, compileIn(formulas[n] ?? "", ctx)])), {
    space: ORDERS,
    domains: FORMULA_DOMAINS,
    name: "Orders",
    tables: new Map([["Products", { space: PRODUCTS, columns: new Map([["Double", double]]) }]]),
  });
  return Object.fromEntries(names.map((n) => [n, ORDERS.keys.map((k) => show(run.cell(n, k)))]));
}

/** The results of the formula columns at each row, as values or error codes. */
const table = (formulas: Readonly<Record<string, string>>): Record<string, Record<string, unknown>> => {
  const names = Object.keys(formulas);
  const run = new SheetRun(new Map(names.map((n) => [n, compile(formulas[n] ?? "", names)])), { space: TABLE, domains: FORMULA_DOMAINS });
  return Object.fromEntries(TABLE.keys.map((k) => [k, Object.fromEntries(names.map((n) => [n, show(run.cell(n, k))]))]));
};
const column = (text: string, rows: readonly string[] = ["fruit", "apple", "pear", "tools", "saw"]): unknown[] => {
  const t = table({ f: text });
  return rows.map((k) => t[k]?.["f"]);
};
/** The result of one formula at one row. */
const at = (text: string, k: string): unknown => table({ f: text })[k]?.["f"];
/** The result of one formula at the row apple. */
const value = (text: string): unknown => column(text, ["apple"])[0];
const error = (text: string, ctx: FormulaContext = { valueColumns: VALUES, formulaColumns: [] }): { message: string; span: { start: number; end: number } } => {
  const r = compileFormula(text, ctx);
  if (r.ok) throw new Error(`no error for ${text}`);
  return r.error;
};

describe("the text of a formula", () => {
  it("FORMULA.START: a formula can start with =, and white space has no effect", () => {
    expect(compile("=cost")).toEqual(ref(["cost"]));
    expect(compile("  cost  ")).toEqual(ref(["cost"]));
    expect(compile("= cost *\n qty")).toEqual(compile("cost*qty"));
  });

  it("FORMULA.LITERAL: numbers, texts with doubled quotes, and booleans", () => {
    expect([compile("2"), compile("0.5"), compile(".5"), compile("1e3"), compile("2.5E-1")]).toEqual([lit(2), lit(0.5), lit(0.5), lit(1000), lit(0.25)]);
    expect(compile('"say ""hi"""')).toEqual(lit('say "hi"'));
    expect([compile("TRUE"), compile("false"), compile("True")]).toEqual([lit(true), lit(false), lit(true)]);
    expect(error("1e999").message).toMatch(/too large/);
  });

  it("FORMULA.ERROR: an error has a message and a span, and the compiler does not throw", () => {
    expect(error("cost +")).toEqual({ message: "a term is missing at the end of the text", span: { start: 6, end: 6 } });
    expect(error('"open').span).toEqual({ start: 0, end: 5 });
    expect(error("nope + 1").span).toEqual({ start: 0, end: 4 });
    expect(error("cost qty")).toEqual({ message: "the text continues after the expression", span: { start: 5, end: 8 } });
    expect(error("(cost").message).toMatch(/closing parenthesis is missing/);
    expect(error("cost # 1")).toEqual({ message: "the text continues after the expression", span: { start: 5, end: 6 } });
    expect(error("").message).toMatch(/empty/);
    expect(error("=").message).toMatch(/empty/);
    expect(error("[]").message).toMatch(/name is missing between the brackets/);
    expect(error("[cost").message).toMatch(/closing bracket/);
    expect(error("1".repeat(MAX_LENGTH + 1)).message).toMatch(/too long/);
  });
});

describe("names and navigation", () => {
  it("FORMULA.NAME: words and brackets, the same name in small letters, and errors", () => {
    expect(compile("[Unit price]")).toEqual(ref(["Unit price"]));
    expect(compile("[children]")).toEqual(ref(["children"]));
    expect(compile("COST")).toEqual(ref(["cost"]));
    expect(compileFormula("cost", { valueColumns: ["Cost", "cost"], formulaColumns: [] })).toMatchObject({ ok: true, expr: ref(["cost"]) });
    expect(error("[a.b]", { valueColumns: ["a.b"], formulaColumns: [] }).message).toMatch(/no dot/);
    expect(error("missing").message).toBe('the column "missing" does not exist');
  });

  it("FORMULA.NAME.VALUE and FORMULA.NAME.FORMULA: a value column is a ref, and a formula column is a cell", () => {
    expect(compile("cost")).toEqual(ref(["cost"]));
    expect(compile("total", ["total"])).toEqual(cell("total"));
    const t = table({ total: "cost * qty", double: "total * 2" });
    expect(t["apple"]).toEqual({ total: 6, double: 12 });
  });

  it("FORMULA.NAME.FORMULA: a cycle of formula columns gives #CYCLE!, and the other cells stay correct", () => {
    const t = table({ a: "b + 1", b: "a + 1", c: "cost + 1" });
    expect(t["apple"]).toEqual({ a: "#CYCLE!", b: "#CYCLE!", c: 3 });
  });

  it("FORMULA.NAV: this, parent and row(n) are moves of the address", () => {
    expect(compile("parent.cost")).toEqual(ref(["cost"], [parent]));
    expect(compile("row(-1).cost")).toEqual(ref(["cost"], [offset(-1)]));
    expect(compile("row(+2).cost")).toEqual(ref(["cost"], [offset(2)]));
    expect(compile("this.parent.row(1).cost")).toEqual(ref(["cost"], [origin, parent, offset(1)]));
    expect(compile("ROW(-1).total", ["total"])).toEqual(cell("total", [offset(-1)]));
    expect(error("row(1.5).cost").message).toMatch(/whole number/);
    expect(error("parent.").message).toMatch(/name is missing after the dot/);
    // A running total over the roots and in each group: row(-1) is the previous sibling. The first row has none.
    expect(column("IFERROR(row(-1).f, 0) + cost", ["fruit", "tools", "extra", "apple", "pear", "saw"])).toEqual([1, 5, "#VALUE!", 2, 7, 3]);
    expect(column("parent.name", ["apple", "saw", "fruit"])).toEqual(["fruit", "tools", "#REF!"]);
  });

  it("FORMULA.NAV.INDEX: index(e) moves to the row at the position that e gives, also for a formula column", () => {
    expect(compile("index(qty).cost")).toEqual(ref(["cost"], [index(ref(["qty"]))]));
    expect(compile("index((qty + 1) - 1).parent.cost")).toEqual(ref(["cost"], [index(app("subtract", app("add", ref(["qty"]), lit(1)), lit(1))), parent]));
    // A cell reference has only fixed moves, so a formula column at a computed row is the one item of a window.
    expect(compile("index(qty).total", ["total"])).toEqual(app("first", each(axes.window(0, 0), cell("total"), [index(ref(["qty"]))]), lit({ strict: true })));
    // The rows in key order: fruit, apple, pear, tools, saw, extra.
    expect(column("index(qty).name")).toEqual(["apple", "tools", "apple", "pear", "apple"]);
    expect(table({ total: "cost * qty", f: "index(qty).total" })["fruit"]).toEqual({ total: 1, f: 6 });
    // At fruit the row 5 is extra, whose total is an error: a text has no op multiply. At apple the row 7 does not exist.
    const outside = table({ total: "cost * qty", f: "index(qty + 4).total" });
    expect([outside["fruit"]?.["f"], outside["apple"]?.["f"]]).toEqual(["#NAME?", "#REF!"]);
    expect([value("index(9).cost"), value("index(name).cost"), value("index(0.5).cost")]).toEqual(["#REF!", "#VALUE!", "#REF!"]);
    expect(at("SUM(index(0).children.cost)", "saw")).toBe(7);
    expect(error("index(qty.cost").message).toMatch(/closing parenthesis is missing/);
    expect(error('SUM(table("Products"), this.index(0).Qty)', productsContext()).message).toBe("index(...). after this. is not valid in the axis of another table");
    expect(highlightFormula("index(1).cost").find((p) => p.text === "index")?.kind).toBe("keyword");
  });

  it("FORMULA.ITERATE: ITERATE has names with a first value and a step, a result, and a test UNTIL", () => {
    expect(value("ITERATE(5, x, 1, x * 2, x)")).toBe(32);
    expect(column("ITERATE(50, x, 1, x * 2, x, UNTIL x > cost)", ["apple", "pear"])).toEqual([4, 8]);
    // Each step reads the values before it, so two names swap their values.
    expect(value("ITERATE(3, a, 1, b, b, 2, a, a - b)")).toBe(1);
    // A name of the loop hides the column in the steps and in the result. The first value reads the column.
    expect(value("ITERATE(1, cost, cost, cost * 10, cost + qty)")).toBe(23);
    expect(value("ITERATE(2, x, 1, x * 2, x, UNTIL x > 9)")).toBe("#NUM!");
    expect(value("ITERATE(2, x, 1, x, x, UNTIL x)")).toBe("#VALUE!");
    expect(compile("iterate(0, x, 1, x, x)")).toEqual(iterate(0, { "@x": lit(1) }, { "@x": v("@x") }, v("@x")));
    expect(error("ITERATE(1.5, x, 1, x, x)").message).toBe("the limit of ITERATE must be a whole number from 0 to 100000");
    expect(error("ITERATE(qty, x, 1, x, x)").message).toBe("the limit of ITERATE must be a whole number from 0 to 100000");
    expect(error("ITERATE(3, x, 1, x)").message).toBe("ITERATE needs a name, a first value and a step for each name, and then a result");
    expect(error("ITERATE(3, [x y], 1, 2, 3)").message).toBe("a name of ITERATE must be a word, for example x");
    expect(error("ITERATE(3, x, 1, 2, x, 1, 2, 3)").message).toBe('the name "x" is already a name of this ITERATE');
    expect(error("ITERATE(3, x, 1, x, x UNTIL x > 2)")).toEqual({ message: 'a "," or a closing parenthesis is missing', span: { start: 22, end: 27 } });
    expect(error("1 + (UNTIL x)")).toEqual({ message: "UNTIL is valid only in the last argument of ITERATE", span: { start: 5, end: 10 } });
    expect(highlightFormula("ITERATE(2, x, 1, x, x, UNTIL x > 1)").find((p) => p.text === "UNTIL")?.kind).toBe("keyword");
  });

  it("FORMULA.FIX: FIX makes a column of rounds, and LAST reads the row in the last round", () => {
    const reach = "FIX(r, OR, active, ANY(ancestors, LAST(r)))";
    expect(column(reach, ["fruit", "apple", "pear", "tools", "saw", "extra"])).toEqual([true, true, true, true, true, false]);
    const hops = "FIX(d, MIN, IF(active, 0, 1000), IFERROR(MIN(ancestors, LAST(d) + 1), 1000))";
    expect(column(hops, ["fruit", "pear", "extra"])).toEqual([0, 1, 1000]);
    expect(value("FIX(x, MAX, 1, MIN(LAST(x) + 1, 4))")).toBe(4);
    expect(compile("fix(x, max, 1, last(x))")).toEqual(fix("x", "max", lit(1), last("x")));
    expect(compile("FIX(x, Or, FALSE, LAST(x))")).toEqual(fix("x", "or", lit(false), last("x")));
    expect(compile("FIX(x, and, TRUE, LAST(x))")).toEqual(fix("x", "and", lit(true), last("x")));
    expect(compile("FIX(x, MIN, 1, LAST(x))")).toEqual(fix("x", "min", lit(1), last("x")));
    // A name of a column is not a name of the sheet, so the first value reads the column and LAST reads the rounds.
    expect(compile("FIX(cost, MAX, cost, MAX(LAST(cost), cost))")).toEqual(fix("cost", "max", ref(["cost"]), app("max", last("cost"), ref(["cost"]))));
    expect(compile("FIX(x, OR, FALSE, FIX(y, OR, FALSE, LAST(y)))")).toEqual(fix("x", "or", lit(false), fix("y", "or", lit(false), last("y"))));
    expect(highlightFormula("FIX(x, OR, 1, LAST(x))")[0]?.kind).toBe("function");
  });

  it("FORMULA.FIX: a name is a word, a join is one of four words, and each argument has its place", () => {
    expect(error("FIX(1, OR, FALSE, FALSE)").message).toBe("a name of FIX must be a word, for example x");
    expect(error("FIX(parent.x, OR, FALSE, FALSE)").message).toBe("a name of FIX must be a word, for example x");
    expect(error("LAST([x y])").message).toBe("a name of LAST must be a word, for example x");
    expect(error("FIX(x, XOR, 1, 2)")).toEqual({ message: "the join of FIX must be OR, AND, MAX or MIN", span: { start: 7, end: 10 } });
    expect(error("FIX(x, 1, 1, 2)").message).toBe("the join of FIX must be OR, AND, MAX or MIN");
    expect(error("FIX(x OR)")).toEqual({ message: 'a "," or a closing parenthesis is missing', span: { start: 6, end: 8 } });
    expect(error("FIX(x, OR 1)").message).toBe('a "," or a closing parenthesis is missing');
    expect(error("FIX(x, OR, 1)").message).toBe("FIX needs a name, a join, a first value and a step");
    expect(error("FIX(x, OR, 1, 2, 3)").message).toBe("FIX needs a name, a join, a first value and a step");
    expect(error("LAST(x, y)").message).toBe("LAST needs the name of a FIX");
  });

  it("FORMULA.LAST: a LAST outside a step of a FIX of its name is an error at its span", () => {
    expect(error("1 + LAST(x)")).toEqual({ message: "LAST(x) needs a step of a FIX with the name x", span: { start: 4, end: 11 } });
    expect(error("FIX(x, OR, FALSE, LAST(y))").message).toBe("LAST(y) needs a step of a FIX with the name y");
    // The first value is outside the step, and the step ends with its FIX.
    expect(error("FIX(x, OR, LAST(x), FALSE)").message).toBe("LAST(x) needs a step of a FIX with the name x");
    expect(error("IF(FIX(x, OR, FALSE, LAST(x)), LAST(x), 1)").message).toBe("LAST(x) needs a step of a FIX with the name x");
  });

  it("FORMULA.LAST: a read in the step of an inner FIX is valid syntax, and the check of the core gives #VALUE!", () => {
    expect(compile("FIX(x, OR, FALSE, FIX(y, OR, FALSE, LAST(x)))")).toEqual(fix("x", "or", lit(false), fix("y", "or", lit(false), last("x"))));
    expect(value("FIX(x, OR, FALSE, FIX(y, OR, FALSE, LAST(x)))")).toBe("#VALUE!");
    expect(value("FIX(x, OR, FALSE, NOT(LAST(x)))")).toBe("#VALUE!");
    expect(column("FIX(x, OR, 1, LAST(x))", ["extra"])).toEqual(["#ARGS"]);
  });

  it("FORMULA.FOLD: FOLD steps at each row of an axis, in order, with names, and a result at the row of the formula", () => {
    expect(at('FOLD(children, s, "", s & name, s)', "fruit")).toBe("applepear");
    expect(at("FOLD(children WHERE cost > 2, s, 0, s + cost, s)", "fruit")).toBe(5);
    // The result evaluates at the row of the formula, and a test cannot read the names.
    expect(at("FOLD(children, s, 0, s + cost, s + cost)", "fruit")).toBe(8);
    expect(at("FOLD(parent.children, n, 0, n + 1, n)", "apple")).toBe(2);
    expect(at("FOLD(rows(-1, 0), s, 0, s + qty, s)", "pear")).toBe(4);
    expect(compile("FOLD(children, s, 0, s + cost, s)")).toEqual(fold(axes.children, { "@s": lit(0) }, { "@s": app("add", v("@s"), ref(["cost"])) }, v("@s")));
    expect(error('FOLD(table("T"), s, 0, s, s)', productsContext()).message).toBe("FOLD takes an axis of this table, for example children or rows(-1, 0)");
    expect(error("FOLD(cost, s, 0, s, s)").message).toBe("the first argument of FOLD is an axis, for example children");
  });

  it("FORMULA.NAV.NAME: row(\"name\") moves to the one row with the name, and a name of no row or of two rows is an error", () => {
    // Without names in the context, the name is the key of the row.
    expect(compile('row("pear").cost')).toEqual(ref(["cost"], [key("pear")]));
    expect(compile('row("a""b").parent.cost')).toEqual(ref(["cost"], [key('a"b'), parent]));
    expect(column('row("pear").cost * qty')).toEqual([5, 15, 5, 10, 5]);
    expect(column('row("nope").cost', ["apple"])).toEqual(["#REF!"]);
    expect(column('SUM(row("fruit").children.cost)', ["saw"])).toEqual([7]);
    // With names in the context, the compiler finds the key of the name.
    const rowNames = new Map([["Pear", ["pear"]], ["Twin", ["apple", "saw"]], ["Empty", []]]);
    const ctx: FormulaContext = { valueColumns: VALUES, formulaColumns: ["total"], rowNames };
    const r = compileFormula('row("Pear").total + 1', ctx);
    expect(r.ok && r.expr).toEqual(app("add", cell("total", [key("pear")]), lit(1)));
    expect(error('row("Nope").cost', ctx)).toEqual({ message: 'no row has the name "Nope"', span: { start: 4, end: 10 } });
    expect(error('row("Empty").cost', ctx).message).toBe('no row has the name "Empty"');
    expect(error('row("Twin").cost', ctx).message).toBe('2 rows have the name "Twin". Give the row a name that no other row has');
  });
});

describe("operators", () => {
  it("FORMULA.OPERATOR: + - * / ^ & are the ops of the domain of the left value", () => {
    expect(compile("cost * qty")).toEqual(app("multiply", ref(["cost"]), ref(["qty"])));
    expect(compile("-cost")).toEqual(app("negate", ref(["cost"])));
    expect(compile("-2")).toEqual(lit(-2));
    expect(column("cost * qty - 1")).toEqual([0, 5, 4, 7, 2]);
    expect(column("cost / 2 + cost ^ 2", ["apple"])).toEqual([5]);
    expect(column('name & "!" & qty', ["apple"])).toEqual(["apple!3"]);
    expect(column("pos + size", ["apple"])).toEqual([new Vec2(2, 2)]);
    expect(column("cost / 0", ["apple"])).toEqual(["#NUM!"]);
  });

  it("FORMULA.SYNTAX: the syntax is a valid profile, and only a dollar sign does not come back from the document", () => {
    expect(checkSyntax({ ...FORMULA_SYNTAX, refs: { ...FORMULA_SYNTAX.refs, patterns: [] } })).toEqual([]);
    for (const text of ["SUM(children.cost WHERE qty > 0, [Unit price] * 2)", 'table("Products").row("Ink").Price', "-(a + b) ^ 2 & this.c", "ITERATE(3, x, 1, x * 2, x, UNTIL x > 2)"]) {
      const read = parse(FORMULA_SYNTAX, text);
      if (!read.ok) throw new Error(text);
      const back = print(FORMULA_SYNTAX, read.doc);
      expect(back).toEqual({ ok: true, value: text });
    }
  });

  it("FORMULA.NAME: WHERE and UNTIL are words of the language, and a name that starts with a digit needs brackets", () => {
    const ctx: FormulaContext = { valueColumns: ["where", "until", "5"], formulaColumns: [] };
    expect(["where", "until", "5"].filter((name) => !compileFormula(`this.[${name}]`, ctx).ok)).toEqual([]);
    expect(error("where", ctx)).toEqual({ message: "a term is missing before where", span: { start: 0, end: 5 } });
    expect(error("parent.5", ctx)).toEqual({ message: '"5" is not a word. Write a name that starts with a digit in brackets', span: { start: 7, end: 8 } });
    expect(error("cost.qty")).toEqual({ message: '"qty" is not expected here: "cost" is not a navigation', span: { start: 5, end: 8 } });
    expect(error("(1 + 2).cost").message).toBe('a dot is valid only after this, parent, row(n), index(e) or table("name")');
    expect(error("this.SUM(1)").message).toBe('a column name is necessary after the navigation, not "SUM(1)"');
  });

  it("FORMULA.NESTING: a formula nested deeper than the limit gives an error with its position, and the limit itself works", () => {
    // The formula itself is one level.
    const nested = MAX_NESTING - 1;
    expect(column(`${"(".repeat(nested)}2${")".repeat(nested)}`, ["apple"])).toEqual([2]);
    const deep = error(`${"(".repeat(nested + 1)}2${")".repeat(nested + 1)}`);
    expect(deep).toEqual({ message: `the text is deeper than ${String(MAX_NESTING)} levels`, span: { start: MAX_NESTING, end: MAX_NESTING } });
    expect(error(`${"-".repeat(MAX_NESTING)}1`).message).toBe(deep.message);
    expect(error(`1${" + 1".repeat(MAX_NESTING)}`).message).toBe(deep.message);
  });

  it("FORMULA.CONCAT: & joins the text of both values, also with a number on the left", () => {
    expect(compile('1 & "a"')).toEqual(app("concat", app("concat", lit(""), lit(1)), lit("a")));
    expect(column('qty & "x"', ["apple"])).toEqual(["3x"]);
    expect(column('1 & "a" & 2', ["apple"])).toEqual(["1a2"]);
    expect(column('name & cost', ["apple"])).toEqual(["apple2"]);
  });

  it("FORMULA.VEC: VEC(x, y) gives a vector, and a value that is not a number gives an error", () => {
    expect(column("VEC(1, 2)", ["apple"])).toEqual([new Vec2(1, 2)]);
    expect(column("VEC(cost, qty) + pos", ["apple"])).toEqual([new Vec2(3, 4)]);
    expect(column('VEC("a", 1)', ["apple"])).toEqual(["#VALUE!"]);
    expect(error("VEC(1)").message).toMatch(/VEC needs 2 arguments, not 1/);
  });

  it("FORMULA.VEC: X(v) and Y(v) give the components of a vector", () => {
    expect(compile("X(pos)")).toEqual(app("x", ref(["pos"])));
    expect(column("X(pos) + Y(size) * 10", ["apple", "tools"])).toEqual([11, 25]);
    expect(column("y(VEC(cost, -qty))", ["apple"])).toEqual([-3]);
    expect(error("Y()").message).toMatch(/Y needs 1 argument, not 0/);
    expect(column("X(cost)", ["apple"])).toEqual(["#NAME?"]);
  });

  it("FORMULA.COMPARE: = < <= > >= and <> give booleans", () => {
    expect(compile("cost <> 2")).toEqual(app("not", app("eq", ref(["cost"]), lit(2))));
    expect(column("cost > 2")).toEqual([false, false, true, true, true]);
    expect(column("cost <> 2")).toEqual([true, false, true, true, true]);
    expect(column('name = "pear"')).toEqual([false, false, true, false, false]);
    expect(column("cost <= 2", ["apple", "pear"])).toEqual([true, false]);
    expect(column("cost >= 5", ["apple", "pear"])).toEqual([false, true]);
    expect(column("cost < 2", ["fruit", "apple"])).toEqual([true, false]);
  });

  it("FORMULA.PRECEDENCE: the order of a spreadsheet, left-associative, and parentheses", () => {
    expect([value("1 + 2 * 3"), value("(1 + 2) * 3"), value("-2 ^ 2"), value("2 ^ 3 ^ 2"), value("10 - 4 - 3"), value("12 / 3 / 2")]).toEqual([7, 9, 4, 64, 3, 2]);
    expect(value('"x" & 2 + 3')).toBe("x5");
    expect(value("1 < 2 = TRUE")).toBe(true);
    expect(value("2 * -cost")).toBe(-4);
  });
});

describe("functions", () => {
  it("FORMULA.IF: only the selected branch evaluates, and the else value is FALSE by default", () => {
    expect(column('IF(cost > 2, "big", "small")')).toEqual(["small", "small", "big", "big", "big"]);
    expect(column("IF(FALSE, 1)", ["apple"])).toEqual([false]);
    expect(column("if(TRUE, 1, 1 / 0)", ["apple"])).toEqual([1]);
    expect(error("IF(TRUE)").message).toBe("IF needs 2 to 3 arguments, not 1");
  });

  it("FORMULA.IFERROR: the fallback for an error", () => {
    expect(column("IFERROR(1 / 0, 7)", ["apple"])).toEqual([7]);
    expect(column("IFERROR(cost, 0)", ["apple", "extra"])).toEqual([2, "x"]);
    expect(error("IFERROR(1)").message).toBe("IFERROR needs 2 arguments, not 1");
  });

  it("FORMULA.LOGIC: AND and OR stop at the deciding argument, and NOT is the op not", () => {
    expect(compile("AND(TRUE, active, FALSE)")).toEqual(app("and", lit(true), ref(["active"]), lit(false)));
    expect(column("AND(active, cost > 1)")).toEqual([false, true, false, true, true]);
    expect(column("OR(FALSE, active)", ["pear", "saw"])).toEqual([false, true]);
    expect(column("AND(FALSE, 1 / 0 > 1)", ["apple"])).toEqual([false]);
    expect(column("NOT(active)", ["apple", "pear"])).toEqual([false, true]);
    expect(error("AND()").message).toBe("AND needs 1 or more arguments, not 0");
    expect(error("NOT(TRUE, FALSE)").message).toBe("NOT needs 1 argument, not 2");
  });

  it("FORMULA.OP: another function name is an op of the standard domains", () => {
    expect(compile("DISTANCE(pos, size)")).toEqual(app("distance", ref(["pos"]), ref(["size"])));
    expect(compile("anynonpositive(pos)")).toEqual(app("anyNonPositive", ref(["pos"])));
    expect(column("ABS(-3) + ROUND(2.6) + SQRT(cost * 8)", ["apple"])).toEqual([10]);
    expect(column("UPPER(name) & LENGTH(name)", ["pear"])).toEqual(["PEAR4"]);
    expect(column("LENGTH(size)", ["fruit"])).toEqual([5]);
    // The trigonometry of the number domain is in radians.
    expect([value("SIN(0)"), value("COS(0)"), value("ASIN(1)"), value("HYPOT(3, 4)"), value("ASIN(2)")]).toEqual([0, 1, Math.PI / 2, 5, "#NUM!"]);
    expect(error("NOPE(1)").message).toBe('the function "NOPE" does not exist');
    expect(error("ABS()").message).toBe("ABS needs 1 or more arguments, not 0");
  });

  it("FORMULA.ROUNDING: MOD and ROUND give the answers of a spreadsheet, also for negative numbers and halves", () => {
    expect([value("MOD(7, 3)"), value("MOD(-7, 3)"), value("MOD(7, -3)"), value("MOD(-7, -3)")]).toEqual([1, 2, -2, -1]);
    expect([value("TRUNCMOD(-7, 3)"), value("TRUNCMOD(7, -3)")]).toEqual([-1, 1]);
    expect([value("ROUND(2.5)"), value("ROUND(-2.4)"), value("ROUND(-2.5)")]).toEqual([3, -2, -3]);
    expect([value("ROUNDHALFUP(2.5)"), value("ROUNDHALFUP(-2.5)")]).toEqual([3, -2]);
    expect(value("ROUND(2.345, 2)")).toBe("#VALUE!");
  });

  it("FORMULA.DOMAINS: Num, Bool, Text, Vec2, Color, Angle and Date, in that order", () => {
    expect(FORMULA_DOMAINS.map((d) => d.name)).toEqual(["Num", "Bool", "Text", "Vec2", "Color", "Angle", "Date"]);
  });

  it("FORMULA.FUNCTIONS: an entry for each built-in function and for each op of the standard domains", () => {
    const names = FUNCTIONS.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    for (const b of BUILT_IN_NAMES) expect(names).toContain(b);
    for (const name of OP_NAMES.keys()) expect(names).toContain(name.toUpperCase());
    expect(FUNCTIONS.find((f) => f.name === "DISTANCE")).toEqual({ name: "DISTANCE", signature: "DISTANCE(vector, value)", summary: "The op `distance` of the domain Vec2." });
    expect(FUNCTIONS.find((f) => f.name === "EQ")?.summary).toBe("The op `eq` of the domains Num, Bool, Text, Vec2, Color, Date.");
    for (const f of FUNCTIONS) expect(f.signature.startsWith(`${f.name}(`)).toBe(true);
  });
});

describe("aggregates", () => {
  it("FORMULA.AGGREGATE: SUM, AVERAGE, MIN, MAX, COUNT, ANY and ALL over an axis", () => {
    expect(at("SUM(children.cost)", "fruit")).toBe(7);
    expect(at("sum(children, cost * qty)", "fruit")).toBe(11);
    expect(at("AVERAGE(children.cost)", "fruit")).toBe(3.5);
    expect([at("MIN(children.cost)", "fruit"), at("MAX(children.cost)", "fruit")]).toEqual([2, 5]);
    expect([at("COUNT(children)", "fruit"), at("COUNT(children)", "saw")]).toEqual([2, 0]);
    expect([at("ANY(children.active)", "fruit"), at("ALL(children.active)", "fruit")]).toEqual([true, false]);
    expect(at("SUM(descendants.qty)", "fruit")).toBe(4);
    expect(at("COUNT(ancestors)", "apple")).toBe(1);
    expect(at("SUM(siblings.cost)", "apple")).toBe(5);
    expect(at("COUNT(others)", "apple")).toBe(5);
    expect(at("COUNT(all)", "apple")).toBe(6);
    // A grand total over the children of each row, with a formula column of the children.
    const t = table({ total: "cost * qty + SUM(children.total)" });
    expect([t["fruit"]?.["total"], t["apple"]?.["total"]]).toEqual([12, 6]);
    expect(error("SUM(children)").message).toBe("SUM needs a value: write SUM(children.column) or SUM(children, value)");
    expect(error("SUM(children.cost, qty)").message).toMatch(/no second argument/);
  });

  it("FORMULA.AGGREGATE.STRICT: an error at one row makes the aggregate an error, and IFERROR skips it", () => {
    expect(at("SUM(all.cost)", "fruit")).toBe("#VALUE!");
    expect(at("SUM(all, IFERROR(cost * 1, 0))", "fruit")).toBe(15);
    expect(at("COUNT(all)", "fruit")).toBe(6);
  });

  it("FORMULA.AGGREGATE.WINDOW: rows(from, to) is the window of rows at those offsets, among the siblings", () => {
    // The roots are fruit, tools and extra. The children of fruit are apple and pear.
    expect(column("SUM(rows(-1, 0).qty)")).toEqual([1, 3, 4, 3, 1]);
    expect(column("AVERAGE(rows(-1, 1), qty)", ["pear", "tools"])).toEqual([2, 4 / 3]);
    expect(column("COUNT(rows(-5, 5))", ["fruit", "saw"])).toEqual([3, 1]);
    expect(column("COUNT(rows(-2, 0) WHERE active)", ["extra"])).toEqual([2]);
    expect(column("SUM(parent.rows(0, 1).qty)", ["apple"])).toEqual([3]);
    expect(JSON.stringify(compile("AVERAGE(rows(-2, +0).qty)"))).toContain('"axis":{"t":"window","from":-2,"to":0}');
    expect(error("SUM(rows(-1.5, 0).qty)")).toEqual({ message: "the offsets of rows(from, to) must be whole numbers", span: { start: 10, end: 13 } });
    expect(error("SUM(rows(-1).qty)").message).toBe("rows(from, to) needs two offsets, for example rows(-1, 0)");
    expect(error("SUM(rows(-1, 0))").message).toBe("SUM needs a value: write SUM(rows(-1, 0).column) or SUM(rows(-1, 0), value)");
  });

  it("FORMULA.DATE: DATE makes a date, the parts of a date are numbers, and the arithmetic of dates counts days", () => {
    // The days and the weekday come from the Date of JavaScript: 2026-10-13 is a Tuesday, and 2026-12-25 is 73 days later.
    expect(String(value("DATE(2026, 10, 13)"))).toBe("2026-10-13");
    expect([value("YEAR(DATE(2026, 10, 13))"), value("MONTH(DATE(2026, 10, 13))"), value("DAY(DATE(2026, 10, 13))"), value("WEEKDAY(DATE(2026, 10, 13))")]).toEqual([2026, 10, 13, 3]);
    expect([value("DATE(2026, 12, 25) - DATE(2026, 10, 13)"), String(value("DATE(2026, 10, 13) + 30")), String(value("DATE(2026, 10, 13) - 13"))]).toEqual([73, "2026-11-12", "2026-09-30"]);
    expect([String(value("DATE(2026, 13, 1)")), String(value("EDATE(DATE(2026, 1, 31), 1)")), String(value("EOMONTH(DATE(2026, 2, 10), 0)"))]).toEqual(["2027-01-01", "2026-02-28", "2026-02-28"]);
    expect([value("DATE(2026, 10, 13) < DATE(2026, 10, 14)"), value("DATE(2026, 10, 13) = DATE(2026, 10, 13)")]).toEqual([true, true]);
    expect([value("DATE(2026, 1.5, 1)"), value('YEAR("2026")')]).toEqual(["#NUM!", "#NAME?"]);
    expect(error("DATE(2026, 10)").message).toBe("DATE needs 3 arguments, not 2");
    expect(error("TODAY()").message).toBe('the function "TODAY" does not exist');
  });

  it("FORMULA.FINANCE: PMT, FV, PV and NPER give the values of the examples of a spreadsheet, with its signs", () => {
    // The values of the examples in the documentation of Microsoft Excel for each function.
    const close = (text: string): number => {
      const r = value(text);
      if (typeof r !== "number") throw new Error(`${text} gave ${String(r)}`);
      return r;
    };
    expect(close("PMT(0.08 / 12, 10, 10000)")).toBeCloseTo(-1037.03, 2);
    expect(close("PMT(0.08 / 12, 10, 10000, 0, 1)")).toBeCloseTo(-1030.16, 2);
    expect(close("PMT(0.06 / 12, 18 * 12, 0, 50000)")).toBeCloseTo(-129.08, 2);
    expect(close("FV(0.06 / 12, 10, -200, -500, 1)")).toBeCloseTo(2581.4, 2);
    expect(close("FV(0.12 / 12, 12, -1000)")).toBeCloseTo(12682.5, 2);
    expect(close("PV(0.08 / 12, 12 * 20, 500, 0, 0)")).toBeCloseTo(-59777.15, 2);
    expect(close("NPER(0.12 / 12, -100, -1000, 10000, 1)")).toBeCloseTo(59.6738657, 6);
    expect(close("NPER(0.12 / 12, -100, -1000, 10000)")).toBeCloseTo(60.0821229, 6);
    expect(close("NPER(0.12 / 12, -100, -1000)")).toBeCloseTo(-9.57859404, 7);
    // A rate of 0 has its own formula, because the general formula divides by 0.
    expect([value("PMT(0, 10, 1000)"), value("FV(0, 10, -100)"), value("PV(0, 10, -100)"), value("NPER(0, -100, 1000)")]).toEqual([-100, 1000, 1000, 10]);
    // A loan that the payments never pay gives #NUM!, from the logarithm of a negative number.
    expect(value("NPER(0.1, -10, 1000)")).toBe("#NUM!");
    expect(error("PMT(0.1, 12)")).toEqual({ message: "PMT needs 3 to 5 arguments, not 2", span: { start: 0, end: 3 } });
    expect(error("RATE(12, -860, 10000)").message).toBe('the function "RATE" does not exist');
    // The value of the logarithms of the number domain, which NPER uses.
    expect([value("LN(EXP(2))"), value("LOG10(1000)"), value("LN(0)")]).toEqual([2, 3, "#NUM!"]);
  });

  it("FORMULA.GRID.ADDRESS FORMULA.GRID.RANGE: a grid reads cells by address, and an aggregate takes a range", () => {
    //      A       B         C
    // 1    Item    Cost      Qty
    // 2    Pens    1.5       10
    // 3    Ink     12.5      2
    // 4            (formulas of the test)
    const filled: Record<string, string | number> = { A1: "Item", B1: "Cost", C1: "Qty", A2: "Pens", B2: 1.5, C2: 10, A3: "Ink", B3: 12.5, C3: 2 };
    const results = grid(filled, {
      B4: "=SUM(B2:B3)",
      C4: "=B2 * C2 + $B$3 * C$3",
      A5: "=AVERAGE(B2:B3)",
      B5: "=COUNT(A1:C3)",
      C5: "=MIN(B2:C3) & \" \" & MAX(C3:B2)",
      A6: "=A9 + 1",
      B6: "=SUM(A1:A3)",
      C6: "=AVERAGE(A1:A3)",
      A7: "=B8",
      B8: "=A7",
      C7: "=ANY(A1:C3) & ALL(A1:A3)",
    });
    // B4 = 1.5 + 12.5, C4 = 1.5 * 10 + 12.5 * 2, and the labels and the empty cells do not count in a range.
    expect(results).toEqual({ B4: 14, C4: 40, A5: 7, B5: 4, C5: "1.5 12.5", A6: 1, B6: 0, C6: "#NUM!", A7: "#CYCLE!", B8: "#CYCLE!", C7: "falsetrue" });
    // A range of 600 cells is a balanced tree of adds, so it does not reach the limit of the nesting.
    const long = grid(Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`A${i + 1}`, i + 1])), { B1: "=SUM(A1:A600)" }, 600);
    expect(long).toEqual({ B1: 180300 });
  });

  it("FORMULA.GRID.ONLY: an address outside the grid, a range outside an aggregate and a range in a table are errors", () => {
    const ctx: FormulaContext = { valueColumns: [], formulaColumns: ["A", "B"], grid: { columns: ["A", "B"], rows: ["r1", "r2"], cells: new Map<string, GridCellKind>([["A1", "number"]]) } };
    expect(error("=C1", ctx).message).toBe("the grid has no cell C1");
    expect(error("=SUM(A1:A3)", ctx).message).toBe("the grid has no cell A3");
    expect(error("=A1:B2", ctx)).toEqual({ message: "a range like A1:B3 is valid only as the argument of an aggregate, for example SUM(A1:B3)", span: { start: 3, end: 4 } });
    expect(error("=ABS(A1:B2)", ctx).message).toBe("a range like A1:B3 is valid only as the argument of an aggregate, for example SUM(A1:B3)");
    expect(error("=SUM(A1:total)", ctx).message).toBe("a range needs two cell addresses, for example A1:B3");
    expect(error("=SUM(A1:B2)").message).toBe("a range like A1:B3 needs a grid sheet. In a table, an aggregate takes an axis");
    const big: GridContext = { columns: ["A"], rows: Array.from({ length: 10_002 }, (_, i) => `r${i + 1}`), cells: new Map() };
    expect(error("=SUM(A1:A10001)", { ...ctx, grid: big }).message).toBe("the range has more than 10000 cells");
    // In a table, A1 is a column name, as before.
    expect(compileFormula("A1 * 2", { valueColumns: ["A1"], formulaColumns: [] })).toMatchObject({ ok: true, expr: app("multiply", ref(["A1"]), lit(2)) });
    expect(compileFormula("=a1 + $B$2", ctx)).toMatchObject({ ok: true, reads: ["A"] });
  });

  it("FORMULA.TABLE.AXIS FORMULA.TABLE.ROW: a formula reads another table: an aggregate over its rows, and one row by its name", () => {
    const results = withProducts({
      all: 'SUM(table("Products").Price)',
      office: 'COUNT(table("Products") WHERE Kind = "office")',
      cost: 'SUM(table("Products") WHERE Name = this.Item, Price) * Qty',
      ink: 'table("Products").row("Ink").Double',
      doubles: 'SUM(table("Products").Double)',
      nested: 'SUM(table("Products"), COUNT(table("Products") WHERE Price < this.Qty))',
    });
    // 1.5 + 12 + 4, two office products, the price of the item times the quantity (no product "Pads" gives 0), and 2 * 12.
    expect(results).toEqual({
      all: [17.5, 17.5, 17.5],
      office: [2, 2, 2],
      cost: [4.5, 24, 0],
      ink: [24, 24, 24],
      doubles: [35, 35, 35],
      // The inner this.Qty reads the order, also inside the outer axis of the table: 3 products, each with the count of prices below the quantity.
      nested: [3, 3, 0],
    });
  });

  it("FORMULA.TABLE.ERRORS: a table, a column or a row that does not exist, and navigation in the wrong order, are errors", () => {
    const ctx = productsContext();
    expect(error('table("Nope").row("x").Price', ctx).message).toBe('the table "Nope" does not exist');
    expect(error('SUM(table("Nope").Price)', ctx).message).toBe('the table "Nope" does not exist');
    expect(error('table("Products").row("Gum").Price', ctx)).toEqual({ message: 'no row of the table "Products" has the name "Gum"', span: { start: 22, end: 27 } });
    expect(error('table("Products").Price', ctx).message).toBe('after table("Products"), write row("name") and a column, for example table("Products").row("name").column');
    expect(error('SUM(table("Products").Cost)', ctx).message).toBe('the table "Products" has no column "Cost"');
    expect(error('parent.table("Products").Price', ctx).message).toBe('table("Products"). comes first, for example table("Products").row("name").column');
    expect(error('SUM(table("Products"))', ctx).message).toBe('SUM needs a value: write SUM(table("Products").column) or SUM(table("Products"), value)');
    const twin = new Map([["Products", { ...PRODUCTS_CTX, rowNames: new Map([["Ink", ["p2", "p3"]]]) }]]);
    expect(error('table("Products").row("Ink").Price', { ...ctx, tables: twin }).message).toBe('2 rows of the table "Products" have the name "Ink". Give the row a name that no other row has');
    const nameless = new Map([["Products", { valueColumns: ["Price"], formulaColumns: [] }]]);
    expect(error('table("Products").row("Ink").Price', { ...ctx, tables: nameless }).message).toBe('the rows of the table "Products" have no names, because its first column is not a text column');
  });

  it("FORMULA.AGGREGATE.WHERE: a test of the rows of the axis, and this. reads the row of the formula", () => {
    expect(at("SUM(children WHERE cost > 2, cost)", "fruit")).toBe(5);
    expect(at("COUNT(children WHERE active)", "fruit")).toBe(1);
    expect(at("SUM(children WHERE active, cost * qty)", "fruit")).toBe(6);
    expect(at("COUNT(others WHERE qty = this.qty)", "pear")).toBe(3);
    expect(at("COUNT(siblings where cost > this.cost)", "apple")).toBe(1);
  });

  it("FORMULA.AGGREGATE.ADDRESS: navigation before the axis is the address of the axis", () => {
    expect(column("SUM(parent.children.cost)", ["apple", "pear", "saw"])).toEqual([7, 7, 3]);
    expect(column("COUNT(parent.children)", ["fruit"])).toEqual(["#REF!"]);
  });

  it("FORMULA.AGGREGATE.OP: MIN, MAX and SUM without an axis are ops, and the other aggregates are errors", () => {
    expect(column("MIN(cost, 3) + MAX(cost, 3)", ["apple", "pear"])).toEqual([5, 8]);
    expect(column("SUM(size)", ["fruit"])).toEqual([7]);
    expect(error("AVERAGE(1, 2)").message).toBe("AVERAGE needs an axis as its first argument, for example AVERAGE(children.cost)");
    expect(error("COUNT(cost)").message).toMatch(/needs an axis/);
    expect(error("MIN()").message).toBe("MIN needs 1 or more arguments, not 0");
    // The function ALL is not the axis all: MAX(ALL(...), 0) is the op max of two values.
    expect(compile("MAX(ALL(children.active), 0)")).toMatchObject({ tag: "app", op: "max", args: [{ tag: "app", op: "all" }, { tag: "lit", value: 0 }] });
  });

  it("FORMULA.RANK: 1 plus the number of other rows with a larger value", () => {
    expect(column("RANK(qty)", ["fruit", "apple", "pear", "tools", "saw"])).toEqual([3, 1, 3, 2, 3]);
    // The cost of "extra" is a text, and the text domain has no op gt, so the rank is an error.
    expect(column("RANK(cost)", ["apple"])).toEqual(["#NAME?"]);
    expect(column("RANK(IFERROR(cost * 1, 0))", ["fruit", "apple", "pear", "tools", "saw", "extra"])).toEqual([5, 4, 1, 2, 3, 6]);
    expect(column("RANK(SUM(children.qty))", ["fruit", "tools", "saw"])).toEqual([1, 2, 3]);
    expect(error("SUM(children, RANK(cost))").message).toBe("RANK is not valid inside an aggregate");
    expect(error("RANK(1, 2)").message).toBe("RANK needs 1 argument, not 2");
  });
});

describe("the results of the compiler", () => {
  it("FORMULA.READS: each column that the formula reads, one time, in the sequence of the first read", () => {
    const r = compileFormula("qty * cost + SUM(children.cost) + parent.total + qty", { valueColumns: VALUES, formulaColumns: ["total"] });
    expect(r.ok && r.reads).toEqual(["qty", "cost", "total"]);
  });

  it("FORMULA.HIGHLIGHT: the kinds of the pieces of a formula", () => {
    const pieces = highlightFormula('= SUM(children WHERE [Unit price] > 2, cost) & "x" @');
    expect(pieces.map((p) => `${p.kind}:${p.text}`)).toEqual([
      "punct:=",
      "plain: ",
      "function:SUM",
      "punct:(",
      "keyword:children",
      "plain: ",
      "keyword:WHERE",
      "plain: ",
      "name:[Unit price]",
      "plain: ",
      "operator:>",
      "plain: ",
      "number:2",
      "punct:,",
      "plain: ",
      "name:cost",
      "punct:)",
      "plain: ",
      "operator:&",
      "plain: ",
      'string:"x"',
      "plain: ",
      "error:@",
    ]);
    expect(highlightFormula('"open').map((p) => p.kind)).toEqual(["error"]);
    expect(highlightFormula("[open").map((p) => p.kind)).toEqual(["error"]);
    expect(highlightFormula('"a""b" + 1 = 2').map((p) => p.kind)).toEqual(["string", "plain", "operator", "plain", "number", "plain", "operator", "plain", "number"]);
  });
});

const loop = (limit: Parameters<typeof iterate>[0]): Expr => iterate(limit, { i: lit(0) }, { i: v("i") }, v("i"));

describe("the text of a chain with a data limit", () => {
  it("ITERATE.LIMIT.DATA: a data limit prints as a list chain, and a number prints as a number", () => {
    expect(toVexChain(loop(dataLimit(axes.all)))).toContain("root.start(0).iterate(root.start(0).each(");
    expect(toVexChain(loop(3))).toContain("root.start(0).iterate(3, ");
  });
});

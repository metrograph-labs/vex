/**
 * The entry `@mark1russell7/vex/table` with the domains of `@mark1russell7/vex-domains`. The numbers of each test come
 * from plain arithmetic, not from the entry.
 */
import { app, each, axes, lit, ref, type AnyDomain, type Expr } from "@mark1russell7/vex";
import { cellProgramError, hasValue, TABLE_TIME, tableCells, tableTotals, withColumns, type FormulaColumn, type RowValues, type TableColumn, type TotalCell } from "@mark1russell7/vex/table";
import { BoolDomain, NumDomain, TextDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

const domains: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain];
const $ = (name: string): Expr => ref([name]);
const number = (name: string): TableColumn => ({ name, type: "number" });
const formula = (name: string, program: Expr, result: FormulaColumn["result"] = "number"): FormulaColumn => ({ name, type: "formula", result, program });
const cells = (columns: readonly TableColumn[], ...rows: readonly RowValues[]) => tableCells(columns, rows, { domains }).rows;

/** This function gives the cell of a formula that gives one value, with the type of its result. */
const typed = (result: FormulaColumn["result"], value: unknown) => cells([formula("x", lit(value), result)], {})[0]?.["x"];

/** This function gives the totals of rows with the formula cells that the entry gives them. */
const totals = (columns: readonly TableColumn[], ...rows: readonly RowValues[]): Readonly<Record<string, TotalCell>> => {
  const found = cells(columns, ...rows);
  return tableTotals(columns, rows.map((values, i) => ({ values, formulas: found[i] })), { domains });
};

const BUDGET: readonly TableColumn[] = [
  { name: "item", type: "text" },
  { name: "bought", type: "date" },
  number("price"),
  number("count"),
  formula("cost", app("multiply", $("price"), $("count"))),
  formula("each", app("divide", $("cost"), $("count"))),
  formula("label", app("upper", $("item")), "text"),
];

describe("the cells of a table", () => {
  it("TABLE.ENTRY TABLE.CELLS: gives each formula at each row, also a formula that reads a formula, and changes no row", () => {
    const rows = [Object.freeze({ item: "Bolt", price: 2.5, count: 4 }), Object.freeze({ item: "", price: 3, count: 1 })];
    expect(tableCells(BUDGET, rows, { domains })).toEqual({
      rows: [{ cost: { value: 10 }, each: { value: 2.5 }, label: { value: "BOLT" } }, { cost: { value: 3 }, each: { value: 3 }, label: { error: { code: "#N/A", problem: expect.stringContaining("no value in a column") as unknown } } }],
      errors: 1,
      late: 0,
    });
    expect(tableCells(BUDGET, [], { domains })).toEqual({ rows: [], errors: 0, late: 0 });
  });

  it("TABLE.VALUE: an absent value, null and the empty text are no value, and 0 and false are values", () => {
    expect([undefined, null, "", 0, false, " "].map(hasValue)).toEqual([false, false, false, true, true, true]);
    const twice = formula("twice", app("add", $("n"), $("n")));
    expect(cells([number("n"), twice], { n: null }, { n: "" }, {}, { n: 0 }).map((row) => row["twice"])).toMatchObject([{ error: { code: "#N/A" } }, { error: { code: "#N/A" } }, { error: { code: "#N/A" } }, { value: 0 }]);
    // A formula that gives an empty text has no cell. A column with the name of a function of an object has no value.
    expect(cells([formula("empty", lit(""), "text"), formula("read", $("toString"), "text")], {})).toEqual([{ read: { error: { code: "#N/A", problem: expect.any(String) as unknown } } }]);
  });

  it("TABLE.CELLS.TYPE: a value that does not fit the type of the result is an error", () => {
    const good = [["number", 1], ["boolean", false], ["text", "a"], ["date", "2026-12-24"], ["time", "2026-12-24T10:00:00Z"]] as const;
    expect(good.map(([type, value]) => typed(type, value))).toEqual(good.map(([, value]) => ({ value })));
    const bad = [["number", "1"], ["boolean", 0], ["text", 1], ["date", "24 December"], ["date", 1], ["time", "2026-12-24"]] as const;
    expect(bad.map(([type, value]) => typed(type, value))).toEqual(bad.map(([type]) => ({ error: { code: "#VALUE!", problem: `The value does not fit the type ${type} of the column.` } })));
  });

  it("TABLE.CELLS.CHECK: a reason of the check of the caller is an error of the cell only, and the check gets only values that fit the type", () => {
    const asked: unknown[] = [];
    const isDay = (value: unknown): string | undefined => {
      asked.push(value);
      return new Date(`${String(value)}T00:00:00Z`).toJSON().startsWith(String(value)) ? undefined : "The month has no such day.";
    };
    const columns = [{ name: "day", type: "text" as const }, { ...formula("due", $("day"), "date"), check: isDay }, formula("read", app("concat", $("due"), lit("!")), "text")];
    const found = tableCells(columns, [{ day: "2026-12-28" }, { day: "2026-02-30" }, { day: "soon" }, {}], { domains });
    expect(found.rows).toMatchObject([
      { due: { value: "2026-12-28" }, read: { value: "2026-12-28!" } },
      { due: { error: { code: "#VALUE!", problem: "The month has no such day." } }, read: { value: "2026-02-30!" } },
      { due: { error: { code: "#VALUE!", problem: "The value does not fit the type date of the column." } }, read: { value: "soon!" } },
      { due: { error: { code: "#N/A" } }, read: { error: { code: "#N/A" } } },
    ]);
    expect(found.errors).toBe(4);
    expect(asked).toEqual(["2026-12-28", "2026-02-30"]);
  });

  it("TABLE.CELLS.CHECK: a check that throws gives an error in its cell only", () => {
    const cases: readonly (readonly [unknown, string])[] = [[new Error("no calendar"), "The check of the column failed: no calendar"], [null, "The check of the column failed."]];
    for (const [thrown, problem] of cases) {
      const check = (value: unknown): undefined => {
        if (value === 2) throw thrown;
      };
      const found = tableCells([number("a"), { ...formula("x", $("a")), check }], [{ a: 1 }, { a: 2 }, { a: 3 }], { domains });
      expect(found).toEqual({ rows: [{ x: { value: 1 } }, { x: { error: { code: "#CALC!", problem } } }, { x: { value: 3 } }], errors: 1, late: 0 });
    }
  });

  it("TABLE.CELLS.CHECK: a total leaves out each row with a cell that the check rejected, and it counts the row", () => {
    const columns = [number("z"), { ...formula("x", app("multiply", $("z"), lit(2))), check: (value: unknown) => (Number(value) < 0 ? "The amount is negative." : undefined) }, formula("y", app("divide", $("x"), $("z"))), formula("more", app("add", $("x"), lit(1)))];
    const values = [{ z: -1 }, { z: 3 }];
    const { rows } = tableCells(columns, values, { domains });
    expect(rows[0]).toEqual({ x: { error: { code: "#VALUE!", problem: "The amount is negative." } }, y: { value: 2 }, more: { value: -1 } });
    const found = tableTotals(columns, values.map((row, i) => ({ values: row, formulas: rows[i] })), { domains });
    expect(found).toMatchObject({ z: { value: 2 }, x: { kind: "sum", value: 6, skipped: 1 }, y: { kind: "rate", value: 2, skipped: 1 } });
    // The total of an amount reads its own cells, and each of them has a value.
    expect(found["more"]).toEqual({ kind: "sum", value: 6 });
  });

  it("TABLE.COLUMNS: gives each reference another node from left to right, and keeps only the fields of the nodes", () => {
    const program = Object.freeze({ tag: "app", op: "add", note: "x", args: [{ tag: "ref", path: ["a"], note: "x" }, app("multiply", $("b"), { tag: "lit", value: 2, note: "x" } as unknown as Expr), $("a")] }) as unknown as Expr;
    const read: string[] = [];
    const renamed = withColumns(program, (name) => (read.push(name), $(name === "a" ? "c" : name)));
    expect(read).toEqual(["a", "b", "a"]);
    expect(renamed).toEqual(app("add", $("c"), app("multiply", $("b"), lit(2)), $("c")));
    expect(JSON.stringify(renamed)).not.toContain("note");
    expect(JSON.stringify(program)).toContain("note");
  });

  it("TABLE.COLUMNS: throws the reason for a program that is not the program of a cell", () => {
    for (const bad of [ref(["a", "b"]), each(axes.all, $("a")), { tag: "none" } as unknown as Expr]) {
      const reason = cellProgramError(bad)!;
      expect(reason).toBeDefined();
      expect(() => withColumns(app("add", $("a"), bad), $)).toThrow(TypeError);
      expect(() => withColumns(bad, $)).toThrow(reason);
    }
  });

  it("TABLE.COLUMNS: a new name of each column in the formula and in the rows gives the same cells", async () => {
    const leaf = fc.oneof(fc.constantFrom("a", "b").map($), fc.integer({ min: -9, max: 9 }).map((n) => lit(n)));
    const { program } = fc.letrec<{ program: Expr }>((tie) => ({
      program: fc.oneof({ depthSize: "small", withCrossShrink: true }, leaf, fc.tuple(fc.constantFrom("add", "subtract", "multiply", "divide", "min"), tie("program"), tie("program")).map(([op, one, two]) => app(op, one, two))),
    }));
    await fc.assert(
      fc.property(program, fc.integer(), fc.integer(), (one, a, b) => {
        const other = withColumns(one, (name) => $(`${name}2`));
        expect(cells([formula("x", other)], { a2: a, b2: b })).toEqual(cells([formula("x", one)], { a, b }));
        expect(withColumns(other, (name) => $(name.slice(0, -1)))).toEqual(one);
        expect(cellProgramError(other)).toBeUndefined();
      }),
    );
  });

  it("TABLE.CELLS.ERROR: gives the code of the cause, and one code for two parts with the same cause", () => {
    const columns = [number("a"), number("b"), formula("ratio", app("divide", $("a"), $("b"))), formula("loop", $("other")), formula("other", $("loop"))];
    const [zero, none, one] = cells(columns, { a: 1, b: 0 }, {}, { a: 1, b: 2 });
    expect(zero?.["ratio"]).toEqual({ error: { code: "#NUM!", problem: expect.stringContaining("division by 0") as unknown } });
    expect(none?.["ratio"]).toMatchObject({ error: { code: "#N/A" } });
    expect(one).toMatchObject({ ratio: { value: 0.5 }, loop: { error: { code: "#CYCLE!" } }, other: { error: { code: "#CYCLE!" } } });
    const mixed = cells([number("a"), formula("both", app("add", app("divide", $("a"), lit(0)), $("none")))], { a: 1 });
    expect(mixed[0]?.["both"]).toMatchObject({ error: { code: "#ARGS" } });
  });

  it("TABLE.PROGRAM: a program with a loop, a move or a shape that is not valid is an error of its column only", () => {
    const deep = Array.from({ length: 600 }).reduce<Expr>((e) => app("negate", e), lit(1));
    const bad: readonly (readonly [Expr, string])[] = [
      [app("sum", each(axes.all, $("a"))), 'cannot have a node with the tag "each"'],
      [ref(["a"], [{ t: "offset", d: [1] }]), "reads a column of its own row"],
      [ref(["a", "b"]), "reads a column of its own row"],
      [{ tag: "app" } as unknown as Expr, "parts that are not valid"],
      [deep, "nested"],
    ];
    for (const [program, reason] of bad) {
      expect(cellProgramError(program)).toContain(reason);
      const columns = [number("a"), formula("bad", program), formula("good", app("add", $("a"), lit(1))), formula("reads", app("add", $("bad"), lit(1)))];
      const [row] = cells(columns, { a: 1 });
      expect(row).toMatchObject({ bad: { error: { code: "#VALUE!", problem: expect.stringContaining(reason) as unknown } }, good: { value: 2 }, reads: { error: { code: expect.any(String) as unknown } } });
      expect(Object.keys(totals(columns, { a: 1 }))).toEqual(["a", "good"]);
    }
    expect(cellProgramError(app("add", $("a"), lit(1)))).toBeUndefined();
    const known = [number("a"), { ...formula("x", $("a")), problem: "it reads a column that a person removed" }];
    expect(cells(known, { a: 1 })).toEqual([{ x: { error: { code: "#VALUE!", problem: "The formula has a problem: it reads a column that a person removed" } } }]);
    expect(totals(known, { a: 1 })).toEqual({ a: { kind: "sum", value: 1 } });
  });

  it("TABLE.TIME: gives the error #TIME! to each cell after the limit, and keeps the cells before it", () => {
    let now = 100;
    const time = { limitMs: 3, clock: () => now++ };
    const found = tableCells([number("a"), formula("x", $("a"))], [{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }], { domains, time });
    const late = { x: { error: { code: TABLE_TIME, problem: "The formulas of the table used their time of 0.003 s, so this cell has no value." } } };
    expect(found).toEqual({ rows: [{ x: { value: 1 } }, { x: { value: 2 } }, late, late], errors: 2, late: 2 });
  });
});

describe("the totals of a table", () => {
  it("TABLE.TOTAL TABLE.TOTAL.RATE: sums a number column and an amount, and gives a rate of the sums and not the mean of the rates", () => {
    // The mean of the prices is 3.5. The price of one part over the two rows is 170 ÷ 40.
    expect(totals(BUDGET, { item: "Bolt", price: 2, count: 10 }, { item: "Nut", price: 5, count: 30 })).toEqual({ price: { kind: "sum", value: 7 }, count: { kind: "sum", value: 40 }, cost: { kind: "sum", value: 170 }, each: { kind: "rate", value: 4.25 } });
  });

  it("TABLE.TOTAL.RATE: a formula over rates has the same formula over their totals", () => {
    const columns = [
      ...["planned", "run", "cycle", "all", "good"].map(number),
      formula("availability", app("divide", $("run"), $("planned"))),
      formula("performance", app("divide", app("multiply", $("cycle"), $("all")), app("multiply", $("run"), lit(60)))),
      formula("quality", app("divide", $("good"), $("all"))),
      formula("overall", app("multiply", app("multiply", $("availability"), $("performance")), $("quality"))),
      formula("loss", app("subtract", lit(1), $("overall"))),
    ];
    const found = totals(columns, { planned: 480, run: 420, cycle: 30, all: 756, good: 735 }, { planned: 480, run: 240, cycle: 60, all: 200, good: 100 });
    const [availability, performance, quality] = [660 / 960, (30 * 756 + 60 * 200) / (660 * 60), 835 / 956];
    const overall = availability * performance * quality;
    const wanted = { availability, performance, quality, overall, loss: 1 - overall };
    expect(found).toMatchObject(Object.fromEntries(Object.entries(wanted).map(([name, value]) => [name, { kind: "rate", value: expect.closeTo(value, 12) as unknown }])));
  });

  it("TABLE.TOTAL.SKIPPED: counts a row in a rate only with both values, and tells the count of the other rows", () => {
    const columns = [number("cost"), number("count"), formula("each", app("divide", $("cost"), $("count")))];
    // The second row has no count yet. Its cost must not go in the numerator alone.
    expect(totals(columns, { cost: 20, count: 10 }, { cost: 900 })["each"]).toEqual({ kind: "rate", value: 2, skipped: 1 });
    // A row with a count of 0 has no rate of its own, and its cost is in the rate of the table.
    expect(totals(columns, { cost: 20, count: 10 }, { cost: 10, count: 0 })["each"]).toEqual({ kind: "rate", value: 3 });
    expect(totals(columns, { cost: 20, count: 0 })["each"]).toEqual({ kind: "rate", error: { code: "#NUM!", problem: expect.stringContaining("division by 0") as unknown } });
    expect(totals(BUDGET, { price: 2, count: 3 }, { price: 9 })["cost"]).toEqual({ kind: "sum", value: 6, skipped: 1 });
    // An empty cell of a number column is a usual cell, so the sum has no note.
    expect(totals(BUDGET, { price: 2, count: 3 }, { price: 9 })["count"]).toEqual({ kind: "sum", value: 3 });
  });

  it("TABLE.TOTAL: sums the rows of one category, and an amount that a rate or a number divides or multiplies", () => {
    const columns: readonly TableColumn[] = [
      { name: "kind", type: "text" },
      number("amount"),
      number("part"),
      formula("food", app("if", app("eq", $("kind"), lit("food")), $("amount"), lit(0))),
      formula("share", app("divide", $("part"), $("amount"))),
      formula("back", app("multiply", $("amount"), $("share"))),
      formula("half", app("divide", $("amount"), lit(2))),
      formula("safe", app("ifError", $("part"), lit(0))),
      formula("whole", app("roundHalfAway", app("divide", $("part"), lit(2)))),
    ];
    const found = totals(columns, { kind: "food", amount: 10, part: 5 }, { kind: "rent", amount: 100, part: 10 }, { kind: "food", amount: 4, part: 1 });
    expect(found).toMatchObject({ food: { kind: "sum", value: 14 }, back: { kind: "sum", value: 16 }, half: { kind: "sum", value: 57 }, safe: { kind: "sum", value: 16 } });
    // The sum of the rounded cells 3, 5 and 1, and not the rounded sum 8.
    expect(found["whole"]).toEqual({ kind: "sum", value: 9 });
  });

  it("TABLE.TOTAL.NONE: gives no total where no total is clear, and none for a table with no value", () => {
    const columns: readonly TableColumn[] = [
      number("a"),
      number("b"),
      { name: "day", type: "date" },
      formula("tax", lit(0.2)),
      formula("double", app("multiply", $("tax"), lit(2))),
      formula("rate", app("divide", $("a"), $("b"))),
      formula("odd", app("divide", $("rate"), $("a"))),
      formula("time", app("epochMillis", $("day"))),
      formula("pick", app("if", lit(true), $("rate"), lit(0))),
      formula("root", app("sqrt", $("a"))),
      formula("words", app("add", lit("a"), $("a"))),
      formula("yes", app("gt", $("a"), lit(1)), "boolean"),
    ];
    expect(Object.keys(totals(columns, { a: 1, b: 2, day: "2026-12-07" }))).toEqual(["a", "b", "rate"]);
    expect(totals(columns)).toEqual({});
    expect(totals([number("a")], {}, {})).toEqual({});
    // A value of another type, a cell with an error and a row with no formula cells do not count.
    expect(tableTotals([number("a"), formula("x", $("a"))], [{ values: { a: "1" }, formulas: { x: { error: "late" } } }, { values: {} }], { domains })).toEqual({});
  });

  it("TABLE.TOTAL.LIMIT: stops at a loop and at a chain that doubles, and the other totals stay", () => {
    const doubles = Array.from({ length: 40 }, (_, i) => formula(`r${String(i + 1)}`, app("multiply", $(`r${String(i)}`), $(`r${String(i)}`))));
    const columns = [number("a"), number("constructor"), formula("r0", app("divide", $("a"), $("a"))), ...doubles, formula("x", app("add", $("y"), $("a"))), formula("y", app("add", $("x"), $("a")))];
    const found = totals(columns, { a: 2, constructor: 3 });
    expect(found).toMatchObject({ a: { value: 2 }, constructor: { value: 3 }, r0: { value: 1 }, r5: { value: 1 } });
    expect(["r6", "r40", "x", "y"].filter((name) => Object.hasOwn(found, name))).toEqual([]);
    // A long chain of amounts needs no recursion. The columns come in the wrong order.
    const chain = Array.from({ length: 5000 }, (_, i) => formula(`s${String(i + 1)}`, app("add", $(`s${String(i)}`), lit(1)))).toReversed();
    expect(totals([...chain, number("s0")], { s0: 1 }, { s0: 2 })["s5000"]).toEqual({ kind: "sum", value: 10_003 });
  });

  it("TABLE.TOTAL.RATE: agrees with plain arithmetic for each table of two number columns", async () => {
    const value = fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined });
    const columns = [number("a"), number("b"), formula("product", app("multiply", $("a"), $("b"))), formula("rate", app("divide", $("a"), $("b")))];
    await fc.assert(
      fc.property(fc.array(fc.record({ a: value, b: value }), { maxLength: 12 }), (rows) => {
        const full = rows.filter((row): row is { a: number; b: number } => row.a !== undefined && row.b !== undefined);
        const sum = (f: (row: { a: number; b: number }) => number): number => full.reduce((n, row) => n + f(row), 0);
        const found = totals(columns, ...rows);
        const note = full.length < rows.length ? { skipped: rows.length - full.length } : {};
        expect(found["product"]).toEqual(full.length === 0 ? undefined : { kind: "sum", value: sum((row) => row.a * row.b), ...note });
        expect(found["rate"]).toEqual(full.length === 0 ? undefined : { kind: "rate", value: sum((row) => row.a) / sum((row) => row.b), ...note });
      }),
    );
  });
});

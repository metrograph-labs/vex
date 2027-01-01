/**
 * The slope of a program (SLOPE.RESULT). The reference of each test is a difference quotient of the first program, so
 * the transform does not test itself.
 */
import { app, axes, call, each, evaluate, ext, fix, fn, fold, iterate, key, last, let_, lit, offset, rec, ref, slopeOf, space, v, vexList, type AnyDomain, type Expr, type FreeFn, type OpSpec, type SlopeOptions, type Space } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { BoolDomain, NumDomain, TextDomain, Vec2Domain } from "./index.ts";

const DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, Vec2Domain];
const D = v("d");
const num = (op: string, ...args: readonly (Expr | number)[]): Expr => app(op, ...args.map((x) => (typeof x === "number" ? lit(x) : x)));
const ROWS = [
  { w: 2, at: 1, name: "a" },
  { w: 3, at: 4, name: "b" },
  { w: 5, at: 9, name: "c" },
];
const SPACE = space.array(ROWS);
const AGAINST_D: SlopeOptions = { vars: { d: 1 } };

interface Place {
  readonly space?: Space;
  readonly origin?: string;
  readonly vars?: Readonly<Record<string, unknown>>;
  readonly fns?: Readonly<Record<string, FreeFn>>;
  readonly domains?: readonly AnyDomain[];
}

/** This function gives the value of a program, or the code of its error. */
function run(e: Expr, d: number, place: Place = {}): unknown {
  const r = evaluate(e, { space: SPACE, origin: "0", domains: DOMAINS, ...place, vars: { ...place.vars, d } });
  return r.ok ? r.value : r.error.code;
}

/** This function gives the program of the slope. It throws the reason of a refusal. */
function programOf(e: Expr, options: SlopeOptions = AGAINST_D, domains: readonly AnyDomain[] = DOMAINS): Expr {
  const r = slopeOf(e, { domains, ...options });
  if (!r.ok) throw new Error(r.reason);
  return r.program;
}

/** This function gives the reason of a refusal. */
function reasonOf(e: Expr, options: SlopeOptions = AGAINST_D): string {
  const r = slopeOf(e, { domains: DOMAINS, ...options });
  return r.ok ? "no reason" : r.reason;
}

/** This function gives the central difference quotient of a program at `d`. */
function quotient(e: Expr, d: number, place?: Place): number {
  const h = 1e-5 * Math.max(1, Math.abs(d));
  return ((run(e, d + h, place) as number) - (run(e, d - h, place) as number)) / (2 * h);
}

/** This function compares the slope with the difference quotient at each value of `d`. */
function expectSame(e: Expr, at: readonly number[], place?: Place): void {
  const slope = programOf(e, place?.fns === undefined ? AGAINST_D : { ...AGAINST_D, fns: place.fns });
  for (const d of at) {
    const want = quotient(e, d, place);
    expect(Number.isFinite(want), `the quotient at ${String(d)}`).toBe(true);
    const got = run(slope, d, place);
    expect(typeof got === "number" && Math.abs(got - want) <= 1e-5 * Math.max(1, Math.abs(want)), `at ${String(d)}: ${String(got)} and ${String(want)}`).toBe(true);
  }
}

/** This function gives the slope of a program at `d`. */
const slopeAt = (e: Expr, d: number): unknown => run(programOf(e), d);

/** A function of the host without a slope. */
const plain: FreeFn = (x) => x;

/** Values away from each corner and each jump of the tests. */
const POINTS = [-3.3, -0.7, 0.4, 1.7, 2.6, 5.3];

describe("the partial derivatives of the number ops (SLOPE.NUM)", () => {
  const specs = Object.entries(NumDomain.ops as Readonly<Record<string, OpSpec<number>>>);

  it("SLOPE.OPS: each number op with a number as its result has a partial derivative for each argument", () => {
    const missing = specs.filter(([, s]) => s.returns === "number" && s.slopes?.length !== (s.params?.length ?? 0) + 1).map(([name]) => name);
    expect(missing).toEqual([]);
  });

  it.each(specs.filter(([, s]) => s.slopes !== undefined))("SLOPE.NUM: %s has the slope of its difference quotient for each argument", (name, spec) => {
    const grid = [-2.3, -0.6, 0.35, 0.8, 1.45, 3.2];
    let tested = 0;
    const others = (n: number): readonly (readonly number[])[] => (n === 0 ? [[]] : others(n - 1).flatMap((xs) => grid.map((x) => [...xs, x + 0.07 * n])));
    const count = (spec.slopes ?? []).length;
    for (let i = 0; i < count; i++) {
      for (const rest of others(count - 1)) {
        const args: Expr[] = rest.map((x) => lit(x));
        args.splice(i, 0, D);
        const e = app(name, ...args);
        // Each argument as a name too: an op can write a shorter derivative for a literal.
        const named = let_(Object.fromEntries(args.map((x, j) => [`a${j}`, x])), app(name, ...args.map((_, j) => v(`a${j}`))));
        const at = grid.filter((d) => Number.isFinite(quotient(e, d)));
        expectSame(e, at);
        expectSame(named, at);
        tested += at.length;
      }
    }
    expect(tested).toBeGreaterThan(0);
  });

  it("SLOPE.NUM: a corner has the stated slope", () => {
    // At a tie, min and max take the slope of the first argument.
    expect(slopeAt(num("min", D, 2), 2)).toBe(1);
    expect(slopeAt(num("min", 2, D), 2)).toBe(0);
    expect(slopeAt(num("max", D, 2), 2)).toBe(1);
    expect(slopeAt(num("max", 2, D), 2)).toBe(0);
    // At a limit, clamp takes the slope of the limit.
    expect(slopeAt(num("clamp", D, 1, 3), 1)).toBe(0);
    expect(slopeAt(num("clamp", D, 1, 3), 3)).toBe(0);
    expect(slopeAt(num("clamp", 1, D, 3), 1)).toBe(1);
    expect(slopeAt(num("clamp", 3, 1, D), 3)).toBe(1);
    expect(slopeAt(num("clamp", 5, D, D), 2)).toBe(1);
    expect(slopeAt(num("abs", D), 0)).toBe(0);
    expect(slopeAt(num("hypot", D, 0), 0)).toBe(0);
    expect(slopeAt(num("hypot", 0, D), 0)).toBe(0);
  });

  it("SLOPE.NUM: a power has a slope at the base 0 and at the exponents 0, 1 and 2", () => {
    for (const n of [0, 1, 2, 3]) {
      const want = n === 1 ? 1 : 0;
      expect(slopeAt(num("pow", D, n), 0)).toBe(want);
      expect(slopeAt(let_({ n: lit(n) }, app("pow", D, v("n"))), 0)).toBe(want);
    }
    expect(slopeAt(num("pow", 0, D), 2)).toBe(0);
  });

  it("SLOPE.ERROR: a slope that is not finite is the error #NUM!", () => {
    expect(run(programOf(num("sqrt", D)), 0)).toBe("#NUM!");
    expect(run(programOf(num("asin", D)), 1)).toBe("#NUM!");
  });
});

describe("the slope of a program (SLOPE.RESULT)", () => {
  it("SLOPE.RESULT: the slope of a program with no input that moves is zero", () => {
    expect(run(programOf(num("add", ref("w"), 1)), 3)).toBe(0);
    expect(run(programOf(num("multiply", D, D), {}), 3)).toBe(0);
    expect(run(programOf(num("multiply", D, D), { vars: { d: 0 } }), 3)).toBe(0);
    expect(run(programOf(lit(-2)), 3)).toBe(0);
  });

  it("SLOPE.RESULT: a chain of ops has the slope of its difference quotient", () => {
    expectSame(num("sin", num("divide", num("multiply", D, D), num("add", num("abs", D), 1))), POINTS);
    expectSame(num("exp", num("negate", num("pow", num("subtract", D, ref("w")), 2))), POINTS);
  });

  it("SLOPE.RESULT: a let gives the slope of the inner name that hides a name", () => {
    const e = let_({ x: num("multiply", D, 3), y: ref("w") }, let_({ x: v("y"), z: v("x") }, num("add", num("multiply", v("x"), 100), num("multiply", v("z"), v("z")))));
    expectSame(e, POINTS);
    // The binding d of the program hides the variable d of the host.
    expect(run(programOf(let_({ d: lit(4) }, num("multiply", D, D))), 3)).toBe(0);
  });

  it("SLOPE.RESULT: the names of the slopes are not names of the program", () => {
    expectSame(let_({ x: num("multiply", D, 3), d_x: lit(7) }, num("multiply", v("x"), v("d_x"))), POINTS);
    expectSame(let_({ x: num("multiply", D, 3), x_: num("multiply", D, 5), d_x: lit(7) }, num("add", num("multiply", v("x"), v("x_")), v("d_x"))), POINTS);
    expectSame(let_({ x: num("multiply", D, 3) }, num("multiply", v("x"), v("d_x"))), POINTS, { vars: { d_x: 11 } });
  });

  it("SLOPE.SEED: a number and a name give the slope of a variable", () => {
    const e = num("multiply", D, v("w"));
    // The host value w = d * d gives its own slope 2 * d. The product is d ** 3.
    const slope = programOf(e, { vars: { d: 1, w: "dw" } });
    expect(run(slope, 3, { vars: { w: 9, dw: 6 } })).toBe(27);
    expect(run(programOf(e, { vars: { w: 2 } }), 3, { vars: { w: 9 } })).toBe(6);
    expect(reasonOf(let_({ dw: lit(1) }, e), { vars: { w: "dw" } })).toContain('binds the name "dw"');
    expect(reasonOf(e, { vars: { w: Number.NaN } })).toContain("finite number");
  });

  it("SLOPE.SEED: a field gives its slope at each address", () => {
    const e = app("sum", each(axes.all, num("multiply", ref("at"), ref("at"))));
    expect(run(programOf(e, { fields: { at: 1 } }), 0)).toBe(2 * (1 + 4 + 9));
    expect(run(programOf(e, { fields: { at: "w" } }), 0)).toBe(2 * (1 * 2 + 4 * 3 + 9 * 5));
    expect(run(programOf(num("multiply", ref("at", [offset(1)]), 2), { fields: { at: "w" } }), 0)).toBe(6);
    const deep = space.array([{ pos: { x: 3, y: 4 } }]);
    const length = num("hypot", ref("pos.x"), ref("pos.y"));
    expect(run(programOf(length, { fields: { "pos.x": 1 } }), 0, { space: deep })).toBe(0.6);
    expect(reasonOf(let_({ p: ref("pos") }, lit(1)), { fields: { "pos.x": 1 } })).toContain('the record "pos" holds the field "pos.x"');
  });
});

describe("the parts that select (SLOPE.BRANCH)", () => {
  it("SLOPE.BRANCH: if gives the slope of the branch that the test selects", () => {
    expectSame(app("if", app("lt", D, lit(1)), num("multiply", D, D), num("add", num("multiply", D, 5), 1)), POINTS);
    expectSame(app("if", app("and", app("gt", D, lit(0)), app("lt", D, lit(2))), num("multiply", D, D), lit(4)), POINTS);
  });

  it("SLOPE.BRANCH: the other branch does not evaluate, also inside min, max and clamp", () => {
    // The slope of the square root at 0 is not finite, and no part selects it.
    expect(run(programOf(app("if", app("gt", D, lit(0)), num("sqrt", D), lit(0))), 0)).toBe(0);
    expect(run(programOf(num("max", 1, num("sqrt", D))), 0)).toBe(0);
    expect(run(programOf(num("min", num("sqrt", D), num("negate", 1))), 0)).toBe(0);
  });

  it("SLOPE.BRANCH: a rounding and a comparison have the slope zero", () => {
    expectSame(num("multiply", num("floor", D), num("round", num("multiply", D, 0.9))), POINTS);
    expectSame(num("multiply", D, num("roundHalfAway", num("multiply", D, 0.9))), POINTS);
    expectSame(app("if", app("eq", num("sign", D), lit(1)), num("multiply", D, 2), D), POINTS);
  });

  it("SLOPE.BRANCH: ifError gives the slope of the argument that gives the value", () => {
    const e = app("ifError", num("sqrt", D), num("multiply", D, 3));
    expectSame(e, POINTS);
    // The value at 0 is 0, and the slope there is not finite. The second argument does not hide that.
    expect(run(programOf(e), 0)).toBe("#NUM!");
    expect(run(programOf(app("ifError", ref("no"), D)), 2)).toBe(1);
    expect(run(programOf(app("ifError", ref("w"), D)), 2)).toBe(0);
  });
});

describe("the slope of a list (SLOPE.LIST)", () => {
  const term = num("multiply", ref("w"), num("pow", num("subtract", D, ref("at")), 2));

  it("SLOPE.LIST: sum and mean have the slope of their items", () => {
    expectSame(app("sum", each(axes.all, term)), POINTS);
    expectSame(app("mean", each(axes.others, term)), POINTS);
  });

  it("SLOPE.LIST: a test that moves selects the items", () => {
    const near = axes.where(axes.all, app("lt", num("abs", num("subtract", D, ref("at"))), lit(3)));
    expectSame(app("sum", each(near, term)), POINTS);
    expectSame(app("ifError", app("mean", each(near, term)), lit(0)), POINTS);
  });

  it("SLOPE.LIST: an item with an error has no part in the slope", () => {
    const rows = space.array([{ w: 2, at: 1, on: true }, { w: 3 }, { w: 5, at: 9, on: false }, { w: 7, at: 2 }]);
    const e = app("sum", each(axes.all, term));
    expectSame(e, POINTS, { space: rows });
    expectSame(app("mean", each(axes.all, term)), POINTS, { space: rows });
    expectSame(app("sum", each(axes.where(axes.all, ref("on")), term)), POINTS, { space: rows });
    // With strict, the program has the error, so the slope has it too.
    const strict = app("sum", each(axes.all, term), lit({ strict: true }));
    expect(run(strict, 1, { space: rows })).toBe("#N/A");
    expect(run(programOf(strict), 1, { space: rows })).toBe("#N/A");
  });

  it("SLOPE.LIST: a slope with an error fails the sum when its item has a value", () => {
    const e = app("sum", each(axes.all, num("sqrt", num("subtract", D, ref("at")))));
    expect(run(e, 9)).toBeCloseTo(Math.sqrt(8) + Math.sqrt(5));
    expect(run(programOf(e), 9)).toBe("#NUM!");
    expectSame(e, [2.5, 5.5, 10.5]);
  });

  it("SLOPE.LIST: a count, a position and a boolean of a list have the slope zero", () => {
    const list = each(axes.all, num("multiply", D, ref("w")));
    expectSame(num("multiply", D, app("count", list)), POINTS);
    expectSame(app("if", app("any", each(axes.all, app("lt", D, ref("at")))), num("multiply", D, 2), D), POINTS);
    expectSame(num("multiply", app("indexOf", lit(vexList([{ key: "0", result: { ok: true, value: 3 } }])), num("floor", lit(3))), D), POINTS);
  });

  it("SLOPE.LIST: the names of the items of a list axis do not move", () => {
    const list = axes.list(each(axes.all, ref("at")));
    expectSame(app("sum", each(list, num("multiply", num("subtract", D, v("x")), num("add", v("i"), D)), undefined, ["x", "i"])), POINTS);
    // The item name d hides the variable.
    expect(run(programOf(app("sum", each(list, num("multiply", D, D), undefined, ["d"]))), 3)).toBe(0);
  });
});

describe("the slope of a loop (SLOPE.LOOP)", () => {
  it("SLOPE.LOOP: a fold has the slope of its names", () => {
    const product = fold(axes.all, { p: lit(1) }, { p: num("multiply", v("p"), num("add", D, ref("w"))) }, v("p"));
    expectSame(product, POINTS);
    const least = fold(axes.all, { m: lit(100) }, { m: num("min", v("m"), num("abs", num("subtract", D, ref("at")))) }, v("m"));
    expectSame(least, POINTS);
  });

  it("SLOPE.LOOP: a name that moves only through another name has a slope", () => {
    // The chain c <- b <- a <- d needs three steps, and the names are in the order against the chain.
    const e = iterate(5, { c: lit(1), b: lit(0), a: lit(0), n: lit(2) }, { c: num("add", v("c"), v("b")), b: num("add", v("b"), v("a")), a: num("multiply", D, v("n")) }, num("multiply", v("c"), v("n")));
    expectSame(e, POINTS);
  });

  it("SLOPE.LOOP: a name with a first value that moves and a next value that does not move", () => {
    const e = iterate(1, { x: D, y: D }, { x: lit(3) }, num("add", num("multiply", v("x"), D), v("y")));
    expectSame(e, POINTS);
    expectSame(iterate(0, { x: D }, { x: lit(3) }, num("multiply", v("x"), D)), POINTS);
  });

  it("SLOPE.LOOP: an iteration with a test stops at the same step", () => {
    // The square root by the method of Newton.
    const root = iterate(50, { x: num("add", D, 1) }, { x: num("divide", num("add", v("x"), num("divide", D, v("x"))), 2) }, v("x"), app("lt", num("abs", num("subtract", num("multiply", v("x"), v("x")), D)), lit(1e-12)));
    const slope = programOf(root);
    for (const d of [0.4, 1.7, 5.3]) expect(run(slope, d)).toBeCloseTo(0.5 / Math.sqrt(d), 5);
  });

  it("SLOPE.LOOP: a result that does not move gives zero", () => {
    expect(run(programOf(fold(axes.all, { s: D, n: lit(0) }, { s: num("multiply", v("s"), 2), n: num("add", v("n"), 1) }, v("n"))), 2)).toBe(0);
    expect(run(programOf(fold(axes.list(each(axes.all, ref("at"))), { s: lit(0) }, { s: num("add", v("s"), D) }, v("s"), undefined, ["d"])), 2)).toBe(0);
  });
});

describe("the errors of a slope (SLOPE.ERROR)", () => {
  it("SLOPE.ERROR: the slope has the error of the program", () => {
    expect(run(programOf(num("add", D, ref("no"))), 1)).toBe("#N/A");
    expect(run(programOf(app("if", app("lt", D, lit(0)), lit(1), ref("no"))), 1)).toBe("#N/A");
    // The slope of ln has a value at a number below 0, and the program has none.
    expect(run(programOf(num("ln", D)), -1)).toBe("#NUM!");
  });

  it("SLOPE.ERROR: a program with a value that is not a number has no slope", () => {
    expect(run(programOf(app("lt", D, lit(3))), 1)).toBe("#VALUE!");
    expect(run(programOf(ref("name")), 1)).toBe("#VALUE!");
  });

  it("SLOPE.RECEIVER: a first argument of another domain gives an error, not a wrong slope", () => {
    const e = num("multiply", v("x"), D);
    expect(run(programOf(e), 3, { vars: { x: 2 } })).toBe(2);
    const slope = programOf(let_({ y: e }, num("add", num("multiply", D, 0), 1)));
    expect(run(slope, 3, { vars: { x: 2 } })).toBe(0);
    // Without another domain with the op, the slope has no check.
    expect(JSON.stringify(programOf(e, AGAINST_D, [NumDomain, BoolDomain])).length).toBeLessThan(JSON.stringify(programOf(e)).length);
  });
});

describe("a part without a slope (SLOPE.REFUSE)", () => {
  const list = each(axes.all, num("multiply", D, ref("w")));
  const cases: readonly (readonly [string, Expr, string])[] = [
    ["an op without a slope", app("length", app("vec2", D, lit(1))), 'the op "vec2" has no slope'],
    ["an op that no domain has", app("nothing", D), 'the op "nothing" has no slope'],
    ["a list op without a slope", app("max", list), 'the list op "max" has no slope'],
    ["a list as a value", let_({ xs: list }, app("sum", v("xs"))), "only in the list ops sum and mean"],
    ["a list of an axis", app("sum", each(axes.list(list), v("x"), undefined, ["x"])), "only in the list ops sum and mean"],
    ["a position in a tree", app("sum", each(axes.children, ref("w"), [{ t: "index", i: D }])), "the list or the start of an axis moves"],
    ["the start of an axis", app("sum", each(axes.children, D, [key(app("text", D))])), 'the op "text" has no slope'],
    ["a move of an address", ref("w", [{ t: "index", i: D }]), "a move of an address moves"],
    ["a record", rec({ a: D }), 'a part of a node "rec" moves'],
    ["an argument of a function", let_({ f: fn(["x"], v("x")) }, call("f", D)), 'an argument of the function "f" moves'],
    ["the body of a function", let_({ f: fn(["x"], num("add", v("x"), D)) }, call("f", lit(1))), 'the function "f" reads an input that moves'],
    ["a fixed point", fix("r", "max", D, last("r")), 'a part of a node "fix" moves'],
    ["an extension", num("add", ext("host", 1), D), 'the extension "host" has no slope'],
    ["a form without its arguments", app("if", lit(true), D), "three arguments"],
    ["a form without its second argument", app("ifError", D), "two arguments"],
  ];

  it.each(cases)("SLOPE.REFUSE: %s gives the reason", (_name, e, reason) => {
    expect(reasonOf(e)).toContain(reason);
  });

  it("SLOPE.REFUSE: a function and a fixed point that do not move have the slope zero", () => {
    expectSame(num("multiply", D, let_({ f: fn(["d"], num("add", D, 1)) }, call("f", lit(1)))), POINTS);
    expectSame(num("multiply", D, fix("r", "max", ref("w"), last("r"))), POINTS);
    expectSame(num("multiply", D, app("x", app("vec2", lit(3), lit(4)))), POINTS);
  });

  it("SLOPE.REFUSE: a program or a slope that is nested too deep gives the reason", () => {
    let e: Expr = D;
    for (let i = 0; i < 240; i++) e = num("sin", e);
    expect(reasonOf(e)).toBe("no reason");
    for (let i = 0; i < 258; i++) e = num("sin", e);
    expect(reasonOf(e)).toContain("the slope has more than 500 levels");
    for (let i = 0; i < 40; i++) e = num("sin", e);
    expect(reasonOf(e)).toContain("the limit is 500");
  });

  it("SLOPE.REFUSE: a set of domains without the ops of the slopes gives the reason", () => {
    expect(slopeOf(D, { ...AGAINST_D, domains: [BoolDomain] })).toEqual({ ok: false, reason: 'no domain has the op "add" for numbers, and a slope needs it' });
    expect(slopeOf(D, AGAINST_D).ok).toBe(false);
  });
});

describe("the functions of the host (SLOPE.OPS)", () => {
  const cube: FreeFn = Object.assign((x: unknown): unknown => (x as number) ** 3, { returns: "number", slopes: [(x: Expr) => num("multiply", 3, num("multiply", x, x))] } as const);

  it("SLOPE.OPS: a function of the host gives its own slope", () => {
    expectSame(num("add", app("cube", num("multiply", D, 2)), D), POINTS, { fns: { cube } });
  });

  it("SLOPE.OPS: a function without a slope gives the reason", () => {
    expect(reasonOf(app("plain", D), { ...AGAINST_D, fns: { plain } })).toContain('the op "plain" has no slope');
    expect(reasonOf(app("cube", D, D), { ...AGAINST_D, fns: { cube } })).toContain('the argument 2 of the op "cube" has no slope');
  });
});

/**
 * The rule of the fields of a record state parses no expression (COMPILE.MODULE.FIELDS). This test counts the calls of the
 * parser. It has its own file, because the count makes each parse slower, and the drawn programs of the other tests parse.
 */
import { parse, parseExpressionAt } from "acorn";
import { describe, expect, it, vi } from "vitest";
import { fieldStates } from "./module-fields.ts";

vi.mock("acorn", { spy: true });

/** The lines of a first value that passed the check of the domain, as the printer writes a constant of the run. */
const PASSED = ["  const c1 = T(() => k_domain_P(op_1(0)));"];

/** This function gives the lines of a loop with one step and one read. */
const loopOf = (step: string): readonly string[] => ["  let l1 = G(c1);", "  for (let i = 0; i < n; i++) {", `    l1 = ${step};`, "  }", "  use(l1.a, l1.b);"];

describe("COMPILE.MODULE.FIELDS: the parser", () => {
  const step = "k_domain_P({ a: l1.a + 1, b: 2 })";

  it("COMPILE.MODULE.FIELDS: the rule parses no expression, because the first run of a parser is a large part of a small print", () => {
    const decls = new Map([["k_domain_P", "const k_domain_P = (x) => ((x.a > 0 && (x.b < 9 || x.b > 20)) ? x : F());"]]);
    const lines = [...PASSED, ...loopOf(`l1.a > 1 ? ${step} : y2`)];
    expect(fieldStates(decls, lines)).not.toStrictEqual(lines);
    for (const other of ["l1 + 1", "k_number(l1 + f(2))", "op_1({ a: 1, b: 2 })"]) expect(fieldStates(decls, loopOf(other))).toStrictEqual(loopOf(other));
    expect(parseExpressionAt).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });
});

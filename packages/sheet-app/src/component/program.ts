/**
 * The formula of a column as a program: an expression of Vex as JSON data. A table that keeps programs gives it. The
 * engine of the sheet app compiles texts, so a program goes to it as a marked text.
 */
import { cell, isExpr, nestingError, type Addr, type Expr } from "@mark1russell7/vex";
import { formulaText, toVexChain, type CompileResult, type FormulaContext } from "@vex/formula";

/** The start of the text of a program. No person can write it, because a NUL is not a character of the language. */
const MARK = "\u0000program:";

/** This function gives the text of a program for the engine. A value with no JSON form gives a text that has an error. */
export function programText(program: unknown): string {
  try {
    return MARK + JSON.stringify(program);
  } catch {
    // A program with a cycle, or with a value that JSON does not have.
    return MARK;
  }
}

/** This function tells if a text of the engine is a program. */
export const isProgramText = (text: string): boolean => text.startsWith(MARK);

const invalid = (message: string): CompileResult => ({ ok: false, error: { message, span: { start: 0, end: 0 } } });

/** This function reads a program, or it gives the reason that the data is not a program. */
function read(json: string): Expr | string {
  let program: unknown;
  try {
    program = JSON.parse(json);
  } catch {
    return "the program is not JSON data";
  }
  return isExpr(program) ? (nestingError(program) ?? program) : "the program is not a valid Vex expression";
}

/** This function gives the formula that a person reads for a program: its text, or else its Vex chain. A wrong program has the code of its error. */
export function programFormula(program: unknown): string {
  const expr = read(programText(program).slice(MARK.length));
  return typeof expr === "string" ? "#VALUE!" : (formulaText(expr) ?? toVexChain(expr));
}

/** This function compiles the text of a program in the columns of its table, as the compiler of the formulas does. */
export function compileProgram(text: string, ctx: Pick<FormulaContext, "formulaColumns">): CompileResult {
  const expr = read(text.slice(MARK.length));
  if (typeof expr === "string") return invalid(expr);
  const reads = new Set<string>();
  // The nodes of a program are plain data, so one walk goes through each kind of node, of axis and of move.
  const walk = (u: unknown): unknown => {
    if (Array.isArray(u)) return u.map(walk);
    if (typeof u !== "object" || u === null) return u;
    const node = u as Partial<Expr>;
    if (node.tag === "lit" || node.tag === "ext") return u;
    const [name, ...more] = node.tag === "ref" ? (node.path ?? []) : [];
    if (node.tag !== "ref" || name === undefined) return Object.fromEntries(Object.entries(u).map(([k, x]) => [k, walk(x)]));
    reads.add(name);
    const at = walk(node.at ?? []) as Addr;
    // A column with a formula is not a field of the rows.
    if (more.length === 0 && ctx.formulaColumns.includes(name)) return cell(name, at);
    return { ...node, ...(at.length === 0 ? {} : { at }) };
  };
  return { ok: true, expr: walk(expr) as Expr, reads: [...reads] };
}

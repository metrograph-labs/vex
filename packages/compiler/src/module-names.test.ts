/**
 * The check of the names of a print (COMPILE.MODULE.NAMES). A catch of a module hides a `ReferenceError` of the printed
 * code, so the printer refuses a module that reads a name with no declaration. These tests put a defect in the last pass
 * of the printer. The gate of `names.ts` in the setup of the tests is not a part of them: `vi.importActual` gives the
 * printer of a user.
 */
import { app, axes, defineDomain, each, let_, ref, v, type AnyDomain, type Expr } from "@mark1russell7/vex";
import { constantFrom, sample, tuple } from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nameFaults } from "../test/names.ts";
import { nameFault, quickNames } from "./module-names.ts";
import type * as Tidy from "./module-tidy.ts";
import type * as Module from "./module.ts";
import { emitModule as testPrint } from "./module.ts";

type Change = (lines: readonly string[]) => readonly string[];

/** The defect of the printer: a change of the lines of the run, or of a declaration, after the last pass. */
const defect = vi.hoisted((): { lines: Change; decl: Change } => ({ lines: (x) => x, decl: (x) => x }));

vi.mock("./module-tidy.ts", async () => {
  const actual = await vi.importActual<typeof Tidy>("./module-tidy.ts");
  return {
    ...actual,
    tidy: (...args: Parameters<typeof actual.tidy>): Tidy.Tidied => {
      const out = actual.tidy(...args);
      return { ...out, lines: defect.lines(out.lines) };
    },
    // The printer of `dispatch` at `run` gives its declarations through this function.
    liveDecls: (...args: Parameters<typeof actual.liveDecls>): ReadonlyMap<string, string> => new Map([...actual.liveDecls(...args)].map(([name, text]) => [name, defect.decl(text.split("\n")).join("\n")])),
  };
});

const { emitModule, emitSheetModule } = await vi.importActual<typeof Module>("./module.ts");

const isNumber = (u: unknown): u is number => typeof u === "number";
const Probe = defineDomain({
  name: "Probe",
  is: isNumber,
  primitive: "number",
  ops: {
    boom: {
      fn: (x: number): number => {
        if (x > 1) throw new TypeError("the op refuses the value");
        return x + 1;
      },
      returns: "number",
    },
    plus: { fn: (x: number, y: number): number => x + y, params: ["number"], returns: "number" },
  },
}) as AnyDomain;
const OPTIONS: Module.ModuleOptions = { domains: [Probe], schema: { fields: { n: "number" } }, faults: "value" };
const DISPATCH: Module.DispatchModuleOptions = { domains: [Probe], schema: { fields: { n: "number" } }, dispatch: "run" };
const RECORDS = [{ n: 0 }, { n: 2 }, { n: -1 }];
/** A program with a local in the `try` of a key. The op refuses the second key, so that key gives an error of Vex. */
const PROGRAM: Expr = let_({ x: app("boom", ref("n")) }, app("plus", v("x"), v("x")));

/** This function runs the text of a module. */
function run(source: string): { readonly values: readonly unknown[]; readonly error: unknown } {
  // oxlint-disable-next-line typescript/no-implied-eval -- the source comes from emitModule, as in a build.
  const m = new Function(`${source.replaceAll(/^export /gm, "")}\nreturn { run, VEX_ERROR };`)() as { readonly run: (records: unknown, vars: unknown) => readonly unknown[]; readonly VEX_ERROR: unknown };
  return { values: m.run(RECORDS, {}), error: m.VEX_ERROR };
}

function sourceOf(m: Module.Emitted): string {
  if (!m.ok) throw new Error(m.reason);
  return m.source;
}

/** The start of the statement that gives its value to the local of the program. */
const LOCAL = /^( *)(\w+) = k_number\(op_/m;

/** This function gives the lines with the name `lost` at the last read of the first local, so that read has no declaration. */
const lost: Change = (lines) => {
  const text = lines.join("\n");
  const name = LOCAL.exec(text)?.[2] ?? "no local";
  const at = text.lastIndexOf(name);
  return at < 0 ? lines : `${text.slice(0, at)}lost${text.slice(at + name.length)}`.split("\n");
};

describe("the names of a print (COMPILE.MODULE.NAMES)", () => {
  beforeEach(() => {
    defect.lines = (x) => x;
    defect.decl = (x) => x;
  });

  it("COMPILE.MODULE.NAMES: the printer refuses a module with a defect that its catch hides, and a fault of the program stays a value", () => {
    const source = sourceOf(emitModule(PROGRAM, OPTIONS));
    const good = run(source);
    expect(good.values).toStrictEqual([2, good.error, 0]);
    // The text with the defect hides it: each key is an error of Vex, and no exception leaves the run.
    const hidden = run(lost(source.split("\n")).join("\n"));
    expect(hidden.values).toStrictEqual(RECORDS.map(() => hidden.error));
    defect.lines = lost;
    for (const faults of ["value", "throw"] as const) {
      expect(emitModule(PROGRAM, { ...OPTIONS, faults })).toStrictEqual({ ok: false, reason: 'a defect of the printer: the module reads the name "lost", which has no declaration' });
    }
  });

  it("COMPILE.MODULE.NAMES: a read before its declaration is a refusal too", () => {
    defect.lines = (lines) => lines.map((x) => x.replace(LOCAL, "$1const q = q;\n$&"));
    expect(emitModule(PROGRAM, OPTIONS)).toMatchObject({ ok: false, reason: expect.stringMatching(/^a defect of the printer: the module reads the name "q" before its declaration$/) as string });
  });

  it("COMPILE.MODULE.NAMES: a print under the gate of the tests gives the refusal of the printer, before the gate reads the text", () => {
    defect.lines = lost;
    expect(testPrint(PROGRAM, OPTIONS)).toMatchObject({ ok: false, reason: expect.stringContaining('the name "lost"') as string });
  });

  it("COMPILE.MODULE.NAMES: a module of a sheet has the check", () => {
    const columns = new Map([["y", PROGRAM]]);
    expect(emitSheetModule(columns, OPTIONS).ok).toBe(true);
    defect.lines = lost;
    expect(emitSheetModule(columns, OPTIONS)).toMatchObject({ ok: false, reason: expect.stringContaining('the name "lost"') as string });
  });

  it("COMPILE.MODULE.NAMES: a module with dispatch at run has the check", () => {
    expect(emitModule(PROGRAM, DISPATCH).ok).toBe(true);
    defect.decl = (lines) => lines.map((x) => x.replace("(r);", "(lost);"));
    expect(emitModule(PROGRAM, DISPATCH)).toMatchObject({ ok: false, reason: expect.stringContaining('the name "lost"') as string });
  });

  it("COMPILE.MODULE.NAMES: a name that the copy of an op reads from its host is not a defect of the printer", () => {
    // oxlint-disable-next-line typescript/no-implied-eval -- the test makes an op that reads a name outside itself.
    const read = new Function("outside", "return (a) => (a === 999 ? outside.k : a);") as (o: unknown) => (a: number) => number;
    const leaky = defineDomain({ name: "Leaky", is: isNumber, primitive: "number", ops: { peek: { fn: read({ k: 1 }), params: ["number"], returns: "number" } } }) as AnyDomain;
    const program = app("peek", ref("n"));
    for (const m of [emitModule(program, { ...OPTIONS, domains: [leaky] }), emitModule(program, { ...DISPATCH, domains: [leaky] })]) {
      expect(sourceOf(m)).toContain("outside.k");
      expect(run(sourceOf(m)).values).toStrictEqual([0, 2, -1]);
    }
  });
});

/** The forms that the printer writes. The quick part of the check finds each declaration in them. */
const KNOWN: Readonly<Record<string, string>> = {
  "a declaration with a value": 'const a = 1, b = [a, 1.5e3], c = { a, d: b, e: { f: a } }; let g; g = c.d["x\\"y"]; g;',
  "a pattern": "const l = []; const [p, [q]] = l, { r, s: t } = l; for (const [, u] of l) u; [p, q, r, t];",
  "a function before its declaration": "f(1); function f(x, y) { return g(x, y); } function g() { return f; }",
  "a read through a closure before the declaration": "const h = () => { return k; }; const k = 1; h();",
  "an arrow function with one parameter": "const a = x => x, b = (x) => (y) => x + y, c = (...z) => ({ z, w: z }); [a, b, c];",
  "an arrow function in an arrow function": "const a = (x) => [x].map((y) => { const z = x; return z + y; }); a;",
  "a loop with one statement": "let n = 0; for (let i = 0; i < 3; i++) for (const k in {}) if (i) n += i; else n -= k; n;",
  "a loop with a block": "for (let i = 0; i < 3; i++) { if (i > 1) { i++; } else { i--; } } for (;;) { break; }",
  "a loop with a try": "for (const i of [1]) try { i; } catch { i; } finally { i; }",
  "a label": "a: for (const i of [1]) { b: { if (i) continue a; break b; } }",
  "a catch with a name": "try { Math.abs(1); } catch (e) { throw e; }",
  "a template": "const a = 1; `b ${a} \\` $c ${a}`;",
  "a default that is a number": "const f = (a = 1) => a, { b = 2 } = {}; [f, b];",
  "a comment": "// b\nconst a = 1; /* c\n d */ a / 2 / a; [a][0] / a; (a) / 1; true / 1;",
  "a class with no body": "class A extends Error {} new A('b\\\\');",
  "an export": "function a() {} export { a as b }; export const c = 1; export class D extends Error {}",
  "the word of as a name": "const of = 1; for (const a of [of]) of + a;",
  "a regular expression": "const a = /^b'[/\\]]\\/c$/.test('d') && /e/gu; a;",
  "a method": "const a = { b(c) { return c; }, d(e, f) { return [e, f]; } }; a;",
  "a class with a method": "class A extends Error { constructor(b) { super(b); this.c = b; } d() { return A; } } new A(1);",
  "a property": "const a = {}; a.b.c(a?.d); a ? a.e : a;",
  "a name that hides a name": "const a = 1; { const a = 2; a; } a; const b = [a].map((a) => a), c = a; [b, c];",
};

/** The forms with a fault. */
const FAULTS: Readonly<Record<string, string>> = {
  "a name with no declaration": "const a = 1; a + b;",
  "a spread": "[...b];",
  "a value of an object": "({ a: b });",
  "a short key of an object": "({ b });",
  "a part of a template": "`${b}`;",
  "a name after its block": "{ const a = 1; } a;",
  "a name after its function": "const f = (x) => x; x;",
  "a name after a function with a block": "function f(x) { return x; } x;",
  "a name after a catch": "try { 1; } catch (e) { e; } e;",
  "a name after a loop": "for (const i of [1]) { i; } i;",
  "a name after a loop with one statement": "for (let i = 0; i < 1; i++) if (i) 1; else 2; i;",
  "a name after two loops": "for (const i of [1]) for (const k of [2]) k; i;",
  "a name after a block with a loop at its end": "{ for (const i of [1]) i } i;",
  "a name in the value of itself": "const a = 1, b = [b, a];",
  "a name in the value of an earlier name": "const a = [b], b = 1;",
  "a pattern in the value of itself": "const [a] = [a];",
  "a name in the head of its loop": "const f = () => { for (const i of g) i; }; f;",
  "a read before a declaration in one function": "const f = () => { a; const a = 1; }; f;",
  "a class before its declaration": "new A(); class A extends Error {}",
  "a name after a regular expression": "/a[/]b/g.test(c);",
  "a name after a method": "const a = { b(c) { return c; } }; c; a;",
  "a name of a call before a block": "const a = 1; b(a); { a; }",
  "a name on the line after a continue": "for (;;) { if (1) continue\na; }",
  "a name in the default of a parameter": "const f = (a = b) => a; f;",
  "a name in a template in a template": "`a ${`b ${c}`}`;",
  "a name after a text with a quote": "'a\\'b'; c;",
};

/** The forms that the quick part does not know. The parser decides them. */
const OTHER: Readonly<Record<string, string>> = {
  "a var": "var a = 1; a;",
  "a switch": "const a = 1; switch (a) { case 1: a; }",
  "a default of a parameter": "const b = 1, f = (a = b) => a; f;",
  "a template in a template": "const a = 1; `b ${`c ${[a].map((d) => { return d; })}`} e`;",
  "a call in a parameter": "const g = () => 1, f = ({ [g()]: a }) => a; f;",
  "a default in a pattern": "const b = 1, { a = b } = {}; a;",
  "a getter": "const a = { get b() { return 1; } }; a;",
  "a field of a class": "class A { b = 1; } new A();",
  "a label after two spaces": "a: for (;;) { break  a; }",
  "a letter that is not ASCII": "const é = 1; é;",
};

describe("the quick part of the check", () => {
  it.each(Object.entries(KNOWN))("COMPILE.MODULE.NAMES: %s has each declaration", (_form, text) => {
    expect(nameFaults(text)).toStrictEqual([]);
    expect(quickNames(text)).toBe(true);
    expect(nameFault(text, () => [])).toBeUndefined();
  });

  it.each(Object.entries(FAULTS))("COMPILE.MODULE.NAMES: the check finds the fault: %s", (_form, text) => {
    expect(nameFaults(text)).toHaveLength(1);
    expect(quickNames(text)).toBe(false);
    expect(nameFault(text, () => [])).toMatch(/^a defect of the printer: /);
  });

  it.each(Object.entries(OTHER))("COMPILE.MODULE.NAMES: the parser decides the form: %s", (_form, text) => {
    expect(quickNames(text)).toBe(false);
    expect(nameFault(text, () => [])).toBeUndefined();
  });

  it.each(["(", "{", "}", ")", "]", "`a", "'a", "export { a", "1, /a", "/a\n/", "const [a"])("COMPILE.MODULE.NAMES: the quick part is not sure about the text %s, which is not complete", (text) => {
    expect(quickNames(text)).toBe(false);
  });

  it("COMPILE.MODULE.NAMES: a module past the stack of the parser is not a refusal", () => {
    // The `var` starts the parser, and the parser does not have the stack for the brackets.
    expect(nameFault(`var a; ${"(".repeat(100_000)}a${")".repeat(100_000)};`, () => [])).toBeUndefined();
  });

  it("COMPILE.MODULE.NAMES: a text that does not parse is an exception, because the printer gives no such text", () => {
    expect(() => nameFault("const a = ; b;", () => [])).toThrow("Unexpected token");
  });

  it("COMPILE.MODULE.NAMES: the quick part finds each fault that the parser finds in a changed module", async () => {
    const source = sourceOf(emitModule(app("plus", app("sum", each(axes.all, PROGRAM)), PROGRAM), OPTIONS));
    const names = [...source.matchAll(/\b[A-Za-z_]\w*\b/g)].map((x) => ({ at: x.index, name: x[0] }));
    const word = constantFrom(...names);
    const faulty = (await sample(tuple(word, word), { numRuns: 400, seed: 1224 })).flatMap(([from, to]) => {
      const text = source.slice(0, from.at) + to.name + source.slice(from.at + from.name.length);
      try {
        return nameFaults(text).length > 0 ? [text] : [];
      } catch {
        // The change of a word of the language gives a text that does not parse.
        return [];
      }
    });
    expect(faulty.length).toBeGreaterThan(50);
    expect(faulty.filter((text) => quickNames(text))).toStrictEqual([]);
  });
});

/** The printer refuses a module with a fault of a name (COMPILE.MODULE.NAMES). The quick scan finds each fault that the parse finds. */
import { readdirSync, readFileSync } from "node:fs";
import { app, ref, type AnyDomain } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type * as Module from "./module.ts";
import { MODULE_GLOBALS } from "./module.ts";
import { faultsOfNames, NAME_FAULT, nameFaultReason, suspectName } from "./module-names.ts";
import { leaky } from "../test/leaky.ts";

// The setup of the tests turns a refusal into an error, so these tests read the printer without the setup.
const { emitModule, emitSheetModule } = await vi.importActual<typeof Module>("./module.ts");

const isKnown = (name: string): boolean => name in globalThis;
const PEEK = app("peek", ref("n"));
const optionsOf = (domain: AnyDomain, faults: "value" | "throw"): Module.ModuleOptions => ({ domains: [NumDomain, domain], schema: { fields: { n: "number" } }, faults });

const folder = new URL("./__golden__/", import.meta.url);
/** The printed modules of the golden files. */
const PRINTED: readonly (readonly [string, string])[] = readdirSync(folder)
  .map((file) => [file, readFileSync(new URL(file, folder), "utf8")] as const)
  .filter(([, text]) => text.includes("class VexContractError"));

/** The changes of a text that a defect of a printer can make. Each function changes the line `i`, with the line `j` or the name `name`. */
const DEFECTS: Readonly<Record<string, (lines: string[], i: number, j: number, name: string) => void>> = {
  "a declaration is lost": (lines, i) => {
    if (/^\s*(?:const|let) .*;$/.test(lines[i] ?? "")) lines.splice(i, 1);
  },
  "a name is another name": (lines, i, j, name) => {
    const words = lines[i]?.match(/\b[a-zA-Z]+\d+\b/g) ?? [];
    const word = words[j % Math.max(1, words.length)];
    if (word !== undefined) lines[i] = (lines[i] ?? "").replace(new RegExp(String.raw`\b${word}\b`), name);
  },
  "two statements change places": (lines, i, j) => {
    const a = lines[i] ?? "";
    const b = lines[j] ?? "";
    if (a.endsWith(";") && b.endsWith(";")) [lines[i], lines[j]] = [b, a];
  },
  "a parameter is lost": (lines, i) => {
    lines[i] = (lines[i] ?? "").replace(/\(\w+\d+\) =>/, "() =>");
  },
};

/** This function gives the faults of a text, or `undefined` for a text that is not a module. */
function faultsOf(text: string): readonly string[] | undefined {
  try {
    return faultsOfNames(text, isKnown);
  } catch {
    return undefined;
  }
}

describe("COMPILE.MODULE.NAMES: the printer refuses a module with a fault of a name", () => {
  it.each(["value", "throw"] as const)("COMPILE.MODULE.NAMES: a module of an op that reads a name outside itself gives the reason, with the faults %s", (faults) => {
    const reason: unknown = expect.stringMatching(/^the printed module has a fault of a name: line \d+: the name outside has no declaration$/);
    expect(emitModule(PEEK, optionsOf(leaky(), faults))).toStrictEqual({ ok: false, reason });
    expect(emitSheetModule(new Map([["c", PEEK]]), optionsOf(leaky(), faults))).toStrictEqual({ ok: false, reason });
  });

  it("COMPILE.MODULE.NAMES: an op can read a name of the host", () => {
    expect(emitModule(PEEK, optionsOf(leaky("structuredClone(a)"), "value"))).toMatchObject({ ok: true });
    expect(emitSheetModule(new Map([["c", PEEK]]), optionsOf(leaky("structuredClone(a)"), "value"))).toMatchObject({ ok: true });
  });

  it("COMPILE.MODULE.NAMES: a correct module needs no parse", () => {
    expect(PRINTED.length).toBeGreaterThan(20);
    expect(PRINTED.map(([file, text]) => [file, suspectName(text, (name) => MODULE_GLOBALS.has(name))]).filter(([, word]) => word !== undefined)).toStrictEqual([]);
  });

  it("COMPILE.MODULE.NAMES: the scan finds each fault that the parse finds", () => {
    let faulty = 0;
    fc.assert(
      fc.property(fc.constantFrom(...PRINTED), fc.constantFrom(...Object.entries(DEFECTS)), fc.nat(), fc.nat(), fc.nat(), ([, text], [, change], i, j, k) => {
        const lines = text.split("\n");
        const names = text.match(/\b[a-zA-Z]+\d+\b/g) ?? ["x1"];
        change(lines, i % lines.length, j % lines.length, names[k % names.length] ?? "x1");
        const changed = lines.join("\n");
        const faults = faultsOf(changed);
        if (faults === undefined || faults.length === 0) return;
        faulty++;
        expect(suspectName(changed, isKnown)).toBeDefined();
        expect(nameFaultReason(changed)).toBe(`${NAME_FAULT}: ${faults.join(", ")}`);
      }),
    );
    expect(faulty).toBeGreaterThan(0);
  });

  it("COMPILE.MODULE.NAMES: only the parse refuses, so a name that the scan does not know is not a fault", () => {
    const text = "const f = () => {\n  return g();\n};\nfunction g() { return 1; }\nconst x = /a/.test('a');";
    const careful = "{\n  f();\n}\nfunction f() {}";
    expect(nameFaultReason(text)).toBeUndefined();
    expect(suspectName(careful, isKnown)).toBe("f");
    expect(nameFaultReason(careful)).toBeUndefined();
  });

  it("COMPILE.MODULE.NAMES: a read in a function can come before the declaration of its block, and not of another block", () => {
    expect(suspectName("const f = () => {\n  return b;\n};\nconst b = 1;", isKnown)).toBeUndefined();
    expect(suspectName("const f = () => {\n  return b;\n};\nif (f) {\n  const b = 1;\n}", isKnown)).toBe("b");
    expect(suspectName("if (1) {\n  const f = () => {\n    return b;\n  };\n}\nif (2) {\n  const b = 1;\n}", isKnown)).toBe("b");
  });

  it("COMPILE.MODULE.NAMES: a line with the indent of another block needs the parse, because the scan reads the block from the indent", () => {
    const text = "if (1) {\n  const b = 1;\n}\n  isNaN(b);";
    expect(suspectName(text, isKnown)).toBe("isNaN(b);");
    expect(nameFaultReason(text)).toBe(`${NAME_FAULT}: line 4: the name b has no declaration`);
  });

  it("COMPILE.MODULE.NAMES: a text past the stack of the parser gives no reason", () => {
    const deep = `missing(${"(".repeat(200_000)}1${")".repeat(200_000)});`;
    expect(suspectName(deep, isKnown)).toBe("missing");
    expect(nameFaultReason(deep)).toBeUndefined();
  });

  it("COMPILE.MODULE.NAMES: a text that is not a module throws", () => {
    expect(() => nameFaultReason("missing(")).toThrow(SyntaxError);
  });
});

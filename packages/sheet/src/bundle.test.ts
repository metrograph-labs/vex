import { beforeAll, describe, expect, it } from "vitest";
import { buildSheet } from "../test/build.ts";
import { SHEET_RECORD } from "./index.ts";

describe("the build of the package", () => {
  let files: Awaited<ReturnType<typeof buildSheet>>;
  beforeAll(async () => {
    files = await buildSheet();
  }, 60_000);

  it("has one file for the page, with no import and no generated code, and it exports the mount function of the record", () => {
    expect([...files.keys()].toSorted()).toEqual(["procedures.js", "sheet.js"]);
    const sheet = files.get("sheet.js");
    expect(SHEET_RECORD.module.href.endsWith("/sheet.js")).toBe(true);
    expect(sheet?.exports).toContain(SHEET_RECORD.module.export);
    expect([...(sheet?.imports ?? []), ...(sheet?.dynamicImports ?? [])]).toEqual([]);
    // React is the largest thing that can come in by mistake. A strict content security policy refuses generated code.
    expect(Object.keys(sheet?.modules ?? {}).filter((id) => /\/react(-dom)?\//.test(id))).toEqual([]);
    expect(sheet?.code).not.toMatch(/\bnew Function\b|\beval\(/);
    // The component makes only expressions, so it does not hold the reader of documents and the check of the kernel (DOC.EXPR).
    expect(Object.keys(sheet?.modules ?? {}).filter((id) => id.endsWith("/core/src/document.ts") && (sheet?.modules[id]?.renderedLength ?? 0) > 0)).toEqual([]);
    // A build of 2026-12-24 had 204 kB before compression, and 64 kB with gzip.
    expect((sheet?.code.length ?? 0) / 1000).toBeLessThan(230);
  });

  it("reads the page file from the procedure, and does not copy it", () => {
    const procedures = files.get("procedures.js");
    expect(procedures?.imports.toSorted()).toEqual(["@mark1russell7/vex-sheet", "@procedures/client", "zod"]);
    expect(procedures?.code.length).toBeLessThan(4000);
  });
});

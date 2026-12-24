import { readFileSync } from "node:fs";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import { SHEET_RECORD } from "./record.ts";

describe("the build of the sheet component", () => {
  it("is one module with no import and no generated code, and it exports the mount function of the record", async () => {
    const out = await build({ configFile: new URL("../../vite.component.config.ts", import.meta.url).pathname, build: { write: false, sourcemap: false } });
    const chunks = [out].flat().flatMap((o) => ("output" in o ? o.output : [])).flatMap((c) => (c.type === "chunk" ? [c] : []));
    expect(chunks.map((c) => c.fileName)).toEqual(["sheet.js"]);
    const [chunk] = chunks;
    expect(SHEET_RECORD.module.href.endsWith("/sheet.js")).toBe(true);
    expect(chunk?.exports).toContain(SHEET_RECORD.module.export);
    expect([...(chunk?.imports ?? []), ...(chunk?.dynamicImports ?? [])]).toEqual([]);
    // React is the largest thing that can come in by mistake. A strict content security policy refuses generated code.
    expect(Object.keys(chunk?.modules ?? {}).filter((id) => /\/react(-dom)?\//.test(id))).toEqual([]);
    expect(chunk?.code).not.toMatch(/\bnew Function\b|\beval\(/);
    // The component makes only expressions, so it does not hold the reader of documents and the check of the kernel (DOC.EXPR).
    expect(Object.keys(chunk?.modules ?? {}).filter((id) => id.endsWith("/core/src/document.ts") && (chunk?.modules[id]?.renderedLength ?? 0) > 0)).toEqual([]);
    // A build of 2026-12-21 had 296 kB before compression, and 81 kB with gzip.
    expect((chunk?.code.length ?? 0) / 1000).toBeLessThan(340);
  }, 60_000);

  it("has a style for each class that the view gives to an element", () => {
    const view = readFileSync(new URL("view.ts", import.meta.url), "utf8");
    const styles = readFileSync(new URL("sheet.css", import.meta.url), "utf8");
    for (const name of ["vex-sheet", "vex-sheet-error", "vex-sheet-input", "vex-sheet-number", "vex-sheet-total", "vex-sheet-scroll"]) {
      expect(view).toContain(name);
      expect(styles).toMatch(new RegExp(`\\.${name}[ :,\\[]`));
    }
  });
});

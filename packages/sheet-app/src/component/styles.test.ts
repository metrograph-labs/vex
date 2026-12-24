import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the styles of the sheet component", () => {
  it("has a style for each class that the view gives to an element", () => {
    const view = readFileSync(new URL("view.ts", import.meta.url), "utf8");
    const styles = readFileSync(new URL("sheet.css", import.meta.url), "utf8");
    for (const name of ["vex-sheet", "vex-sheet-error", "vex-sheet-input", "vex-sheet-number", "vex-sheet-total", "vex-sheet-scroll"]) {
      expect(view).toContain(name);
      expect(styles).toMatch(new RegExp(`\\.${name}[ :,\\[]`));
    }
  });
});

/**
 * The browser check of the sheet component. It serves the build of the component as a host does: one module and one file
 * of styles, under a strict content security policy. It checks the parts that need a real browser: the focus, the
 * editor, the policy and the colors.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";

const at = (path: string): string => fileURLToPath(new URL(`../../sheet-app/${path}`, import.meta.url));
const HOST = "http://sheet.test";
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:";
/** The empty icon stops the request of Firefox for `/favicon.ico`, which the policy blocks with an error. */
const HTML = `<!doctype html><html lang="en"><head><title>A sheet</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/vex/sheet.css"></head><body><main id="host"></main><script type="module" src="/main.js"></script></body></html>`;
/** The code of the host. It keeps each event in the attribute `data-events` of its element. */
const MAIN = `
import { mountSheet } from "/shared/vex/sheet.js";
const el = document.getElementById("host");
const events = [];
const rowsOf = (n, price) => ({ rows: Array.from({ length: n }, (_, i) => ({ Item: "Part " + i, Qty: i, Price: price })) });
const columns = [{ name: "Item" }, { name: "Qty", total: "SUM(all.Qty)" }, { name: "Price" }, { name: "Cost", formula: "Qty * Price", total: "SUM(all.Cost)" }, { name: "Bad", formula: "Qty *" }];
const search = new URL(location.href).searchParams;
const theme = search.get("theme");
const sheet = mountSheet(el, { props: { label: "Order", columns }, rows: rowsOf(Number(search.get("rows")), 2), theme, emit: (_name, change) => { events.push(change); el.dataset.events = JSON.stringify(events); } });
addEventListener("host-update", () => sheet.update(rowsOf(1001, 3)));
el.dataset.ready = "yes";
`;

let code = "";
test.beforeAll(async () => {
  const out = await build({ configFile: at("vite.component.config.ts"), build: { write: false, sourcemap: false } });
  code = [out].flat().flatMap((o) => ("output" in o ? o.output : [])).flatMap((c) => (c.type === "chunk" ? [c.code] : [])).join("\n");
});

/** This function opens a page with one sheet, and gives the problems that the browser reports. */
async function openSheet(page: Page, theme: "light" | "dark", rows = 1000): Promise<readonly string[]> {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => (m.type() === "error" ? problems.push(m.text()) : undefined));
  const files: Readonly<Record<string, readonly [string, string]>> = {
    "/": [HTML, "text/html"],
    "/main.js": [MAIN, "text/javascript"],
    "/shared/vex/sheet.js": [code, "text/javascript"],
    "/shared/vex/sheet.css": [readFileSync(at("src/component/sheet.css"), "utf8"), "text/css"],
  };
  await page.route(`${HOST}/**`, async (route) => {
    const [body, contentType] = files[new URL(route.request().url()).pathname] ?? ["", "text/plain"];
    await route.fulfill({ body, contentType, headers: { "content-security-policy": POLICY } });
  });
  await page.goto(`${HOST}/?theme=${theme}&rows=${rows}`);
  await expect(page.locator("#host[data-ready]")).toHaveCount(1);
  return problems;
}

test("a person edits a cell of a sheet with 1,000 rows, and each changed cell gives an event", async ({ page }) => {
  const problems = await openSheet(page, "light");
  const row = page.locator(".vex-sheet-row").nth(2).locator("td");
  const editor = page.locator(".vex-sheet-input");
  await expect(page.locator(".vex-sheet-row")).toHaveCount(1000);
  await row.nth(1).click();
  await expect(row.nth(1)).toBeFocused();
  await expect(editor).toHaveCount(0);
  await row.nth(1).click();
  await expect(editor).toBeFocused();
  await editor.fill("50");
  await editor.press("Enter");
  await expect(row.nth(3)).toHaveText("100");
  await expect(page.locator(".vex-sheet-row").nth(3).locator("td").nth(1)).toBeFocused();
  await expect(page.locator("#host")).toHaveAttribute(
    "data-events",
    JSON.stringify([
      { row: 2, column: "Qty", cause: "edit", value: 50 },
      { row: 2, column: "Cost", cause: "formula", value: 100 },
      { row: null, column: "Qty", cause: "formula", value: 499_548 },
      { row: null, column: "Cost", cause: "formula", value: 999_096 },
    ]),
  );
  // A click on another cell writes the text of an open editor.
  await page.keyboard.press("7");
  await expect(editor).toHaveValue("7");
  await row.nth(0).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".vex-sheet-row").nth(3).locator("td").nth(3)).toHaveText("14");
  expect(problems).toEqual([]);
});

test("new rows keep the focus, and a wrong formula shows its error", async ({ page }) => {
  const problems = await openSheet(page, "light");
  const bad = page.locator(".vex-sheet-row").nth(4).locator("td").nth(4);
  await bad.click();
  await page.evaluate(() => dispatchEvent(new Event("host-update")));
  await expect(page.locator(".vex-sheet-row")).toHaveCount(1001);
  await expect(page.locator(".vex-sheet-row").nth(4).locator("td").nth(3)).toHaveText("12");
  await expect(bad).toBeFocused();
  await expect(bad).toHaveText("#VALUE!");
  await expect(page.locator(".vex-sheet-note")).toContainText('the formula of "Bad" has an error');
  expect(problems).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`the sheet has no WCAG 2.1 AA violation in the ${theme} theme`, async ({ page }) => {
    await openSheet(page, theme, 20);
    await page.locator(".vex-sheet-row").nth(1).locator("td").nth(1).click();
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);
  });
}

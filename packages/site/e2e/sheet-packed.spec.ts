/**
 * The browser check of the packed sheet package. A page with no bundler loads the two files from the installed tarball,
 * not from the source. So a wrong list of files, a wrong export or an import that stays in the module fails here.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const HOST = "http://packed.test";
const NAME = "@mark1russell7/vex-sheet";

interface Installed {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly exports: { readonly ".": { readonly default: string }; readonly "./sheet.css": string };
}

const HTML = `<!doctype html><html lang="en"><head><title>A packed sheet</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/sheet.css"></head><body><main id="host"></main><script type="module" src="/main.js"></script></body></html>`;
/** The code of the host. It keeps the name and the data of each event in the attribute `data-events` of its element. */
const MAIN = `
import { mountSheet } from "/sheet.js";
const el = document.getElementById("host");
const events = [];
mountSheet(el, {
  props: { columns: [{ name: "Qty" }, { name: "Price" }, { name: "Cost", formula: "Qty * Price", total: "SUM(all.Cost)" }] },
  rows: { rows: [{ Qty: 2, Price: 40 }, { Qty: 5, Price: 6 }, { Qty: 4, Price: 12 }] },
  theme: "light",
  emit: (event, change) => { events.push([event, change]); el.dataset.events = JSON.stringify(events); },
});
`;

test("a page with no bundler mounts a sheet of 3 rows from the packed package, and an edit gives the event change", async ({ page }) => {
  const folder = join(process.env["VEX_SHEET_INSTALL"] ?? "", "node_modules", NAME);
  const installed = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Installed;
  // The exports of the tarball name the built files. The exports of the workspace name the source.
  expect(installed.exports["."].default).toBe("./build/sheet.js");
  expect(installed.exports["./sheet.css"]).toBe("./build/sheet.css");
  expect(installed.dependencies ?? {}).toEqual({});

  const files: Readonly<Record<string, readonly [string, string]>> = {
    "/": [HTML, "text/html"],
    "/main.js": [MAIN, "text/javascript"],
    "/sheet.js": [readFileSync(join(folder, installed.exports["."].default), "utf8"), "text/javascript"],
    "/sheet.css": [readFileSync(join(folder, installed.exports["./sheet.css"]), "utf8"), "text/css"],
  };
  const problems: string[] = [];
  const requests = new Set<string>();
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => (m.type() === "error" ? problems.push(m.text()) : undefined));
  await page.route(`${HOST}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    requests.add(pathname);
    const [body, contentType] = files[pathname] ?? ["", "text/plain"];
    await route.fulfill({ status: files[pathname] === undefined ? 404 : 200, body, contentType });
  });
  await page.goto(`${HOST}/`);

  const rows = page.locator(".vex-sheet-row");
  const edited = rows.nth(1).locator("td");
  await expect(rows).toHaveCount(3);
  await expect(edited.nth(2)).toHaveText("30");
  await edited.nth(0).click();
  await edited.nth(0).click();
  await page.locator(".vex-sheet-input").fill("10");
  await page.locator(".vex-sheet-input").press("Enter");
  await expect(edited.nth(2)).toHaveText("60");
  await expect(page.locator("#host")).toHaveAttribute(
    "data-events",
    JSON.stringify([
      ["change", { row: 1, column: "Qty", cause: "edit", value: 10 }],
      ["change", { row: 1, column: "Cost", cause: "formula", value: 60 }],
      ["change", { row: null, column: "Cost", cause: "formula", value: 188 }],
    ]),
  );
  // The page asked for the two files of the package and for no other file, and the styles are active.
  expect([...requests].toSorted()).toEqual(["/", "/main.js", "/sheet.css", "/sheet.js"]);
  expect(await page.evaluate(() => [...document.styleSheets].some((s) => s.href?.endsWith("/sheet.css") === true && s.cssRules.length > 0))).toBe(true);
  expect(problems).toEqual([]);
});

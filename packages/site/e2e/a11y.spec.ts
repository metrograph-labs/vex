/**
 * The accessibility check. axe-core examines each page of the built site with the rules of WCAG 2.1 AA. It examines
 * the light theme and the dark theme. The list of pages comes from `dist`, so each new page joins the check.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { routes } from "./routes.ts";

/** The result of one axe-core check. */
type Result = Awaited<ReturnType<AxeBuilder["analyze"]>>;

/**
 * The findings that the check accepts. Each entry accepts one rule on one element only, and it gives its reason and end.
 */
const accepted: readonly { readonly rule: string; readonly target: string; readonly reason: string }[] = [
  {
    rule: "label-content-name-mismatch",
    target: 'button[data-open-modal=""]',
    // Starlight closed withastro/starlight#4260 as not planned. Remove this entry when Starlight or axe-core changes.
    reason: "The shortcut hint of the Starlight search button is not a part of its label. aria-keyshortcuts gives the hint.",
  },
];

/** This function gives one line for each rule with a violation: the count of elements and the first 3. It ignores the accepted findings. */
function found(result: Result): string[] {
  return result.violations.flatMap((violation) => {
    const targets = violation.nodes
      .map((node) => node.target.join(" "))
      .filter((target) => !accepted.some((entry) => entry.rule === violation.id && entry.target === target));
    return targets.length === 0 ? [] : [`${violation.impact ?? ""} ${violation.id} (${targets.length}): ${targets.slice(0, 3).join(" | ")}`];
  });
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    for (const route of routes()) {
      test(`the page /${route} has no WCAG 2.1 AA violation`, async ({ page }) => {
        await page.goto(`./${route}`);
        await page.waitForLoadState("networkidle");
        const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(found(result)).toEqual([]);
      });
    }
    // The chart and the mark of a cell with its own formula show only in some examples, so the check opens them too.
    for (const example of ["prey", "ball", "loan", "grid", "orders"]) {
      test(`the example ${example} of the app has no WCAG 2.1 AA violation`, async ({ page }) => {
        await page.goto(`./app/#example=${example}`);
        await expect(page.getByRole("treegrid")).toBeVisible();
        await expect(page.getByRole("contentinfo")).toContainText("Opened the example");
        // The code of the chart loads with the first document that has a chart.
        await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
        const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(found(result)).toEqual([]);
      });
    }
  });
}

// A code block scrolls when its lines are wider than the page, and the width depends on the fonts of the system.
// Thus each code block takes the keyboard focus on each system, and the check does not depend on the fonts.
test("each code block of the docs takes the keyboard focus", async ({ page }) => {
  await page.goto("./learn/sheets/");
  const blocks = page.locator(".expressive-code pre");
  expect(await blocks.count()).toBeGreaterThan(0);
  for (const tabindex of await blocks.evaluateAll((all) => all.map((p) => p.getAttribute("tabindex")))) expect(tabindex).toBe("0");
});

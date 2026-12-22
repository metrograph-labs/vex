/**
 * The tests of the checks of the links of the docs. On 2026-12-01, a night failed on 8 links to github.com. Each answer was
 * a 503: the server was busy, and no link was broken.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorsOf, brokenOwnLinks, linkOutcome } from "./link-report.ts";
import { repoRoot } from "./repo-root.ts";

/** This function gives a report of lychee with the failed links `lines`. */
const report = (lines: readonly string[], counts: { readonly total?: number; readonly errors?: number; readonly timeouts?: number } = {}): string => `# Summary

| Status         | Count |
|----------------|-------|
| 🔍 Total       | ${String(counts.total ?? 100)}   |
| ✅ Successful  | 90    |
| ⏳ Timeouts    | ${String(counts.timeouts ?? 0)}     |
| 🔀 Redirected  | 3     |
| 👻 Excluded    | 1     |
| ❓ Unknown     | 0     |
| 🚫 Errors      | ${String(counts.errors ?? lines.length)}     |

## Errors per input

### Errors in README.md

${lines.join("\n")}
`;
const BUSY = '* [503] <https://github.com/tc39/ecma262/blob/main/README.md> | Rejected status code (this depends on your "accept" configuration): Service Unavailable';
const GONE = '* [404] <https://example.com/gone> | Rejected status code (this depends on your "accept" configuration): Not Found';

describe("the outcome of the nightly check of the web links", () => {
  it("counts a 503 as no read, and a 404 as a broken link", () => {
    expect(linkOutcome(report([BUSY, GONE]))).toStrictEqual({
      broken: [{ status: "404", url: "https://example.com/gone" }],
      noRead: [{ status: "503", url: "https://github.com/tc39/ecma262/blob/main/README.md" }],
    });
  });

  it("counts a 410 as broken, and a time-out and a fault of the network as no read", () => {
    const outcome = linkOutcome(report(["* [410] <https://a.example/>", "* [TIMEOUT] <https://b.example/> | Timeout", "* [ERROR] <https://c.example/> | Network error"], { errors: 2, timeouts: 1 }));
    expect(outcome.broken.map((l) => l.status)).toStrictEqual(["410"]);
    expect(outcome.noRead.map((l) => l.status)).toStrictEqual(["TIMEOUT", "ERROR"]);
    expect(outcome.fault).toBeUndefined();
  });

  it("accepts a report with no failed link", () => {
    expect(linkOutcome(report([]))).toStrictEqual({ broken: [], noRead: [] });
  });

  it("gives a fault when the report is not a check of the links", () => {
    expect(linkOutcome("").fault).toBe("the report has no summary table");
    expect(linkOutcome(report([BUSY], { errors: 3 })).fault).toBe("the report counts 3 failed links, and it lists 1");
    expect(linkOutcome(report([BUSY], { total: 2 })).fault).toBe("1 of 2 links gave no read");
  });
});

describe("the links to the pages of this repository", () => {
  const root = repoRoot();

  it("finds a link to no file and a link to no heading", () => {
    const own = "https://github.com/metrograph-labs/vex/blob/main";
    expect(brokenOwnLinks(root, `[a](${own}/LICENSE) [b](${own}/no-such-file.md) [c](${own}/README.md#no-such-heading)`)).toStrictEqual([
      `${own}/no-such-file.md: no file no-such-file.md`,
      `${own}/README.md#no-such-heading: no heading #no-such-heading`,
    ]);
  });

  it("makes the anchors of GitHub: no punctuation, a number for an equal heading, and no heading of a code block", () => {
    expect([...anchorsOf("# 4.1 Documents\n\n## `a_b` and [c](d)\n\n```sh\n# no heading\n```\n\n## Same\n\n## Same\n")]).toStrictEqual(["41-documents", "a_b-and-c", "same", "same-1"]);
  });

  it("finds each file and each heading that the docs link to", () => {
    const inFolder = (dir: string): readonly string[] =>
      readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
        .filter((f) => /\.mdx?$/u.test(f) && !f.includes("node_modules"))
        .map((f) => join(root, dir, f));
    const files = [join(root, "README.md"), ...["spec", "docs", "packages/site/src/content", "plugins"].flatMap(inFolder), ...readdirSync(join(root, "packages")).flatMap((p) => readdirSync(join(root, "packages", p)).filter((f) => f === "README.md").map((f) => join(root, "packages", p, f)))];
    const texts = files.map((f) => [relative(root, f), readFileSync(f, "utf8")] as const);
    // The docs have such links, so an empty list of faults is a check.
    const own = texts.flatMap(([, text]) => [...text.matchAll(/https:\/\/[^\s)>"`]+/gu)].map(([url]) => new URL(url))).filter((url) => url.host === "github.com" && url.pathname.startsWith("/metrograph-labs/vex/blob/main/"));
    expect(own.length).toBeGreaterThan(0);
    expect(texts.flatMap(([f, text]) => brokenOwnLinks(root, text).map((fault) => `${f}: ${fault}`))).toStrictEqual([]);
  });
});

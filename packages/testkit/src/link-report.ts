/**
 * The two checks of the links of the docs. No other package imports this file.
 *
 * - `linkOutcome` reads the report of lychee, which checks the web links each night. Only an answer 404 or 410 is a
 *   broken link. A busy server (503), a time-out and a fault of the network are no read: they tell nothing about the link.
 * - `brokenOwnLinks` checks the links to the pages of this repository on github.com against the files, with no network.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** One link that did not pass in the report of lychee. */
export interface FailedLink {
  readonly url: string;
  /** The status of the report: a code such as `404`, or a word such as `TIMEOUT` or `ERROR`. */
  readonly status: string;
}

/** The outcome of a report of lychee. */
export interface LinkOutcome {
  /** The links with the answer 404 or 410. */
  readonly broken: readonly FailedLink[];
  /** The links with no answer about the page. */
  readonly noRead: readonly FailedLink[];
  /** The reason that the report is not a check of the links, or undefined. */
  readonly fault?: string;
}

/** The answers that tell that a page does not exist. */
const GONE: ReadonlySet<string> = new Set(["404", "410"]);

/** This function gives one count of the summary table of the report, or undefined. */
function countOf(report: string, name: string): number | undefined {
  const cell = new RegExp(`^\\|[^|]*\\b${name}\\b[^|]*\\|\\s*(\\d+)\\s*\\|`, "mu").exec(report)?.[1];
  return cell === undefined ? undefined : Number(cell);
}

/**
 * This function reads the markdown report of lychee. The report is not a check when it has no summary table, when its list
 * has fewer links than its table counts, or when half of the links or more gave no read (then the runner had no network).
 */
export function linkOutcome(report: string): LinkOutcome {
  const [total, errors, timeouts] = [countOf(report, "Total"), countOf(report, "Errors"), countOf(report, "Timeouts")];
  if (total === undefined || errors === undefined || timeouts === undefined) return { broken: [], noRead: [], fault: "the report has no summary table" };
  const failed = [...report.matchAll(/^\s*[*-] \[([^\]]+)\] <?([^\s>|]+)>?/gmu)].map((m): FailedLink => ({ status: m[1] ?? "", url: m[2] ?? "" }));
  const broken = failed.filter((l) => GONE.has(l.status));
  const noRead = failed.filter((l) => !GONE.has(l.status));
  const fault =
    failed.length < errors + timeouts
      ? `the report counts ${String(errors + timeouts)} failed links, and it lists ${String(failed.length)}`
      : noRead.length * 2 >= total
        ? `${String(noRead.length)} of ${String(total)} links gave no read`
        : undefined;
  return { broken, noRead, ...(fault === undefined ? {} : { fault }) };
}

/** The start of a link to a page of the branch main of this repository. */
const OWN = /https:\/\/github\.com\/(?:metrograph-labs|mark1russell7)\/vex\/(?:blob|tree|raw)\/main\/([^\s)>"'`\]]*)/gu;

/** This function gives the anchor that GitHub makes from the text of a heading. */
function anchorOf(heading: string): string {
  return heading
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
    .replaceAll(/\s/gu, "-");
}

/** This function gives the anchors of the headings of a Markdown text. An equal heading gets a number, as on GitHub. */
export function anchorsOf(markdown: string): ReadonlySet<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const m of markdown.replaceAll(/^```[\s\S]*?^```/gmu, "").matchAll(/^#{1,6} +(.+?)(?: +#+)?$/gmu)) {
    const anchor = anchorOf(m[1] ?? "");
    const n = seen.get(anchor) ?? 0;
    seen.set(anchor, n + 1);
    anchors.add(n === 0 ? anchor : `${anchor}-${String(n)}`);
  }
  return anchors;
}

/** This function gives each link of a text to a page of this repository that finds no file, or no heading of a Markdown file. */
export function brokenOwnLinks(root: string, text: string): readonly string[] {
  return [...text.matchAll(OWN)].flatMap(([url, target = ""]) => {
    const [path = "", anchor] = target.replace(/[.,;:]+$/u, "").split("#");
    const file = join(root, decodeURIComponent(path));
    if (!existsSync(file)) return [`${url}: no file ${path}`];
    if (anchor === undefined || !path.endsWith(".md") || anchorsOf(readFileSync(file, "utf8")).has(anchor)) return [];
    return [`${url}: no heading #${anchor}`];
  });
}

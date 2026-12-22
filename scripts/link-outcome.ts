/**
 * This script reads the report of lychee and gives the result of the nightly job of the links. Only an answer 404 or 410
 * fails the job. A link with no read (503, a time-out, a fault of the network) is a warning, because it tells nothing about
 * the page. The job also fails when the report is not a check: no summary, or no read of half of the links.
 * Start: node scripts/link-outcome.ts <the report>
 */
import { readFileSync } from "node:fs";
import process from "node:process";
import { linkOutcome } from "../packages/testkit/src/link-report.ts";

const path = process.argv[2];
if (path === undefined) throw new Error("link-outcome: the path of the report is necessary.");
const { broken, noRead, fault } = linkOutcome(readFileSync(path, "utf8"));
console.info(`links: ${String(broken.length)} broken, ${String(noRead.length)} with no read`);
for (const l of noRead) console.info(`::warning::no read of ${l.url} (${l.status})`);
for (const l of broken) console.info(`::error::broken link ${l.url} (${l.status})`);
if (fault !== undefined) console.info(`::error::${fault}`);
process.exit(broken.length > 0 || fault !== undefined ? 1 : 0);

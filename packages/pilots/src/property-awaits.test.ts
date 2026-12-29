import { join } from "node:path";
import { unawaitedProperties } from "@mark1russell7/rigor-testkit/awaits";
import { expect, it } from "vitest";

/** The count of the calls that run a property in the packages. A change that adds a property can raise it, and a change that removes one lowers it. */
const FLOOR = 281;

/**
 * The functions that an object holds, by the file and the text of the line. The check does not find the callers of such a
 * function, so a person read them, and each caller waits. Each other lost promise of these files stays a finding.
 */
const HELD: Readonly<Record<string, string>> = {
  // `measureShare`, the rows of the share record and the test of the tiers wait for each case
  "pilots/src/fallback-cases.ts": "run: async (m) => {",
  // The page starts the hunt on a click and shows its steps. It is not a test
  "site/src/components/LawArena.tsx": "void hunt(Math.floor(Math.random() * 1e9)).then((s) => {",
  // The member `check` of a law for a caller of the package. `checkLaws` does not use it
  "testkit/src/laws.ts": "return claimsOf(domain, opts).map((claim) => ({ name: claim.name, check: (numRuns: number): Promise<LawResult> => checkClaim(claim, numRuns) }));",
};

it("code waits for each property test of the packages", () => {
  // The golden files are texts that the compiler prints, and some of them are not modules
  const { calls, lost } = unawaitedProperties(join(import.meta.dirname, "../.."), { ignore: ["**/__golden__/**"] });
  expect(lost.filter(({ file, text }) => HELD[file] !== text)).toEqual([]);
  expect([...new Set(lost.map(({ file }) => file))].toSorted()).toEqual(Object.keys(HELD));
  expect(calls).toBeGreaterThanOrEqual(FLOOR);
});

/**
 * The timed gates that a pull request needs. The job `changes` of `.github/workflows/gates.yml` starts this script on the
 * merge commit. `gate-walk.ts` holds the rules.
 *
 * - `node scripts/gate-plan.ts [base] [head]` compares two commits: without them, the merge commit and its first parent. It
 *   writes the output `gates` of the step, and a table with the reason of each gate.
 * - `node scripts/gate-plan.ts --list` writes the inputs of each gate.
 *
 * The variable `LOCK_READER` names the file of `@mark1russell7/package-id/lockfile`.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inputsOf, planBetween, planTable, type LockReader, type Table } from "./gate-walk.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The gates of this repository. */
export const TABLE: Table = {
  gates: [
    { id: "speed", workflow: ".github/workflows/speed-gate.yml" },
    // The two steps of the job `modules` that show that its gate can fail.
    { id: "catch", workflow: ".github/workflows/speed-gate.yml", within: ["packages/core/bench/measure.ts", "packages/pilots/bench/module-cost"] },
    { id: "growth", workflow: ".github/workflows/growth-gates.yml" },
    { id: "places", workflow: ".github/workflows/places-gate.yml" },
    {
      id: "names",
      workflow: ".github/workflows/name-run.yml",
      entries: ["packages/compiler/vitest.config.ts", "packages/compiler/src/module.test.ts", "packages/compiler/src/scope-key.test.ts"],
    },
    // The flip shows that each gate can fail. It starts for a change of a gate, and not for a change of the measured code.
    {
      id: "flip",
      workflow: ".github/workflows/gate-flip.yml",
      // The flips start Vitest in the root and in the package testkit, and Vitest finds these files.
      entries: ["scripts/workflow-gate.ts", "vitest.config.ts", "packages/testkit/test/budget-flip/flip.config.ts", "packages/testkit/test/budget-flip/budget.flip.ts"],
      within: ["packages/core/bench/", "packages/compiler/bench/", "packages/compiler/test/growth", "packages/pilots/scripts/", "packages/testkit/src/fc-", "packages/testkit/src/workflow-faults.ts", "packages/testkit/test/", "scripts/", "vitest.config.ts"],
      lock: false,
    },
    // The dry run starts for a change of the lane (LANE.DRYRUN). The nightly and the weekly run read the sources.
    {
      id: "lane",
      workflow: ".github/workflows/lane-dry-run.yml",
      // Vitest and the shared lane find these files.
      entries: ["core", "domains", "testkit", "compiler"].map((name) => `tools/lane/vitest.${name}.config.ts`),
      within: ["tools/lane/"],
      files: ["mutation.json", "mutation-costs.json", "tools/lane/package.json", "packages/compiler/test/module-fault.setup.ts"],
      // A new version of these tools can write other copies, parts or settings, or fail the first test run.
      tools: ["@mark1russell7/rigor-mutation", "@stryker-mutator/core", "@stryker-mutator/vitest-runner"],
      lock: false,
    },
  ],
  plan: [".github/workflows/gates.yml", "scripts/gate-plan.ts", "scripts/gate-walk.ts"],
  known: [
    // Text, tests, the site, the plugin and the other workflows. No gate loads them.
    /\.md$/,
    /\.test\.ts$/,
    /^(?:docs|notes|spec|plugins|\.changeset|\.claude-plugin|\.github)\//,
    // The code and the data of the packages. The walk and the names in the programs give the gates that read them.
    /^packages\/[\w-]+\/(?:src|bench|scripts|test|corpus|e2e|public)\//,
    /^packages\/pilots\/share-record\.json$/,
    /^(?:scripts|tools\/lane)\/[\w-]+\.(?:ts|mjs|json)$/,
    // The settings of the tools. The lock file holds the packages.
    /^(?:packages\/[\w-]+\/|tools\/lane\/)?(?:package\.json|LICENSE|\.gitignore|tsconfig[\w.]*\.json|(?:vite|vitest|tsdown|astro|playwright)[\w.]*\.config\.(?:ts|mjs))$/,
    /^mutation(?:-costs|-disables|-test-counts)?\.json$/,
    /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|ste\.config\.json|\.oxlintrc\.json|\.gitattributes)$/,
  ],
  // Each of these files loads a file by a computed path, or holds the text of a test with an import.
  opaque: {
    "packages/compiler/src/module.test.ts": 1,
    "packages/pilots/bench/shape-speed.ts": 1,
    "scripts/load-run-flip.ts": 1,
    "tools/lane/vitest.config.ts": 1,
  },
  // Each job starts the check of the workflows first. A list of the lane names test files that it does not start.
  aside: [/^scripts\/workflow-gate\.ts$/, /\.test\.ts$/],
};

/** This function starts the script. */
async function main(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<void> {
  if (args.includes("--list")) {
    for (const gate of TABLE.gates) {
      const { files, npm } = inputsOf(ROOT, gate, TABLE);
      const packages = [...npm].map(([folder, names]) => `  packages of ${folder}: ${names.join(" ")}`);
      process.stdout.write(`${[gate.id, ...files.map((file) => `  ${file}`), ...packages].join("\n")}\n`);
    }
    return;
  }
  const { LOCK_READER: file, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary } = env;
  const reader = file !== undefined && existsSync(file) ? ((await import(pathToFileURL(file).href)) as LockReader) : undefined;
  const git = (...call: readonly string[]): string => execFileSync("git", call, { cwd: ROOT, encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "pipe"] });
  const plan = planBetween(git, ROOT, TABLE, args[0] ?? "HEAD^1", args[1] ?? "HEAD", reader);
  process.stdout.write(`${planTable(plan)}\n`);
  if (summary) appendFileSync(summary, `${planTable(plan)}\n`);
  if (output) appendFileSync(output, `gates=${[...plan].flatMap(([id, reason]) => (reason === undefined ? [] : [id])).join(" ")}\n`);
}

if (import.meta.main) await main(process.argv.slice(2), process.env);

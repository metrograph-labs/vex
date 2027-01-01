import { fileURLToPath } from "node:url";
import { defineConfig, type ViteUserConfig } from "vitest/config";
import { laneFileOf, laneRoot, laneTests, testsOf } from "./entries.ts";
import { goldenFaults } from "./golden.ts";

// Stryker runs this folder in a copy (.stryker-tmp/sandbox-*), so the paths come from the folder of this file.
const folder = fileURLToPath(new URL(".", import.meta.url));
const root = laneRoot();

// Stryker loads this file in its copy, so this check reads the golden files that the tests read (LANE.GOLDEN).
const golden = goldenFaults(root, folder);
if (golden.length > 0) {
  throw new Error(`These golden files of the lane do not have the bytes of the repository. A changed file can be an entry of \`mutate\`, which Stryker prints again. For an old copy, start \`rigor-mutation load-check\` (LANE.GOLDEN):\n${golden.join("\n")}`);
}

/**
 * This function gives the configuration of the tests of the lane, run by the Vitest of the repository. With the name of a
 * package, the configuration has only the test files that reach a mutated file of that package (`testsOf` of entries.ts).
 */
export function laneConfig(name?: string): ViteUserConfig {
  const fileOf = laneFileOf(root, folder);
  return defineConfig({
    plugins: [
      {
        // This plugin gives each entry of the four packages (for example "@mark1russell7/vex/query") as the copy that
        // Stryker mutates. A test that prints a module gets the plain copy of the domains (LANE.PLAIN).
        name: "vex-entries",
        enforce: "pre",
        resolveId: (source, importer) => fileOf(source, importer ?? folder) ?? null,
      },
    ],
    resolve: {
      // The alias makes "vitest" one copy.
      alias: { vitest: fileURLToPath(import.meta.resolve("vitest")) },
    },
    test: {
      include: name === undefined ? laneTests(folder) : testsOf(root, folder, name),
      // A mutant dies at the first failure of a property. The search of a smaller counterexample only costs time (LANE.FIRST).
      env: { FC_END_ON_FAILURE: "1" },
      // Vitest 5 follows the imports of a setup file. If one of them reaches a mutated file, each mutant starts each test
      // file. So the setup of the testkit comes from the copy that Stryker does not mutate (LANE.FILES).
      setupFiles: ["./testkit/src/fc-setup.ts", "./work/test/module-fault.setup.ts"],
      // The counters of Stryker make a property test slower. The P17 tests of 1500 runs passed the limit of 5 s on 11-04.
      testTimeout: 60_000,
    },
  });
}

/** All the test files of the lane, for a check that each of them loads. */
export default laneConfig();

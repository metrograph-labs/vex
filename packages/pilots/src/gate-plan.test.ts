import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TABLE } from "../../../scripts/gate-plan.ts";
import { inputsOfEach, planOf, type Inputs } from "../../../scripts/gate-walk.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const IDS = TABLE.gates.map(({ id }) => id);
const inputs = inputsOfEach(ROOT, TABLE);

/** This function gives the gates that a change starts. */
function started(changed: readonly string[], lock: (npm: Inputs["npm"]) => string | undefined = () => undefined): string[] {
  return [...planOf(TABLE, inputs, changed, lock)].flatMap(([id, reason]) => (reason === undefined ? [] : [id]));
}

/** This function gives a reader of the lock file that finds a new version of one package. */
function uses(folder: string, name: string): (npm: Inputs["npm"]) => string | undefined {
  return (npm) => (npm.get(folder)?.includes(name) === true ? name : undefined);
}

describe("the gates that a change starts", () => {
  it("come from a walk that does not fail", () => {
    expect(inputs.filter((found) => typeof found === "string")).toEqual([]);
  });

  it.each([
    ["speed", ["packages/core/bench/gate.ts", "packages/core/src/evaluate.ts", "packages/compiler/bench/gate-processes.ts", "packages/pilots/src/ireko-grid.ts"]],
    ["catch", ["packages/core/bench/measure.ts", "packages/pilots/bench/module-cost.ts", "packages/pilots/bench/module-cost-limits.ts"]],
    ["growth", ["packages/compiler/src/module.ts", "packages/compiler/test/growth.ts"]],
    ["places", ["packages/compiler/src/unshared.ts"]],
    ["names", ["scripts/name-run.ts", "packages/compiler/src/module.test.ts", "packages/compiler/src/scope-key.test.ts", "packages/testkit/src/fc-setup.ts"]],
    ["flip", ["scripts/gate-flip.ts", "scripts/load-run-flip.ts", "packages/core/bench/fault.ts", "packages/testkit/test/budget-flip/budget.flip.ts"]],
    ["lane", ["mutation.json", "mutation-costs.json", "tools/lane/entries.ts", "tools/lane/vitest.core.config.ts", "tools/lane/package.json"]],
  ])("start %s for its workflow, its programs and their imports", (id, files) => {
    const workflow = TABLE.gates.find((gate) => gate.id === id)?.workflow ?? "";
    expect([workflow, ...files].filter((file) => !started([file]).includes(id))).toEqual([]);
  });

  it("start the lane for each setup file of its tests", () => {
    const setups = readdirSync(`${ROOT}packages/compiler/test`).flatMap((name) => (name.endsWith(".setup.ts") ? [`packages/compiler/test/${name}`] : []));
    expect(setups).not.toEqual([]);
    expect(setups.filter((file) => !started([file]).includes("lane"))).toEqual([]);
  });

  it("are none for a file that no gate loads", () => {
    expect(started(["README.md", "docs/COMPILER.md", ".changeset/a.md", ".github/workflows/ci.yml", "packages/core/src/evaluate.test.ts", "packages/core/src/__golden__/life.json"])).toEqual([]);
  });

  it("are only the gates that load a file", () => {
    expect(started(["packages/pilots/src/ireko-grid.ts"])).toEqual(["speed"]);
    expect(started(["packages/core/bench/gate.ts"])).toEqual(["speed", "flip"]);
  });

  it("are all gates for a path that the plan does not know, and for a change of the plan", () => {
    for (const path of ["new-folder/new-file.xyz", ".npmrc", ...TABLE.plan]) expect([path, ...started([path])]).toEqual([path, ...IDS]);
  });

  it("are the gates of a package with a new version in the lock file", () => {
    expect(started(["pnpm-lock.yaml"], uses("packages/pilots", "@mark1russell7/rigor-bench"))).toEqual(["speed", "catch"]);
    expect(started(["pnpm-lock.yaml"], uses(".", "oxlint"))).toEqual([]);
    for (const name of ["@mark1russell7/rigor-mutation", "@stryker-mutator/core", "@stryker-mutator/vitest-runner"]) {
      expect([name, ...started(["pnpm-lock.yaml"], uses(".", name))]).toEqual([name, "lane"]);
    }
  });

  it("names only files of the repository in the table", () => {
    const files = TABLE.gates.flatMap((gate) => [gate.workflow, ...(gate.files ?? []), ...(gate.entries ?? [])]);
    expect(files.filter((file) => !existsSync(`${ROOT}${file}`))).toEqual([]);
  });
});

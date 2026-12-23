import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { GATE_NPM_PACKAGES, lockInputs, sameInputs } from "./gate-inputs.ts";
import { repoRoot } from "./repo-root.ts";

const root = repoRoot();

/** The entries of the two speed gates: the files that `bench:gate` starts. */
const ENTRIES = ["packages/core/bench/gate.ts", "packages/compiler/bench/gate.ts", "packages/compiler/bench/gate-processes.ts"];

/** The parts of `scripts/gate-walk.ts` and `scripts/gate-plan.ts` that this file reads. */
interface Walk {
  inputsOf(root: string, gate: unknown, table: unknown): { readonly files: readonly string[]; readonly npm: ReadonlyMap<string, readonly string[]> };
}
interface Plan {
  readonly TABLE: { readonly gates: readonly { readonly id: string }[] };
}

/** This function gives the inputs of the speed gates from the plan. `gates.yml` starts the gates for a change of one of them. */
async function planned(): Promise<ReturnType<Walk["inputsOf"]>> {
  const load = async (file: string): Promise<unknown> => import(pathToFileURL(join(root, "scripts", file)).href);
  const walk = (await load("gate-walk.ts")) as Walk;
  const { TABLE } = (await load("gate-plan.ts")) as Plan;
  return walk.inputsOf(root, TABLE.gates.find(({ id }) => id === "speed"), TABLE);
}

/** The file of each workspace package and each of its exports, by the name of the import. */
function workspaceImports(): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const dir of readdirSync(join(root, "packages"))) {
    const file = join(root, "packages", dir, "package.json");
    if (!existsSync(file)) continue;
    const pkg: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof pkg !== "object" || pkg === null || !("name" in pkg) || typeof pkg.name !== "string") continue;
    const name = pkg.name;
    if ("main" in pkg && typeof pkg.main === "string") out.set(name, join(root, "packages", dir, pkg.main));
    const exports = "exports" in pkg && typeof pkg.exports === "object" && pkg.exports !== null ? Object.entries(pkg.exports) : [];
    for (const [sub, target] of exports) if (typeof target === "string") out.set(sub === "." ? name : `${name}${sub.slice(1)}`, join(root, "packages", dir, target));
  }
  return out;
}

/**
 * A static import, a re-export or a dynamic import of a string. A statement starts its line, so the text of a message
 * (`the edge from "a"`) and a call such as `from("position")` are not one.
 */
const IMPORT = /^\s*(?:import|export)\s[^;]*?\bfrom\s+"([^"]+)"|^\s*import\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gmu;

/** This function gives the package of a bare import: `@a/b/c` gives `@a/b`, and `a/b` gives `a`. */
function packageOf(spec: string): string {
  return spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");
}

/** This function gives each file of the repository that the entries reach by their imports, and each package outside it. */
function reached(entries: readonly string[]): { readonly files: readonly string[]; readonly external: readonly string[] } {
  const names = workspaceImports();
  const seen = new Set<string>();
  const external = new Set<string>();
  const todo = entries.map((e) => join(root, e));
  for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, a, b, c] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      const spec = a ?? b ?? c ?? "";
      const next = spec.startsWith(".") ? resolve(dirname(file), spec) : names.get(spec);
      if (next !== undefined) todo.push(next);
      else if (!spec.startsWith("node:")) external.add(packageOf(spec));
    }
  }
  return { files: [...seen].map((f) => relative(root, f).replaceAll("\\", "/")).toSorted((x, y) => x.localeCompare(y)), external: [...external].toSorted((x, y) => x.localeCompare(y)) };
}

describe("the inputs of the speed gates", () => {
  // The gates skip a pull request that changes none of their inputs. That is safe only while the plan has each file that the
  // gates run. This test has its own walk, so a fault of the walk of the plan fails here.
  it("contain each file of the repository that the gates run", async () => {
    const inputs = new Set((await planned()).files);
    const { files } = reached(ENTRIES);
    expect(files).toEqual(expect.arrayContaining([...ENTRIES, "packages/core/src/evaluate.ts", "packages/core/src/test-support.ts"]));
    expect(files.filter((f) => !inputs.has(f))).toEqual([]);
  });

  it("contain each package from npm that the gates import", async () => {
    const names = [...(await planned()).npm.values()].flat();
    expect(reached(ENTRIES).external.filter((name) => !names.includes(name))).toEqual([]);
  });

  it("leave out the tests", async () => {
    const { files } = await planned();
    expect(files.filter((f) => f.endsWith(".test.ts") || f.includes("__golden__"))).toEqual([]);
  });

  // GATE_NPM_PACKAGES is the list of `gate-inputs.ts`. It must hold each package that the gates import.
  it("reach only the packages from npm of GATE_NPM_PACKAGES", () => {
    expect(reached(ENTRIES).external).toEqual(GATE_NPM_PACKAGES);
  });
});

/** This function gives a small lock file: one entry of coeval, one of another package, and the snapshots. */
function lock(coeval: string, integrity: string, other: string): string {
  return [
    "packages:",
    "",
    `  '@mark1russell7/coeval@${coeval}':`,
    `    resolution: {integrity: ${integrity}}`,
    "",
    `  left-pad@${other}:`,
    "    resolution: {integrity: sha512-x}",
    "",
    "snapshots:",
    "",
    `  '@mark1russell7/coeval@${coeval}': {}`,
    "",
  ].join("\n");
}

describe("the packages from npm of the speed gates in the lock file", () => {
  it("gives the key and the resolution of each entry of the list, and skips the snapshots", () => {
    expect(lockInputs(lock("0.17.0", "sha512-a", "1.0.0"), GATE_NPM_PACKAGES)).toEqual(["@mark1russell7/coeval@0.17.0 resolution: {integrity: sha512-a}"]);
    expect(lockInputs("  unscoped:\n    resolution: {integrity: sha512-u}\n", ["unscoped"])).toEqual(["unscoped resolution: {integrity: sha512-u}"]);
  });

  it("finds each package of the list in the lock file of the repository", () => {
    const real = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
    for (const name of GATE_NPM_PACKAGES) expect(lockInputs(real, [name]).length).toBeGreaterThan(0);
  });

  it("is the same when only another package changes", () => {
    expect(sameInputs(lock("0.17.0", "sha512-a", "1.0.0"), lock("0.17.0", "sha512-a", "2.0.0"))).toBe(true);
  });

  it("is not the same when a version, an integrity or the number of entries of the list changes", () => {
    const base = lock("0.17.0", "sha512-a", "1.0.0");
    expect(sameInputs(base, lock("0.17.1", "sha512-a", "1.0.0"))).toBe(false);
    expect(sameInputs(base, lock("0.17.0", "sha512-b", "1.0.0"))).toBe(false);
    expect(sameInputs(base, `${base}\n  '@mark1russell7/optional@1.0.0':\n    resolution: {integrity: sha512-o}\n`)).toBe(false);
  });
});

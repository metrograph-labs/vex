import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLane } from "@mark1russell7/rigor-mutation";
import { afterEach, describe, expect, it } from "vitest";
import { laneEntries, laneFiles, laneTests, missingPackages, missingSetups, mutatedInSetups, NOT_STARTED, otherCopies, plainFaults, printsModule, testsOf, unresolvedImports } from "../../../tools/lane/entries.ts";
import { compareFound, compareRun, LAST_SCORES } from "../../../tools/lane/compare.ts";
import { goldenFaults, goldenFiles, isGolden } from "../../../tools/lane/golden.ts";
import { emptyTests } from "../../../tools/lane/listed.ts";
import { coverFaults, laneParts, NOT_MUTATED } from "../../../tools/lane/parts.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** This function gives the text of a file of the repository. */
const text = (file: string): string => readFileSync(join(ROOT, file), "utf8");

/** The part of `mutation.json` that this test reads. */
interface LaneFile {
  readonly targetMinutes: number;
  readonly stopMinutes: number;
  readonly packages: Readonly<Record<string, { readonly gate: number; readonly staticLimits?: Readonly<Record<string, number>>; readonly computedImports?: Readonly<Record<string, string>> }>>;
}

const LANE = JSON.parse(text("mutation.json")) as LaneFile;

const WEEKLY = text(".github/workflows/mutation-weekly.yml");
const NIGHT = text(".github/workflows/nightly.yml");
const DRY_RUN = text(".github/workflows/lane-dry-run.yml");

/** The call of the shared workflow, pinned to a commit. */
const SHARED = /uses: mark1russell7\/template\/\.github\/workflows\/reusable-mutation\.yml@[0-9a-f]{40}/u;

/** The four published packages, each with its folder. */
const PUBLISHED = { core: "@mark1russell7/vex", domains: "@mark1russell7/vex-domains", testkit: "@mark1russell7/vex-testkit", compiler: "@mark1russell7/vex-compiler" };

const folders: string[] = [];

/** This function makes a new empty folder. It goes away after the test. */
function temporary(): string {
  const folder = mkdtempSync(join(tmpdir(), "vex-lane-"));
  folders.push(folder);
  return folder;
}

/** This function writes a file in a folder. */
function write(folder: string, file: string, content: string): void {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), content);
}

/** This function makes a small repository with the lane file and the lane config of this repository, and with some files. */
function repository(files: Readonly<Record<string, string>>): string {
  const root = temporary();
  const all = { "mutation.json": text("mutation.json"), "tools/lane/vitest.config.ts": text("tools/lane/vitest.config.ts"), "tools/lane/package.json": '{ "dependencies": {}, "devDependencies": {} }', ...files };
  for (const [file, content] of Object.entries(all)) write(root, file, content);
  return root;
}

/** This function gives the text of a read of a file by the URL of the module. */
const read = (path: string): string => `readFileSync(new URL(${JSON.stringify(path)}, import.meta.url));\n`;

/** This function gives the files of a repository whose setup files reach mutated files: by an import, and by a mock with this path. */
const setups = (mock: string): Record<string, string> => ({
  "packages/testkit/src/fc-setup.ts": 'import "./fc-budget.ts";\n',
  "packages/testkit/src/fc-budget.ts": "",
  "packages/compiler/test/module-fault.setup.ts": `import "./gate.ts";\nvi.mock(${mock}, () => 1);\n`,
  "packages/compiler/test/gate.ts": 'import type { B } from "../src/types.ts";\nimport "../src/keys.ts";\n',
  ...Object.fromEntries(["module", "keys", "types"].map((name) => [`packages/compiler/src/${name}.ts`, ""])),
});

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

describe("the copies of the mutation lane", () => {
  // A test file whose import finds no file does not load in the lane. Stryker sees no failed test, so each mutant that the file
  // kills survives. On 2026-11-03, three test files of the compiler did not load.
  it("V-072: each relative import of a file of the lane finds a file of the lane", () => {
    expect(unresolvedImports(ROOT)).toEqual([]);
  });

  // The lane file states the copies four times, and the rules of the lane read only the first list.
  it("each package of the lane file states the same copies", () => {
    expect(otherCopies(ROOT)).toEqual([]);
  });

  it("the check names a package whose copies differ from the copies of the first package", () => {
    const lane = JSON.parse(text("mutation.json")) as { readonly packages: Record<string, { copies: { tests?: boolean }[] }> };
    const copy = lane.packages["compiler"]?.copies[1];
    if (copy === undefined) throw new Error("The compiler has no second copy.");
    copy.tests = false;
    expect(otherCopies(repository({ "mutation.json": JSON.stringify(lane) }))).toEqual(["compiler"]);
  });

  it("V-072: the check reads an import after the change of its path", () => {
    const root = repository({
      "packages/core/src/a.ts": "",
      "packages/compiler/src/b.ts": 'import "../../core/src/a.ts";\nimport "../../domains/src/a.ts";\n',
    });
    // The compiler has two copies in the lane.
    expect(unresolvedImports(root)).toEqual(["work/compiler/b.ts: ../../domains/src/a.ts", "compiler/src/b.ts: ../../core/src/a.ts", "compiler/src/b.ts: ../../domains/src/a.ts"]);
  });

  // On 2026-11-21 a test of the core read `../package.json`, and the lane has no such file, so the dry run of each part of the
  // core failed. A source with the URL of a file that no test of the lane reads is not a fault.
  it("V-103: the check names a read of a file by a test that finds no file in the lane", () => {
    const root = repository({
      "packages/core/src/a.ts": "export const a = 1;\n",
      "packages/core/src/a.test.ts": read("./a.ts") + read("../package.json"),
      "packages/pilots/src/b.ts": read("../corpus/"),
    });
    expect(unresolvedImports(root)).toEqual(["work/core/a.test.ts: ../package.json"]);
  });

  // The printer imports `acorn` and `astring`, and on 2026-11-05 the lane did not have these packages. Each test file of the
  // printer did not load, so the lane read 69.13 %, and that figure was no reading.
  it("V-090: each import of a package by a file of the lane finds a package of the lane", () => {
    expect(missingPackages(ROOT)).toEqual([]);
  });

  // On 2026-11-21 the lane had an alias for `@mark1russell7/vex` only. The test of the entry `./query` did not load, and the test
  // of `@mark1russell7/vex-domains/quantity` read the package of the workspace, so it killed no mutant of the copy.
  it("V-102: the lane gives each entry of the export map of each package that it copies, as a file of the copy", () => {
    const entries = laneEntries(ROOT);
    expect(entries).toContainEqual({ specifier: "@mark1russell7/vex/query", file: "work/core/query.ts" });
    expect(entries).toContainEqual({ specifier: "@mark1russell7/vex-domains/quantity", file: "work/domains/quantity.ts" });
    expect(entries.filter((e) => !existsSync(join(ROOT, e.file.replace(/^work\/(\w+)\//u, "packages/$1/src/"))))).toEqual([]);
  });

  it("V-102: the check names an import of an entry or of a package that the lane does not have", () => {
    const packages = Object.entries(PUBLISHED).map(([folder, name]) => [`packages/${folder}/package.json`, JSON.stringify({ name, exports: { ".": "./src/index.ts" } })]);
    const root = repository({
      ...Object.fromEntries(packages),
      "packages/compiler/src/a.test.ts": 'import { a } from "@mark1russell7/vex";\nimport { b } from "@mark1russell7/vex/query";\nimport { c } from "acorn";\n',
    });
    expect(missingPackages(root)).toEqual(["packages/compiler/src/a.test.ts: @mark1russell7/vex/query", "packages/compiler/src/a.test.ts: acorn"]);
  });

  // The configuration of the compiler loads `module-fault.setup.ts`, and on 2026-11-05 the lane did not load it. So the tests of a
  // module printed other code in the lane than in CI, and one test failed at the dry run of Stryker.
  it("V-091: each setup file of a package with tests in the lane is a setup file of the lane", () => {
    expect(missingSetups(ROOT)).toEqual([]);
  });

  it("V-091: the check names a setup file that the lane does not load", () => {
    const root = repository({ "packages/compiler/vitest.config.ts": 'export default { test: { setupFiles: ["../testkit/src/fc-setup.ts", "./src/not-in-the-lane.ts"] } };\n' });
    expect(missingSetups(root)).toEqual(["packages/compiler/vitest.config.ts: packages/compiler/src/not-in-the-lane.ts"]);
  });

  // Vitest 5 follows the imports and the mocks of the setup files. On 2026-12-22 the setups reached 3 mutated files, so Vitest
  // selected all 131 test files, and the check by name could not fail.
  it("LANE.FILES: no setup file of the lane reaches a mutated file", () => {
    expect(mutatedInSetups(ROOT)).toEqual([]);
  });

  it("LANE.FILES: the check of the setups names a mutated file behind an import and behind a mock", () => {
    const setup = "work/test/module-fault.setup.ts";
    expect(mutatedInSetups(repository(setups('String("../src/module.ts")')))).toEqual([`${setup}: work/compiler/keys.ts`]);
    expect(mutatedInSetups(repository(setups('"../src/module.ts"')))).toEqual([`${setup}: work/compiler/module.ts`, `${setup}: work/compiler/keys.ts`]);
  });

  // The gate of the shared lane reads the tests of each package. A test that no package names goes out of each read with no word.
  it("LANE.FILES: each test file of the lane is a test of a package of the lane, or it has a reason", () => {
    const folder = temporary();
    for (const [file, content] of laneFiles(ROOT)) write(folder, file, content);
    const started = new Set(Object.keys(LANE.packages).flatMap((name) => testsOf(ROOT, folder, name)));
    expect(laneTests(folder).filter((file) => !started.has(file))).toEqual([]);
    expect(Object.keys(NOT_STARTED).filter((file) => !existsSync(join(folder, file)))).toEqual([]);
    write(folder, "work/core/alone.test.ts", 'import { it } from "vitest";\n');
    expect(laneTests(folder).filter((file) => !started.has(file))).toEqual(["work/core/alone.test.ts"]);
    expect(testsOf(ROOT, folder, "core")).not.toContain("work/core/alone.test.ts");
  });
});

/** This function gives a small repository with one package, two source files, and the lane file with these globs of `mutate`. */
const oneCore = (globs: readonly string[], files: Readonly<Record<string, string>>): string =>
  repository({
    "mutation.json": JSON.stringify({
      packages: {
        core: { dir: "tools/lane", mutate: ["work/core/**/*.ts", ...globs], cuts: { base: { files: ["work/core/*.ts"], count: 2 } }, copies: [{ from: "packages/core/src", to: "work/core" }] },
      },
    }),
    "packages/core/src/a.ts": "export function a(): number {\n  return 1;\n}\n",
    "packages/core/src/b.ts": "export function b(): number {\n  return 2;\n}\n",
    ...files,
  });

describe("the parts of the mutation lane", () => {
  it("LANE.PARTS: the 38 parts mutate each source file and each line of the four published packages one time", async () => {
    const parts = await laneParts(ROOT);
    expect(parts.length).toBe(38);
    expect(coverFaults(ROOT, parts)).toEqual([]);
    // Without its first part, the lane leaves files and lines out, so the check reads the parts.
    expect(coverFaults(ROOT, parts.slice(1))).toContain("core: the lines 1-179 of work/core/kernel.ts are in no part");
    // LANE.GOLDEN: a golden file with the name of a source is on the disk, and no part has it.
    const golden = [...goldenFiles(ROOT).keys()];
    const mutated = new Set(parts.flatMap((p) => p.mutate).map((entry) => entry.replace(/:\d+-\d+$/u, "")));
    expect(golden).toContain("work/compiler/__golden__/module-record.d.ts");
    expect(golden.filter((file) => mutated.has(file))).toEqual([]);
  }, 60_000);

  it("LANE.PARTS: a new file in no part is a fault, also when the lane file leaves it out", async () => {
    const none = { "packages/core/src/deep/new.ts": "export const c = 3;\n" };
    // The tool refuses a file of `mutate` that no part has. It says nothing of a file that `mutate` leaves out.
    await expect(laneParts(oneCore([], none))).rejects.toThrow("the file work/core/deep/new.ts is in no part");
    const root = oneCore(["!work/core/deep/**"], none);
    const parts = await laneParts(root);
    expect(parts.map((p) => p.name)).toEqual(["core.base.1", "core.base.2"]);
    expect(coverFaults(root, parts, {})).toEqual(["core: the file work/core/deep/new.ts is in no part, so a full run does not mutate it"]);
    expect(coverFaults(root, parts, { "work/core/deep/new.ts": "A reason." })).toEqual([]);
  });

  it("LANE.PARTS: a line in two parts, a golden file in a part, and a reason for no file are faults", async () => {
    const root = oneCore(["!work/core/__golden__/**"], { "packages/core/src/__golden__/x.d.ts": "export declare const x: 1;\n" });
    const parts = await laneParts(root);
    expect(coverFaults(root, parts, {})).toEqual([]);
    expect(coverFaults(root, [...parts, { name: "core.more", mutate: ["work/core/a.ts"] }], {})).toEqual(["core: the file work/core/a.ts is in more than one part: core-base-1, core-more"]);
    expect(coverFaults(root, [...parts, { name: "core.more", mutate: ["work/core/__golden__/x.d.ts"] }], {})).toEqual(['core: the file work/core/__golden__/x.d.ts is in the part core-more, but not in "mutate"']);
    expect(coverFaults(root, parts, { "work/core/gone.ts": "A reason." })).toEqual(["work/core/gone.ts: the list of the files that the lane does not mutate names it, and it does not exist"]);
  });

  // On 2026-12-28 the lane mutated `__golden__/module-record.d.ts` of the compiler, because its name ends with ".ts". Stryker
  // printed the file again with other lines, and the first test run of compiler.rest.1 failed.
  it("LANE.GOLDEN: the check names each golden file that is missing or changed in the copy", () => {
    expect(Object.keys(NOT_MUTATED).filter(isGolden)).toEqual([]);
    const names = ["a.d.ts", "b.js", "deep/c.txt"];
    const folder = "packages/compiler/src/__golden__";
    const root = repository(Object.fromEntries(names.map((name) => [`${folder}/${name}`, `${name}\n`])));
    const files = [...goldenFiles(root).keys()].filter((file) => file.startsWith("work/"));
    expect(files.toSorted()).toEqual(names.map((name) => `work/compiler/__golden__/${name}`));
    const lane = temporary();
    for (const copy of ["work/compiler", "compiler/src"]) for (const name of names) write(lane, `${copy}/__golden__/${name}`, `${name}\n`);
    expect(goldenFaults(root, lane)).toEqual([]);
    // Stryker leaves out the last line end of a file that it prints again.
    write(lane, "work/compiler/__golden__/a.d.ts", "a.d.ts");
    rmSync(join(lane, "work/compiler/__golden__/deep/c.txt"));
    expect(goldenFaults(root, lane).toSorted()).toEqual(["work/compiler/__golden__/a.d.ts: changed", "work/compiler/__golden__/deep/c.txt: missing"]);
  });
});

// A module copies the text of each op function, and the counters of Stryker stop that copy. On 2026-11-05 the rule read the name
// of a file, so `module-vec2.test.ts` and 12 other files got the mutated domains, and the dry run of each part failed.
describe("the two copies of the domains", () => {
  const source = join(ROOT, "packages", "compiler", "src");

  it("LANE.PLAIN: a test file with an import that reaches the printer reads the copy of the domains that Stryker does not mutate", () => {
    expect(["module-vec2.test.ts", "module-sheet.test.ts", "sheet-order.test.ts"].map((file) => printsModule(join(source, file)))).toEqual([true, true, false]);
  });

  it("LANE.PLAIN: the rule classifies each test file of the repository, and no test reads two copies of the domains", () => {
    expect(plainFaults(ROOT)).toEqual([]);
  });

  /** The files of a small repository with no fault. Each file with a computed import has one. */
  const clean: Readonly<Record<string, string>> = {
    "packages/compiler/src/module.ts": "export const printer = 1;\n",
    "packages/pilots/src/a.ts": "export const a = 1;\n",
    ...Object.fromEntries(Object.keys(LANE.packages["compiler"]?.computedImports ?? {}).map((file) => [file.replace("work/compiler/", "packages/compiler/src/"), 'import("./module.ts"); await import(url);\n'])),
  };

  it("LANE.PLAIN: the rule gives no fault for a clean repository", () => {
    expect(Object.keys(clean).length).toBeGreaterThan(2);
    expect(plainFaults(repository(clean))).toEqual([]);
  });

  // Each row holds only its stated fault, so it must give its own reason and no other fault.
  it.each([
    ["packages/compiler/src/zz-computed.test.ts", "await import(name);\n", "a computed import"],
    ["packages/compiler/src/zz-name.test.ts", 'import { emitModule } from "./other.ts";\n', "do not reach the file of the printer"],
    ["packages/compiler/src/zz-pilots.test.ts", 'import "../../pilots/src/a.ts";\n', "two copies of the domains"],
    ["packages/compiler/src/slope.test.ts", 'import "./module.ts";\n', "it has no computed import"],
    ["packages/domains/src/zz-outside.test.ts", 'import "../../compiler/src/module.ts";\n', "outside the folder"],
    ["packages/testkit/src/zz-helper.ts", 'import { Vec2 } from "@mark1russell7/vex-domains";\n', "imports the domains"],
  ])("LANE.PLAIN: the rule refuses %s for its reason", (file, content, words) => {
    expect(plainFaults(repository({ ...clean, [file]: content }))).toEqual([expect.stringMatching(new RegExp(`^${file}: .*${words}`, "u"))]);
  });
});

describe("the lane file and its workflows", () => {
  it("LANE.GATE: each published package has a gate of 95 %, and the weekly run reads each part of them", () => {
    expect(Object.entries(LANE.packages).map(([name, { gate }]) => [name, gate])).toEqual(Object.keys(PUBLISHED).map((name) => [name, 95]));
    expect(WEEKLY).toMatch(SHARED);
    expect(WEEKLY).not.toMatch(/report-only|dry-run|changed:/u);
  });

  it("LANE.COST: the lint holds the estimate of each part under the target, and a part stops before the limit of its job", () => {
    const { scripts } = JSON.parse(text("package.json")) as { readonly scripts: Readonly<Record<string, string>> };
    expect(scripts["lint"]).toContain("rigor-mutation cost-check");
    expect(LANE.targetMinutes).toBe(85);
    expect(Number(/timeout-minutes: (?<limit>\d+)\n\s+# The counts/u.exec(WEEKLY)?.groups?.["limit"]) - LANE.stopMinutes).toBe(10);
  });

  it("LANE.STATIC: the lane file has the limits of the static runs, and the weekly run reads each plan against them", () => {
    expect(Object.assign({}, ...Object.values(LANE.packages).map((p) => p.staticLimits ?? {}))).toEqual({ "work/compiler/module.ts": 600, "work/core/kernel.ts": 350, "work/core/list.ts": 200 });
    expect(WEEKLY).toContain("rigor-mutation plan-check");
  });

  it("LANE.TESTS: the weekly run compares the count of the tests of each part", () => {
    expect(WEEKLY).toContain("test-counts: mutation-test-counts.json");
  });

  it("LANE.DELAY: the full run starts each week, and the night reads the changed files and fails nothing", () => {
    expect(WEEKLY).toMatch(/- cron: "\d+ \d+ \* \* 6"/u);
    const job = NIGHT.slice(NIGHT.search(SHARED));
    expect(job.slice(0, 400)).toContain("report-only: true");
    expect(job.slice(0, 400)).toContain("changed: ${{ needs.lane-changes.outputs.changed }}");
    // An empty list mutates each file, so the night starts the lane for a list with a file only.
    expect(NIGHT).toContain("needs.lane-changes.outputs.changed != ''");
  });

  it("LANE.DRYRUN: a change of the lane loads each test file, then starts the first test run of each part", () => {
    expect(DRY_RUN).toContain("vitest list --no-static-parse");
    expect(DRY_RUN).toMatch(SHARED);
    expect(DRY_RUN).toContain("dry-run: true");
    expect(text(".github/workflows/gates.yml")).toContain("lane-dry-run.yml");
  });

  it("LANE.FIRST: the lane stops a property at its first failure", () => {
    expect(text("tools/lane/vitest.config.ts")).toContain('FC_END_ON_FAILURE: "1"');
  });
});

/** This function writes a report of Stryker for a part, with a count of mutants for each status. */
const report = (folder: string, part: string, counts: Readonly<Record<string, number>>): void => {
  const mutants = Object.entries(counts).flatMap(([status, count]) => Array.from({ length: count }, () => ({ status, mutatorName: "BooleanLiteral", location: { start: { line: 1 } } })));
  write(folder, `mutation-${part}/mutation.json`, JSON.stringify({ files: { "work/a.ts": { mutants } } }));
};

it("LANE.LISTED: a test file of the lane with no test in the output of vitest list is a fault", () => {
  const listing = "work/core/a.test.ts > the size > LOOP.SIZE: a > b\nwork/core/ab.test.ts > c\n";
  expect(emptyTests(["work/core/a.test.ts", "work/core/ab.test.ts"], listing)).toEqual([]);
  expect(emptyTests(["work/core/a.test.ts", "work/core/b.test.ts"], listing)).toEqual(["work/core/b.test.ts"]);
});

describe("the compare with the last scores of the old lane", () => {
  const lane = parseLane({ packages: { core: { dir: "tools/lane", mutate: ["work/core/*.ts"], cuts: { base: { files: ["work/core/*.ts"], count: 2 } } } } });

  it("LANE.COMPARE: a package is better, equal or lower by the sum of its parts, and a clock time-out is a mutant that lives", () => {
    const folder = temporary();
    report(folder, "core.base.1", { Killed: 6, Survived: 1, CompileError: 5 });
    report(folder, "core.base.2", { Killed: 2, Timeout: 1 });
    const against = (detected: number, valid: number): string[] => compareRun(lane, folder, { core: { detected, valid } }).map((c) => c.text);
    expect(against(79, 100)).toEqual(["core: better, 80.00 % (8 of 10 mutants) against 79.00 % (79 of 100 mutants). 2 mutants live."]);
    expect(against(4, 5)).toEqual(["core: equal, 80.00 % (8 of 10 mutants) against 80.00 % (4 of 5 mutants). 2 mutants live."]);
    expect(against(80_001, 100_000)).toEqual(["core: lower, 80.00 % (8 of 10 mutants) against 80.00 % (80001 of 100000 mutants). 2 mutants live."]);
  });

  it("LANE.COMPARE: a part with no report, and a part that found no mutant, give no read", () => {
    const folder = temporary();
    report(folder, "core.base.1", { Killed: 6 });
    expect(compareRun(lane, folder, { core: { detected: 1, valid: 2 } })).toEqual([expect.objectContaining({ result: "no read", text: expect.stringContaining("no score of the parts core.base.2") as string })]);
    report(folder, "core.base.2", { Survived: 3 });
    expect(compareRun(lane, folder, { core: { detected: 1, valid: 2 } }).map((c) => c.result)).toEqual(["no read"]);
  });

  it("LANE.COMPARE: the last scores name each published package, and the README of the lane states them", () => {
    const readme = text("tools/lane/README.md");
    expect(Object.keys(LAST_SCORES)).toEqual(Object.keys(PUBLISHED));
    for (const [name, { detected, valid }] of Object.entries(LAST_SCORES)) {
      expect(readme).toContain(`| \`${name}\` | ${((100 * detected) / valid).toFixed(2)} % | ${detected.toLocaleString("en-US")} of ${valid.toLocaleString("en-US")} |`);
    }
    expect(compareFound({ detected: 1, valid: 2 }, { detected: 2, valid: 4 })).toBe("equal");
  });
});

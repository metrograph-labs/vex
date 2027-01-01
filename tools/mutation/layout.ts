// The layout of the copy of the lane. Stryker reads only the files under its working folder, so prepare.mjs copies
// each folder of COPIES into tools/mutation. A test file whose import does not find a file does not load. Vitest then
// reports no test of the file, and Stryker sees no failed test, so each mutant that the file kills survives. On
// 2026-11-03, three test files of the compiler imported "../../testkit/src/fc-timeout.ts", and the score of module.ts
// fell to 93.34 % (V-072). Thus the function unresolvedImports finds each relative import that the copy breaks.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { clockMinutes, MEASURED_TARGET_MINUTES, TARGET_MINUTES } from "./lane-cost.ts";
import { type CutTimes, type FileCut, laneTimes, minutesOfLines, partCount } from "./times.ts";

/** A copy of the lane. */
export interface Copy {
  /** This is the folder of the repository. */
  readonly from: string;
  /** This is the folder of the copy in tools/mutation. */
  readonly to: string;
  /** With true, the copy keeps the test files. */
  readonly tests: boolean;
  /** Each start of a relative import that the copy changes, and its new start. The first pair that fits an import holds. */
  readonly imports?: readonly (readonly [string, string])[];
}

/**
 * The copies of the lane: a folder of the repository (`from`), its folder in tools/mutation (`to`), and if the copy
 * keeps the test files. Stryker mutates the files of `work/` only. The other copies stay as they are.
 */
export const COPIES: readonly Copy[] = [
  // The sources and the tests of the four published packages.
  ...["core", "domains", "testkit", "compiler"].map((p) => ({ from: `packages/${p}/src`, to: `work/${p}`, tests: true })),
  // A standalone module copies the text of each op function. Stryker adds its counters to the functions of
  // work/domains, so the tests of the modules read a copy of the domains that Stryker does not mutate.
  { from: "packages/domains/src", to: "work/domains-plain", tests: false },
  // The tests of the fusion (module-fuse.test.ts) read the shapes pilot of ireko by the path "../../pilots/src".
  { from: "packages/pilots/src", to: "pilots/src", tests: false },
  // The tests of the compiler read propertyTimeout by the path "../../testkit/src/fc-timeout.ts".
  { from: "packages/testkit/src", to: "testkit/src", tests: false },
  // The tests of the compiler read the gate of the names by the path "../test/names.ts". Stryker does not mutate this copy.
  // The files of that folder read the compiler by the path "../src/". The setup file mocks "../src/module.ts", and a mock
  // holds only for the file that a test imports. So in the lane, these files read the compiler of the tests (V-091).
  // The gate of the keys calculates the plain key with a function of "scope-key.ts". It reads that function from the copy that
  // Stryker does not mutate. Thus a mutant of the function changes one side of the comparison only.
  { from: "packages/compiler/src", to: "compiler/src", tests: false },
  {
    from: "packages/compiler/test",
    to: "work/test",
    tests: false,
    imports: [
      ['"../src/scope-key.ts"', '"../../compiler/src/scope-key.ts"'],
      ['"../src/', '"../compiler/'],
    ],
  },
];

/**
 * The setup files of the tests of the lane, as paths in `work/`. A test of the lane must read what the same test reads in
 * CI. On 2026-11-05 the lane did not load `module-fault.setup.ts`, so each test of a module printed other code (V-091).
 */
export const SETUP_FILES: readonly string[] = ["testkit/fc-setup.ts", "test/module-fault.setup.ts"];

/**
 * This function gives the path in tools/mutation of the copy of a setup file that the lane loads. Vitest 5 also follows the
 * imports of the setup files. If one of them reaches a mutated file, Vitest selects each test file, and the check by name
 * (LANE.FILES) sees no unread file. The setup of the testkit imports `fc-budget.ts`, so the lane loads it from the copy that
 * Stryker does not mutate. Thus a mutant of that file also changes its own tests only, and not the setup of each test.
 */
export function setupPath(file: string): string {
  return file.startsWith("testkit/") ? `testkit/src/${file.slice("testkit/".length)}` : `work/${file}`;
}

/** A relative import or export of a module: `from "./x"`, `import "./x"` or `import("./x")`. */
const IMPORT = /(?:\bfrom|\bimport\(?)\s*["'](\.{1,2}\/[^"']+)["']/gu;

const isTest = (path: string): boolean => path.endsWith(".test.ts");

/** This function tells if a path names a golden file: a file in a folder `__golden__`, which holds the expected text of a test. */
export const isGolden = (path: string): boolean => /(?:^|\/)__golden__\//u.test(path);

/** A comment at the start of a line, and an import or an export of a type. Neither of them loads a file. */
const NOT_LOADED = /^\s*\/\*[\s\S]*?\*\/|^\s*\/\/.*$|^\s*(?:import|export)\s+type\b[^;]*;/gmu;

/** The relative imports of each file that a walk read. A file of a copy does not change in a run of the lane. */
const importsRead = new Map<string, readonly string[]>();

/** This function gives the text of a file without the parts that load no file. */
const loadedText = (file: string): string => readFileSync(file, "utf8").replace(NOT_LOADED, "");

/** This function gives the path of each file that a file imports by a relative path. */
function importsOfFile(file: string): readonly string[] {
  const known = importsRead.get(file);
  if (known !== undefined) return known;
  const found = existsSync(file) ? [...loadedText(file).matchAll(IMPORT)].map((m) => resolve(dirname(file), m[1] ?? "")) : [];
  importsRead.set(file, found);
  return found;
}

/** This function gives each file that the relative imports of a file reach, and the file. */
function reachedFiles(file: string): ReadonlySet<string> {
  const seen = new Set<string>();
  const next = [resolve(file)];
  for (let at = next.pop(); at !== undefined; at = next.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    next.push(...importsOfFile(at));
  }
  return seen;
}

/** The file of the printer of the modules, in the folder of the compiler. */
const PRINTER_FILE = "module.ts";

/**
 * This function states if a test file of the compiler prints a module: its imports reach the file of the printer. A module
 * copies the text of each op function, and the counters of Stryker make that text read a name outside itself. So such a test
 * reads the copy of the domains that Stryker does not mutate. A rule on the name of the file missed `module-vec2.test.ts`
 * and 12 other files (2026-11-05). A file that this rule cannot read is a fault of `plainFaults`. This walk follows relative
 * imports only, so an import of a package that reaches the printer stays outside this rule. `plainFaults` refuses an import of
 * the compiler by its package name only outside the folder of the rule. This limit is stated and has no gate.
 */
export function printsModule(file: string): boolean {
  return reachedFiles(file).has(resolve(dirname(file), PRINTER_FILE));
}

/** The test files of the compiler with a computed import, and the file that the import loads. The rule cannot read these imports. */
const COMPUTED_IMPORTS: Readonly<Record<string, string>> = {
  "module.test.ts": "a module that the test prints to a temporary folder",
  "module-run-name.test.ts": "a module that the test prints to a temporary folder",
  "module-types.test.ts": "a module that the test prints",
  "program-fixed.test.ts": "a module that the test prints to a temporary folder",
  "slope.test.ts": "a module that the test prints to a temporary folder",
};

/** A computed import: the argument of `import(` does not start with a quote. */
const COMPUTED_IMPORT = /\bimport\(\s*(?!["'])/u;

/** The name of the printer in the code of a test file. */
const PRINTER_NAME = /\bemitModule\b/u;

/** An import of a value from the domains, or from the compiler by the name of its package. */
const domainsImport = (text: string): boolean => [...text.matchAll(PACKAGE_IMPORT)].some((m) => m[1] === "@mark1russell7/vex-domains");
const compilerImport = (text: string): boolean => [...text.matchAll(PACKAGE_IMPORT)].some((m) => (m[1] ?? "").startsWith("@mark1russell7/vex-compiler"));

/** This function gives each TypeScript file of a folder of the repository, as paths of that folder. */
const filesOf = (root: string, folder: string): string[] =>
  existsSync(join(root, folder))
    ? readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
        .map((f) => f.replaceAll("\\", "/"))
        .filter((f) => f.endsWith(".ts"))
    : [];

/**
 * This function gives each fault of the rule of the two copies of the domains, as `<file>: <reason>`. `vitest.config.ts` gives
 * the plain copy to a test file of the compiler that prints a module and to the pilots, and the mutated copy to each other
 * file. A fault is a file that this rule cannot classify, or a test that then reads the two copies in one process.
 */
export function plainFaults(root: string): string[] {
  const out: string[] = [];
  const compiler = "packages/compiler/src";
  const pilots = resolve(root, "packages/pilots/src");
  const readsPilots = (file: string): boolean => [...reachedFiles(file)].some((f) => f.startsWith(pilots));
  for (const name of PACKAGES) {
    const folder = `packages/${name}/src`;
    for (const test of filesOf(root, folder).filter(isTest)) {
      const file = join(root, folder, test);
      const text = loadedText(file);
      const place = `${folder}/${test}`;
      const inRule = folder === compiler && !test.includes("/");
      const prints = inRule && printsModule(file);
      if (inRule && COMPUTED_IMPORT.test(text) && COMPUTED_IMPORTS[test] === undefined) out.push(`${place}: a computed import, and the rule cannot read what it loads`);
      if (inRule && !prints && PRINTER_NAME.test(text)) out.push(`${place}: it names the printer, and its imports do not reach the file of the printer`);
      if (!inRule && (reachedFiles(file).has(resolve(root, compiler, PRINTER_FILE)) || compilerImport(text))) out.push(`${place}: it reads the printer, and it is outside the folder that the rule reads`);
      if (!prints && readsPilots(file)) out.push(`${place}: it reads the pilots and does not print a module, so it reads two copies of the domains`);
    }
  }
  for (const test of Object.keys(COMPUTED_IMPORTS)) {
    const file = join(root, compiler, test);
    if (!existsSync(file) || !COMPUTED_IMPORT.test(loadedText(file))) out.push(`${compiler}/${test}: the list of computed imports names it, and it has no computed import`);
  }
  for (const copy of COPIES.filter((c) => c.from !== "packages/domains/src" && c.from !== "packages/pilots/src")) {
    for (const f of filesOf(root, copy.from).filter((path) => !isTest(path))) {
      if (domainsImport(loadedText(join(root, copy.from, f)))) out.push(`${copy.from}/${f}: it imports the domains, so a test that prints a module reads two copies`);
    }
  }
  return [...new Set(out)];
}

/** Each fault that the flip of the rule injects: a file, its text, and the words that the reason must hold. */
const PLAIN_FLIP: readonly { readonly file: string; readonly text: string; readonly words: string }[] = [
  { file: "packages/compiler/src/zz-computed.test.ts", text: "await import(name);\n", words: "a computed import" },
  { file: "packages/compiler/src/zz-name.test.ts", text: 'import { emitModule } from "./other.ts";\n', words: "do not reach the file of the printer" },
  { file: "packages/domains/src/zz-outside.test.ts", text: 'import "../../compiler/src/module.ts";\n', words: "outside the folder" },
  { file: "packages/compiler/src/zz-pilots.test.ts", text: 'import "../../pilots/src/a.ts";\n', words: "two copies of the domains" },
  { file: "packages/testkit/src/zz-helper.ts", text: 'import { Vec2 } from "@mark1russell7/vex-domains";\n', words: "imports the domains" },
];

/**
 * This function shows that `plainFaults` can fail, for its stated reason. A copy with one fault must give that reason only,
 * and a clean copy must give no fault. It gives a line for each row and the count of the rows that did not read so.
 */
export function plainFlip(root: string): { readonly lines: readonly string[]; readonly failed: number } {
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write("packages/compiler/src/module.ts", "export const printer = 1;\n");
  write("packages/pilots/src/a.ts", "export const a = 1;\n");
  for (const [test, why] of Object.entries(COMPUTED_IMPORTS)) write(`packages/compiler/src/${test}`, `// ${why}\nimport("./module.ts"); await import(url);\n`);
  const lines: string[] = [];
  let failed = 0;
  const row = (name: string, read: boolean, found: readonly string[]): void => {
    if (!read) failed += 1;
    lines.push(`${read ? "ok" : "FAIL"} the rule of the plain domains, ${name}: ${found.length === 0 ? "no fault" : found.join(" | ")}`);
  };
  const clean = plainFaults(root);
  row("clean copy", clean.length === 0, clean);
  for (const fault of PLAIN_FLIP) {
    write(fault.file, fault.text);
    importsRead.clear();
    const found = plainFaults(root);
    row(fault.words, found.length === 1 && (found[0] ?? "").includes(fault.words), found);
    rmSync(join(root, fault.file));
    importsRead.clear();
  }
  return { lines, failed };
}

/** The path in quotes of a mock, or of the read of the file that a mock replaces. */
const MOCK_PATH = /(\bvi\.(?:mock|importActual(?:<[^>]*>)?)\()("[^"]+")/gu;

/**
 * This function gives the text of a file in the copy, with the change of its imports. The path of each mock becomes a computed
 * path. Vitest 5 follows the mocks of a setup file, so with a literal path the setup `module-fault.setup.ts` reaches the printer
 * and Vitest selects each test file for each mutant of the compiler. That setup loads the printer only for a test that imports
 * the printer, and Vitest selects such a test by its own imports.
 */
export function textInCopy(copy: Copy, text: string): string {
  if (copy.imports === undefined) return text;
  return copy.imports.reduce((changed, [from, to]) => changed.replaceAll(from, to), text).replace(MOCK_PATH, "$1String($2)");
}

/** A relative path that a file reads by its own URL: `new URL("../x.json", import.meta.url)`. */
const FILE_READ = /\bnew URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url\s*\)/gu;

/**
 * This function gives each relative import of a copied file, and each relative read of a file by a copied test, that finds
 * no file in the copy, as `<file>: <path>`. The file of a path of the copy is the file of the repository that a copy puts at
 * that path. On 2026-11-21 a test of the core read `../package.json`, and the copy has no such file, so the dry run of each
 * part of the core failed (V-103). A source can hold the URL of a file that no test of the lane reads, so only the reads of
 * the tests count, and a test that `NOT_READ` names does not run in the lane.
 */
export function unresolvedImports(root: string): string[] {
  const lane = join(root, "tools", "mutation");
  const inCopy = (path: string): boolean =>
    COPIES.some((c) => {
      const rest = relative(join(lane, c.to), path);
      return rest !== "" && !rest.startsWith("..") && !isAbsolute(rest) && (c.tests || !isTest(path)) && existsSync(join(root, c.from, rest));
    });
  const out: string[] = [];
  for (const c of COPIES) {
    const files = readdirSync(join(root, c.from), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && (c.tests || !isTest(f)));
    for (const f of files) {
      const name = `${c.from}/${f.replaceAll("\\", "/")}`;
      const text = textInCopy(c, readFileSync(join(root, c.from, f), "utf8"));
      const reads = c.tests && isTest(f) && NOT_READ[name] === undefined ? [...text.matchAll(FILE_READ)] : [];
      for (const m of [...text.matchAll(IMPORT), ...reads]) {
        const target = m[1] ?? "";
        if (!inCopy(resolve(dirname(join(lane, c.to, f)), target))) out.push(`${name}: ${target}`);
      }
    }
  }
  return out;
}

/** The first path of a mock that the runner can read: a literal text. */
const LITERAL_MOCK = /\bvi\.(?:mock|doMock|importActual(?:<[^>]*>)?)\(\s*["'](\.{1,2}\/[^"']+)["']/gu;

/**
 * This function gives each mutated file that a setup file of the lane reaches, as `<setup file>: <mutated file>`, with paths
 * in tools/mutation. Vitest 5 follows the relative imports and the literal mocks of a setup file. It then selects each test
 * file for a mutant of such a file, and the check by name (LANE.FILES) cannot fail. This walk follows relative paths only. The
 * load check reads the selection of Vitest, so it also sees an import by the name of a package.
 */
export function mutatedInSetups(root: string): string[] {
  const lane = join(root, "tools", "mutation");
  const out: string[] = [];
  for (const setup of SETUP_FILES.map(setupPath)) {
    const seen = new Set<string>();
    const next = [setup];
    for (let at = next.pop(); at !== undefined; at = next.pop()) {
      const copy = COPIES.find((c) => (at ?? "").startsWith(`${c.to}/`));
      if (seen.has(at) || copy === undefined) continue;
      seen.add(at);
      if (copy.tests) {
        out.push(`${setup}: ${at}`);
        continue;
      }
      const source = join(root, copy.from, at.slice(copy.to.length + 1));
      if (!existsSync(source)) continue;
      const text = textInCopy(copy, readFileSync(source, "utf8")).replace(NOT_LOADED, "");
      const folder = dirname(join(lane, at));
      for (const m of [...text.matchAll(IMPORT), ...text.matchAll(LITERAL_MOCK)]) next.push(relative(lane, resolve(folder, m[1] ?? "")).replaceAll("\\", "/"));
    }
  }
  return out.toSorted();
}

/** An entry of a package of the repository in the lane: its import specifier, and its file as a path in `work/`. */
export interface LaneEntry {
  readonly specifier: string;
  readonly file: string;
}

/** The file of the entries of the lane. prepare.mjs writes it, and the plugin of `vitest.config.ts` reads it. */
export const ENTRIES_FILE = "work/entries.json";

/**
 * This function gives each entry of the export map of each package that the lane copies with its tests, as the file of the
 * copy. On 2026-11-21 the lane had an alias for `@mark1russell7/vex` only, and the test of the entry `./query` did not load
 * (V-102). So the entries come from the export maps, and a new entry of a package is in the lane with no edit.
 */
export function laneEntries(root: string): LaneEntry[] {
  const out: LaneEntry[] = [];
  for (const c of COPIES.filter((copy) => copy.tests)) {
    const pkg = JSON.parse(readFileSync(join(root, dirname(c.from), "package.json"), "utf8")) as {
      readonly name: string;
      readonly exports?: Readonly<Record<string, unknown>>;
    };
    for (const [key, target] of Object.entries(pkg.exports ?? { ".": "./src/index.ts" })) {
      if (key === "./package.json") continue;
      if (typeof target !== "string" || !target.startsWith("./src/") || !target.endsWith(".ts")) {
        throw new Error(`The lane cannot copy the entry ${pkg.name}${key.slice(1)}: its target is not a file of src/ (${JSON.stringify(target)}).`);
      }
      out.push({ specifier: `${pkg.name}${key.slice(1)}`, file: `${c.to.slice("work/".length)}/${target.slice("./src/".length)}` });
    }
  }
  return out;
}

/** An import of a value from a package. An import of a type goes away, and it needs no package at the load. */
const PACKAGE_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^."'][^"']*)["']/gmu;

/** This function gives the name of the package of an import: `a/b` is `a`, and `@a/b/c` is `@a/b`. */
const packageOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

/**
 * This function gives each import of a package by a file of a published package that the lane does not have, as
 * `<file>: <specifier>`. The lane has the packages of `tools/mutation/package.json` and the built-in modules of Node.js. An
 * import of a package that the lane copies must name an entry of that package (laneEntries): another import loads the
 * package of the workspace, not the copy, so its test kills no mutant (V-102). A test loads only some files of the other
 * copies, so `load-check.ts` reads those files.
 */
export function missingPackages(root: string): string[] {
  const lane = JSON.parse(readFileSync(join(root, "tools", "mutation", "package.json"), "utf8")) as {
    readonly dependencies: Readonly<Record<string, string>>;
    readonly devDependencies: Readonly<Record<string, string>>;
  };
  const entries = new Set(laneEntries(root).map((e) => e.specifier));
  const copied = new Set([...entries].map(packageOf));
  const has = new Set([...Object.keys(lane.dependencies), ...Object.keys(lane.devDependencies)]);
  const out: string[] = [];
  for (const c of COPIES.filter((copy) => copy.tests)) {
    const files = readdirSync(join(root, c.from), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    for (const f of files) {
      for (const m of readFileSync(join(root, c.from, f), "utf8").matchAll(PACKAGE_IMPORT)) {
        const specifier = m[1] ?? "";
        const name = packageOf(specifier);
        // A manifest has no code, so the manifest of the workspace is the same as the one of a copy.
        if (name.startsWith("node:") || specifier === `${name}/package.json`) continue;
        if (copied.has(name) ? !entries.has(specifier) : !has.has(name)) out.push(`${c.from}/${f.replaceAll("\\", "/")}: ${specifier}`);
      }
    }
  }
  return out;
}

/** The name of the configuration of the tests of a package. */
const CONFIG_FILE = "vitest.config.ts";

/** The list of the setup files in the configuration of the tests of a package. */
const SETUP_LIST = /setupFiles:\s*\[([^\]]*)\]/u;

/** A path in quotes. */
const QUOTED = /["']([^"']+)["']/gu;

/** This function gives the path in `work/` of a file of the repository, or the path of the file when no copy holds it. */
function pathInLane(file: string): string {
  const copy = COPIES.find((c) => file.startsWith(`${c.from}/`) && c.to.startsWith("work/"));
  return copy === undefined ? file : `${copy.to.slice("work/".length)}/${file.slice(copy.from.length + 1)}`;
}

/**
 * This function gives each setup file of a package with tests in the copy that the lane does not load, as
 * `<configuration>: <path in work/>`. The setup files of the tests of a package hold for the lane too.
 */
export function missingSetups(root: string): string[] {
  const out: string[] = [];
  for (const c of COPIES.filter((copy) => copy.tests)) {
    const folder = dirname(c.from);
    const config = `${folder}/${CONFIG_FILE}`;
    if (!existsSync(join(root, config))) continue;
    const list = SETUP_LIST.exec(readFileSync(join(root, config), "utf8"))?.[1] ?? "";
    for (const m of list.matchAll(QUOTED)) {
      const file = pathInLane(relative(root, resolve(root, folder, m[1] ?? "")).replaceAll("\\", "/"));
      if (!SETUP_FILES.includes(file)) out.push(`${config}: ${file}`);
    }
  }
  return out;
}

/** The four published packages of the lane. */
export const PACKAGES: readonly string[] = ["core", "domains", "testkit", "compiler"];

/** The modules of the kernel of coeval in the core (docs/REVIEW.md, decision D13). */
const KERNEL: ReadonlySet<string> = new Set(["kernel.ts", "plan.ts", "same.ts", "document.ts", "deps.ts", "write.ts"]);

/** The file of the printer of the standalone modules. This file is a group of its own. */
const MODULE_FILE = "module.ts";

/** The files of the packages that hold no code of a package, as paths of a package folder. */
const NOT_MUTATED: ReadonlySet<string> = new Set(["core/test-support.ts", "testkit/fc-setup.ts", "testkit/repo-root.ts", "testkit/arbitraries.ts", "testkit/builder-model-arbitraries.ts", "testkit/sheet-arbitraries.ts"]);

/** The groups of files of a full run, in the order of the jobs. */
const GROUPS: readonly string[] = ["core.kernel", "core.base", "domains", "testkit", "compiler.module", "compiler.rest"];

/** The root of the repository. */
const REPO = fileURLToPath(new URL("../../", import.meta.url));

/** A part with a number: `core.base.2`. */
const NUMBERED = /^(.+)\.(\d+)$/u;

/** A part that names one module of the domains, so that a dispatch can read that module alone. */
const DOMAIN_FILE = /^domains\.([a-z][\w-]*)$/u;

/** The closing line of a method of a class, or of a function at the top of a file. */
const CLOSING_LINE = /^ {0,2}\}$/u;

/** This function tells for each line of the files of a group if a part can end there: a closing line, or the last line of a file. */
function endOfPart(files: readonly WeightedFile[]): (at: number) => boolean {
  const ends = files.flatMap((file) => file.lines.map((line, at) => at === file.lines.length - 1 || CLOSING_LINE.test(line)));
  return (at) => ends[at] === true;
}

/** This function gives the files of a group, with the minutes of each line in the slowest of the last full runs (LANE.TIMES). */
function timedFiles(root: string, group: string, maps?: Readonly<Record<string, CostMap>>): WeightedFile[] {
  const files = weightedFiles(root, groupFiles(root, group), maps);
  const minutes = minutesOfLines(files.map((file) => ({ path: file.path, segments: segmentsOf(file.lines.join("\n")), weights: file.weights })), laneTimes(root));
  return files.map((file, index) => ({ ...file, weights: minutes[index] ?? [] }));
}

/**
 * This function gives the files of a group with the weight of each line in the cut: its share of the target of a part.
 * Two measures give a share, and the larger one counts. The slowest of the last full runs has the target `TARGET_MINUTES`
 * (LANE.TIMES). The cost maps hold the median runner, so they have the smaller target `MEASURED_TARGET_MINUTES`
 * (LANE.CLOCK). A part with a weight of 1 or less thus holds both targets.
 */
function sharedFiles(root: string, group: string): WeightedFile[] {
  const timed = timedFiles(root, group);
  return weightedFiles(root, groupFiles(root, group)).map((file, index) => ({
    ...file,
    weights: file.weights.map((netMs, at) => Math.max((timed[index]?.weights[at] ?? 0) / TARGET_MINUTES, clockMinutes(netMs) / MEASURED_TARGET_MINUTES)),
  }));
}

/**
 * This function gives the count of the parts of a group: the smallest count with at most the target for each part. The
 * count is not a fixed number, because a group with new code or a slower test needs one more part (LANE.TIMES).
 */
function countOf(files: readonly WeightedFile[]): number {
  return partCount(files.flatMap((file) => file.weights), endOfPart(files), 1);
}

/** This function gives the parts of a group: the group itself, or its numbered parts. */
function partsOfGroup(root: string, group: string): string[] {
  const count = countOf(sharedFiles(root, group));
  return count === 1 ? [group] : Array.from({ length: count }, (_unused, index) => `${group}.${String(index + 1)}`);
}

/** This function gives each part of a full run of the lane, in the order of the jobs. */
export function laneParts(root: string = REPO): string[] {
  return GROUPS.flatMap((group) => partsOfGroup(root, group));
}

/** This function gives the package of a part: `core.base.2` is `core`. */
export function packageOfPart(part: string): string {
  return part.split(".")[0] ?? part;
}

/** This function gives the source files of a package that the lane mutates, as paths of its package folder. No golden file is one of them (LANE.GOLDEN). */
function sourceFiles(root: string, name: string): string[] {
  return readdirSync(join(root, "packages", name, "src"), { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".ts") && !isTest(file) && !isGolden(file) && file !== "index.ts" && !NOT_MUTATED.has(`${name}/${file}`))
    .toSorted();
}

/** A segment of a text: a run of lines that ends on a closing line, with the name of its first declaration. */
export interface Segment {
  readonly key: string;
  /** This is the first line of the segment, counted from 1. */
  readonly start: number;
  /** This is the last line of the segment, counted from 1. */
  readonly end: number;
}

/** The first line of a declaration at the top of a file or in a class body, with its name. */
const DECLARATION = /^ {0,2}(?:export +)?(?:(?:async|static|private|protected|public|readonly|get|set|declare|abstract) +)*(?:(?:function\*?|class|const|let|interface|type|enum) +)?([#$A-Za-z_][\w$]*) *[(<=:{]/u;

/** The words that start a statement and not a declaration. */
const STATEMENTS: ReadonlySet<string> = new Set(["if", "for", "while", "switch", "return", "throw", "do", "try", "catch", "else"]);

/**
 * This function cuts a text into segments. Each segment ends on a closing line, and the last segment ends on the last line.
 * The key of a segment is the name of its first declaration, with `#2` for the second segment of that name. A key thus
 * stays the same when a change moves the lines, so a cost map of the segments outlives a change of other segments.
 */
export function segmentsOf(text: string): Segment[] {
  const lines = text.split(/\r?\n/u);
  const segments: Segment[] = [];
  const seen = new Map<string, number>();
  let start = 1;
  let name: string | undefined;
  const close = (end: number): void => {
    const base = name ?? `@${segments.length + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    segments.push({ key: n === 1 ? base : `${base}#${n}`, start, end });
    start = end + 1;
    name = undefined;
  };
  lines.forEach((line, index) => {
    const declared = DECLARATION.exec(line)?.[1];
    if (name === undefined && declared !== undefined && !STATEMENTS.has(declared)) name = declared;
    if (CLOSING_LINE.test(line)) close(index + 1);
  });
  if (start <= lines.length) close(lines.length);
  return segments;
}

/**
 * The cost map of a file: the planned net time of each segment, in milliseconds. A dry run gives the time of its plan
 * (LANE.COST). A full run gives the measured time as a planned time with the same clock (LANE.CLOCK).
 */
export interface CostMap {
  /** This is the run that gave the plan or the measured times. */
  readonly run: string;
  readonly segments: Readonly<Record<string, number>>;
}

/**
 * This function gives the cost map of a text from the plan of its lines: the planned net time of each segment. The plan of
 * a line is `[line, runs, static runs, net ms]`, with lines counted from 1.
 */
export function costMapOf(text: string, run: string, lines: readonly (readonly [number, number, number, number])[]): CostMap {
  const segments = segmentsOf(text);
  const cost: Record<string, number> = Object.fromEntries(segments.map((segment) => [segment.key, 0]));
  for (const [line, , , netMs] of lines) {
    const segment = segments.find((s) => s.start <= line && line <= s.end);
    if (segment !== undefined) cost[segment.key] = (cost[segment.key] ?? 0) + netMs;
  }
  return { run, segments: cost };
}

/**
 * This function gives the weight of each line of a text from a cost map. A segment spreads its cost over its lines. A
 * segment that the map does not name has the mean cost of a line of the named segments, so a new function has a cost too.
 */
export function lineWeights(text: string, map: CostMap): number[] {
  const segments = segmentsOf(text);
  const named = segments.filter((s) => map.segments[s.key] !== undefined);
  const namedLines = named.reduce((sum, s) => sum + s.end - s.start + 1, 0);
  const namedCost = named.reduce((sum, s) => sum + (map.segments[s.key] ?? 0), 0);
  const mean = namedLines === 0 ? 1 : namedCost / namedLines;
  const weights: number[] = [];
  for (const s of segments) {
    const size = s.end - s.start + 1;
    const cost = map.segments[s.key];
    for (let line = 0; line < size; line += 1) weights.push(cost === undefined ? mean : cost / size);
  }
  return weights;
}

/**
 * This function gives the last line of each part of a text but the last, and the count of its lines. The end of a part is
 * the closing line of a method, by the cut of `endsOf`, of the lines or of the weights when the call gives a weight for each line.
 * A mutant of the body of a method thus stays in one part.
 */
export function partEnds(text: string, count: number, weights?: readonly number[]): { readonly ends: number[]; readonly lines: number } {
  const lines = text.split(/\r?\n/u);
  return endsOf(lines, (at) => CLOSING_LINE.test(lines[at] ?? ""), count, weights);
}

/** The weight of a cut into parts: the weight of its largest part, and the sum of the squares of the weights of its parts. */
interface CutWeight {
  readonly max: number;
  readonly squares: number;
  /** This is the index of the candidate before the last part of the cut, or -1 for a cut of one part. */
  readonly before: number;
}

/**
 * This function gives the lightest cut of the lines at the candidates into `count` parts, as the index of the candidate at
 * the end of each part but the last. With a limit, a cut with a part over the limit is not a cut, and the lightest cut has
 * the smallest squares. With no limit, the lightest cut has the smallest largest part, then the smallest squares.
 */
function lightestCut(candidates: readonly number[], sumTo: (at: number) => number, total: number, count: number, limit?: number): { readonly picks: number[]; readonly max: number } {
  const lighter = (x: CutWeight, y: CutWeight | undefined): boolean =>
    y === undefined || (limit === undefined ? x.max < y.max || (x.max === y.max && x.squares < y.squares) : x.squares < y.squares);
  const extend = (prior: CutWeight | undefined, from: number, to: number, before: number): CutWeight | undefined => {
    const weight = sumTo(to) - sumTo(from);
    if (prior === undefined || (limit !== undefined && weight > limit)) return undefined;
    return { max: Math.max(prior.max, weight), squares: prior.squares + weight ** 2, before };
  };
  const start: CutWeight = { max: 0, squares: 0, before: -1 };
  // cuts[p][k] is the lightest cut of the lines up to the candidate k into p + 1 parts.
  const cuts: (CutWeight | undefined)[][] = [candidates.map((end) => extend(start, -1, end, -1))];
  for (let part = 1; part < count - 1; part += 1) {
    const last = cuts[part - 1] ?? [];
    cuts.push(
      candidates.map((end, k) => {
        let best: CutWeight | undefined;
        // The last part grows as its start goes back. So the search stops at a last part that alone is too heavy. An equal cut
        // replaces the one before it, so the cut with the earliest start wins.
        for (let i = k - 1; i >= part - 1; i -= 1) {
          const from = candidates[i] ?? -1;
          if (sumTo(end) - sumTo(from) > (limit ?? best?.max ?? Number.POSITIVE_INFINITY)) break;
          const cut = extend(last[i], from, end, i);
          if (cut !== undefined && (best === undefined || !lighter(best, cut))) best = cut;
        }
        return best;
      }),
    );
  }
  let best: CutWeight | undefined;
  (cuts[count - 2] ?? []).forEach((prior, k) => {
    const cut = extend(prior, candidates[k] ?? -1, total, k);
    if (cut !== undefined && lighter(cut, best)) best = cut;
  });
  const picks: number[] = [];
  let at = best?.before ?? -1;
  for (let part = count - 2; part >= 0; part -= 1) {
    picks.unshift(at);
    at = cuts[part]?.[at]?.before ?? -1;
  }
  return { picks, max: best?.max ?? Number.POSITIVE_INFINITY };
}

/**
 * This function gives the last line of each part of a run of lines but the last, counted from 1, and the count of the lines.
 * A line is an end line when `isEnd` of its index from 0 is true. Of all cuts at end lines into `count` parts, the function
 * takes the cuts with the smallest largest part, and of these the cut with the smallest sum of squares. A part that holds
 * a large segment thus does not change the balance of the other parts. With no weights, each line has the weight 1.
 */
function endsOf(lines: readonly string[], isEnd: (at: number) => boolean, count: number, weights?: readonly number[]): { readonly ends: number[]; readonly lines: number } {
  if (count < 2) return { ends: [], lines: lines.length };
  const sums: number[] = [];
  let total = 0;
  for (let at = 0; at < lines.length; at += 1) {
    total += weights === undefined ? 1 : (weights[at] ?? 0);
    sums.push(total);
  }
  // A position of the sums is a line from 0. The position -1 is before the first line, and the total is after the last line.
  const sumTo = (at: number): number => (at < 0 ? 0 : at >= lines.length ? total : (sums[at] ?? 0));
  // The candidates are the end lines before the last line. A cut after the last line gives an empty part.
  const candidates = Array.from({ length: Math.max(0, lines.length - 1) }, (_unused, at) => at).filter(isEnd);
  if (candidates.length < count - 1) throw new Error("The text has no closing line for the end of a part.");
  const { max } = lightestCut(candidates, sumTo, lines.length, count);
  const { picks } = lightestCut(candidates, sumTo, lines.length, count, max);
  return { ends: picks.map((pick) => (candidates[pick] ?? 0) + 1), lines: lines.length };
}

/** A file of a group: its path of the lane, its lines, and the weight of each line. */
export interface WeightedFile {
  readonly path: string;
  readonly lines: readonly string[];
  readonly weights: readonly number[];
}

/**
 * This function cuts the files of a group into `count` parts of near the same weight, and it gives the entries of `mutate`
 * of each part. The files follow one another in their order. The end of a part is the closing line of a method, or the last
 * line of a file, near the share of the weights of the part. A part holds whole files, and a range of lines of a file at
 * each end. Each input gives one result, so the plan and each job of a run read the same parts (LANE.PARTS).
 */
export function cutByCost(files: readonly WeightedFile[], count: number): string[][] {
  const lines = files.flatMap((file) => file.lines);
  const starts: number[] = [];
  let at = 0;
  for (const file of files) {
    starts.push(at);
    at += file.lines.length;
  }
  // The last line of each file but the last file is an end. The last part ends at the last line of all files.
  const fileEnds = new Set(starts.slice(1).map((start) => start - 1));
  const isEnd = (line: number): boolean => fileEnds.has(line) || CLOSING_LINE.test(lines[line] ?? "");
  const { ends } = endsOf(lines, isEnd, count, files.flatMap((file) => file.weights));
  return Array.from({ length: count }, (_unused, part) => {
    const from = (ends[part - 1] ?? 0) + 1;
    const to = ends[part] ?? lines.length;
    return files.flatMap((file, index) => {
      const start = starts[index] ?? 0;
      const first = Math.max(from, start + 1) - start;
      const last = Math.min(to, start + file.lines.length) - start;
      if (first > last) return [];
      return [first === 1 && last === file.lines.length ? file.path : `${file.path}:${String(first)}-${String(last)}`];
    });
  });
}

/** The file of the cost maps of the lane, in tools/mutation: a map for each file that the lane mutates (LANE.COST). */
export const COSTS_FILE = "costs.json";

/** This function gives the cost maps of the lane, by the path of the lane of each file, or none with no file. */
export function costMaps(root: string): Readonly<Record<string, CostMap>> {
  const path = join(root, "tools", "mutation", COSTS_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, CostMap>) : {};
}

/** This function gives the paths of the lane of files of a package. */
function inWork(name: string, files: readonly string[]): string[] {
  return files.map((file) => `work/${name}/${file}`);
}

/** This function gives the files of a group of files, as paths of the lane. */
function groupFiles(root: string, group: string): string[] {
  if (PACKAGES.includes(group)) return inWork(group, sourceFiles(root, group));
  if (group === "core.kernel") return inWork("core", sourceFiles(root, "core").filter((file) => KERNEL.has(file)));
  if (group === "core.base") return inWork("core", sourceFiles(root, "core").filter((file) => !KERNEL.has(file)));
  if (group === "compiler.module") return inWork("compiler", [MODULE_FILE]);
  if (group === "compiler.rest") return inWork("compiler", sourceFiles(root, "compiler").filter((file) => file !== MODULE_FILE));
  throw new Error(`The lane does not have the part ${group}.`);
}

/** This function gives the path in the repository of a path of the lane. */
function sourcePath(root: string, path: string): string {
  const [, name, file] = /^work\/([^/]+)\/(.+)$/u.exec(path) ?? [];
  return join(root, "packages", name ?? "", "src", file ?? "");
}

/**
 * This function gives the weight of each line of each file, from the cost maps. A file that no map names has the mean
 * weight of a line of the files with a map, so a new file has a cost too. With no map, each line has the weight 1.
 */
export function weightedFiles(root: string, paths: readonly string[], maps: Readonly<Record<string, CostMap>> = costMaps(root)): WeightedFile[] {
  const texts = paths.map((path) => ({ path, text: readFileSync(sourcePath(root, path), "utf8") }));
  const known = texts.flatMap(({ path, text }) => {
    const map = maps[path];
    return map === undefined ? [] : [lineWeights(text, map)];
  });
  const lineCount = known.reduce((n, w) => n + w.length, 0);
  const mean = lineCount === 0 ? 1 : known.flat().reduce((n, w) => n + w, 0) / lineCount;
  return texts.map(({ path, text }) => {
    const lines = text.split(/\r?\n/u);
    const map = maps[path];
    return { path, lines, weights: map === undefined ? lines.map(() => mean) : lineWeights(text, map) };
  });
}

/** This function gives the files, the count of the parts and the index from 0 of a numbered part. A part that the lane does not have stops the run. */
function numberedPart(root: string, part: string): { readonly files: readonly WeightedFile[]; readonly count: number; readonly index: number } | undefined {
  const [, group, number] = NUMBERED.exec(part) ?? [];
  if (group === undefined || number === undefined) return undefined;
  const files = GROUPS.includes(group) ? sharedFiles(root, group) : [];
  const count = files.length === 0 ? 0 : countOf(files);
  const index = Number(number) - 1;
  if (index < 0 || index >= count) throw new Error(`The lane does not have the part ${part}.`);
  return { files, count, index };
}

/**
 * This function gives the entries of the option `mutate` of Stryker for a part. A part is a package, a group, a numbered
 * part of a group, or one module of the domains. An entry is a path of the lane. When a part holds only some lines of a
 * file, its entry adds the range of these lines.
 */
export function mutateOf(root: string, part: string): string[] {
  const numbered = numberedPart(root, part);
  if (numbered !== undefined) return cutByCost(numbered.files, numbered.count)[numbered.index] ?? [];
  const domainFile = DOMAIN_FILE.exec(part)?.[1];
  if (domainFile !== undefined) return [`work/domains/${domainFile}.ts`];
  return groupFiles(root, part);
}

/**
 * This function gives each part of a full run with its entries, in the order of the jobs. It cuts each group one time. A
 * call of `mutateOf` for each part cuts the group again for each of its parts, so a caller that reads all parts uses this
 * function (LANE.DELAY).
 */
export function entriesOfParts(root: string = REPO): (readonly [part: string, entries: readonly string[]])[] {
  return GROUPS.flatMap((group): (readonly [string, readonly string[]])[] => {
    const files = sharedFiles(root, group);
    const count = countOf(files);
    if (count === 1) return [[group, groupFiles(root, group)]];
    return cutByCost(files, count).map((entries, index) => [`${group}.${String(index + 1)}`, entries]);
  });
}

/** This function gives the sum of the weights of the lines of the entries of a part. The files are all files of its group. */
function weightOfPart(root: string, part: string, weighted: (group: string) => readonly WeightedFile[]): number {
  const group = GROUPS.find((name) => part === name || part.startsWith(`${name}.`)) ?? part;
  const files = new Map(weighted(group).map((file) => [file.path, file]));
  return mutateOf(root, part).reduce((sum, entry) => {
    const [path = entry, range] = entry.split(":");
    const weights = files.get(path)?.weights ?? [];
    const [first = 1, last = weights.length] = range === undefined ? [] : range.split("-").map(Number);
    return sum + weights.slice(first - 1, last).reduce((n, w) => n + w, 0);
  }, 0);
}

/**
 * This function gives the minutes of a part in the slowest of the last full runs (LANE.TIMES). With no measured time of its
 * group, this is the estimate of the cost maps.
 */
export function minutesOfPart(root: string, part: string, maps: Readonly<Record<string, CostMap>> = costMaps(root)): number {
  return weightOfPart(root, part, (group) => timedFiles(root, group, maps));
}

/** This function gives the planned net time of a part in milliseconds under the cost maps (LANE.COST, LANE.CLOCK). */
export function plannedMs(root: string, part: string, maps: Readonly<Record<string, CostMap>> = costMaps(root)): number {
  return weightOfPart(root, part, (group) => weightedFiles(root, groupFiles(root, group), maps));
}

/**
 * This function gives the cut of a full run by the names of the segments, from the entries of each part: for each file,
 * each part and the last segment that it holds. The file `times.json` keeps it beside the minutes of the parts (LANE.TIMES).
 */
export function cutOfLane(root: string, parts: readonly (readonly [part: string, entries: readonly string[]])[]): CutTimes["files"] {
  const out: Record<string, FileCut> = {};
  for (const [part, entries] of parts) {
    for (const entry of entries) {
      const [path = entry, range] = entry.split(":");
      const segments = segmentsOf(readFileSync(sourcePath(root, path), "utf8"));
      const last = range === undefined ? undefined : Number(range.split("-")[1]);
      const key = (last === undefined ? segments.at(-1) : segments.find((s) => s.end === last))?.key ?? "";
      out[path] = [...(out[path] ?? []), [part, key]];
    }
  }
  return out;
}

/**
 * The test files of the four packages that no part of the lane reads, as paths of the repository, each with its reason. The
 * load check and the gate fail on a test file that no part reads and that this list does not name (LANE.FILES).
 */
export const NOT_READ: Readonly<Record<string, string>> = {
  "packages/core/src/spec-coverage.test.ts": "This test reads the spec by a path from packages/core, so it does not start in the copy.",
  "packages/compiler/src/names-gate.test.ts": "This test reads work/test, and Stryker does not mutate that folder. So this test stops no mutant.",
  "packages/domains/src/docs-gate.test.ts": "This test reads the README and the spec by a path from packages/domains, so it does not start in the copy.",
  "packages/domains/src/growth-time.test.ts": "This test reads the clock, and the counters of Stryker change each time. The test growth.test.ts counts the reads in the lane.",
  "packages/testkit/src/mutation-lane.test.ts": "This test reads the files of the lane in tools/mutation, and Stryker does not mutate them. So this test stops no mutant.",
  "packages/core/bench/gate-run.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/core/bench/gate-limits.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/core/bench/measure.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/core/bench/paired.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/ablation.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/alloc.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/alloc-limit.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/gate-limits.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/gate-reads.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/gc.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/in-app.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/limit-walk.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
  "packages/compiler/bench/weekly-reach.test.ts": "This test reads the code of a bench. The lane copies src only, and it does not mutate a bench.",
};

/** The folders of a package that hold no test file of the package. */
const NOT_SOURCE: ReadonlySet<string> = new Set(["node_modules", "dist", "coverage"]);

/** This function gives each test file in a folder, as paths of that folder. */
function testsIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return NOT_SOURCE.has(entry.name) ? [] : testsIn(join(folder, entry.name)).map((file) => `${entry.name}/${file}`);
    return isTest(entry.name) ? [entry.name] : [];
  });
}

/** This function gives each test file of the four packages on the disk, as paths of the repository. */
export function testFilesOnDisk(root: string): string[] {
  return PACKAGES.flatMap((name) => testsIn(join(root, "packages", name)).map((file) => `packages/${name}/${file}`)).toSorted();
}

/** This function gives the package of a path of the repository: `packages/core/src/a.ts` is `core`. */
export function packageOfPath(path: string): string {
  return path.split("/")[1] ?? path;
}

/**
 * This function gives each test file on the disk that no part reads and that `NOT_READ` does not name, as paths of the
 * repository. The set holds the test files that the parts read, as paths of the lane.
 */
export function unreadTests(root: string, read: ReadonlySet<string>): string[] {
  return testFilesOnDisk(root).filter((file) => !read.has(`work/${pathInLane(file)}`) && NOT_READ[file] === undefined);
}

/** This function gives each entry of `NOT_READ` that is not true: its file is not on the disk, or a part reads its file. */
export function staleEntries(root: string, read: ReadonlySet<string>): string[] {
  const onDisk = new Set(testFilesOnDisk(root));
  return Object.keys(NOT_READ).filter((file) => !onDisk.has(file) || read.has(`work/${pathInLane(file)}`));
}

/** The file in which the load check saves its selection, as a path in this folder. Each job of the lane copies it beside its report. */
export const SELECTION_FILE = "work/lane-selection.json";

/** The load check writes the version of its runner and the folder that gives it to this file, for the record of the run. */
export const RUNNER_FILE = "work/lane-runner.json";

/**
 * The load check gives this option to `collect` of the runner. Under Vitest 5 the default form parses a file and does not
 * start it, so it does not see a missing package. The script `load-run-flip.ts` reads this option on that version.
 */
export const COLLECT_OPTIONS: { readonly staticParse: false } = { staticParse: false };

/** This function gives the path of the lane that a changed file of the repository selects, if it selects one. */
function selectedBy(path: string): string | undefined {
  const copy = COPIES.find((c) => c.tests && path.startsWith(`${c.from}/`));
  if (copy === undefined) return undefined;
  return `${copy.to}/${path.slice(copy.from.length + 1).replace(/\.test\.ts$/u, ".ts")}`;
}

/** This function keeps the entries of `mutate` whose file is in `files`. An entry can have a range of lines. */
export function entriesIn(entries: readonly string[], files: readonly string[]): string[] {
  return entries.filter((entry) => files.includes(entry.split(":")[0] ?? entry));
}

/**
 * This function gives the parts and the files of a run over the changed files of the repository. A changed test file also
 * selects the source file of the same name. A file with no such link waits for the next full run.
 */
export function changedParts(root: string, changed: readonly string[]): { readonly parts: string[]; readonly files: string[] } {
  const selected = [...new Set(changed.map(selectedBy))].filter((file) => file !== undefined);
  const held = entriesOfParts(root)
    .map(([part, entries]) => ({ part, entries: entriesIn(entries, selected) }))
    .filter(({ entries }) => entries.length > 0);
  const known = new Set(held.flatMap(({ entries }) => entries).map((entry) => entry.split(":")[0] ?? entry));
  return { parts: held.map(({ part }) => part), files: selected.filter((file) => known.has(file)).toSorted() };
}

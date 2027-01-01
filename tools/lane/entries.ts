// The rules of Vex for the mutation lane. The lane file is `mutation.json`, and @mark1russell7/rigor-mutation makes the
// copies, the parts, the scores and the gates from it. This file has only the rules of the copies that the shared lane
// cannot know: the file of each entry of a package, and the test files that read the domains that Stryker does not mutate.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findFiles, findUp, matchesGlob } from "@mark1russell7/files";

/** A folder of the repository that the lane copies, as `mutation.json` states it. Without `tests`, the copy keeps the test files. */
interface Copy {
  readonly from: string;
  readonly to: string;
  readonly tests?: boolean;
  /** Each start of a relative path that the copy changes, and its new start. The longest start that fits a path holds. */
  readonly imports?: Readonly<Record<string, string>>;
}

/** The part of a package of `mutation.json` that this file reads. */
interface LanePackage {
  readonly mutate: readonly string[];
  readonly copies: readonly Copy[];
  readonly computedImports?: Readonly<Record<string, string>>;
}

/** This function gives the packages of the lane, from the lane file of a repository. */
function lanePackages(root: string): Readonly<Record<string, LanePackage>> {
  return (JSON.parse(readFileSync(join(root, "mutation.json"), "utf8")) as { readonly packages: Readonly<Record<string, LanePackage>> }).packages;
}

/** This function gives the copies of the lane. Each package of the lane has the same copies (`otherCopies`). */
export const copiesOf = (root: string): readonly Copy[] => Object.values(lanePackages(root))[0]?.copies ?? [];

/**
 * This function gives each package of the lane whose copies are not the copies of the first package. The lane file states the
 * copies one time for each package, and this file reads only the first list. The packages also write to the same folders.
 */
export function otherCopies(root: string): string[] {
  const first = JSON.stringify(copiesOf(root));
  return Object.entries(lanePackages(root)).flatMap(([name, pkg]) => (JSON.stringify(pkg.copies) === first ? [] : [name]));
}

/** This function gives the copies with the test files: the four published packages. */
const testedCopies = (root: string): readonly Copy[] => copiesOf(root).filter((c) => c.tests !== false);

/**
 * This function gives the root of the repository. Stryker starts the tests in a copy of this folder
 * (`.stryker-tmp/sandbox-*`), so the search goes up from the folder of this file.
 */
export function laneRoot(): string {
  const file = findUp("pnpm-workspace.yaml", dirname(fileURLToPath(import.meta.url)));
  if (file === null) throw new Error("The lane finds no pnpm-workspace.yaml in the folders above it.");
  return dirname(file);
}

/** An entry of a package of the repository in the lane: its import specifier, and its file as a path of the lane. */
export interface LaneEntry {
  readonly specifier: string;
  readonly file: string;
}

/**
 * This function gives each entry of the export map of each package that the lane copies with its tests, as the file of the
 * copy. On 2026-11-21 the lane had an alias for `@mark1russell7/vex` only, and the test of the entry `./query` did not load
 * (V-102). So the entries come from the export maps, and a new entry of a package is in the lane with no edit.
 */
export function laneEntries(root: string): LaneEntry[] {
  return testedCopies(root).flatMap((c) => {
    const pkg = JSON.parse(readFileSync(join(root, dirname(c.from), "package.json"), "utf8")) as {
      readonly name: string;
      readonly exports?: Readonly<Record<string, unknown>>;
    };
    return Object.entries(pkg.exports ?? { ".": "./src/index.ts" })
      .filter(([key]) => key !== "./package.json")
      .map(([key, target]) => {
        if (typeof target !== "string" || !target.startsWith("./src/") || !target.endsWith(".ts")) {
          throw new Error(`The lane cannot copy the entry ${pkg.name}${key.slice(1)}: its target is not a file of src/ (${JSON.stringify(target)}).`);
        }
        return { specifier: `${pkg.name}${key.slice(1)}`, file: `${c.to}/${target.slice("./src/".length)}` };
      });
  });
}

/** An import of a value from a package. An import of a type goes away, and it needs no package at the load. */
const PACKAGE_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^."'][^"']*)["']/gmu;

/** This function gives the name of the package of an import: `a/b` is `a`, and `@a/b/c` is `@a/b`. */
const packageOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

/** This function states if a file is a test file. */
const isTest = (file: string): boolean => file.endsWith(".test.ts");

/** This function gives each TypeScript file of a folder of the repository, as paths of that folder. */
const filesOf = (root: string, folder: string): string[] =>
  findFiles({ root: join(root, folder), include: ["**/*.ts"] }).map((f) => relative(join(root, folder), f).replaceAll("\\", "/"));

/**
 * This function gives each import of a package by a file of a published package that the lane does not have, as
 * `<file>: <specifier>`. The lane has the packages of `tools/lane/package.json` and the built-in modules of Node.js. An
 * import of a package that the lane copies must name an entry of that package (`laneEntries`). Another import loads the
 * package of the workspace, not the copy, so its test kills no mutant (V-102).
 */
export function missingPackages(root: string): string[] {
  const lane = JSON.parse(readFileSync(join(root, "tools", "lane", "package.json"), "utf8")) as {
    readonly dependencies: Readonly<Record<string, string>>;
    readonly devDependencies: Readonly<Record<string, string>>;
  };
  const entries = new Set(laneEntries(root).map((e) => e.specifier));
  const copied = new Set([...entries].map(packageOf));
  const has = new Set([...Object.keys(lane.dependencies), ...Object.keys(lane.devDependencies)]);
  const missing = (specifier: string): boolean => {
    const name = packageOf(specifier);
    if (name.startsWith("node:")) return false;
    return copied.has(name) ? !entries.has(specifier) : !has.has(name);
  };
  return testedCopies(root).flatMap((c) =>
    filesOf(root, c.from).flatMap((f) =>
      [...readFileSync(join(root, c.from, f), "utf8").matchAll(PACKAGE_IMPORT)]
        .map((m) => m[1] ?? "")
        .filter(missing)
        .map((specifier) => `${c.from}/${f}: ${specifier}`),
    ),
  );
}

/** A comment at the start of a line, and an import or an export of a type. Neither of them loads a file. */
const NOT_LOADED = /^\s*\/\*[\s\S]*?\*\/|^\s*\/\/.*$|^\s*(?:import|export)\s+type\b[^;]*;/gmu;

/** A relative import or export of a module: `from "./x"`, `import "./x"` or `import("./x")`. */
const IMPORT = /(?:\bfrom|\bimport\(?)\s*["'](\.{1,2}\/[^"']+)["']/gu;

/** This function gives the text of a file without the parts that load no file. */
const loadedText = (file: string): string => readFileSync(file, "utf8").replace(NOT_LOADED, "");

/** A function that gives the file of an import of a package, or nothing for a package that the walk does not follow. */
type FileOf = (specifier: string, importer: string) => string | undefined;

/** This function gives each file that the relative imports of a file reach, and the file. With `fileOf`, it also follows the imports of packages. */
function reachedFiles(file: string, fileOf?: FileOf): ReadonlySet<string> {
  const seen = new Set<string>();
  const next = [resolve(file)];
  for (let at = next.pop(); at !== undefined; at = next.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    if (!existsSync(at)) continue;
    const folder = dirname(at);
    const importer = at;
    const text = loadedText(at);
    next.push(...[...text.matchAll(IMPORT)].map((m) => resolve(folder, m[1] ?? "")));
    if (fileOf !== undefined) next.push(...[...text.matchAll(PACKAGE_IMPORT)].map((m) => fileOf(m[1] ?? "", importer)).filter((x) => x !== undefined));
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
 * imports only. `plainFaults` refuses an import of the compiler by its package name only outside the folder of the rule.
 * This limit is stated and has no gate.
 */
export function printsModule(file: string): boolean {
  return reachedFiles(file).has(resolve(dirname(file), PRINTER_FILE));
}

/** A computed import: the argument of `import(` does not start with a quote. */
const COMPUTED_IMPORT = /\bimport\(\s*(?!["'])/u;

/** The name of the printer in the code of a test file. */
const PRINTER_NAME = /\bemitModule\b/u;

/** This function states if a text imports a value from a package whose specifier fits a pattern. */
const importsOf = (text: string, pattern: RegExp): boolean => [...text.matchAll(PACKAGE_IMPORT)].some((m) => pattern.test(m[1] ?? ""));

/**
 * This function gives each fault of the rule of the two copies of the domains, as `<file>: <reason>`. `vitest.config.ts` gives
 * the plain copy to a test file of the compiler that prints a module and to the pilots, and the mutated copy to each other
 * file. A fault is a file that this rule cannot classify, or a test that then reads the two copies in one process.
 */
export function plainFaults(root: string): string[] {
  const compiler = "packages/compiler/src";
  const pilots = resolve(root, "packages/pilots/src");
  const printer = resolve(root, compiler, PRINTER_FILE);
  const computed = new Set(Object.keys(lanePackages(root)["compiler"]?.computedImports ?? {}).filter((f) => f.startsWith("work/compiler/")).map((f) => f.slice("work/compiler/".length)));
  const testFaults = (folder: string, test: string): string[] => {
    const file = join(root, folder, test);
    const text = loadedText(file);
    const reached = reachedFiles(file);
    const inRule = folder === compiler && !test.includes("/");
    const prints = inRule && reached.has(printer);
    return [
      ...(inRule && COMPUTED_IMPORT.test(text) && !computed.has(test) ? ["a computed import, and the rule cannot read what it loads"] : []),
      ...(inRule && !prints && PRINTER_NAME.test(text) ? ["it names the printer, and its imports do not reach the file of the printer"] : []),
      ...(!inRule && (reached.has(printer) || importsOf(text, /^@mark1russell7\/vex-compiler/u)) ? ["it reads the printer, and it is outside the folder that the rule reads"] : []),
      ...(!prints && [...reached].some((f) => f.startsWith(pilots)) ? ["it reads the pilots and does not print a module, so it reads two copies of the domains"] : []),
    ].map((reason) => `${folder}/${test}: ${reason}`);
  };
  const tests = testedCopies(root).flatMap((c) => filesOf(root, c.from).filter(isTest).flatMap((f) => testFaults(c.from, f)));
  const helpers = [...new Set(copiesOf(root).map((c) => c.from))]
    .filter((from) => from !== "packages/domains/src" && from !== "packages/pilots/src")
    .flatMap((from) => filesOf(root, from).filter((f) => !isTest(f) && importsOf(loadedText(join(root, from, f)), /^@mark1russell7\/vex-domains$/u)).map((f) => `${from}/${f}: it imports the domains, so a test that prints a module reads two copies`));
  const stale = [...computed]
    .filter((test) => !existsSync(join(root, compiler, test)) || !COMPUTED_IMPORT.test(loadedText(join(root, compiler, test))))
    .map((test) => `${compiler}/${test}: "computedImports" of mutation.json names it, and it has no computed import`);
  return [...tests, ...stale, ...helpers];
}

/** The list of the setup files in a configuration of the tests, and a path in quotes. */
const SETUP_LIST = /setupFiles:\s*\[([^\]]*)\]/u;
const QUOTED = /["']([^"']+)["']/gu;

/** This function gives the setup files of a configuration of the tests, as the configuration writes them. */
const setupsOf = (file: string): string[] => [...(SETUP_LIST.exec(readFileSync(file, "utf8"))?.[1] ?? "").matchAll(QUOTED)].map((m) => m[1] ?? "");

/**
 * This function gives each setup file of a package with tests in the copy that the lane does not load, as
 * `<configuration>: <file of the repository>`. A test of the lane must read what the same test reads in CI. On 2026-11-05 the
 * lane did not load `module-fault.setup.ts`, so each test of a module printed other code (V-091).
 */
export function missingSetups(root: string): string[] {
  const lane = join(root, "tools", "lane");
  const copies = copiesOf(root);
  const loaded = new Set(setupsOf(join(lane, "vitest.config.ts")).map((s) => {
    const path = relative(lane, resolve(lane, s)).replaceAll("\\", "/");
    const copy = copies.find((c) => path.startsWith(`${c.to}/`));
    return copy === undefined ? path : `${copy.from}/${path.slice(copy.to.length + 1)}`;
  }));
  return testedCopies(root).flatMap((c) => {
    const config = `${dirname(c.from)}/vitest.config.ts`;
    if (!existsSync(join(root, config))) return [];
    return setupsOf(join(root, config))
      .map((s) => relative(root, resolve(root, dirname(config), s)).replaceAll("\\", "/"))
      .filter((s) => !loaded.has(s))
      .map((s) => `${config}: ${s}`);
  });
}

/**
 * This function gives the file that an import of an entry of the four packages loads in the lane. An entry of
 * `@mark1russell7/vex-domains` has two copies. A test that prints a module gets the copy that Stryker does not mutate
 * (`printsModule`). The copy of the pilots gives its domains to those tests, so it gets that copy too.
 *
 * @param folder - the folder of the lane, or the folder of its copy in the sandbox of Stryker
 */
export function laneFileOf(root: string, folder: string): FileOf {
  const entries = new Map(laneEntries(root).map((e) => [e.specifier, e.file]));
  return (specifier, importer) => {
    const file = entries.get(specifier);
    if (file === undefined) return undefined;
    const from = relative(folder, importer).replaceAll("\\", "/");
    const plain = file.startsWith("work/domains/") && (from.startsWith("pilots/") || (/^work\/compiler\/[^/]*\.test\.ts$/u.test(from) && printsModule(importer)));
    return join(folder, plain ? file.replace("work/domains/", "work/domains-plain/") : file);
  };
}

/** The test files that the lane does not start, each with its reason. */
export const NOT_STARTED: Readonly<Record<string, string>> = {
  "work/core/spec-coverage.test.ts": "This test reads the spec by a path from packages/core, so it does not run in the copy.",
  "work/compiler/names-gate.test.ts": "This test reads work/test, and Stryker does not mutate that folder. So this test stops no mutant.",
};

/** This function gives each test file of the lane that it starts, as a path of the lane. */
export const laneTests = (folder: string): string[] =>
  filesOf(folder, "work")
    .map((f) => `work/${f}`)
    .filter((f) => f.endsWith(".test.ts") && NOT_STARTED[f] === undefined)
    .toSorted();

/**
 * This function gives the test files whose imports reach a mutated file of a package of the lane. The four packages share one
 * folder, and the gate of the lane reads the tests of each package. So the configuration of a package has only these
 * files. The gate then fails when a report of the package does not read one of them.
 */
export function testsOf(root: string, folder: string, name: string): string[] {
  const globs = lanePackages(root)[name]?.mutate;
  if (globs === undefined) throw new Error(`mutation.json has no package ${name}.`);
  const mutated = (file: string): boolean => globs.some((g) => !g.startsWith("!") && matchesGlob(file, g)) && !globs.some((g) => g.startsWith("!") && matchesGlob(file, g.slice(1)));
  const fileOf = laneFileOf(root, folder);
  return laneTests(folder).filter((test) => [...reachedFiles(join(folder, test), fileOf)].some((f) => mutated(relative(folder, f).replaceAll("\\", "/"))));
}

/** A relative path in quotes. */
const RELATIVE = /(["'])(\.{1,2}\/[^"'\r\n]*)\1/gu;

/** This function gives each file of the lane and its text, as the shared lane copies them, with no file written. */
export function laneFiles(root: string): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const c of copiesOf(root)) {
    const starts = Object.entries(c.imports ?? {}).toSorted(([a], [b]) => b.length - a.length);
    const change = (path: string): string => {
      const pair = starts.find(([from]) => path.startsWith(from));
      return pair === undefined ? path : pair[1] + path.slice(pair[0].length);
    };
    for (const f of filesOf(root, c.from).filter((name) => c.tests !== false || !name.endsWith(".test.ts"))) {
      out.set(`${c.to}/${f}`, readFileSync(join(root, c.from, f), "utf8").replace(RELATIVE, (_, quote: string, path: string) => `${quote}${change(path)}${quote}`));
    }
  }
  return out;
}

/** This function gives the path of the lane that a relative path of a file of the lane names. */
const targetOf = (file: string, path: string): string => posix.join(posix.dirname(file), path);

/** A relative path that a file reads by its own URL: `new URL("../x.json", import.meta.url)`. */
const FILE_READ = /\bnew URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url\s*\)/gu;

/**
 * This function gives each relative import of a file of the lane, and each relative read of a file by a test, that finds no
 * file of the lane, as `<file>: <path>`. Vitest reports no test of a file that does not load, so each mutant that the file
 * kills survives (V-072). On 2026-11-21 a test of the core read `../package.json`, and the lane has no such file, so the dry
 * run of each part of the core failed (V-103). The check of the shared lane finds only a path that leaves the folder.
 */
export function unresolvedImports(root: string): string[] {
  const inLane = (path: string): boolean => copiesOf(root).some((c) => path.startsWith(`${c.to}/`) && (c.tests !== false || !path.endsWith(".test.ts")) && existsSync(join(root, c.from, path.slice(c.to.length + 1))));
  return [...laneFiles(root)].flatMap(([file, text]) => {
    const reads = file.endsWith(".test.ts") && NOT_STARTED[file] === undefined ? [...text.matchAll(FILE_READ)] : [];
    return [...text.matchAll(IMPORT), ...reads]
      .map((m) => m[1] ?? "")
      .filter((path) => !inLane(targetOf(file, path)))
      .map((path) => `${file}: ${path}`);
  });
}

/** The first path of a mock that Vitest can follow: a literal text. */
const LITERAL_MOCK = /\bvi\.(?:mock|doMock|importActual(?:<[^>]*>)?)\(\s*["'](\.{1,2}\/[^"']+)["']/gu;

/**
 * This function gives each mutated file that a setup file of the lane reaches, as `<setup file>: <mutated file>`. Vitest 5
 * follows the relative imports and the literal mocks of a setup file. Then each mutant of such a file starts each test file.
 */
export function mutatedInSetups(root: string): string[] {
  const files = laneFiles(root);
  return setupsOf(join(root, "tools", "lane", "vitest.config.ts")).flatMap((path) => {
    const setup = posix.normalize(path);
    const seen = new Set<string>();
    const next = [setup];
    for (let at = next.pop(); at !== undefined; at = next.pop()) {
      const text = files.get(at)?.replace(NOT_LOADED, "");
      if (seen.has(at) || text === undefined) continue;
      seen.add(at);
      const file = at;
      next.push(...[...text.matchAll(IMPORT), ...text.matchAll(LITERAL_MOCK)].map((m) => targetOf(file, m[1] ?? "")));
    }
    return [...seen].filter((f) => testedCopies(root).some((c) => f.startsWith(`${c.to}/`))).map((f) => `${setup}: ${f}`);
  });
}

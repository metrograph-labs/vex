// The cover of the lane (LANE.PARTS): the parts of a full run mutate each source file of the published packages one time.
// `rigor-mutation` compares the parts with `mutate` of the lane file. A file that `mutate` leaves out has no error there.
// So this check starts from the files on disk, and it reads the parts that the tool gives to Stryker.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { findFiles } from "@mark1russell7/files";
import { changedFiles, parseLane, partErrors, runCli, select } from "@mark1russell7/rigor-mutation";
import { copiesOf } from "./entries.ts";
import { isGolden } from "./golden.ts";

/** The source files that the lane does not mutate, each with its reason. A test and a golden file are not source files. */
export const NOT_MUTATED: Readonly<Record<string, string>> = {
  "work/core/index.ts": "This file only exports other files.",
  "work/core/test-support.ts": "This file is test setup.",
  "work/domains/index.ts": "This file only exports other files.",
  "work/testkit/index.ts": "This file only exports other files.",
  "work/testkit/fc-setup.ts": "This file is test setup.",
  "work/testkit/repo-root.ts": "This file is test setup.",
  "work/testkit/arbitraries.ts": "This file generates test data.",
  "work/testkit/builder-model-arbitraries.ts": "This file generates test data.",
  "work/testkit/sheet-arbitraries.ts": "This file generates test data.",
  "work/compiler/index.ts": "This file only exports other files.",
};

/** A part of a full run: its name, and the entries of `mutate` that Stryker gets for it. */
export interface Part {
  readonly name: string;
  readonly mutate: readonly string[];
}

/** This function starts a command of `rigor-mutation` in a repository and gives its output. */
async function rigor(root: string, ...argv: readonly string[]): Promise<string> {
  let out = "";
  let errors = "";
  const code = await runCli(argv, { cwd: root, stdout: (text) => (out += text), stderr: (text) => (errors += text) });
  if (code !== 0) throw new Error(`rigor-mutation ${argv.join(" ")} exits with ${String(code)}:\n${errors}`);
  return out;
}

/** This function gives each part of a full run, as the shared workflow starts it. The tool also makes the copies of the lane. */
export async function laneParts(root: string): Promise<Part[]> {
  const names = (await rigor(root, "list", "--runs")).split("\n").filter((name) => name !== "");
  const parts: Part[] = [];
  for (const name of names) parts.push({ name, mutate: (JSON.parse(await rigor(root, "config", name)) as { readonly mutate: string[] }).mutate });
  return parts;
}

/** The folder that Stryker starts. */
const DIR = "tools/lane";

/** This function gives the files that a part mutates, each with its lines when the part takes only some of them. */
function entriesOf(part: Part, files: readonly string[]): string[] {
  const selection = select(parseLane({ packages: { part: { dir: DIR, mutate: part.mutate } } }), "part");
  return changedFiles(selection, files.map((file) => `${DIR}/${file}`), (file) => files.includes(file));
}

/** This function gives the count of the lines of a file. A line end at the end of the file starts no line. */
const lineCount = (file: string): number => readFileSync(file, "utf8").replace(/\n$/u, "").split("\n").length;

/**
 * This function gives each fault of the cover: a source file or a line of it in no part or in two parts, a file in a part that
 * is not a source file, and an entry of `notMutated` with no file. The source files come from the disk, not from the lane file.
 */
export function coverFaults(root: string, parts: readonly Part[], notMutated: Readonly<Record<string, string>> = NOT_MUTATED): string[] {
  const names = [...new Set(parts.map((p) => p.name.split(".")[0] ?? ""))];
  const stale = Object.keys(notMutated).filter((file) => !existsSync(sourceOf(root, file)));
  return [
    ...stale.map((file) => `${file}: the list of the files that the lane does not mutate names it, and it does not exist`),
    ...names.flatMap((name) => {
      const files = findFiles({ root: join(root, "packages", name, "src"), include: ["**/*.ts"] }).map((f) => `work/${name}/${relative(join(root, "packages", name, "src"), f).replaceAll("\\", "/")}`);
      const sources = files.filter((f) => !f.endsWith(".test.ts") && !isGolden(f) && notMutated[f] === undefined);
      const own = parts.filter((p) => p.name.split(".")[0] === name).map((p) => [p.name.replaceAll(".", "-"), entriesOf(p, files)] as const);
      const empty = own.filter(([, entries]) => entries.length === 0).map(([part]) => `${name}: the part ${part} mutates no file`);
      const lane = parseLane({ packages: { [name]: { dir: DIR, mutate: sources, parts: Object.fromEntries(own.filter(([, entries]) => entries.length > 0)) } } });
      return [...empty, ...partErrors(lane, name, files, (file) => lineCount(sourceOf(root, file)))];
    }),
  ];
}

/** This function gives the file of the repository of a file of the lane. */
function sourceOf(root: string, file: string): string {
  const copy = copiesOf(root).find((c) => file.startsWith(`${c.to}/`));
  return copy === undefined ? join(root, file) : join(root, copy.from, file.slice(copy.to.length + 1));
}

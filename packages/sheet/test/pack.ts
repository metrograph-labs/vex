/**
 * The packed package, for the browser test of the site. This module makes the tarball that npm gets, and it installs the
 * tarball in an empty folder. Thus the test reads the same files as a person who installs the package.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

/** This function runs a program with a list of arguments, and it gives the output of the program. */
const run = (cwd: string, program: string, ...args: readonly string[]): string =>
  execFileSync(program, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 120_000 });

/**
 * This function builds and packs the package, and it installs the tarball. It gives the folder of the install, and the
 * caller removes that folder. After a step that fails, this function removes the folder. The build writes to the package, so only one process at a time can call this function.
 */
export function installPacked(): string {
  const root = mkdtempSync(join(tmpdir(), "vex-sheet-"));
  try {
    run(PACKAGE, "pnpm", "run", "build");
    const { filename } = JSON.parse(run(PACKAGE, "pnpm", "pack", "--json", "--pack-destination", root)) as { readonly filename: string };
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "host", private: true }));
    // The package has no dependency that npm must install, so an install with no network shows that too.
    run(root, "npm", "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", filename);
    return root;
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

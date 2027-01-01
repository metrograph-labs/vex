// The size gate of one domain. A program with one domain pays for that domain only. scripts/check-packages.ts
// starts this gate on the installed tarball. To start it on the build of the workspace:
//   pnpm --filter @mark1russell7/vex-domains run build && node scripts/bundle-size.ts packages/domains/build/index.js
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { build } from "tsdown";

/**
 * The most bytes of a bundle with `ColorDomain` alone, after the minifier and before gzip. The limit was 3000. The kind
 * of each result, `eq` next to the deprecated `equals`, and the checks of the alpha and of `NaN` need 3155 bytes.
 */
export const MAX_COLOR_BYTES = 3200;

/**
 * This function bundles one export of a built file, as the bundler of an app does, and it gives the bytes of the
 * minified module. The bundle does not hold `@mark1russell7/vex`, because each program has the language already.
 */
export async function bundleSize(name: string, file: string): Promise<number> {
  const work = mkdtempSync(join(tmpdir(), "vex-size-"));
  try {
    writeFileSync(join(work, "package.json"), JSON.stringify({ name: "vex-size", private: true, type: "module" }));
    writeFileSync(join(work, "entry.mjs"), `export { ${name} } from ${JSON.stringify(resolve(file))};\n`);
    const { bundles } = await build({ config: false, cwd: work, entry: ["entry.mjs"], format: "esm", platform: "neutral", dts: false, minify: true, write: false, logLevel: "silent", deps: { neverBundle: [/^@mark1russell7\//] } });
    const code = bundles.flatMap((b) => b.chunks).flatMap((c) => (c.type === "chunk" ? [c.code] : []));
    // A wrong path or a renamed export must not pass as a small bundle.
    if (code.length !== 1 || !code[0]?.includes("defineDomain")) throw new Error(`the bundle of ${name} has no domain`);
    return Buffer.byteLength(code[0]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** This function throws if a bundle with the domain of colors alone is above its limit. `file` is the built entry. */
export async function checkColorSize(file: string): Promise<void> {
  const size = await bundleSize("ColorDomain", file);
  const text = `a bundle with ColorDomain alone has ${String(size)} bytes, and the limit is ${String(MAX_COLOR_BYTES)}`;
  if (size > MAX_COLOR_BYTES) throw new Error(text);
  console.info(`package check: ${text}`);
}

const file = process.argv[2];
if (import.meta.main && file !== undefined) await checkColorSize(file);

/**
 * The build of the package in memory, for the tests of the bundle and for the browser test of the site. Each browser has
 * its own worker, so a build that writes files is not safe there.
 */
import { fileURLToPath } from "node:url";
import { build, type TsdownBundle } from "tsdown";

type Chunk = Extract<TsdownBundle["chunks"][number], { readonly type: "chunk" }>;

/** This function builds the package and gives the chunks of its entries, by file name. */
export async function buildSheet(): Promise<ReadonlyMap<string, Chunk>> {
  const { bundles } = await build({ cwd: fileURLToPath(new URL("..", import.meta.url)), write: false, dts: false, sourcemap: false, logLevel: "warn" });
  return new Map(bundles.flatMap((b) => b.chunks).flatMap((c) => (c.type === "chunk" ? [[c.fileName, c] as const] : [])));
}

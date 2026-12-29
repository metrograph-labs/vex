import { defineConfig } from "tsdown";

// The build of the package for npm: one ES module for each entry, and its declarations, in build/. The workspace uses the
// source. The entry quantity is apart, so a bundle without amounts does not get the unit tables of @mark1russell7/quantity.
// The entry structure is apart too: it has the laws of each domain, for tests and catalogs.
export default defineConfig({
  entry: ["src/index.ts", "src/quantity.ts", "src/structure.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  dts: true,
  sourcemap: true,
  publint: true,
  attw: { profile: "esm-only" },
});

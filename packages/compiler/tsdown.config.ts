import { defineConfig } from "tsdown";

// The build of the package for npm: three ES modules and their declarations in build/. The workspace uses the source.
export default defineConfig({
  entry: ["src/index.ts", "src/module-entry.ts", "src/default-entry.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  dts: true,
  sourcemap: true,
  publint: true,
  attw: { profile: "esm-only" },
});

import { defineConfig, type UserConfig } from "tsdown";

// The build of the package for npm, in build/. The workspace uses the source. The entry quantity is apart, so a bundle
// without amounts does not get the unit tables of @mark1russell7/quantity. The entry structure is apart too: it has the
// laws of each domain, for tests and catalogs.
const shared = {
  entry: ["src/index.ts", "src/quantity.ts", "src/structure.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  sourcemap: true,
} satisfies UserConfig;

export default defineConfig([
  // One ES module for each source module. In one shared file, a bundler keeps each call of defineDomain, so a program with
  // one domain got all of them. scripts/bundle-size.ts has the gate of the size.
  { ...shared, unbundle: true, dts: false },
  // The declarations of each entry hold a copy of the types of a dev dependency and of its packages. With unbundle, that copy goes to a
  // folder node_modules, and npm does not pack such a folder. Thus the declarations have a build of their own.
  {
    ...shared,
    clean: false,
    dts: { dtsOnly: true },
    deps: { onlyBundle: ["@mark1russell7/structures", "@mark1russell7/rigor-generators", "@mark1russell7/rational", "@mark1russell7/integer"] },
    publint: true,
    attw: { profile: "esm-only" },
  },
]);

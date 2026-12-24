import { defineConfig, type UserConfig } from "tsdown";

const shared: UserConfig = {
  outDir: "build",
  format: "esm",
  target: "es2023",
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  // The two builds write to one folder at the same time, so neither of them empties it.
  clean: false,
};

/**
 * The build of the package. `build/sheet.js` is one module with no import, because a page with no bundler loads it. Thus
 * the parts of the workspace and their dependencies are in it. `build/sheet.css` has its styles. `build/procedures.js`
 * is a build of its own, and it reads `sheet.js` through the name of the package.
 */
export default defineConfig([
  {
    ...shared,
    entry: { sheet: "src/index.ts" },
    platform: "browser",
    minify: true,
    deps: { onlyBundle: ["@mark1russell7/coeval", "@mark1russell7/collections", "@mark1russell7/optional"] },
    copy: [{ from: "../sheet-app/src/component/sheet.css", to: "build" }],
  },
  { ...shared, entry: ["src/procedures.ts"], platform: "neutral", deps: { neverBundle: ["@mark1russell7/vex-sheet"] } },
]);

import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type UserConfig } from "vite";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * The build of the sheet component for a page with no bundler: `build/component/sheet.js` is one module with no import,
 * and `build/component/sheet.css` has its styles. A host serves the two files below the path of `SHEET_RECORD.module`.
 */
const config: UserConfig = defineConfig({
  root: at("."),
  publicDir: false,
  logLevel: "warn",
  build: {
    outDir: "build/component",
    target: "es2023",
    sourcemap: true,
    lib: { entry: at("src/component/index.ts"), formats: ["es"], fileName: () => "sheet.js" },
  },
  plugins: [{ name: "sheet-styles", writeBundle: () => copyFileSync(at("src/component/sheet.css"), at("build/component/sheet.css")) }],
});

export default config;

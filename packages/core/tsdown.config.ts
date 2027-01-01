import { defineConfig } from "tsdown";

// The build of the package for npm: one ES module for each entry, and its declarations, in build/. The workspace uses the
// source. The entry query has the query model of flat records, and the entry table has the cells and the totals of a
// table. The entries share their chunks.
export default defineConfig({
  entry: ["src/index.ts", "src/query.ts", "src/table.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  // @mark1russell7/coeval, the kernel of the family, is the one runtime dependency (decision D13 in docs/REVIEW.md). The
  // build does not copy it, so a program has one kernel and one brand of its host things.
  // The type Optional comes from @mark1russell7/optional, and the type Monoid from @mark1russell7/structures. The two are
  // dev dependencies: onlyBundle copies the types into the declarations.
  deps: { onlyBundle: ["@mark1russell7/optional", "@mark1russell7/structures"] },
  sourcemap: true,
  publint: true,
  attw: { profile: "esm-only" },
});

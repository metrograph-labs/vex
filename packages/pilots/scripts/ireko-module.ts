/**
 * This script writes a standalone module of ireko (docs/COMPILER.md §13.3). Start it with
 * `npx tsx scripts/ireko-module.ts <grid|radial|layers|tree|shape|place|measure|straight|orthogonal|avoid|direction|label|obstacles|overlap|bounds|between> <file> [check]`.
 * With `check`, the module checks its input. This form is for a test of the calling code, and no build commits it.
 * The strategies `grid`, `radial`, `layers` and `tree` are programs. The routers and the calculations of the route pass are programs too.
 * The programs `overlap`, `bounds` and `between` are parts of the engine. The place pass of the engine is a sheet over the tree of the nodes. The fit of the measure pass is a sheet over one
 * node and its children. The module `shape` gives the shape of one node. Each runner gives the same bytes (COMPILE.MODULE.TEXT).
 */
import { writeFileSync } from "node:fs";
import { irekoSource, isIrekoModule } from "../src/ireko-modules.ts";

const [which, out, input] = process.argv.slice(2);
if (which === undefined || !isIrekoModule(which)) throw new Error("Give the module: grid, radial, layers, tree, shape, place, measure, straight, orthogonal, avoid, direction, label, obstacles, overlap, bounds or between.");
if (out === undefined) throw new Error("Give the path of the module file.");
if (input !== undefined && input !== "check") throw new Error("Give check as the third argument, or nothing.");
writeFileSync(out, irekoSource(which, "value", true, input));

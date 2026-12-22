/**
 * This script prints the heap bytes of the first print of one module of ireko in this process. The test
 * `print-alloc.test.ts` starts it with `PRINT_ALLOC_FLAGS`. With these flags the new space holds the print, so no
 * garbage collection frees a part of it.
 *
 * The bytes decide a time too. The gate `module-cost.ts` reads a print in a fresh process. The imports of that process
 * leave only a part of the new space free. A print that does not fit in this part pays for a garbage collection, which
 * adds 1.1 to 1.6 ms to a print of 20 ms. So an import of more code can slow a print with no change of the printer.
 */
import { irekoSource, isIrekoModule } from "../src/ireko-modules.ts";

const which = process.argv[2] ?? "";
if (!isIrekoModule(which)) throw new Error(`print-alloc: ireko has no module "${which}".`);
const { gc } = globalThis as { readonly gc?: () => void };
if (gc === undefined) throw new Error("print-alloc: this process needs --expose-gc.");
gc();
const before = process.memoryUsage().heapUsed;
irekoSource(which, "value");
console.info(process.memoryUsage().heapUsed - before);

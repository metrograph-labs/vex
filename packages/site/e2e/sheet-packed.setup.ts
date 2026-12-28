/**
 * The global setup of the browser tests. It packs and installs the sheet package one time, before the workers of the
 * browsers start, because its build writes to the folder of the package.
 */
import { rmSync } from "node:fs";
import { installPacked } from "../../sheet/test/pack.ts";

/** This function gives the folder of the install to the tests in `VEX_SHEET_INSTALL`, and it removes the folder at the end. */
export default function setup(): () => void {
  const root = installPacked();
  process.env["VEX_SHEET_INSTALL"] = root;
  return () => rmSync(root, { recursive: true, force: true });
}

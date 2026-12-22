/**
 * The launcher of the plugin. Its source is `plugins/vex/mcp.ts`, and a user of the plugin starts `plugins/vex/mcp.mjs`,
 * because the Node.js of that user can be too old for TypeScript. This test builds the JavaScript file and compares it.
 * After a change of the source, start `pnpm --filter @mark1russell7/vex-mcp exec vitest run src/launcher.test.ts -u`.
 */
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, it } from "vitest";

/** This function gives the JavaScript of the launcher. The types become spaces, so the function removes those spaces. */
function build(source: string): string {
  const lines = stripTypeScriptTypes(source)
    .split("\n")
    .map((line) => line.trimEnd().replaceAll(/(?<=\S) {2,}/gu, " ").replaceAll(/ (?=[,);])/gu, ""));
  return `// This file is the build of mcp.ts. Do not edit it.\n${lines.join("\n").replaceAll(/\n{3,}/gu, "\n\n")}`;
}

it("starts the plugin from the build of its typed source", async () => {
  const source = readFileSync(new URL("../../../plugins/vex/mcp.ts", import.meta.url), "utf8");
  await expect(build(source)).toMatchFileSnapshot("../../../plugins/vex/mcp.mjs");
});

// The package check (docs/REVIEW.md §8.2, layer L8). This script packs each published package, checks the
// tarball with publint and attw, installs the tarballs in an empty project, and runs a program against them.
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { fakeHost } from "../packages/sheet-app/test/fake-page.ts";
import { checkColorSize } from "./bundle-size.ts";

const root = resolve(import.meta.dirname, "..");
// The package sheet is not on npm yet. Its files still pass each check of a published package.
const PACKAGES = ["core", "domains", "testkit", "compiler", "mcp", "sheet"];
const work = mkdtempSync(join(tmpdir(), "vex-pack-"));
// One command line with quoted arguments: pnpm and npm are scripts on Windows, so they need a shell.
/** This function starts one command line in a folder, and shows its output. */
const run = (cmd: string, args: readonly string[], cwd: string): void => void execSync([cmd, ...args.map((a) => JSON.stringify(a))].join(" "), { cwd, stdio: "inherit" });

/**
 * This function starts the command `vex-mcp` of the installed tarball, as the plugin starts it. Over stdio, it lists the
 * tools. Then it closes the input, and the runner of the service must stop the host and exit with the code 0.
 */
async function checkCommand(main: string): Promise<void> {
  const child = spawn(process.execPath, [main], { stdio: ["pipe", "pipe", "inherit"] });
  const exited = new Promise<{ readonly code: number | null; readonly signal: string | null }>((done) => child.once("exit", (code, signal) => done({ code, signal })));
  const send = (message: object): boolean => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  let buffer = "";
  const tools = new Promise<readonly string[] | undefined>((done, fail) => {
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        const message = JSON.parse(line) as { readonly id?: number; readonly result?: { readonly tools?: readonly { readonly name: string }[] } };
        if (message.id === 2) done(message.result?.tools?.map((t) => t.name));
      }
    });
    child.once("exit", () => fail(new Error("vex-mcp exited before it listed its tools")));
  });
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "package-check", version: "0" } } });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/list" });
  const names = JSON.stringify(await tools);
  if (names !== JSON.stringify(["vex_catalog", "vex_check", "vex_evaluate", "vex_explain", "vex_slope", "vex_module", "vex_table"])) throw new Error("vex-mcp listed the tools " + names);
  child.stdin.end();
  const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
  const end = await exited;
  clearTimeout(timer);
  if (end.code !== 0) throw new Error("vex-mcp did not exit with the code 0 at the end of its input: " + JSON.stringify(end));
  console.info("package check: vex-mcp lists its tools and exits at the end of its input");
}

/**
 * This function loads the sheet from its installed files, as a page with no bundler does. It mounts a sheet over 3 rows,
 * edits a cell, and reads the event `change` of each changed cell. The test in the site does the same in 3 browsers.
 */
async function checkSheet(folder: string): Promise<void> {
  const code = readFileSync(join(folder, "build/sheet.js"), "utf8");
  if (/(?:^|[;\n}])import[\s{*"']/.test(code)) throw new Error("the module of the sheet has an import");
  if (!readFileSync(join(folder, "build/sheet.css"), "utf8").includes(".vex-sheet")) throw new Error("the package of the sheet has no styles");
  const { mountSheet } = (await import(pathToFileURL(join(folder, "build/sheet.js")).href)) as { readonly mountSheet: (element: object, input: object) => unknown };
  const events: unknown[] = [];
  const host = fakeHost();
  const program = { tag: "app", op: "multiply", args: [{ tag: "ref", path: ["Qty"] }, { tag: "ref", path: ["Price"] }] } as const;
  mountSheet(host, {
    props: { columns: [{ name: "Qty" }, { name: "Price" }, { name: "Cost", program, total: "SUM(all.Cost)" }] },
    rows: { rows: [{ Qty: 2, Price: 40 }, { Qty: 5, Price: 6 }, { Qty: 4, Price: 12 }] },
    theme: "light",
    emit: (name: string, payload: unknown) => events.push([name, payload]),
  });
  const cell = host.all("vex-sheet-row")[1]?.all("vex-sheet-cell")[0];
  cell?.focus();
  cell?.fire("keydown", { key: "Enter" });
  const input = cell?.all("vex-sheet-input")[0];
  if (input === undefined) throw new Error("the sheet has no editor for a cell");
  input.value = "7";
  input.fire("keydown", { key: "Enter" });
  const wanted = [
    ["change", { row: 1, column: "Qty", cause: "edit", value: 7 }],
    ["change", { row: 1, column: "Cost", cause: "formula", value: 42 }],
    ["change", { row: null, column: "Cost", cause: "formula", value: 170 }],
  ];
  if (JSON.stringify(events) !== JSON.stringify(wanted)) throw new Error("an edit of the sheet gave " + JSON.stringify(events));
  console.info("package check: the installed sheet mounts over 3 rows, and an edit gives the event change");
}

try {
  const tarballs = PACKAGES.map((p) => {
    const out = join(work, p);
    mkdirSync(out);
    run("pnpm", ["pack", "--pack-destination", out], join(root, "packages", p));
    const file = readdirSync(out).find((f) => f.endsWith(".tgz"));
    if (file === undefined) throw new Error(`no tarball for ${p}`);
    const tgz = join(out, file);
    run("pnpm", ["exec", "publint", "run", tgz, "--strict"], root);
    // A style sheet has no declarations. attw reads the list of the excluded entries to the next option.
    run("pnpm", ["exec", "attw", tgz, "--exclude-entrypoints", "sheet.css", "--profile", "esm-only"], root);
    return tgz;
  });

  // An empty project that installs the tarballs, as a user installs the packages from npm.
  const app = join(work, "app");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "vex-smoke", private: true, type: "module" }));
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", ...tarballs], app);
  writeFileSync(
    join(app, "smoke.mjs"),
    `import { evaluate, fromDocument, kernelPlan, space, toDocument, vex } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";
import { checkLaws } from "@mark1russell7/vex-testkit";
import { tiered } from "@mark1russell7/vex-compiler";
import { catalogText, evaluateAll } from "@mark1russell7/vex-mcp";
import * as fc from "fast-check";

const box = (x, y) => ({ position: new Vec2(x, y) });
const root = vex(Vec2Domain, NumDomain).over(space.record({ A: box(0, 0), B: box(3, 4), C: box(6, 8) }));
const nearest = root.from("position").others((e) => e._.subtract("position")._.length()).min();
const result = nearest.result("A");
if (!result.ok || result.value !== 5) throw new Error("the nearest-box program gave " + JSON.stringify(result));
const compiled = tiered(nearest.program, { domains: [Vec2Domain, NumDomain] });
const fast = compiled.run({ space: root.space, origin: "A" });
if (compiled.tier !== 2 || !fast.ok || fast.value !== 5) throw new Error("the compiled program gave " + JSON.stringify(fast));
// The kernel of coeval checks the document of a program and evaluates it: the reference tier gives the same value.
const document = toDocument(nearest.program);
const back = document.ok ? fromDocument(JSON.parse(JSON.stringify(document.value))) : document;
if (!back.ok || JSON.stringify(back.value) !== JSON.stringify(nearest.program)) throw new Error("the document of the program gave " + JSON.stringify(back));
const fromDoc = evaluate(document.value, { space: root.space, origin: "A", domains: [Vec2Domain, NumDomain] });
if (!fromDoc.ok || fromDoc.value !== 5) throw new Error("the document gave " + JSON.stringify(fromDoc));
const plan = kernelPlan(document.value, { domains: [Vec2Domain, NumDomain] });
const kernel = plan.run({ space: root.space, origin: "A" });
if (!kernel.ok || kernel.value !== 5) throw new Error("the kernel gave " + JSON.stringify(kernel));
// The reference interpreter of the kernel compiles nothing, and agree compares the tiers of the kernel and tier 1.
const reference = plan.reference({ space: root.space, origin: "A" });
if (!reference.ok || reference.value !== 5) throw new Error("the reference of the kernel gave " + JSON.stringify(reference));
const agreement = plan.agree({ space: root.space, origin: "A" }, () => fromDoc);
if (!agreement.ok) throw new Error("the tiers do not agree: " + agreement.reason);
const failed = (await checkLaws(NumDomain, { arb: fc.integer({ min: -100, max: 100 }), numRuns: 50 })).filter((r) => !r.ok);
if (failed.length > 0) throw new Error("law failures: " + JSON.stringify(failed));
if (!catalogText().includes("## \`XYDomain\`")) throw new Error("the catalog of the MCP server has no XYDomain");
const evaluated = evaluateAll({ program: { tag: "app", op: "add", args: [{ tag: "ref", path: ["n"] }, { tag: "lit", value: 1 }] }, space: { kind: "array", records: [{ n: 2 }] } });
if (JSON.stringify(evaluated) !== JSON.stringify([{ key: "0", ok: true, value: 3 }])) throw new Error("the MCP tool vex_evaluate gave " + JSON.stringify(evaluated));
console.info("package check: the tarballs install, import and run");
`,
  );
  run("node", ["smoke.mjs"], app);
  await checkColorSize(join(app, "node_modules/@mark1russell7/vex-domains/build/index.js"));
  await checkSheet(join(app, "node_modules/@mark1russell7/vex-sheet"));
  await checkCommand(join(app, "node_modules/@mark1russell7/vex-mcp/build/main.js"));
  // The types Optional and Monoid come from dev dependencies, so the build must hold a copy of each, not an import.
  const build = join(app, "node_modules/@mark1russell7/vex/build");
  for (const file of readdirSync(build).filter((name) => name.endsWith(".d.ts") || name.endsWith(".js"))) {
    const text = readFileSync(join(build, file), "utf8");
    for (const name of ["@mark1russell7/optional", "@mark1russell7/structures"]) {
      if (text.includes(`"${name}"`)) throw new Error(`the file ${file} of @mark1russell7/vex imports ${name}`);
    }
  }
  // The kernel of coeval is the one runtime dependency of @mark1russell7/vex (decision D13 in docs/REVIEW.md).
  const manifest = JSON.parse(readFileSync(join(app, "node_modules/@mark1russell7/vex/package.json"), "utf8")) as { readonly dependencies?: Readonly<Record<string, string>> };
  if (JSON.stringify(Object.keys(manifest.dependencies ?? {})) !== JSON.stringify(["@mark1russell7/coeval"])) {
    throw new Error("the runtime dependencies of @mark1russell7/vex are " + JSON.stringify(manifest.dependencies));
  }
  // The build imports the kernel and does not copy it, so a program has one kernel. The install got coeval from npm.
  const js = readFileSync(join(app, "node_modules/@mark1russell7/vex/build/index.js"), "utf8");
  if (!js.includes('from "@mark1russell7/coeval"')) throw new Error("the build of @mark1russell7/vex does not import @mark1russell7/coeval");
  const coeval = JSON.parse(readFileSync(join(app, "node_modules/@mark1russell7/coeval/package.json"), "utf8")) as { readonly name?: string; readonly version?: string };
  if (coeval.name !== "@mark1russell7/coeval") throw new Error("the install has no @mark1russell7/coeval");
  console.info(`package check: @mark1russell7/vex imports @mark1russell7/coeval ${String(coeval.version)} from npm`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

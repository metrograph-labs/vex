/**
 * The gates that compare the domains with files outside `src`: the entries of `package.json`, the table of the README and
 * the table of the specification. The mutation lane copies `src` only, so this file does not run in it.
 */
import { readFileSync } from "node:fs";
import type { AnyDomain } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import * as index from "./index.ts";
import * as quantity from "./quantity.ts";

const isDomain = (x: unknown): x is AnyDomain => (x as { kind?: unknown } | null)?.kind === "vex.domain";
/** The exported name and the domain of each domain of the package. */
const EXPORTED = [index, quantity].flatMap((entry) => Object.entries(entry).filter((e): e is [string, AnyDomain] => isDomain(e[1])));

describe("the domains and the files outside the source", () => {
  it("DOMAIN.OPS: the gates read each entry of the package", () => {
    const { exports } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { readonly exports: Readonly<Record<string, string>> };
    expect(Object.keys(exports)).toEqual([".", "./quantity", "./structure", "./package.json"]);
  });

  it("DOMAIN.OPS: each op of each domain is in exactly one row of the table of the specification, and the rule of the row exists", () => {
    const spec = readFileSync(new URL("../../../spec/README.md", import.meta.url), "utf8");
    const table = spec.slice(spec.indexOf("### 7.9 "), spec.indexOf("\n## 8."));
    const rows = [...table.matchAll(/^\| `([^`]+)` \| ([A-Z0-9.-]+) \| (.+) \|$/gm)].map(([, domain, rule, ops]) => ({ domain, rule, ops: [...(ops ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]) }));
    expect(rows.flatMap((row) => row.ops.map((op) => `${row.domain ?? ""}.${op ?? ""}`)).toSorted()).toEqual(EXPORTED.flatMap(([, d]) => Object.keys(d.ops).map((op) => `${d.name}.${op}`)).toSorted());
    expect(rows.filter((row) => !spec.includes(`**[${row.rule ?? ""}]**`)).map((row) => row.rule)).toEqual([]);
  });

  it("DOMAIN.OPS: each exported domain has a row in the table of the README", () => {
    const rows = readFileSync(new URL("../README.md", import.meta.url), "utf8").split("\n").filter((line) => line.startsWith("| `"));
    const named = new Set(rows.flatMap((line) => [...(line.split("|")[1] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1])));
    expect(EXPORTED.map(([name]) => name).filter((name) => !named.has(name))).toEqual([]);
  });
});

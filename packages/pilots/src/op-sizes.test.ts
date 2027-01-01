/**
 * The gate over the op tables of the repository (WORK.OP). Each op that can make a list or a text states its largest size,
 * so a run with a limit counts it. The gate reads the source of each package, so a new table without a place here fails.
 */
import { readdirSync, readFileSync } from "node:fs";
import type { AnyDomain } from "@mark1russell7/vex";
import * as domains from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";
import { unstatedOps } from "@mark1russell7/vex-testkit";
import { expect, it } from "vitest";
import * as band from "./ireko-band.ts";

const PACKAGES = new URL("../../", import.meta.url);
const isDomain = (x: unknown): x is AnyDomain => typeof x === "object" && x !== null && (x as { readonly kind?: unknown }).kind === "vex.domain";
const TABLES: readonly AnyDomain[] = [...(Object.values(domains) as readonly unknown[]), ...(Object.values(band) as readonly unknown[]), QuantityDomain].filter(isDomain);

/** The tables that this package cannot import. The first is a value of the tests of the core, and the second has its gate in the site. */
const ELSEWHERE = ["Pt", "OldColor"];

/** This function gives the names of the domains that the source files of a package define. */
function definedIn(name: string): readonly string[] {
  const folder = new URL(`${name}/src/`, PACKAGES);
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  return files.flatMap((f) => {
    const text = readFileSync(new URL(f.replaceAll("\\", "/"), folder), "utf8");
    // Each call counts, also `export default defineDomain(…)` and a call in an array. The text before it on its line tells
    // the definition of the function and a comment. The first field `name` after the start is the name of the domain.
    return [...text.matchAll(/^(?!\s*(?:\/\/|\/?\*|export function )).*?(?<![\w`])defineDomain(?:<[^(]*>)?\((?:[\s\S]*?\bname: "([^"]+)")?/gm)].map((m) => m[1] ?? `a domain with no name in ${name}/${f}`);
  });
}

it("WORK.OP V-105: each op of each table states the size of a result that has no fixed size [WORK.OP]", () => {
  // These ops start a function of the host, and the value holds that function. The host knows its size, not Vex.
  expect(unstatedOps(TABLES)).toEqual(["Fn.invoke", "Maybe.map", "Maybe.chain"]);
});

it("WORK.OP V-105: the gate reads each table of the packages [WORK.OP]", () => {
  const defined = readdirSync(PACKAGES).flatMap((name) => definedIn(name));
  expect(defined.length).toBeGreaterThan(15);
  expect(defined.filter((name) => ![...TABLES.map((d) => d.name), ...ELSEWHERE].includes(name))).toEqual([]);
});

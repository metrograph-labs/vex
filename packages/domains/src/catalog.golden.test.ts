/**
 * The golden catalog of the domains: the name and the declared fields of each domain, and for each op its parameters, its
 * result, its lifting, its laws, its identity, its size rules and its kind (a function or a method). The interpreter reads these declarations: a law lets a
 * reduction change the order, and the parameters let the interpreter check the arguments. Thus a change of a
 * declaration is a change of the semantics, and it shows as a readable diff of `__golden__/catalog.txt`.
 */
import type { AnyDomain, OpSpec } from "@mark1russell7/vex";
import { expect, it } from "vitest";
import * as index from "./index.ts";
import * as quantity from "./quantity.ts";

const isDomain = (x: unknown): x is AnyDomain => (x as { kind?: unknown } | null)?.kind === "vex.domain";
/** The domains of the entries of the package, in the order of their names. `gates.test.ts` tests that no entry is missing. */
const DOMAINS: readonly AnyDomain[] = ([index, quantity].flatMap((entry) => Object.values(entry)) as readonly unknown[]).filter(isDomain).toSorted((a, b) => (a.name < b.name ? -1 : 1));

/** This function gives the text of a value with the `show` of the domain, or its JSON text. */
const shown = (d: AnyDomain, u: unknown): string => (d.show === undefined ? JSON.stringify(u) : d.show(u));

/** This function gives one line for an op. A missing field and an empty field give different text. */
function opLine(d: AnyDomain, name: string, spec: OpSpec<unknown>): string {
  const parts = [`  ${name}(${spec.params === undefined ? "?" : spec.params.map((k, i, all) => (i < all.length - (spec.optional ?? 0) ? k : `${k}?`)).join(", ")})`];
  parts.push(`gives ${spec.returns ?? "?"}`);
  parts.push(spec.liftScalar === undefined ? "no lift" : `lift ${JSON.stringify(spec.liftScalar)}`);
  parts.push(spec.laws === undefined ? "no laws" : `laws [${spec.laws.join(", ")}]`);
  parts.push(spec.identity === undefined ? "no identity" : `identity ${shown(d, spec.identity())}`);
  if (spec.monotone !== undefined) parts.push(`moves [${spec.monotone.join(", ")}]`);
  if (spec.size !== undefined) parts.push(`size ${JSON.stringify(spec.size)}`);
  if (spec.makes !== undefined) parts.push(`makes ${typeof spec.makes === "function" ? "a measured size" : spec.makes}`);
  if (spec.slopes !== undefined) parts.push(`slopes ${String(spec.slopes.length)}`);
  parts.push(spec.fn === undefined ? "method" : "fn");
  return parts.join(" | ");
}

/** This function gives the text of a domain: its name, its optional hooks, and one line for each op. */
function domainText(d: AnyDomain): string {
  const hooks = [
    `fromScalar ${d.fromScalar === undefined ? "-" : shown(d, d.fromScalar(2))}`,
    `valid ${d.valid === undefined ? "-" : "yes"}`,
    `encode ${d.encode === undefined ? "-" : "yes"}`,
    `decode ${d.decode === undefined ? "-" : "yes"}`,
    `methods ${d.methods ?? "-"}`,
    `primitive ${d.primitive ?? "-"}`,
    `fields ${d.fields === undefined ? "-" : d.fields.join(" ")}`,
    `size ${d.size ?? "-"}`,
    `samples ${d.samples === undefined ? "-" : String(d.samples().length)}`,
    `module ${d.moduleForm === undefined ? "-" : "yes"}`,
  ];
  return [`${d.name} (${hooks.join(", ")})`, ...Object.entries(d.ops).map(([name, spec]) => opLine(d, name, spec as OpSpec<unknown>))].join("\n");
}

it("the catalog of the domains: names, parameters, results, lifting, laws, identities and sizes", async () => {
  await expect(`${DOMAINS.map(domainText).join("\n\n")}\n`).toMatchFileSnapshot("./__golden__/catalog.txt");
});

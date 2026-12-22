/** A domain with an op that a module cannot copy in full, for the tests of the names of a module (COMPILE.MODULE.NAMES). */
import { defineDomain, type AnyDomain } from "@mark1russell7/vex";

/** This function gives a domain with the op `peek`. Its text reads `name` only for the number 999, so no sample of the check of a copy reaches the read. */
export function leaky(name = "outside.k"): AnyDomain {
  // oxlint-disable-next-line typescript/no-implied-eval -- the test makes an op that reads a name outside itself.
  const read = new Function("outside", `return (a) => (a === 999 ? ${name} : a);`) as (o: unknown) => (a: number) => number;
  return defineDomain({ name: "Leaky", is: (u: unknown): u is number => typeof u === "number", primitive: "number", ops: { peek: { fn: read({ k: 1 }), params: ["number"], returns: "number" } } }) as AnyDomain;
}

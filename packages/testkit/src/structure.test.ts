/**
 * The laws of the structures of the domains (the entry `/structure` of `@mark1russell7/vex-domains`), with seeded values.
 * `checkPackage` of `@mark1russell7/structures` tests the form, each claim and each refutation. This file adds the
 * tolerances of the floats, and a wrong operation for each law of the angles and of the colors.
 */
import { random } from "@mark1russell7/rigor-generators";
import { assertPackage, checkClaims, checkPackage, partsOf, type AnyStructure, type Carrier, type LawName, type Monad } from "@mark1russell7/structures/catalog";
import type { AnyDomain } from "@mark1russell7/vex";
import * as domains from "@mark1russell7/vex-domains";
import manifest from "@mark1russell7/vex-domains/package.json" with { type: "json" };
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";
import * as structures from "@mark1russell7/vex-domains/structure";
import { ANGLE_ADD, ANGLE_JSON, ANGLES, CIRCLE, CIRCLE_TOLERANCE, COLOR_ADD, COLOR_JSON, COLOR_MIXES, COLORS, TURN_ADD, TYPES, WITHOUT_STRUCTURE, type AnyDomainStructures, type Tolerance } from "@mark1russell7/vex-domains/structure";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

/** A value of any domain. */
type Value = Parameters<AnyDomainStructures["domain"]["show"]>[0];

/** The seeds of the values. */
const SEEDS = fc.integer({ min: 0, max: 2 ** 32 - 1 });

test("the package is a type library: each claim holds, and each refutation breaks its law", () => {
  const report = checkPackage(manifest, structures);
  assertPackage(report);
  // Each of the 13 domains has the three laws of its values, so a list that lost its types is red here.
  expect(report.reports.filter((law) => law.path.endsWith("/domain"))).toHaveLength(TYPES.length * 3);
});

/** The value of a wrong operation that is not in the carrier of an angle or a color. */
const FOREIGN = { not: "a value" };
/** A structure of an angle or a color, with the fields that a wrong operation replaces. */
type Loose = AnyStructure & Record<"op" | "set" | "encode" | "decode" | "inverse", { readonly apply: (...args: Value[]) => Value }> & { readonly identity?: { readonly value: Value } };
/** This function replaces the function of one field of a structure. */
const plant = (s: Loose, field: "op" | "set" | "encode" | "decode" | "inverse", apply: (...args: Value[]) => Value): AnyStructure => ({ ...s, [field]: { ...s[field], apply } }) as AnyStructure;
/** This function gives a value of the carrier that is not the identity. */
const other = (s: Loose): Value => s.carrier.sample(random(7));

/** A wrong operation for each law. */
const WRONG: Partial<Record<LawName, (s: Loose) => AnyStructure>> = {
  closed: (s) => plant(s, "op", () => FOREIGN),
  // An operation that gives one of its two values does not commute, and each value is an identity only on one side.
  commutative: (s) => plant(s, "op", (a) => a),
  leftIdentity: (s) => plant(s, "op", (a) => a),
  rightIdentity: (s) => plant(s, "op", (_a, b) => b),
  // The difference is not associative.
  associative: (s) => plant(s, "op", (a, b) => s.op.apply(a, s["inverse"].apply(b))),
  idempotent: (s) => plant(s, "op", () => other(s)),
  inverseClosed: (s) => plant(s, "inverse", () => FOREIGN),
  leftInverse: (s) => plant(s, "inverse", (a) => a),
  rightInverse: (s) => plant(s, "inverse", (a) => a),
  setClosed: (s) => plant(s, "set", () => FOREIGN),
  getOfSet: (s) => plant(s, "set", (old) => old),
  setOfGet: (s) => plant(s, "set", () => other(s)),
  setOfSet: (s) => plant(s, "set", (old, next) => (old as domains.Color).add(next as domains.Color)),
  encodesToJson: (s) => plant(s, "encode", () => undefined),
  decodesBack: (s) => plant(s, "decode", () => ({ tag: "ok", value: other(s) })),
  refusesForeign: (s) => plant(s, "decode", (json) => ({ tag: "ok", value: json })),
};

const ANGLES_AND_COLORS: readonly AnyStructure[] = [ANGLE_JSON, ANGLE_ADD, TURN_ADD, CIRCLE, COLOR_JSON, COLOR_ADD, ...Object.values(COLOR_MIXES).flatMap(({ quarter, start, end }) => [quarter, start, end])];
const failed = (s: AnyStructure): readonly string[] => checkClaims(s).filter((law) => law.failure !== null).map((law) => law.law);

describe("the laws of the angles and of the colors", () => {
  const laws = ANGLES_AND_COLORS.flatMap((s) => Object.keys(s.claims).map((law) => ({ name: s.name, law: law as LawName, structure: s as Loose })));
  test.each(laws)("$name: $law fails for a wrong operation", ({ law, structure }) => {
    expect(failed(structure)).toEqual([]);
    expect(failed(WRONG[law]?.(structure) ?? structure)).toContain(law);
  });

  test("the add of numbers is not the add on the circle", () => {
    expect(failed(plant(CIRCLE as unknown as Loose, "op", (a, b) => ANGLE_ADD.op.apply(a as domains.Angle, b as domains.Angle)))).toContain("closed");
  });

  test.each(Object.keys(COLOR_MIXES) as domains.ColorSpace[])("a weight near 0 or 1 is not one of the two colors in %s", (space) => {
    const { start, end } = COLOR_MIXES[space];
    const mix = (a: Value, b: Value, t: number): Value => (a as domains.Color).mix(b as domains.Color, t, space);
    expect(failed(plant(start as unknown as Loose, "set", (old, next) => mix(next, old, 1e-9)))).toContain("getOfSet");
    expect(failed(plant(end as unknown as Loose, "set", (old, next) => mix(old, next, 1 - 1e-9)))).toContain("getOfSet");
  });

  test("an angle is within the stated tolerance of its direction", async () => {
    const { Angle } = domains;
    await fc.assert(
      fc.property(SEEDS, (seed) => {
        const angle = TURN_ADD.carrier.sample(random(seed));
        const near = CIRCLE.op.apply(angle, Angle.zero);
        expect(CIRCLE.carrier.contains(near)).toBe(true);
        // The distance on the circle: an angle near π is near -π.
        const apart = Math.abs(angle.subtract(near).normalize().radians);
        expect(apart).toBeLessThanOrEqual(CIRCLE_TOLERANCE * (1 + 1e-9));
      }),
    );
    expect(CIRCLE_TOLERANCE).toBe(Math.PI / 65_536);
  });

  test("each part has a name in the entry", () => {
    const angle = TYPES.find((type) => type.name === "Angle");
    const color = TYPES.find((type) => type.name === "Color");
    expect([angle?.domain, ...(angle?.codecs ?? []), ...(angle?.structures ?? [])]).toEqual([ANGLES, ANGLE_JSON, ANGLE_ADD, TURN_ADD, CIRCLE]);
    expect([color?.domain, ...(color?.codecs ?? []), ...(color?.structures ?? [])]).toEqual([COLORS, COLOR_JSON, COLOR_ADD, ...ANGLES_AND_COLORS.slice(6)]);
  });
});

/** This function tells if a law holds at three seeded values, and with one value two times: two samples are seldom equal. */
function holdsAt(seed: number, sample: Carrier<Value>["sample"], at: (a: Value, b: Value, c: Value) => boolean): boolean {
  const draw = random(seed);
  const [a, b, c] = [sample(draw), sample(draw), sample(draw)];
  return at(a, b, c) && at(a, a, b);
}

/** This function gives the two results of a law and the scale of each part. */
function sidesOf({ law, op, over, scale, parts }: Tolerance<Value>, a: unknown, b: unknown, c: unknown): readonly (readonly [number, number, number])[] {
  const f = op.apply;
  const g = over?.apply ?? f;
  const [left, right] = law === "associative" ? [f(f(a, b), c), f(a, f(b, c))] : law === "commutative" ? [f(a, b), f(b, a)] : [f(a, g(b, c)), g(f(a, b), f(a, c))];
  const [pa, pb, pc, pl, pr] = [parts(a), parts(b), parts(c), parts(left), parts(right)] as const;
  // A value has only the parts that are not 0, so the names come from each value.
  const names = new Set([pa, pb, pc, pl, pr].flatMap((part) => [...part.keys()]));
  return [...names].map((name) => {
    const at = (part: ReadonlyMap<string, number>): number => part.get(name) ?? 0;
    const [x, y, z] = [Math.abs(at(pa)), Math.abs(at(pb)), law === "commutative" ? 0 : Math.abs(at(pc))];
    return [at(pl), at(pr), scale === "one" ? 1 : scale === "sum" ? x + y + z : scale === "product" ? x * y * z : x * y + x * z];
  });
}

const TOLERANCES = TYPES.flatMap((type) => type.tolerances.map((claim) => ({ name: `${type.name}.${claim.op.name}`, law: claim.law, claim })));

test("the order of named vectors reads each name, also a name that no sample has", () => {
  for (const type of TYPES.filter((t) => t.name.endsWith("NDVector"))) {
    const leq = type.structures.find((s) => "leq" in s)?.leq.apply as (a: Value, b: Value) => boolean;
    const [five, one] = [new domains.NDVector({ other: 5 }), new domains.NDVector({ other: 1 })];
    expect([leq(five, one), leq(one, five)]).toEqual([false, true]);
    expect([leq(domains.NDVector.zero(), one), leq(one, domains.NDVector.zero())]).toEqual([true, false]);
    expect(type.tolerances.map((t) => t.parts(five).get("other"))).toEqual(type.tolerances.map(() => 5));
    // An op keeps a component with the name of the prototype (NDVEC.NAMES), so the carrier has such a vector.
    expect(type.domain.contains(new domains.NDVector(JSON.parse('{"__proto__": 1}') as Record<string, number>))).toBe(true);
  }
});

describe("the laws of floats with a tolerance", () => {
  test.each(TOLERANCES)("$name: $law within the bound", async ({ claim }) => {
    await fc.assert(
      fc.property(SEEDS, (seed) => {
        const within = (a: Value, b: Value, c: Value): boolean => sidesOf(claim, a, b, c).every(([left, right, scale]) => Math.abs(left - right) <= claim.tolerance * scale);
        expect(holdsAt(seed, claim.sample, within)).toBe(true);
      }),
    );
  });

  // A bound for a law that holds exactly tells nothing, so a fixed sample has a difference that is not 0.
  test.each(TOLERANCES)("$name: $law does not hold exactly", ({ claim }) => {
    const draw = random(1);
    const apart = Array.from({ length: 2000 }, () => sidesOf(claim, claim.sample(draw), claim.sample(draw), claim.sample(draw))).filter((sides) => sides.some(([left, right]) => left !== right));
    expect(apart.length).toBeGreaterThan(0);
  });

  test("each refuted law of a float op has a tolerance", () => {
    for (const type of TYPES) {
      const bounded = type.tolerances.map((claim) => `${claim.op.name} ${claim.law}`);
      // A mix is not associative for exact numbers too, so its refutation is not about the rounding. It does not commute.
      const refuted = type.structures.flatMap((s) => ("op" in s && s.claims.commutative === true ? (s.refuted ?? []).filter((r) => r.law === "associative").map((r) => `${s.op.name} ${r.law}`) : []));
      expect(bounded).toEqual(expect.arrayContaining(refuted));
    }
  });
});

test("each domain has its structures, or a reason to have none", () => {
  const names = [...Object.values(domains), QuantityDomain].flatMap((value) => (typeof value === "object" && "ops" in value && "is" in value ? [value.name] : []));
  expect([...TYPES, ...WITHOUT_STRUCTURE].map((entry) => entry.name).toSorted()).toEqual([...new Set(names)].toSorted());
});

/** An op that joins two values of a domain into a third value of that domain. */
interface Join {
  readonly domain: string;
  readonly op: string;
  readonly spec: AnyDomain["ops"][string];
}

const JOINS: readonly Join[] = [...Object.values(domains), QuantityDomain].flatMap((value) => {
  if (typeof value !== "object" || !("ops" in value && "is" in value)) return [];
  const domain = value as AnyDomain;
  // The kind of a value of the domain is `domain`, `any` or its primitive kind, for example `number`.
  const own: readonly unknown[] = ["domain", "any", domain.primitive].filter((kind) => kind !== undefined);
  return Object.entries(domain.ops).flatMap(([op, spec]) => {
    const joins = spec.params?.length === 1 && own.includes(spec.params[0]) && own.includes(spec.returns);
    return joins || spec.laws?.includes("associative") === true || spec.identity !== undefined ? [{ domain: domain.name, op, spec }] : [];
  });
});

/** The ops that join two values, but that no aggregation uses, by their names. */
const NOT_AGGREGATIONS: ReadonlyMap<string, string> = new Map([
  ["subtract", "it is not associative"],
  ["divide", "it is not associative"],
  ["mod", "it is not associative"],
  ["floorMod", "it is not associative"],
  ["pow", "it is not associative"],
  ["hypot", "it is the length of two numbers, and it declares only that the two can change places"],
  ["eq", "it is a comparison, and its result is a boolean in each domain"],
  ["withKeys", "its argument is a list of names"],
  ["field", "its argument is the name of a field"],
]);

const AGGREGATIONS = JOINS.filter(({ op }) => !NOT_AGGREGATIONS.has(op));

/** An operation in a structure: the laws that the structure claims for it, and the laws that it refutes. */
interface Checked {
  readonly op: string;
  readonly claimed: readonly string[];
  readonly refuted: readonly string[];
  readonly identity: boolean;
}

/** This function gives each operation of a structure. A ring and a lattice hold their two operations as structures. */
function operationsOf(structure: unknown): readonly Checked[] {
  if (typeof structure !== "object" || structure === null) return [];
  const { op, claims, refuted, identity } = structure as { readonly op?: { readonly name: string }; readonly claims?: Readonly<Record<string, boolean>>; readonly refuted?: readonly { readonly law: string }[]; readonly identity?: unknown };
  const claimed = Object.entries(claims ?? {}).flatMap(([law, holds]) => (holds ? [law] : []));
  const own = op === undefined ? [] : [{ op: op.name, claimed, refuted: (refuted ?? []).map((r) => r.law), identity: identity !== undefined }];
  return [...own, ...Object.values(structure).filter((part) => typeof part === "object" && part !== null && "op" in part && "level" in part).flatMap(operationsOf)];
}

/**
 * This function gives the faults of an aggregation against the structures and the tolerances of its type. A law has a
 * check if a structure claims it and no structure refutes it, or if a tolerance bounds it.
 */
function faultsOf({ domain, op, spec }: Join): readonly string[] {
  const type = TYPES.find((entry) => entry.name === domain);
  const found = (type?.structures ?? []).flatMap(operationsOf).filter((entry) => entry.op === op);
  const bounded = (type?.tolerances ?? []).flatMap((claim) => (claim.op.name === op ? [claim.law as string] : []));
  const checked = (law: string): boolean => bounded.includes(law) || (found.some((entry) => entry.claimed.includes(law)) && !found.some((entry) => entry.refuted.includes(law)));
  // The groups of an aggregation can join in any order, so each aggregation is associative, also if the op does not declare it.
  const laws = [...new Set(["associative", ...(spec.laws ?? [])])].filter((law) => !checked(law));
  // A structure can have an identity that the op does not declare, for example the vector with no component.
  return [...laws, ...(spec.identity === undefined || found.some((entry) => entry.identity) ? [] : ["identity"])];
}

/** This function gives an op of a domain with other declared laws. */
const declaring = (domain: string, op: string, laws: NonNullable<Join["spec"]["laws"]>): Join => ({ domain, op, spec: { ...JOINS.find((entry) => entry.domain === domain && entry.op === op)?.spec, laws } });

describe("each aggregation is an operation of a structure of its type", () => {
  test("the domains have aggregations", () => {
    expect(AGGREGATIONS.length).toBeGreaterThan(20);
    // These ops declare no laws in their domains, and a reduction can use them.
    expect(AGGREGATIONS.map(({ domain, op }) => `${domain}.${op}`)).toEqual(expect.arrayContaining(["Quantity.add", "Quantity.min", "Quantity.max", "Text.concat"]));
  });

  test.each(AGGREGATIONS)("$op of $domain has a check for each law", (join) => {
    expect(faultsOf(join)).toEqual([]);
  });

  test("a declared law that the structure refutes is a fault, and so is an op with no structure", () => {
    expect(faultsOf(declaring("NDVector", "mergePreferNonZero", ["commutative", "associative"]))).toEqual(["commutative"]);
    expect(faultsOf(declaring("Text", "concat", ["commutative"]))).toEqual(["commutative"]);
    expect(faultsOf(declaring("Num", "subtract", []))).toEqual(["associative"]);
  });

  test("an op that is not an aggregation declares no associative law and no identity", () => {
    const others = JOINS.filter(({ op }) => NOT_AGGREGATIONS.has(op));
    expect(others.filter(({ spec }) => spec.laws?.includes("associative") === true || spec.identity !== undefined)).toEqual([]);
    expect(new Set(others.map(({ op }) => op))).toEqual(new Set(NOT_AGGREGATIONS.keys()));
  });
});

/** This function gives the lines of a structure: its name, its operations, its laws and the laws that it breaks. */
function linesOf(structure: AnyStructure): readonly string[] {
  const carrier: Carrier<Value> = structure.carrier;
  const symbols = Object.values(structure).flatMap((part: unknown) => (typeof part === "object" && part !== null && "symbol" in part && "name" in part ? [`${String(part.name)} ${String(part.symbol)}`] : []));
  const lines = [
    `  ${structure.level} "${structure.name}" on "${carrier.name}": ${symbols.join(", ")}`,
    `    holds: ${Object.keys(structure.claims).join(", ")}`,
  ];
  if ("identity" in structure) lines.push(`    identity: ${carrier.show((structure as unknown as Loose).identity?.value)}`);
  if (structure.level === "monad") lines.push(`    with: ${[...structure.functions, ...(structure as Monad<Value, Value>).arrows].map((g) => `${g.name} ${g.symbol}`).join(", ")}`);
  if ("foreign" in structure) lines.push(`    refuses: ${structure.foreign.map((json) => JSON.stringify(json)).join(" ")}`);
  if ("refuted" in structure) for (const r of structure.refuted ?? []) lines.push(`    not ${r.law}: ${r.arguments.map((a) => carrier.show(a)).join(" and ")}${r.note === "" ? "" : `, because ${r.note}`}`);
  return [...lines, ...partsOf(structure).flatMap(([, part]) => linesOf(part).map((line) => `  ${line}`))];
}

/** This function gives the texts of six seeded values. */
function samplesOf(sample: Carrier<Value>["sample"], show: Carrier<Value>["show"]): string {
  const draw = random(1);
  return Array.from({ length: 6 }, () => show(sample(draw))).join(" | ");
}

/** This function gives the lines of a carrier: its name, its description and seeded samples. */
const carrierLines = (carrier: Carrier<Value>): readonly string[] => [`  values "${carrier.name}": ${carrier.description}`, `    for example: ${samplesOf(carrier.sample, carrier.show)}`];

test("the text of each structure is the text of the golden file", async () => {
  const lines = TYPES.flatMap((type) => {
    const all: readonly AnyStructure[] = [...type.codecs, ...type.structures];
    return [
      type.name,
      ...[...new Set([type.domain, ...all.map((s) => s.carrier)])].flatMap(carrierLines),
      ...all.flatMap(linesOf),
      ...type.tolerances.flatMap((r) => [
        `  ${r.law} within ${String(r.tolerance / 2 ** -53)} × 2^-53 of ${r.scale === "one" ? r.scale : `the ${r.scale}`}: ${r.op.name} ${r.op.symbol}${r.over === undefined ? "" : ` over ${r.over.name} ${r.over.symbol}`}, because ${r.note}`,
        `    for example: ${samplesOf(r.sample, type.domain.show)}`,
      ]),
      "",
    ];
  });
  const without = WITHOUT_STRUCTURE.map((entry) => `${entry.name}: no structure, because ${entry.reason}`);
  await expect(`${[...lines, ...without].join("\n")}\n`).toMatchFileSnapshot("./__golden__/structures.txt");
});

/**
 * The laws of the structures of the domains (the entry `/structure` of `@mark1russell7/vex-domains`), with seeded values.
 * Each claim holds, each refutation breaks its law, and each tolerance covers its law. The structures have the form of
 * `@mark1russell7/structures/catalog`. When that package is on npm, its `assertPackage` replaces `CLAIMS` of this file.
 */
import { random } from "@mark1russell7/rigor-generators";
import * as domains from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";
import { TYPES, WITHOUT_STRUCTURE, type AnyDomainStructures, type Carrier, type CodecStructure, type DomainStructures, type MonadStructure, type OperationStructure, type OrderStructure, type RingStructure, type Tolerance } from "@mark1russell7/vex-domains/structure";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

/** A value of any domain. */
type Value = Parameters<AnyDomainStructures["domain"]["show"]>[0];
/** One law at the values `a`, `b` and `c`. */
type LawAt = (a: Value, b: Value, c: Value) => boolean;
interface Claim {
  readonly name: string;
  readonly law: string;
  readonly carrier: Carrier<Value>;
  readonly at: LawAt;
  /** The values that break the law, for a refutation. */
  readonly broken?: readonly unknown[];
}

function operationLaws({ carrier, op, identity, inverse }: OperationStructure<Value>): Record<string, LawAt> {
  const { equals } = carrier;
  const f = op.apply;
  return {
    closed: (a, b) => carrier.contains(f(a, b)),
    associative: (a, b, c) => equals(f(f(a, b), c), f(a, f(b, c))),
    commutative: (a, b) => equals(f(a, b), f(b, a)),
    idempotent: (a) => equals(f(a, a), a),
    leftIdentity: (a) => equals(f(identity?.value, a), a),
    rightIdentity: (a) => equals(f(a, identity?.value), a),
    inverseClosed: (a) => carrier.contains(inverse?.apply(a)),
    leftInverse: (a) => equals(f(inverse?.apply(a), a), identity?.value),
    rightInverse: (a) => equals(f(a, inverse?.apply(a)), identity?.value),
  };
}

function ringLaws({ carrier: { equals }, additive, multiplicative }: RingStructure<Value>): Record<string, LawAt> {
  const add = additive.op.apply;
  const times = multiplicative.op.apply;
  return {
    leftDistributive: (a, b, c) => equals(times(a, add(b, c)), add(times(a, b), times(a, c))),
    rightDistributive: (a, b, c) => equals(times(add(a, b), c), add(times(a, c), times(b, c))),
  };
}

function orderLaws({ carrier: { equals }, leq, meet, join }: OrderStructure<Value>): Record<string, LawAt> {
  const below = leq.apply;
  const low = (a: unknown, b: unknown): unknown => meet?.op.apply(a, b);
  const high = (a: unknown, b: unknown): unknown => join?.op.apply(a, b);
  return {
    reflexive: (a) => below(a, a),
    antisymmetric: (a, b) => !(below(a, b) && below(b, a)) || equals(a, b),
    transitive: (a, b, c) => !(below(a, b) && below(b, c)) || below(a, c),
    total: (a, b) => below(a, b) || below(b, a),
    meetAgrees: (a, b) => below(a, b) === equals(low(a, b), a),
    joinAgrees: (a, b) => below(a, b) === equals(high(a, b), b),
    meetAbsorbs: (a, b) => equals(low(a, high(a, b)), a),
    joinAbsorbs: (a, b) => equals(high(a, low(a, b)), a),
    distributive: (a, b, c) => equals(low(a, high(b, c)), high(low(a, b), low(a, c))),
  };
}

function codecLaws({ carrier, encode, decode, foreign }: CodecStructure<Value>): Record<string, LawAt> {
  return {
    encodesToJson: (a) => {
      const json = encode.apply(a);
      expect(JSON.parse(JSON.stringify(json))).toEqual(json);
      return true;
    },
    decodesBack: (a) => {
      const back = decode.apply(encode.apply(a));
      return back.tag === "ok" && carrier.equals(back.value, a);
    },
    refusesForeign: () => foreign.length > 0 && foreign.every((json) => decode.apply(json).tag === "err"),
  };
}

/** A law of the monad holds when it holds for each function of the structure. */
function monadLaws({ carrier: { equals }, element, map, of, flatMap, functions, arrows }: MonadStructure<Value, number>): Record<string, LawAt> {
  const one = of.apply;
  const chain = flatMap.apply;
  return {
    mapIdentity: (a) => equals(map.apply(a, (x) => x), a),
    mapComposition: (a) => functions.every((f) => functions.every((g) => equals(map.apply(map.apply(a, f.apply), g.apply), map.apply(a, (x) => g.apply(f.apply(x)))))),
    unitLeft: (a) => arrows.every((f) => [0, 1, -2, Number.NaN, a.valueOr(3)].every((x) => element.contains(x) && equals(chain(one(x), f.apply), f.apply(x)))),
    unitRight: (a) => equals(chain(a, one), a),
    flatMapAssociative: (a) => arrows.every((f) => arrows.every((g) => equals(chain(chain(a, f.apply), g.apply), chain(a, (x) => chain(f.apply(x), g.apply))))),
    mapAgrees: (a) => functions.every((f) => equals(map.apply(a, f.apply), chain(a, (x) => one(f.apply(x))))),
  };
}

type Any = DomainStructures<Value>["structures"][number] | CodecStructure<Value>;

function lawsOf(structure: Any): Record<string, LawAt> {
  switch (structure.level) {
    case "ring":
      return ringLaws(structure);
    case "order":
    case "lattice":
    case "bounded-lattice":
      return orderLaws(structure);
    case "monad":
      return monadLaws(structure);
    case "codec":
      return codecLaws(structure);
    case "magma":
    case "unital-magma":
    case "semigroup":
    case "monoid":
    case "group":
      return operationLaws(structure);
  }
}

/** The operations inside a structure: each one has claims of its own. */
const partsOf = (structure: Any): readonly Any[] =>
  structure.level === "ring" ? [structure.additive, structure.multiplicative] : "leq" in structure ? [structure.meet, structure.join].filter((part) => part !== undefined) : [];

function claimsOf(structure: Any): readonly Claim[] {
  const laws = lawsOf(structure);
  const claim = (law: string, broken?: readonly unknown[]): Claim => ({
    name: structure.name,
    law,
    carrier: structure.carrier,
    at: laws[law] ?? (() => expect.unreachable(`no law "${law}"`)),
    ...(broken === undefined ? {} : { broken }),
  });
  const refuted = "refuted" in structure ? (structure.refuted ?? []) : [];
  return [...Object.keys(structure.claims).map((law) => claim(law)), ...refuted.map((r) => claim(r.law, r.arguments)), ...partsOf(structure).flatMap(claimsOf)];
}

/** The laws of the carrier: a sample is a member, a value equals itself, and two texts are equal when the values are. */
const carrierClaims = (carrier: Carrier<Value>): readonly Claim[] =>
  Object.entries<LawAt>({
    sampleIsMember: (a) => carrier.contains(a),
    equalsItself: (a) => carrier.equals(a, a),
    showAgrees: (a, b) => carrier.equals(a, b) === (carrier.show(a) === carrier.show(b)),
  }).map(([law, at]) => ({ name: carrier.name, law, carrier, at }));

const CLAIMS = TYPES.map((type): readonly [string, readonly Claim[]] => [type.name, [...carrierClaims(type.domain), ...[...type.codecs, ...type.structures].flatMap(claimsOf)]]);

/** The seeds of the values. */
const SEEDS = fc.integer({ min: 0, max: 2 ** 32 - 1 });

/** This function tells if a law holds at three seeded values, and with one value two times: two samples are seldom equal. */
function holdsAt(seed: number, sample: Carrier<Value>["sample"], at: LawAt): boolean {
  const draw = random(seed);
  const [a, b, c] = [sample(draw), sample(draw), sample(draw)];
  return at(a, b, c) && at(a, a, b);
}

describe.each(CLAIMS)("the structures of %s", (_name, claims) => {
  test.each(claims.filter((claim) => claim.broken === undefined))("$name: $law", async ({ carrier, at }) => {
    await fc.assert(fc.property(SEEDS, (seed) => {
      expect(holdsAt(seed, carrier.sample, at)).toBe(true);
    }));
  });
  for (const { name, law, carrier, at, broken } of claims) {
    if (broken === undefined) continue;
    test(`${name}: not ${law}`, () => {
      expect(broken.every((a) => carrier.contains(a))).toBe(true);
      expect(at(broken[0], broken[1], broken[2])).toBe(false);
    });
  }
});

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
    return [at(pl), at(pr), scale === "sum" ? x + y + z : scale === "product" ? x * y * z : x * y + x * z];
  });
}

const TOLERANCES = TYPES.flatMap((type) => type.tolerances.map((claim) => ({ name: `${type.name}.${claim.op.name}`, law: claim.law, claim })));

test("the order of named vectors reads each name, also a name that no sample has", () => {
  for (const type of TYPES.filter((t) => t.name.endsWith("NDVector"))) {
    const lattice = type.structures.find((s) => "leq" in s) as OrderStructure<Value>;
    const leq = lattice.leq.apply;
    const [five, one] = [new domains.NDVector({ other: 5 }), new domains.NDVector({ other: 1 })];
    expect([leq(five, one), leq(one, five)]).toEqual([false, true]);
    expect([leq(domains.NDVector.zero(), one), leq(one, domains.NDVector.zero())]).toEqual([true, false]);
    expect(type.tolerances.map((t) => t.parts(five).get("other"))).toEqual(type.tolerances.map(() => 5));
    // An op loses a component with the name of the prototype, so the carrier refuses such a vector.
    expect(type.domain.contains(new domains.NDVector(JSON.parse('{"__proto__": 1}') as Record<string, number>))).toBe(false);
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
      const refuted = type.structures.flatMap((s) => ("op" in s ? (s.refuted ?? []).filter((r) => r.law === "associative").map((r) => `${s.op.name} ${r.law}`) : []));
      expect(bounded).toEqual(expect.arrayContaining(refuted));
    }
  });
});

test("each domain has its structures, or a reason to have none", () => {
  const names = [...Object.values(domains), QuantityDomain].flatMap((value) => (typeof value === "object" && "ops" in value && "is" in value ? [value.name] : []));
  expect([...TYPES, ...WITHOUT_STRUCTURE].map((entry) => entry.name).toSorted()).toEqual([...new Set(names)].toSorted());
});

/** This function gives the lines of a structure: its name, its operations, its laws and the laws that it breaks. */
function linesOf(structure: Any): readonly string[] {
  const { carrier } = structure;
  const symbols = Object.values(structure).flatMap((part: unknown) => (typeof part === "object" && part !== null && "symbol" in part && "name" in part ? [`${String(part.name)} ${String(part.symbol)}`] : []));
  const lines = [
    `  ${structure.level} "${structure.name}" on "${carrier.name}": ${symbols.join(", ")}`,
    `    holds: ${Object.keys(structure.claims).join(", ")}`,
  ];
  if ("identity" in structure && structure.identity !== undefined) lines.push(`    identity: ${carrier.show(structure.identity.value)}`);
  if ("functions" in structure) lines.push(`    with: ${[...structure.functions, ...structure.arrows].map((g) => `${g.name} ${g.symbol}`).join(", ")}`);
  if ("foreign" in structure) lines.push(`    refuses: ${structure.foreign.map((json) => JSON.stringify(json)).join(" ")}`);
  if ("refuted" in structure) for (const r of structure.refuted ?? []) lines.push(`    not ${r.law}: ${r.arguments.map((a) => carrier.show(a)).join(" and ")}${r.note === "" ? "" : `, because ${r.note}`}`);
  return [...lines, ...partsOf(structure).flatMap((part) => linesOf(part).map((line) => `  ${line}`))];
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
    const all: readonly Any[] = [...type.codecs, ...type.structures];
    return [
      type.name,
      ...[...new Set([type.domain, ...all.map((s) => s.carrier)])].flatMap(carrierLines),
      ...all.flatMap(linesOf),
      ...type.tolerances.flatMap((r) => [
        `  ${r.law} within ${String(r.tolerance / 2 ** -53)} × 2^-53 of the ${r.scale}: ${r.op.name} ${r.op.symbol}${r.over === undefined ? "" : ` over ${r.over.name} ${r.over.symbol}`}, because ${r.note}`,
        `    for example: ${samplesOf(r.sample, type.domain.show)}`,
      ]),
      "",
    ];
  });
  const without = WITHOUT_STRUCTURE.map((entry) => `${entry.name}: no structure, because ${entry.reason}`);
  await expect(`${[...lines, ...without].join("\n")}\n`).toMatchFileSnapshot("./__golden__/structures.txt");
});

/**
 * The law checker. A domain declares laws for its ops (`commutative`, `associative`, `idempotent`, and an
 * `identity`). The law checker turns each claim into a fast-check property. A false claim gives a
 * counterexample. It also checks the kinds that a domain declares for a compiler. These are the primitive type of its
 * values (KIND.PRIMITIVE), its field names (KIND.FIELDS) and the kind of the result of each op (KIND.RETURNS). For an op
 * that states the largest size of its result, it checks that no result is larger (WORK.OP).
 */
import { isVexList, listItemKind, resolveOp, ruleOf, type AnyDomain, type Law, type MadeSize, type OpSpec, type ParamKind, type ReturnKind } from "@mark1russell7/vex";
import * as fc from "fast-check";

/** The options of the law checker. */
export interface LawOptions<D> {
  /** The values of the domain. Use values that make the laws exact, for example integers for float ops. */
  readonly arb: fc.Arbitrary<D>;
  /** The equality of values. The default compares the structure. */
  readonly eq?: (a: unknown, b: unknown) => boolean;
  /** The number of runs of each property. The default is 200. */
  readonly numRuns?: number;
  /**
   * The domains of the kinds `domain:Name` of `returns`. The checker checks such a result only when this list has the
   * domain with that name.
   */
  readonly domains?: readonly AnyDomain[];
}

/** The result of one law check. */
export interface LawResult {
  readonly name: string;
  readonly ok: boolean;
  /** The counterexample and the error message, for a failed check. */
  readonly message?: string;
}

/** One law property of one op. */
export interface LawProperty {
  /** The name, for example `Vec2.add commutative`. */
  readonly name: string;
  /** This function runs the property and gives the result. */
  readonly check: (numRuns: number) => Promise<LawResult>;
}

/** One claim of a domain: the name of its law, and the property that examines it. */
interface Claim {
  readonly name: string;
  readonly property: Parameters<typeof fc.assert>[0];
}

const lawProperty = <Ts extends [unknown, ...unknown[]]>(name: string, property: fc.Property<Ts>): Claim => ({ name, property });

/** This function runs the property of a claim and gives the result. It has a name in the module, so a check of the source finds its callers. */
async function checkClaim({ name, property }: Claim, numRuns: number): Promise<LawResult> {
  try {
    // A false law is a result here and not a failure of the test, so no global plugin sees this run. The default
    // reporter stays: it throws the report of a failed run.
    await fc.assert(property, { numRuns, noGlobalPlugins: true });
    return { name, ok: true };
  } catch (error) {
    // The report does not give the error that the property threw, so the message adds it: for example the name of an
    // op that the values do not have. A property can also throw a value that is not an Error, for example a text.
    const { message, cause } = error as Error;
    return { name, ok: false, message: `${message}\nCause: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

/** This function compares two values by structure: primitives with `Object.is`, objects by their fields. */
export function structuralEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && structuralEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** This function calls op `name` of `domain` with `self` and `args`. It throws if the domain has no such op. */
function call(domain: AnyDomain, name: string, self: unknown, args: readonly unknown[]): unknown {
  const op = resolveOp(domain, self, name);
  if (op === undefined) throw new Error(`${domain.name} has no op "${name}" for the value`);
  return op.call(args);
}

const lawsOf = (domain: AnyDomain, name: string): readonly Law[] => (domain.ops[name] as { laws?: readonly Law[] } | undefined)?.laws ?? [];

/** This function gives the domain of a kind `domain:Name`: the domain itself, or the domain of `others` with that name. */
const domainOfKind = (domain: AnyDomain, kind: ReturnKind, others: readonly AnyDomain[]): AnyDomain | undefined =>
  [domain, ...others].find((d) => kind === `domain:${d.name}`);

/**
 * This function tells if a value has a kind. A value of the kind `domain` is a value of the domain. A value of the kind
 * `domain:Name` is a value of the domain `Name` of `others`.
 */
function hasKind(domain: AnyDomain, kind: ReturnKind, u: unknown, others: readonly AnyDomain[]): boolean {
  const named = domainOfKind(domain, kind, others);
  if (named !== undefined) return named.is(u);
  const item = listItemKind(kind);
  // An error item is an error of the op, so it does not count (KIND.RETURNS.LIST).
  if (item !== undefined) return isVexList(u) && u.items.every((it) => !it.result.ok || typeof it.result.value === item);
  switch (kind as ParamKind) {
    case "domain":
      return domain.is(u);
    case "any":
      return true;
    case "number":
    case "string":
    case "boolean":
      return typeof u === kind;
  }
}

/** This function gives the values of a parameter of a kind. */
function argsOf<D>(kind: ParamKind, arb: fc.Arbitrary<D>): fc.Arbitrary<unknown> {
  switch (kind) {
    case "domain":
      return arb;
    case "any":
      return fc.anything();
    case "number":
      return fc.double();
    case "string":
      return fc.string({ maxLength: 6 });
    case "boolean":
      return fc.boolean();
  }
}

/** This function gives the arbitrary of the arguments of an op after its receiver. */
function argumentsOf<D>(spec: OpSpec<unknown>, arb: fc.Arbitrary<D>): fc.Arbitrary<unknown[]> {
  // Without params, each argument is a value of the domain, one for each parameter of the function after the receiver.
  const kinds: readonly ParamKind[] = spec.params ?? Array.from({ length: Math.max(0, (spec.fn?.length ?? 1) - 1) }, (): ParamKind => "domain");
  return fc.tuple(...kinds.map((k) => argsOf(k, arb)));
}

/**
 * This function gives the size of a result as WORK.OP counts it. The size of a text is its code units. The size of a list
 * or a plain record is its items. An object of a class has the size of its largest field, for example the components of a
 * vector. The function does not measure a text in a list or in a record.
 */
function sizeOf(u: unknown): Required<MadeSize> {
  if (typeof u === "string") return { items: 0, text: u.length };
  if (isVexList(u)) return { items: u.items.length, text: 0 };
  if (Array.isArray(u)) return { items: u.length, text: 0 };
  if (typeof u !== "object" || u === null) return { items: 0, text: 0 };
  if (Object.getPrototypeOf(u) === Object.prototype) return { items: Object.keys(u).length, text: 0 };
  // A text in a field is no list, although `Object.keys` gives its code units.
  return { items: Math.max(0, ...Object.values(u).map((part: unknown) => (typeof part === "object" && part !== null ? Object.keys(part).length : 0))), text: 0 };
}

/** This function gives the property of `makes`: no result of the op is larger than the size that the op states (WORK.OP). */
function makesProperty<D>(domain: AnyDomain, name: string, spec: OpSpec<unknown>, makes: (self: unknown, ...args: unknown[]) => MadeSize, arb: fc.Arbitrary<D>): Claim {
  return lawProperty(
    `${domain.name}.${name} makes at most its stated size`,
    fc.property(arb, argumentsOf(spec, arb), (self, xs) => {
      let r: unknown;
      try {
        r = call(domain, name, self, xs);
      } catch {
        return true;
      }
      const real = sizeOf(r);
      const { items = 0, text = 0 } = makes(self, ...xs);
      // With an argument that is not finite, a statement can be `NaN`. A run with a limit then stops, so the size has no
      // bound to break. With finite arguments, `NaN` is a fault of the statement.
      const open = xs.some((x) => typeof x === "number" && !Number.isFinite(x));
      return [[real.items, items] as const, [real.text, text] as const].every(([made, stated]) => made <= stated || (open && Number.isNaN(stated)));
    }),
  );
}

/**
 * This function gives the ops of the domains that can make a large value and do not state its size (WORK.OP). Such an op
 * has no size rule `"scalar"` or `"fixed"`, and no field `makes`. A run with a limit does not count the result of such an
 * op. Thus a host that accepts the programs of others gives no domain with one.
 *
 * A domain with `methods: "all"` gives each method of its values as an op, and a method states no size. Such a domain is in
 * the result with the name `Domain.*`.
 */
export function unstatedOps(domains: readonly AnyDomain[]): readonly string[] {
  return domains.flatMap((d) => [
    ...Object.entries(d.ops).flatMap(([name, spec]) => {
      const rule = ruleOf(d, spec, domains);
      return rule === "scalar" || rule === "fixed" || spec.makes !== undefined ? [] : [`${d.name}.${name}`];
    }),
    ...(d.methods === "all" ? [`${d.name}.*`] : []),
  ]);
}

/**
 * This function gives the property of `returns`: each result of the op has the declared kind. The interpreter does
 * not accept some results, for example `undefined` or a number that is not finite. Such a result is an error of Vex,
 * so it does not count. An exception is the error `#CALC!`, so it does not count either.
 */
function returnsProperty<D>(domain: AnyDomain, name: string, spec: OpSpec<unknown>, kind: ReturnKind, arb: fc.Arbitrary<D>, others: readonly AnyDomain[]): Claim {
  return lawProperty(
    `${domain.name}.${name} returns ${kind}`,
    fc.property(arb, argumentsOf(spec, arb), (self, xs) => {
      let r: unknown;
      try {
        r = call(domain, name, self, xs);
      } catch {
        return true;
      }
      return r === undefined || r === null || (typeof r === "number" && !Number.isFinite(r)) || hasKind(domain, kind, r, others);
    }),
  );
}

/** This function tells if a value is a plain object with exactly the field names `fields`. */
function hasFields(u: unknown, fields: readonly string[]): boolean {
  if (typeof u !== "object" || u === null) return false;
  const proto: unknown = Object.getPrototypeOf(u);
  const keys = Object.keys(u);
  return (proto === Object.prototype || proto === null) && keys.length === fields.length && fields.every((name) => keys.includes(name));
}

/** This function gives one claim for each law that the ops of `domain` declare. */
function claimsOf<D>(domain: AnyDomain, opts: LawOptions<D>): readonly Claim[] {
  const eq = opts.eq ?? structuralEqual;
  const out: Claim[] = [];
  const primitive = domain.primitive;
  if (primitive !== undefined) {
    // The domain accepts each value of its type, and no other value: also the values of the domain arbitrary.
    const values = fc.oneof(fc.anything(), opts.arb, fc.double(), fc.string({ maxLength: 4 }), fc.boolean());
    out.push(lawProperty(`${domain.name} primitive ${primitive}`, fc.property(values, (u) => domain.is(u) === (typeof u === primitive))));
  }
  const fields = domain.fields;
  if (fields !== undefined) {
    // The domain accepts its values, and each value that it accepts has the fields. The extra forms are near misses.
    const extra = opts.arb.map((a) => ({ ...a, more: 1 }));
    const inherited = opts.arb.map((a) => Object.assign(Object.create({ inherited: 1 }) as object, a));
    const values = fc.oneof(fc.anything(), opts.arb, extra, inherited);
    out.push(lawProperty(`${domain.name} fields ${fields.join(" ")}`, fc.property(values, (u) => !domain.is(u) || hasFields(u, fields))));
  }
  for (const name of Object.keys(domain.ops)) {
    // An entry of the op table can be undefined. It declares nothing.
    const spec = domain.ops[name] as OpSpec<unknown> | undefined;
    // A result of another domain needs that domain in the option domains.
    const others = opts.domains ?? [];
    if (spec?.returns !== undefined && (!spec.returns.startsWith("domain:") || domainOfKind(domain, spec.returns, others) !== undefined)) out.push(returnsProperty(domain, name, spec, spec.returns, opts.arb, others));
    if (typeof spec?.makes === "function") out.push(makesProperty(domain, name, spec, spec.makes as (self: unknown, ...args: unknown[]) => MadeSize, opts.arb));
    const laws = lawsOf(domain, name);
    const label = `${domain.name}.${name}`;
    for (const law of laws) {
      if (law === "commutative") {
        out.push(lawProperty(`${label} commutative`, fc.property(opts.arb, opts.arb, (a, b) => eq(call(domain, name, a, [b]), call(domain, name, b, [a])))));
      } else if (law === "associative") {
        out.push(
          lawProperty(`${label} associative`, fc.property(opts.arb, opts.arb, opts.arb, (a, b, c) => eq(call(domain, name, call(domain, name, a, [b]), [c]), call(domain, name, a, [call(domain, name, b, [c])])))),
        );
      } else {
        out.push(lawProperty(`${label} idempotent`, fc.property(opts.arb, (a) => eq(call(domain, name, a, [a]), a))));
      }
    }
    const identity = (domain.ops[name] as { identity?: () => unknown } | undefined)?.identity;
    if (identity !== undefined) {
      out.push(lawProperty(`${label} identity`, fc.property(opts.arb, (a) => eq(call(domain, name, a, [identity()]), a) && eq(call(domain, name, identity(), [a]), a))));
    }
  }
  return out;
}

/** This function gives one property for each law that the ops of `domain` declare. */
export function lawProperties<D>(domain: AnyDomain, opts: LawOptions<D>): readonly LawProperty[] {
  return claimsOf(domain, opts).map((claim) => ({ name: claim.name, check: (numRuns: number): Promise<LawResult> => checkClaim(claim, numRuns) }));
}

/** This function checks each declared law of `domain`. It gives one result for each law, and does not throw. */
export async function checkLaws<D>(domain: AnyDomain, opts: LawOptions<D>): Promise<readonly LawResult[]> {
  const out: LawResult[] = [];
  for (const claim of claimsOf(domain, opts)) out.push(await checkClaim(claim, opts.numRuns ?? 200));
  return out;
}

/** This function checks each declared law of `domain`, and throws an error that lists the failed laws. */
export async function assertLaws<D>(domain: AnyDomain, opts: LawOptions<D>): Promise<void> {
  const failed = (await checkLaws(domain, opts)).filter((r) => !r.ok);
  if (failed.length > 0) throw new Error(failed.map((r) => [r.name, r.message].join(": ")).join("\n\n"));
}

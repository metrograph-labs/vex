/**
 * The JSON form of the values of a literal, for `serialize` and `parse`, and the document of a literal, for
 * `toDocument` and `fromDocument`. The package index does not export this module.
 */
import { isEnvelope, type Json } from "@mark1russell7/coeval";
import type { AnyDomain } from "./domain.ts";
import { vexError } from "./errors.ts";
import { fail, ok, type Result } from "./result.ts";

/**
 * The JSON form of the values in a literal. JSON data stays as it is, with three exceptions. Each exception is a record
 * with the key `$vex`:
 *
 * - `{ "$vex": "domain", "domain": name, "value": v }`: a value of a domain, with the `encode` of the domain.
 * - `{ "$vex": "number", "value": "-0" }`: a number that JSON has no text for: `-0`, `NaN`, `Infinity` or `-Infinity`.
 * - `{ "$vex": "escape", "value": record }`: a record of the data that has the key `$vex` itself (IR.JSON.ESCAPE).
 *
 * A record with the key `$vex` and another form stays data, so a file from an older version reads as before.
 *
 * The functions walk the tree of the expression, so only the value of a literal gets this form. A field of a literal
 * that looks like an expression stays data. The data of an extension is plain JSON, as before. A document from a version
 * before 0.21.0 has the same form for the value of a literal, and `fromDocument` reads it (DOC.LITERAL.OLD).
 */
type Encoded =
  | { readonly $vex: "domain"; readonly domain: string; readonly value: unknown }
  | { readonly $vex: "number"; readonly value: "-0" | "NaN" | "Infinity" | "-Infinity" }
  | { readonly $vex: "escape"; readonly value: Readonly<Record<string, unknown>> };

/** This function tells if a value is a record: an object that is not an array. */
export const isRecord = (u: unknown): u is Readonly<Record<string, unknown>> => typeof u === "object" && u !== null && !Array.isArray(u);

const isPlainRecord = (u: unknown): u is Readonly<Record<string, unknown>> => {
  if (!isRecord(u)) return false;
  const proto: unknown = Object.getPrototypeOf(u);
  return proto === Object.prototype || proto === null;
};

/** This function gives the JSON form of a value, or the reason why the value has no JSON form. */
export function encodeValue(u: unknown, domains: readonly AnyDomain[]): Result<unknown> {
  if (u === null || typeof u === "string" || typeof u === "boolean") return ok(u);
  if (typeof u === "number") {
    if (Object.is(u, -0)) return ok({ $vex: "number", value: "-0" } satisfies Encoded);
    // Stryker disable next-line EqualityOperator: here u is an infinity, so u > 0 and u >= 0 are the same test
    return Number.isFinite(u) ? ok(u) : ok({ $vex: "number", value: Number.isNaN(u) ? "NaN" : u > 0 ? "Infinity" : "-Infinity" } satisfies Encoded);
  }
  if (Array.isArray(u)) {
    const out: unknown[] = [];
    for (const x of u) {
      const r = encodeValue(x, domains);
      if (!r.ok) return r;
      out.push(r.value);
    }
    return ok(out);
  }
  if (isPlainRecord(u)) {
    const entries: [string, unknown][] = [];
    for (const [k, x] of Object.entries(u)) {
      const r = encodeValue(x, domains);
      if (!r.ok) return r;
      entries.push([k, r.value]);
    }
    // Object.fromEntries gives an own field for each key, also for "__proto__" (V-062).
    const out = Object.fromEntries(entries);
    return ok(Object.hasOwn(u, "$vex") ? ({ $vex: "escape", value: out } satisfies Encoded) : out);
  }
  // A plain array or record stays data. Another object is a value of a domain, or it has no JSON form.
  const d = domains.find((dom) => dom.encode !== undefined && dom.is(u));
  if (d?.encode !== undefined) return ok({ $vex: "domain", domain: d.name, value: d.encode(u) } satisfies Encoded);
  return fail(vexError("bad-expression", "a literal value is not JSON data and no domain encodes it"));
}

/** The document of a value. `plain` tells if the value is JSON data without the key `$vex`. */
interface Coded {
  readonly plain: boolean;
  readonly doc: Json;
}

/** This function gives the document of a value as a term. Plain data with the shape of an envelope goes into `lit` (DOC.TERM). */
const inTerm = ({ plain, doc }: Coded): Json => (plain && isEnvelope(doc) ? { type: "lit", value: doc } : doc);

/**
 * This function gives the document of the value of a literal (DOC.LITERAL), or the reason why the value has no document.
 * The document has the encoding of coeval (EXT.ENCODE), so each language of the family reads the value. A record with the key
 * `$vex` gets the construct `record`. The reason is that `fromDocument` reads the old forms of `$vex` in plain data.
 */
export function codeOf(u: unknown, domains: readonly AnyDomain[]): Result<Coded> {
  if (u === null || typeof u === "string" || typeof u === "boolean") return ok({ plain: true, doc: u });
  if (typeof u === "number") {
    if (Number.isFinite(u) && !Object.is(u, -0)) return ok({ plain: true, doc: u });
    return ok({ plain: false, doc: { type: ["ext", "number"], value: Object.is(u, -0) ? "-0" : String(u) } });
  }
  if (Array.isArray(u)) {
    const items: Coded[] = [];
    for (const x of u) {
      const r = codeOf(x, domains);
      if (!r.ok) return r;
      items.push(r.value);
    }
    if (items.every((x) => x.plain)) return ok({ plain: true, doc: items.map((x) => x.doc) });
    return ok({ plain: false, doc: { type: "list", value: items.map(inTerm) } });
  }
  if (isPlainRecord(u)) {
    const fields: [string, Coded][] = [];
    for (const [k, x] of Object.entries(u)) {
      const r = codeOf(x, domains);
      if (!r.ok) return r;
      fields.push([k, r.value]);
    }
    // Object.fromEntries gives an own field for each key, also for "__proto__" (V-062).
    if (!Object.hasOwn(u, "$vex") && fields.every(([, x]) => x.plain)) return ok({ plain: true, doc: Object.fromEntries(fields.map(([k, x]) => [k, x.doc])) });
    return ok({ plain: false, doc: { type: "record", value: Object.fromEntries(fields.map(([k, x]) => [k, inTerm(x)])) } });
  }
  // A plain array or record stays data. Another object is a value of a domain, or it has no document.
  const d = domains.find((dom) => dom.encode !== undefined && dom.is(u));
  if (d?.encode !== undefined) return ok({ plain: false, doc: { type: ["ext", "domain"], value: { domain: d.name, data: d.encode(u) as Json } } });
  return fail(vexError("bad-expression", "a literal value is not JSON data and no domain encodes it"));
}

/** This function tells if a kind of extension is one of the kinds that hold a literal in a document (DOC.EXT.LITERAL). */
export const isLiteralKind = (kind: unknown): kind is "number" | "domain" => kind === "number" || kind === "domain";

/** This function reads the value of `ext.number` or `ext.domain` (DOC.LITERAL). */
export function decodeExt(kind: "number" | "domain", data: unknown, domains: readonly AnyDomain[]): Result<unknown> {
  if (kind === "number") {
    if (typeof data === "string" && Object.hasOwn(NUMBERS, data)) return ok(NUMBERS[data]);
    return fail(vexError("bad-expression", "the value of ext.number is NaN, Infinity, -Infinity or -0"));
  }
  if (!isRecord(data) || typeof data["domain"] !== "string" || !Object.hasOwn(data, "data") || Object.keys(data).length !== 2) {
    return fail(vexError("bad-expression", "the value of ext.domain is a record with only the text domain and the data"));
  }
  const name = data["domain"];
  const d = domains.find((dom) => dom.name === name);
  if (d?.decode === undefined) return fail(vexError("bad-expression", `no domain "${name}" decodes a literal`));
  return ok(d.decode(data["data"]));
}

const NUMBERS: Readonly<Record<string, number>> = { "-0": -0, NaN: Number.NaN, Infinity: Number.POSITIVE_INFINITY, "-Infinity": Number.NEGATIVE_INFINITY };

/** This function reads a value from its JSON form. */
export function decodeValue(u: unknown, domains: readonly AnyDomain[]): Result<unknown> {
  if (Array.isArray(u)) {
    const out: unknown[] = [];
    for (const x of u) {
      const r = decodeValue(x, domains);
      if (!r.ok) return r;
      out.push(r.value);
    }
    return ok(out);
  }
  if (!isRecord(u)) return ok(u);
  const fields = (record: Readonly<Record<string, unknown>>): Result<unknown> => {
    const entries: [string, unknown][] = [];
    for (const [k, x] of Object.entries(record)) {
      const r = decodeValue(x, domains);
      if (!r.ok) return r;
      entries.push([k, r.value]);
    }
    // A key "__proto__" of the data is an own field too (V-062).
    return ok(Object.fromEntries(entries));
  };
  // A record without the key $vex matches none of the forms below, so it stays data too.
  const kind = u["$vex"];
  if (kind === "escape" && isRecord(u["value"])) return fields(u["value"]);
  if (kind === "number" && typeof u["value"] === "string" && Object.hasOwn(NUMBERS, u["value"])) return ok(NUMBERS[u["value"]]);
  if (kind === "domain" && typeof u["domain"] === "string") {
    const name = u["domain"];
    const d = domains.find((dom) => dom.name === name);
    if (d?.decode === undefined) return fail(vexError("bad-expression", `no domain "${name}" decodes a literal`));
    return ok(d.decode(u["value"]));
  }
  // A form that this version does not know stays data, so a file from an older version reads as before.
  return fields(u);
}

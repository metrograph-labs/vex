/**
 * The domain of texts. The op `concat` joins a text and a value of any kind. It is the operator `&` of a
 * spreadsheet, and of the formula language of the sheet app.
 */
import { defineDomain, type Domain, type FnOp, type VexList } from "@mark1russell7/vex";
import { jsonUnits, stringUnits } from "./made.ts";

type TextFn1 = (a: string) => string;

/** The ops of `TextDomain`. */
export type TextOps = {
  readonly concat: FnOp<string, (a: string, b: unknown) => string>;
  readonly length: FnOp<string, (a: string) => number>;
  readonly codePoints: FnOp<string, (a: string) => VexList<number>>;
  readonly epochMillis: FnOp<string, (a: string) => number>;
  readonly upper: FnOp<string, TextFn1>;
  readonly lower: FnOp<string, TextFn1>;
  readonly trim: FnOp<string, TextFn1>;
  readonly contains: FnOp<string, (a: string, b: string) => boolean>;
  readonly startsWith: FnOp<string, (a: string, b: string) => boolean>;
  readonly slice: FnOp<string, (a: string, start: number, end?: number) => string>;
  readonly eq: FnOp<string, (a: string, b: string) => boolean>;
};

/** This function tells if `concat` writes the JSON text of a value: a plain record. */
const writesJson = (b: unknown): boolean => typeof b === "object" && b !== null && Object.getPrototypeOf(b) === Object.prototype;

/** This function gives the position of `slice` for a number: a negative number counts from the end of the text. */
const placeOf = (n: number, length: number): number => {
  const whole = Math.trunc(n) || 0;
  return whole < 0 ? Math.max(length + whole, 0) : Math.min(whole, length);
};

/** The domain of texts. */
export const TextDomain: Domain<"Text", string, TextOps> = defineDomain<"Text", string, TextOps>({
  name: "Text",
  is: (u: unknown): u is string => typeof u === "string",
  primitive: "string",
  show: (s: string): string => JSON.stringify(s),
  // LOOP.SIZE.OPS: `concat` adds the JSON text of a value that is not a text. `upper` and `lower` can make a text
  // longer, for example "ß" becomes "SS". The new letters do not change again, so a text grows at most three times in
  // total, and not at each step.
  // WORK.OP: each op that makes a text or a list states its largest size.
  ops: {
    // A text stays, and a plain record gives its JSON text. Another value, for example a number or a `Vec2`, gives its
    // own text. The function reads no name outside itself, so a module can copy it.
    concat: { fn: (a: string, b: unknown): string => a + (typeof b === "object" && b !== null && Object.getPrototypeOf(b) === Object.prototype ? JSON.stringify(b) : String(b)), params: ["any"], returns: "string", size: { size: [1, "text"] }, makes: (a: string, b: unknown) => ({ text: a.length + (writesJson(b) ? jsonUnits(b) : stringUnits(b)) }) },
    // The length counts UTF-16 code units, like the function LEN of a spreadsheet.
    length: { fn: (a: string): number => a.length, params: [], returns: "number" },
    // The list has one item for each code point, so a pair of surrogates is one item, and a lone surrogate is an item
    // with its own value (TEXT.CODEPOINTS). The function reads no name of Vex, so a module can copy it. The rule tells
    // that the count is at most the length. Each item has a number and a new key, so `keys` adds a part for each item.
    codePoints: {
      fn: (a: string): VexList<number> =>
        Object.freeze({
          kind: "vex.list",
          items: Object.freeze(Array.from(a, (ch, i) => ({ key: String(i), result: { ok: true as const, value: ch.codePointAt(0) as number } }))),
        }),
      params: [],
      returns: "list:number",
      size: { size: [1], inner: [0], item: [0], keys: "position" },
      makes: (a: string) => ({ items: a.length }),
    },
    // The milliseconds since 1970-01-01T00:00:00Z of an ISO 8601 time, so the ops of numbers compare times
    // (TEXT.EPOCHMILLIS). A time needs `Z` or an offset, because a local time depends on the computer. A `t` and a `z` in
    // lower case are valid, as in RFC 3339 section 5.6. A bad text throws, so it gives #CALC!. The function reads no name
    // outside itself, so a module can copy it.
    epochMillis: {
      fn: (a: string): number => {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:([Zz])|([+-])(\d{2}):(\d{2})))?$/.exec(a);
        if (m === null) throw new Error('"epochMillis" needs an ISO 8601 text, for example 2026-03-01 or 2026-03-01T12:30:00Z');
        const n = (i: number): number => Number(m[i] ?? "0");
        const [y, mo, d, h, mi, s, oh, om] = [n(1), n(2), n(3), n(4), n(5), n(6), n(10), n(11)];
        const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
        const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] ?? 0;
        if (d < 1 || d > last || h > 23 || mi > 59 || s > 59 || oh > 23 || om > 59) throw new Error('"epochMillis" found a day or a time that does not exist');
        const ms = Number((m[7] ?? "").padEnd(3, "0").slice(0, 3));
        const offset = (m[9] === "-" ? -1 : 1) * (oh * 60 + om) * 60_000;
        // Date.UTC changes the years 0 to 99 into 1900 to 1999. 400 years of the calendar are 146097 days, so the
        // function adds 400 years and subtracts their milliseconds.
        return Date.UTC(y + 400, mo - 1, d, h, mi, s, ms) - 12_622_780_800_000 - offset;
      },
      params: [],
      returns: "number",
    },
    upper: { fn: (a: string): string => a.toUpperCase(), params: [], returns: "string", size: { size: [1] }, makes: (a: string) => ({ text: 3 * a.length }) },
    lower: { fn: (a: string): string => a.toLowerCase(), params: [], returns: "string", size: { size: [1] }, makes: (a: string) => ({ text: 3 * a.length }) },
    trim: { fn: (a: string): string => a.trim(), params: [], returns: "string", size: { size: [1] }, makes: (a: string) => ({ text: a.length }) },
    contains: { fn: (a: string, b: string): boolean => a.includes(b), params: ["string"], returns: "boolean" },
    startsWith: { fn: (a: string, b: string): boolean => a.startsWith(b), params: ["string"], returns: "boolean" },
    // The positions count UTF-16 code units, like `length`. Without `end`, the part goes to the end of the text
    // (TEXT.SLICE). A part is not longer than its text, and the numbers add nothing to its size.
    slice: {
      fn: (a: string, start: number, end?: number): string => a.slice(start, end),
      params: ["number", "number"],
      optional: 1,
      returns: "string",
      size: { size: [1, 0, 0] },
      makes: (a: string, start: number, end: number = a.length) => ({ text: Math.max(0, placeOf(end, a.length) - placeOf(start, a.length)) }),
    },
    eq: { fn: (a: string, b: string): boolean => a === b, laws: ["commutative"], params: ["string"], returns: "boolean" },
  },
});

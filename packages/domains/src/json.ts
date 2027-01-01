import { defineDomain, type Domain, type FnOp } from "@mark1russell7/vex";
import { leavesSize } from "./made.ts";

/**
 * A JSON value that `JsonDomain` accepts: a text, a finite number, a boolean, an array or a plain object. The items of
 * an array and the fields of an object can be `null`.
 */
export type JsonValue = string | number | boolean | readonly unknown[] | { readonly [key: string]: unknown };

/** The kind of a JSON value. */
export type JsonKind = "boolean" | "number" | "string" | "array" | "object";

/** The kind of an item of an array or of a field of an object: the kind of a JSON value, or `"null"`. */
export type JsonItemKind = JsonKind | "null";

/**
 * A leaf of the walk of `leaves` (JSON.LEAVES): the path of a field, the kind of its value, and the value. A leaf of the
 * kind `"null"` has no value.
 */
export interface JsonLeaf {
  readonly path: string;
  readonly kind: JsonItemKind;
  readonly value?: unknown;
}

/** The ops of `JsonDomain`. */
export type JsonOps = {
  readonly kind: FnOp<JsonValue, (v: JsonValue) => JsonKind>;
  readonly kinds: FnOp<JsonValue, (c: JsonValue) => readonly JsonItemKind[]>;
  readonly fields: FnOp<JsonValue, (o: JsonValue) => readonly string[]>;
  readonly field: FnOp<JsonValue, (o: JsonValue, k: unknown) => unknown>;
  readonly leaves: FnOp<JsonValue, (o: JsonValue, depth: number) => readonly JsonLeaf[]>;
};

/** This function gives the number of the items of an array or of the fields of an object. Another value has none. */
const partsIn = (v: JsonValue): number => (typeof v !== "object" ? 0 : Array.isArray(v) ? v.length : Object.keys(v).length);

/**
 * The domain of JSON values, for example the documents of a database. Each op is a function of plain data, so a
 * standalone module can copy the domain. Put `JsonDomain` last in the list of domains. Then `add`, `eq` and the other
 * ops of `NumDomain`, `TextDomain` and `BoolDomain` come first. The names `keys`, `get` and `values` are list ops. A
 * domain op comes before a list op on an array, so the domain does not use these names.
 */
export const JsonDomain: Domain<"Json", JsonValue, JsonOps> = defineDomain<"Json", JsonValue, JsonOps>({
  name: "Json",
  // A plain object has the prototype Object.prototype or null. Thus a Vec2, a LocalDate or a Map is not a JSON value.
  // An object with the kind "vex.list" and an array of items is a list of Vex. The test reads no name outside itself,
  // so a module can copy it.
  is: (u: unknown): u is JsonValue =>
    typeof u === "string" ||
    typeof u === "boolean" ||
    Number.isFinite(u) ||
    Array.isArray(u) ||
    (typeof u === "object" &&
      u !== null &&
      [Object.prototype, null].includes(Object.getPrototypeOf(u) as object | null) &&
      !((u as { readonly kind?: unknown }).kind === "vex.list" && Array.isArray((u as { readonly items?: unknown }).items))),
  samples: (): readonly JsonValue[] => [{ a: 1, b: [true, null], c: { d: "x" } }, [1, "x", null, [2]], "x", 2, false],
  // WORK.OP: each op that makes a list states its largest size.
  // LOOP.SIZE.OPS: each op gives a part of its value, or a list with one item for each field or leaf of its value.
  ops: {
    // Each op reads no name outside itself, so a module can copy its text.
    kind: { fn: (v: JsonValue): JsonKind => (Array.isArray(v) ? "array" : (typeof v as JsonKind)), params: [], returns: "string", size: "fixed" },
    kinds: {
      fn: (c: JsonValue): readonly JsonItemKind[] => {
        if (typeof c !== "object") throw new Error(`"kinds" needs an array or an object, not a ${typeof c}`);
        // Array.from gives undefined for a hole, so a hole has the kind "null".
        return Array.from(Array.isArray(c) ? (c as readonly unknown[]) : Object.values(c), (x, i): JsonItemKind => {
          if (x === null || x === undefined) return "null";
          if (Array.isArray(x)) return "array";
          if (typeof x === "string" || typeof x === "boolean" || Number.isFinite(x) || [Object.prototype, null].includes(Object.getPrototypeOf(x) as object | null)) return typeof x as JsonKind;
          throw new Error(`"kinds" found a value that is not JSON at the position ${i}`);
        });
      },
      params: [],
      size: { size: ["scaled"], keys: "position" },
      makes: (c: JsonValue) => ({ items: partsIn(c) }),
    },
    fields: {
      fn: (o: JsonValue): readonly string[] => {
        if (typeof o !== "object" || Array.isArray(o)) throw new Error(`"fields" needs an object, not ${Array.isArray(o) ? "an array" : `a ${typeof o}`}`);
        return Object.keys(o);
      },
      params: [],
      size: { size: [1], keys: "position" },
      makes: (o: JsonValue) => ({ items: partsIn(o) }),
    },
    field: {
      fn: (o: JsonValue, k: unknown): unknown => {
        if (typeof o !== "object" || Array.isArray(o)) throw new Error(`"field" needs an object, not ${Array.isArray(o) ? "an array" : `a ${typeof o}`}`);
        if (typeof k !== "string") throw new Error(`"field" needs a text key, not a ${typeof k}`);
        if (!Object.hasOwn(o, k)) throw new Error(`the object has no field "${k}"`);
        const value = (o as Readonly<Record<string, unknown>>)[k];
        if (value === null || value === undefined) throw new Error(`the field "${k}" is null`);
        return value;
      },
      params: ["any"],
      returns: "any",
      // LOOP.SIZE.PART: a field of an object is an item of the object, and the op takes no other value.
      size: {
        size: [1, 0],
        byParts: { size: [[1, "item"], 0], count: [[1, "item"], 0], inner: [[1, "item"], 0], item: [[1, "part"], 0], part: [[1, "part"], 0] },
      },
      makes: "none",
    },
    // The walk of a schema as a flat list (JSON.LEAVES). The function reads no name outside itself, so a
    // module can copy it. A stack of the objects, not recursion, keeps the order of a recursive walk.
    leaves: {
      fn: (o: JsonValue, depth: number): readonly JsonLeaf[] => {
        if (typeof o !== "object" || Array.isArray(o)) throw new Error(`"leaves" needs an object, not ${Array.isArray(o) ? "an array" : `a ${typeof o}`}`);
        if (!Number.isSafeInteger(depth) || depth < 1 || depth > 100) throw new Error(`"leaves" needs a depth that is a whole number from 1 to 100, not ${String(depth)}`);
        const out: JsonLeaf[] = [];
        const stack = [{ at: o as Readonly<Record<string, unknown>>, keys: Object.keys(o), next: 0, prefix: "", level: 1 }];
        for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
          const key = top.keys[top.next++];
          if (key === undefined) {
            stack.pop();
            continue;
          }
          const x = top.at[key];
          // A point and a backslash in a key get a backslash before them, so two paths never have the same text.
          const name = key.replaceAll("\\", "\\\\").replaceAll(".", "\\.");
          const path = top.level === 1 ? name : `${top.prefix}.${name}`;
          let kind: JsonItemKind;
          if (x === null || x === undefined) kind = "null";
          else if (Array.isArray(x)) kind = "array";
          else if (typeof x === "string" || typeof x === "boolean" || Number.isFinite(x) || [Object.prototype, null].includes(Object.getPrototypeOf(x) as object | null)) kind = typeof x as JsonKind;
          else throw new Error(`"leaves" found a value that is not JSON at the path "${path}"`);
          const inner = kind === "object" && top.level < depth ? Object.keys(x as object) : [];
          if (inner.length > 0) stack.push({ at: x as Readonly<Record<string, unknown>>, keys: inner, next: 0, prefix: path, level: top.level + 1 });
          else if (out.length === 1_000_000) throw new Error('"leaves" found more than 1000000 leaves. An object that is in many places of the value counts at each place');
          else out.push(Object.freeze(kind === "null" ? { path, kind } : { path, kind, value: x }));
        }
        return Object.freeze(out);
      },
      params: ["number"],
      // A path repeats the keys above it, at most 100 levels, so the size of the list is the size of the object times a
      // fixed factor.
      size: { size: ["scaled", 0], keys: "position" },
      // An array and a text have no leaves, and a depth out of its range gives an error, so the call makes no list.
      makes: (o: JsonValue, depth: number) => (typeof o === "object" && !Array.isArray(o) && Number.isInteger(depth) && depth >= 1 && depth <= 100 ? leavesSize(o, depth) : {}),
    },
  },
});

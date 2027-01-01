/**
 * The schema program (EXAMPLE.SCHEMA). It reads a list of JSON documents. For each field path, it gives the distinct
 * kinds of the values and the number of documents with the path.
 *
 * The walk `leaves(d, 3)` goes into an object that is not empty at a depth under 3. It records an empty object, or an
 * object at the depth 3, with the kind `object`. It does not go into an array. The kind of an array is `array<k1|k2>`,
 * from the distinct kinds of its items in the order of their texts. An empty array has the kind `array`. `schemaProgram`
 * gives the program for another depth.
 */
import { app, axes, call, each, evaluateExpr, fn, let_, lit, rec, space, v, vexList, type AnyDomain, type Expr, type ItemNames } from "@mark1russell7/vex";
import { JsonDomain, type JsonLeaf, type JsonValue } from "./json.ts";
import { BoolDomain, NumDomain } from "./scalars.ts";
import { TextDomain } from "./text.ts";

/** A record of the schema: one field path, its distinct kinds in the order of their first occurrence, and its count of documents. */
export interface JsonFieldSchema {
  /** The keys from the document to the field, with a point between them. A point or a backslash in a key has a backslash before it (JSON.LEAVES). */
  readonly path: string;
  readonly kinds: readonly string[];
  readonly count: number;
}

/** These are the domains of `SCHEMA_PROGRAM`. `JsonDomain` is last, so `eq`, `concat` and `gt` go to the domains of numbers and texts. */
export const SCHEMA_DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, JsonDomain];

// Stryker disable next-line ArrayDeclaration: the added item is a text with no field, so its row is an error, and flat skips an error item (LIST.BUILD), so the list gives no notes, as the empty list does
const EMPTY = lit(vexList([]));
/** A loop over the items of a list, with the names of the item and of its position (AXIS.LIST.ITEM). */
const loop = (list: Expr, as: ItemNames, body: Expr): Expr => each(axes.list(list), body, undefined, as);
const text = (...parts: Expr[]): Expr => parts.reduce((a, b) => app("concat", a, b));
const field = (o: Expr, k: string): Expr => app("field", o, lit(k));

/** The kind of the array `a`: `array<k1|k2>` from the distinct kinds of its items in the order of their texts. An empty array has the kind `array`. */
const arrayKind = fn(["a"], let_({ ks: app("sortBy", app("distinct", app("kinds", v("a")))) }, app("if", app("eq", app("count", v("ks")), lit(0)), lit("array"), text(lit("array<"), app("join", v("ks"), lit("|")), lit(">")))));

/** The notes of each document that is an object. A note has the path and the kind of a leaf to the depth `depth`, and the position of the document. */
const notesOf = (depth: number): Expr => app(
  "flat",
  loop(
    v("docs"),
    ["d", "i"],
    // Stryker disable next-line BooleanLiteral: flat skips an error item (LIST.BUILD), so a document without a kind gives no notes with true too
    loop(app("if", app("ifError", app("eq", app("kind", v("d")), lit("object")), lit(false)), app("leaves", v("d"), lit(depth)), EMPTY), ["l"], rec({ path: field(v("l"), "path"), kind: app("if", app("eq", field(v("l"), "kind"), lit("array")), call("arrayKind", field(v("l"), "value")), field(v("l"), "kind")), doc: v("i") })),
  ),
);

/** The records of the schema: for each group of notes with one path, the distinct kinds and the count of the documents. */
const records = let_(
  { groups: app("group", v("notes"), loop(v("notes"), ["n"], field(v("n"), "path"))) },
  app(
    "values",
    loop(
      v("groups"),
      ["g"],
      rec({
        path: field(app("nth", v("g"), lit(0)), "path"),
        kinds: app("values", app("distinct", loop(v("g"), ["n"], field(v("n"), "kind")))),
        count: app("count", app("distinct", loop(v("g"), ["n"], field(v("n"), "doc")))),
      }),
    ),
  ),
);

/** The depth of the walk of `SCHEMA_PROGRAM`. */
const DEPTH = 3;

/**
 * This function gives the schema program for a depth: a whole number from 1 to 100, the depth of `leaves` (JSON.LEAVES).
 * The program reads the documents from the name `docs`, and it gives an array of `JsonFieldSchema` in the order that the
 * paths first occur. Evaluate it with `SCHEMA_DOMAINS`.
 *
 * The program skips a document that is not an object, and a document with a field value that is not JSON. An array with
 * an item that is not JSON has no kind. Then the program skips the field of the array, and it keeps the other fields of
 * the document. `schemaReport` names each of them.
 */
export function schemaProgram(depth: number): Expr {
  if (!Number.isSafeInteger(depth) || depth < 1 || depth > 100) throw new RangeError(`the depth of a schema is a whole number from 1 to 100, not ${String(depth)}`);
  return let_({ arrayKind }, let_({ notes: notesOf(depth) }, records));
}

/** The schema program for the depth 3 (`schemaProgram`). */
export const SCHEMA_PROGRAM: Expr = schemaProgram(DEPTH);

/**
 * This function evaluates the schema program for the documents `docs`, and it gives the records of the schema. `depth` is
 * the depth of the walk, and it is 3 without this argument. It throws an `Error` with the code and the message when the
 * program gives an error, for example when `docs` is not an array. It does not tell which documents the program skips:
 * `schemaReport` does.
 */
export function schemaOf(docs: readonly unknown[], depth: number = DEPTH): readonly JsonFieldSchema[] {
  const program = depth === DEPTH ? SCHEMA_PROGRAM : schemaProgram(depth);
  const r = evaluateExpr(program, { space: space.array([{}]), origin: "0", domains: SCHEMA_DOMAINS, vars: { docs } });
  if (!r.ok) throw new Error(`the schema program gave ${r.error.code}: ${r.error.message}`);
  return r.value as readonly JsonFieldSchema[];
}

/** A part of the documents that the schema does not have. */
export interface SchemaFault {
  /** The position of the document in the list. */
  readonly document: number;
  /** The path of the array that has no kind. Without it, the schema has no field of the document. */
  readonly path?: string;
  readonly reason: string;
}

/** The schema of a list of documents, with the parts that it does not have. */
export interface SchemaReport {
  readonly fields: readonly JsonFieldSchema[];
  /** The number of the documents in the list. */
  readonly documents: number;
  /** The number of the documents with no field in the schema, because the program cannot read them. */
  readonly skipped: number;
  /** Each part that the schema does not have, in the order of the documents. */
  readonly faults: readonly SchemaFault[];
}

/** This function gives the reason of an exception of an op as a fault, or nothing when the op gives a value. */
function faultOf(run: () => unknown, at: Omit<SchemaFault, "reason">): readonly SchemaFault[] {
  try {
    run();
    return [];
  } catch (thrown) {
    return [{ ...at, reason: (thrown as Error).message }];
  }
}

/** This function gives the parts of one document that the schema does not have. It reads the document with the ops of the program. */
function faultsOf(doc: unknown, document: number, depth: number): readonly SchemaFault[] {
  if (!JsonDomain.is(doc) || JsonDomain.ops.kind.fn(doc) !== "object") return [{ document, reason: "the document is not an object" }];
  let leaves: readonly JsonLeaf[] = [];
  const whole = faultOf(() => (leaves = JsonDomain.ops.leaves.fn(doc, depth)), { document });
  return [...whole, ...leaves.flatMap(({ path, kind, value }) => (kind === "array" ? faultOf(() => JsonDomain.ops.kinds.fn(value as JsonValue), { document, path }) : []))];
}

/**
 * This function gives the schema of `schemaOf`, and it names each document and each field that the schema does not have.
 * Thus a caller sees that the schema is not the schema of all the documents.
 */
export function schemaReport(docs: readonly unknown[], depth: number = DEPTH): SchemaReport {
  const fields = schemaOf(docs, depth);
  // `flatMap` skips the holes of an array. `Array.from` makes each hole `undefined`, so the hole has a fault too.
  const faults = Array.from(docs).flatMap((doc, i) => faultsOf(doc, i, depth));
  return { fields, documents: docs.length, skipped: faults.filter((fault) => fault.path === undefined).length, faults };
}

import { evaluate, space } from "@mark1russell7/vex";
import { describe, expect, it } from "vitest";
import { SCHEMA_DOMAINS, SCHEMA_PROGRAM, schemaOf, schemaProgram, schemaReport, type JsonFieldSchema } from "./schema.ts";

const DOCS: readonly unknown[] = [
  { id: 1, a: { b: { c: { d: 1 } } }, t: [1, "s", null, [2], { x: 1 }, true], n: null },
  { id: "2", a: { b: { c: 2 } }, t: [], extra: { y: false } },
  { id: 3, n: { m: null }, a: {} },
];

const WANT: readonly JsonFieldSchema[] = [
  { path: "id", kinds: ["number", "string"], count: 3 },
  { path: "a.b.c", kinds: ["object", "number"], count: 2 },
  { path: "t", kinds: ["array<array|boolean|null|number|object|string>", "array"], count: 2 },
  { path: "n", kinds: ["null"], count: 1 },
  { path: "extra.y", kinds: ["boolean"], count: 1 },
  { path: "n.m", kinds: ["null"], count: 1 },
  { path: "a", kinds: ["object"], count: 1 },
];

describe("the schema program (SCHEMA_PROGRAM)", () => {
  it("EXAMPLE.SCHEMA: gives the schema of nested objects to the depth 3, arrays of mixed kinds, null leaves and fields of some documents only", () => {
    const r = evaluate(SCHEMA_PROGRAM, { space: space.array([{}]), origin: "0", domains: SCHEMA_DOMAINS, vars: { docs: DOCS } });
    expect(r).toEqual({ ok: true, value: WANT });
  });

  it("EXAMPLE.SCHEMA: schemaOf gives the records of the program, and skips a document that is not an object", () => {
    expect(schemaOf(DOCS)).toEqual(WANT);
    expect(schemaOf([])).toEqual([]);
    expect(schemaOf([null, 7, "s", [1], {}])).toEqual([]);
    expect(schemaOf([[{ a: 1 }], { a: [] }])).toEqual([{ path: "a", kinds: ["array"], count: 1 }]);
  });

  it("V-106 EXAMPLE.SCHEMA: a key with a point and two nested keys are two fields", () => {
    expect(schemaOf([{ "a.b": 1, a: { b: "x" } }])).toEqual([
      { path: "a\\.b", kinds: ["number"], count: 1 },
      { path: "a.b", kinds: ["string"], count: 1 },
    ]);
  });

  it("EXAMPLE.SCHEMA: schemaOf skips a document with a value that is not JSON, and throws the code of an error of the program", () => {
    expect(schemaOf([{ a: Number.NaN }, { b: { c: new Map() } }, { d: 1 }])).toEqual([{ path: "d", kinds: ["number"], count: 1 }]);
    expect(() => schemaOf("notalist" as unknown as readonly unknown[])).toThrow(/^the schema program gave #ARGS: /);
  });

  it("V-127 EXAMPLE.SCHEMA: the kind of an array does not depend on the order of its items or of the documents", () => {
    const [a, b] = [{ t: [1, "s", null] }, { t: [null, "s", 1, 1] }];
    for (const docs of [[a, b], [b, a]]) expect(schemaOf(docs)).toEqual([{ path: "t", kinds: ["array<null|number|string>"], count: 2 }]);
  });

  it("EXAMPLE.SCHEMA: a bad leaf skips its document, and a bad item of an array skips only its field", () => {
    expect(schemaOf([{ ok: 1, bad: new Map() }])).toEqual([]);
    expect(schemaOf([{ ok: 1, bad: [1, new Map()] }])).toEqual([{ path: "ok", kinds: ["number"], count: 1 }]);
    expect(schemaOf([7, { ok: 1 }])).toEqual([{ path: "ok", kinds: ["number"], count: 1 }]);
  });

  it("EXAMPLE.SCHEMA: schemaProgram takes the depth of the walk, and the depth 3 is the one without an argument", () => {
    const docs = [{ a: { b: { c: { d: 1 } } } }];
    const paths = [1, 2, 3, 4, 100].map((depth) => schemaOf(docs, depth).map((f) => `${f.path}: ${f.kinds.join("|")}`));
    expect(paths).toEqual([["a: object"], ["a.b: object"], ["a.b.c: object"], ["a.b.c.d: number"], ["a.b.c.d: number"]]);
    expect(schemaProgram(3)).toEqual(SCHEMA_PROGRAM);
    expect(schemaOf(docs)).toEqual(schemaOf(docs, 3));
    for (const bad of [0, 101, 1.5, Number.NaN]) expect(() => schemaProgram(bad)).toThrow(new RangeError(`the depth of a schema is a whole number from 1 to 100, not ${String(bad)}`));
  });

  it("V-128 EXAMPLE.SCHEMA: schemaReport names each document and each field that the schema does not have", () => {
    const docs = [{ a: 1 }, 7, { b: Number.NaN }, { c: [new Map()], d: { e: [1, () => 1] }, f: 1 }, [{ a: 1 }]];
    expect(schemaReport(docs)).toEqual({
      fields: [{ path: "a", kinds: ["number"], count: 1 }, { path: "f", kinds: ["number"], count: 1 }],
      documents: 5,
      skipped: 3,
      faults: [
        { document: 1, reason: "the document is not an object" },
        { document: 2, reason: '"leaves" found a value that is not JSON at the path "b"' },
        { document: 3, path: "c", reason: '"kinds" found a value that is not JSON at the position 0' },
        { document: 3, path: "d.e", reason: '"kinds" found a value that is not JSON at the position 1' },
        { document: 4, reason: "the document is not an object" },
      ],
    });
    const hole: unknown[] = [{ a: 1 }];
    hole[2] = { a: 2 };
    expect(schemaReport(hole)).toEqual({ fields: [{ path: "a", kinds: ["number"], count: 2 }], documents: 3, skipped: 1, faults: [{ document: 1, reason: "the document is not an object" }] });
    expect(schemaReport(DOCS)).toEqual({ fields: WANT, documents: 3, skipped: 0, faults: [] });
    // The array is under the depth of the walk, so the schema does not read it.
    expect(schemaReport([{ d: { e: [() => 1] } }], 1)).toEqual({ fields: [{ path: "d", kinds: ["object"], count: 1 }], documents: 1, skipped: 0, faults: [] });
  });
});

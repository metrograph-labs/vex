import { describe, expect, it } from "vitest";
import { caseCount, flipVerdict, type Read } from "../../../scripts/flip-read.ts";
import { BROKEN_LINE } from "../../compiler/bench/gate-reads.ts";

/** This function gives a read of a gate with these lines. The line of a process comes first, and it is not the line of a case. */
function read(code: number | null, ...lines: readonly string[]): Read {
  return { code, text: ["  c0 p1 FAIL the nearest other box: generated 9 µs", "  c0 p1 read {}", ...lines, ""].join("\n") };
}

const CLEAN = read(0, "ok   within nearest: median 1.6", "ok   within schema: median 0.36", "ok   within share: median 1.99");
const NEAREST = "FAIL beyond nearest: median 6.4";
const SCHEMA = "FAIL beyond schema: median 1.44";
const SHARE = "FAIL beyond share: median 7.9";
/** The line of the case in the middle when the fault does not make it fail. */
const GREEN = "ok   within schema: median 0.36";

describe("the verdict of a flip", () => {
  it("holds when the clean read passes and each case fails with the fault", () => {
    expect(flipVerdict(CLEAN, read(1, NEAREST, SCHEMA, SHARE), 3)).toEqual({ green: true, red: true, failed: 3, kept: [] });
  });

  it("fails on a case in the middle that stays green with the fault, and names it", () => {
    expect(flipVerdict(CLEAN, read(1, NEAREST, GREEN, SHARE), 3)).toEqual({ green: true, red: false, failed: 2, kept: [GREEN] });
  });

  it("fails on a case with no read, and names it", () => {
    const none = "no read c1: none of its 6 processes gave a read line";
    expect(flipVerdict(CLEAN, read(1, NEAREST, none, SHARE), 3)).toEqual({ green: true, red: false, failed: 2, kept: [none] });
  });

  it("fails when the flip reads only some of the cases", () => {
    expect(flipVerdict(CLEAN, read(1, NEAREST, SHARE), 3).red).toBe(false);
  });

  it("does not count a broken process as a failed case", () => {
    expect(flipVerdict(CLEAN, read(1, NEAREST, GREEN, SHARE, BROKEN_LINE), 3)).toMatchObject({ red: false, failed: 2 });
    expect(flipVerdict(CLEAN, read(1, NEAREST, SCHEMA, SHARE, BROKEN_LINE), 3)).toMatchObject({ red: false, failed: 3 });
  });

  it.each([0, 2, null])("fails when the read with the fault ends with the code %s", (code) => {
    expect(flipVerdict(CLEAN, read(code, NEAREST, SCHEMA, SHARE), 3).red).toBe(false);
  });

  it("fails when the clean read has another code or a failed case", () => {
    const injected = read(1, NEAREST, SCHEMA, SHARE);
    expect(flipVerdict({ ...CLEAN, code: 1 }, injected, 3).green).toBe(false);
    expect(flipVerdict(read(0, NEAREST), injected, 3).green).toBe(false);
  });

  it("fails for a gate with no case", () => {
    expect(flipVerdict(read(0), read(1), 0).red).toBe(false);
  });
});

describe("the count of the cases of the compiler gate", () => {
  it("comes from the line of the gate", () => {
    expect(caseCount("env: a\ncases 10\n")).toBe(10);
  });

  it.each(["", "cases 0\n", "cases many\n"])("refuses the text %j", (text) => {
    expect(() => caseCount(text)).toThrow("gave no count of cases");
  });
});

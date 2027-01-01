import { evaluate, app, lit, parse, serialize, space, type Result } from "@mark1russell7/vex";
import { addDays, addMonths, dateOfDay, dayNumber, daysBetween, weekdayOfDate } from "@mark1russell7/algebra/clock";
import { describe, expect, it } from "vitest";
import { DateDomain, LocalDate, MAX_DAYS } from "./date.ts";
import { NumDomain } from "./scalars.ts";

const at = (iso: string): LocalDate => {
  const d = LocalDate.parse(iso);
  if (d === undefined) throw new Error(iso);
  return d;
};
const text = (d: unknown): string => (d instanceof LocalDate ? d.toString() : String(d));
const one = space.record({ A: {} });
/** The result of an op of the domains Num and Date, as a value or an error code. */
function run(receiver: unknown, op: string, ...args: unknown[]): unknown {
  const r: Result<unknown> = evaluate(app(op, lit(receiver), ...args.map(lit)), { space: one, origin: "A", domains: [NumDomain, DateDomain] });
  return r.ok ? r.value : r.error.code;
}

describe("dates (DateDomain)", () => {
  it("counts the days from 1970-01-01, and reads and writes the form YYYY-MM-DD", () => {
    // The numbers of days come from Date.parse of JavaScript, a check that does not use LocalDate.
    expect([at("1970-01-01").days, at("2000-01-01").days, at("2026-10-13").days]).toEqual([0, 10957, 20739]);
    expect(at(" 2026-10-13 ").toString()).toBe("2026-10-13");
    for (const bad of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-04-31", "2026-1-5", "13/10/2026", "", "2026-10-13x", "x2026-10-13"]) expect(LocalDate.parse(bad)).toBeUndefined();
    expect([at("9999-12-31").toString(), at("0001-01-01").toString()]).toEqual(["9999-12-31", "0001-01-01"]);
    expect([at("2024-02-29").toString(), at("+010000-01-01").year(), at("0000-03-01").toString()]).toEqual(["2024-02-29", 10000, "0000-03-01"]);
    expect([new LocalDate(at("+010000-01-01").days).toString(), LocalDate.of(-1, 12, 31).toString()]).toEqual(["+010000-01-01", "-000001-12-31"]);
  });

  it("makes a date from a year, a month and a day, and a month or a day outside its range rolls over", () => {
    expect([LocalDate.of(2026, 13, 1), LocalDate.of(2026, 3, 0), LocalDate.of(2026, 1, 32), LocalDate.of(99, 1, 1)].map(text)).toEqual(["2027-01-01", "2026-02-28", "2026-02-01", "0099-01-01"]);
    expect(Number.isNaN(LocalDate.of(2026, 1.5, 1).days)).toBe(true);
  });

  it("gives the parts of a date, and the day of the week from 1 (Sunday) to 7 (Saturday)", () => {
    const d = at("2026-10-13");
    expect([d.year(), d.month(), d.day()]).toEqual([2026, 10, 13]);
    // 2026-10-13 is a Tuesday, and 1970-01-01 is a Thursday.
    expect([d.weekday(), new LocalDate(0).weekday()]).toEqual([3, 5]);
  });

  it("adds days and months, and subtracts a date or a number of days", () => {
    const d = at("2026-10-13");
    expect([text(d.add(30)), text(d.add(-13)), d.subtract(at("2026-12-25")), text(d.subtract(13))]).toEqual(["2026-11-12", "2026-09-30", -73, "2026-09-30"]);
    expect([at("2026-01-31").addMonths(1), at("2024-01-31").addMonths(1), at("2026-03-31").addMonths(-1), at("2026-10-13").addMonths(12)].map(text)).toEqual(["2026-02-28", "2024-02-29", "2026-02-28", "2027-10-13"]);
    expect([at("2026-02-10").endOfMonth(0), at("2026-02-10").endOfMonth(1), at("2026-02-10").endOfMonth(-1)].map(text)).toEqual(["2026-02-28", "2026-03-31", "2026-01-31"]);
    expect([d.addMonths(0.5).days, d.endOfMonth(0.5).days].every(Number.isNaN)).toBe(true);
  });

  it("compares dates", () => {
    const [a, b] = [at("2026-10-13"), at("2026-10-14")];
    expect([a.lt(b), a.lte(a), b.gt(a), b.gte(b), a.eq(at("2026-10-13")), a.gt(b), b.lt(a), b.lte(a), a.gte(b), a.eq(b)]).toEqual([true, true, true, true, true, false, false, false, false, false]);
    // A date is not later or earlier than itself.
    expect([a.gt(a), a.lt(a)]).toEqual([false, false]);
  });

  it("is a domain: a valid date is a whole number of days within MAX_DAYS, and JSON keeps a date", () => {
    expect([DateDomain.valid?.(new LocalDate(MAX_DAYS)), DateDomain.valid?.(new LocalDate(MAX_DAYS + 1)), DateDomain.valid?.(new LocalDate(-MAX_DAYS - 1)), DateDomain.valid?.(new LocalDate(0.5))]).toEqual([true, false, false, false]);
    expect([DateDomain.show?.(at("2026-10-13")), DateDomain.is(at("2026-10-13")), DateDomain.is("2026-10-13")]).toEqual(["2026-10-13", true, false]);
    const e = lit(at("2026-10-13"));
    const json = serialize(e, [DateDomain]);
    expect(json.ok && parse(json.value, [DateDomain])).toEqual({ ok: true, value: e });
    expect(Number.isNaN(DateDomain.decode?.(7).days)).toBe(true);
    expect(Number.isNaN(DateDomain.decode?.("2026-02-30").days)).toBe(true);
  });

  it("evaluates the ops in an expression: date(year, month, day) of a number, days between dates, and #NUM! for a date that is not valid", () => {
    expect(text(run(2026, "date", 10, 13))).toBe("2026-10-13");
    expect([run(2026, "date", 1.5, 1), run(1e9, "date", 1, 1)]).toEqual(["#NUM!", "#NUM!"]);
    expect([text(run(at("2026-10-13"), "add", 30)), run(at("2026-12-25"), "subtract", at("2026-10-13")), run(at("2026-10-13"), "weekday")]).toEqual(["2026-11-12", 73, 3]);
    expect([run(at("2026-10-13"), "add", 0.5), run(at("2026-10-13"), "addMonths", 0.5)]).toEqual(["#NUM!", "#NUM!"]);
  });
});

describe("the edges of the dates", () => {
  const first = new LocalDate(-MAX_DAYS);
  const last = new LocalDate(MAX_DAYS);

  it("V-119 DATE.PARSE: parse reads exactly the texts that toString writes", () => {
    for (const bad of ["+2026-01-01", "-2026-01-01", "+02026-01-01", "12026-01-01", "+0012026-01-01", "-000000-01-01", "+002026-01-01", "+000000-01-01", "+009999-12-31", "+2026-1-1", "2026-01-01T00:00", "+275760-09-14", "-271821-04-19"]) expect(LocalDate.parse(bad), `the text ${bad}`).toBeUndefined();
    for (const days of [-MAX_DAYS, -719_529, -719_528, -1, 0, 2_932_896, 2_932_897, MAX_DAYS]) {
      const d = new LocalDate(days);
      expect([d.toString(), LocalDate.parse(d.toString())]).toEqual([d.toString(), d]);
    }
    expect([first.toString(), last.toString()]).toEqual(["-271821-04-20", "+275760-09-13"]);
    // The spaces at the ends of a cell of a sheet do not count.
    expect(LocalDate.parse("\t2026-10-13 \n")).toEqual(at("2026-10-13"));
  });

  it("V-120 DATE.MONTHS: addMonths and endOfMonth are right at the two ends of the range", () => {
    expect([run(first, "addMonths", 1), run(first, "endOfMonth", 0), run(last, "addMonths", -1), run(last, "addMonths", 0), run(first, "addMonths", 0)].map(text)).toEqual(["-271821-05-20", "-271821-04-30", "+275760-08-13", "+275760-09-13", "-271821-04-20"]);
    // The months of these results start or end outside the range, and the day of the result is outside it.
    expect([run(last, "endOfMonth", 0), run(last, "addMonths", 1), run(first, "addMonths", -1), run(first, "endOfMonth", -1)]).toEqual(["#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
    expect([run(at("2026-01-31"), "addMonths", 1), run(at("2024-01-31"), "addMonths", 1), run(at("2026-03-31"), "addMonths", -1), run(at("2026-05-10"), "endOfMonth", -3)].map(text)).toEqual(["2026-02-28", "2024-02-29", "2026-02-28", "2026-02-28"]);
    expect([run(at("2026-01-31"), "addMonths", 0.5), run(at("2026-01-31"), "endOfMonth", 1e20)]).toEqual(["#NUM!", "#NUM!"]);
  });

  it("V-121 DATE.SUBTRACT: a value that is not a date or a number of days gives an error, and not a date", () => {
    const d = at("2026-10-13");
    for (const bad of [true, false, null, undefined, "5", [5], { days: 5 }]) expect(run(d, "subtract", bad), `the value ${JSON.stringify(bad)}`).toBe("#CALC!");
    expect(() => d.subtract("5" as unknown as number)).toThrow(new TypeError('"subtract" needs a date or a number of days'));
    expect([run(d, "subtract", at("2026-10-01")), text(run(d, "subtract", 12)), run(d, "subtract", 0.5)]).toEqual([12, "2026-10-01", "#NUM!"]);
  });

  it("V-122 DATE.ORDER: min and max give the earlier and the later date, and a reduction can use them", () => {
    const [a, b] = [at("2026-10-13"), at("2026-10-14")];
    expect([run(a, "min", b), run(b, "min", a), run(a, "max", b), run(b, "max", a), run(a, "min", a)]).toEqual([a, a, b, b, a]);
    expect([DateDomain.ops.min.laws, DateDomain.ops.max.laws]).toEqual([["commutative", "associative", "idempotent"], ["commutative", "associative", "idempotent"]]);
  });

  it("DATE.PARTS: date, add, year, month, day and weekday agree with the civil time of the package algebra for the years 1 to 9999", () => {
    // A step of a prime number of days meets each month, each day of the week and the days of the leap years.
    for (let days = dayNumber("0001-01-01") as number; days <= (dayNumber("9999-12-31") as number); days += 1009) {
      const d = new LocalDate(days);
      const iso = dateOfDay(days) as string;
      expect([text(d), LocalDate.parse(iso)?.days, d.weekday() - 1, `${iso.slice(0, 4)}-${String(d.month()).padStart(2, "0")}-${String(d.day()).padStart(2, "0")}`, d.year()]).toEqual([iso, days, weekdayOfDate(iso), iso, Number(iso.slice(0, 4))]);
      for (const n of [-13, -1, 1, 11, 25]) {
        const month = addMonths(iso, n);
        // A result outside the years 1 to 9999 has no civil time, so the row has no comparison.
        expect([iso, n, month === undefined ? undefined : text(d.addMonths(n))]).toEqual([iso, n, month]);
        const day = addDays(iso, n * 31);
        expect(day === undefined ? [] : [text(d.add(n * 31)), new LocalDate(days + n * 31).subtract(d)]).toEqual(day === undefined ? [] : [day, daysBetween(iso, day)]);
      }
    }
  });
});

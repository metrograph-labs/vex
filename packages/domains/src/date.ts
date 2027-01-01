import { defineDomain, type Domain, type OpTable } from "@mark1russell7/vex";
import { markOf } from "./mark.ts";

const MS_PER_DAY = 86_400_000;

/** The largest distance from 1970-01-01 in days. The `Date` of JavaScript has the same range. */
export const MAX_DAYS = 100_000_000;

/** The forms that `toString` writes: four digits for a year from 0 to 9999, and else a sign and six digits (DATE.PARSE). */
const ISO = /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})$/;

/**
 * This function gives the number of days from 1970-01-01 to the first day of a month. `month` counts the months from
 * January of the year 0. It uses whole numbers and no `Date`. Thus a month at an end of the range of `Date` has a number
 * too (DATE.MONTHS).
 */
function firstDayOf(month: number): number {
  // The year starts in March here, so the day of a leap year is its last day. 400 years have 146097 days.
  const year = Math.floor((month - 2) / 12);
  const fromMarch = month - 2 - year * 12;
  return 365 * year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + Math.floor((153 * fromMarch + 2) / 5) - 719_468;
}

/** This function gives the `Date` of JavaScript at 00:00 UTC of a day. */
const utc = (days: number): Date => new Date(days * MS_PER_DAY);

/**
 * An immutable day of the calendar, without a time and without a time zone. It keeps the number of days since
 * 1970-01-01, so the arithmetic of days is the arithmetic of numbers. The calendar is the Gregorian calendar, also
 * before 1582.
 */
export class LocalDate {
  /** The number of days since 1970-01-01. */
  readonly days: number;

  constructor(days: number) {
    this.days = days;
  }

  /**
   * This function makes a date from a year, a month from 1 to 12, and a day. A month or a day outside its range rolls
   * over, like the function `DATE` of a spreadsheet. Thus month 13 is January of the next year, and day 0 is the last
   * day of the month before. A number that is not whole gives a date that is not valid.
   */
  static of(year: number, month: number, day: number): LocalDate {
    if (![year, month, day].every(Number.isSafeInteger)) return new LocalDate(Number.NaN);
    // setUTCFullYear does not change the years 0 to 99 into 1900 to 1999, but Date.UTC does.
    const d = new Date(0);
    d.setUTCFullYear(year, month - 1, day);
    return new LocalDate(Math.round(d.getTime() / MS_PER_DAY));
  }

  /**
   * This function reads a date in the form `YYYY-MM-DD`. A year before 0 or after 9999 has a sign and six digits, as
   * `toString` writes it. Spaces at the ends of the text do not count. Another form, for example `+2026-01-01`, and a day
   * that does not exist, for example `2026-02-30`, give `undefined` (DATE.PARSE).
   */
  static parse(text: string): LocalDate | undefined {
    const m = ISO.exec(text.trim());
    // ISO 8601 has no year -0, and the year 0 has four digits.
    if (m === null || m[1] === "-000000") return undefined;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const date = LocalDate.of(y, mo, d);
    // A month or a day outside its range rolls over into another month, so the month tells if the day exists.
    return date.month() === mo ? date : undefined;
  }

  /** The year. */
  year(): number {
    return utc(this.days).getUTCFullYear();
  }
  /** The month, from 1 to 12. */
  month(): number {
    return utc(this.days).getUTCMonth() + 1;
  }
  /** The day of the month, from 1 to 31. */
  day(): number {
    return utc(this.days).getUTCDate();
  }
  /** The day of the week, from 1 (Sunday) to 7 (Saturday), like `WEEKDAY` of a spreadsheet. */
  weekday(): number {
    return utc(this.days).getUTCDay() + 1;
  }
  /** The date `n` days later. A negative `n` goes back. */
  add(n: number): LocalDate {
    return new LocalDate(this.days + n);
  }
  /** The number of days from the date `x` to this date, or the date `x` days before this date. Another value throws (DATE.SUBTRACT). */
  subtract(x: LocalDate | number): LocalDate | number {
    if (isLocalDate(x)) return this.days - x.days;
    // A boolean, a text and null become numbers in an arithmetic of JavaScript, so the type needs a check.
    if (typeof x !== "number") throw new TypeError('"subtract" needs a date or a number of days');
    return new LocalDate(this.days - x);
  }
  /** The earlier one of two dates. */
  min(o: LocalDate): LocalDate {
    return o.days < this.days ? o : this;
  }
  /** The later one of two dates. */
  max(o: LocalDate): LocalDate {
    return o.days > this.days ? o : this;
  }
  /**
   * The same day `n` months later, like `EDATE` of a spreadsheet. When that month is shorter, the result is its last
   * day: one month after 31 January is the last day of February.
   */
  addMonths(n: number): LocalDate {
    const month = this.#monthAt(n);
    return new LocalDate(Math.min(firstDayOf(month) + this.day() - 1, firstDayOf(month + 1) - 1));
  }
  /** The last day of the month `n` months later, like `EOMONTH` of a spreadsheet. */
  endOfMonth(n: number): LocalDate {
    return new LocalDate(firstDayOf(this.#monthAt(n) + 1) - 1);
  }
  /** The month `n` months later, as a count of months from January of the year 0. A count that is not whole gives `NaN`. */
  #monthAt(n: number): number {
    return Number.isSafeInteger(n) ? this.year() * 12 + this.month() - 1 + n : Number.NaN;
  }
  gt(o: LocalDate): boolean {
    return this.days > o.days;
  }
  gte(o: LocalDate): boolean {
    return this.days >= o.days;
  }
  lt(o: LocalDate): boolean {
    return this.days < o.days;
  }
  lte(o: LocalDate): boolean {
    return this.days <= o.days;
  }
  eq(o: LocalDate): boolean {
    return this.days === o.days;
  }
  /** The form `YYYY-MM-DD`. A year before 0 or after 9999 has a sign and six digits, as in ISO 8601. */
  toString(): string {
    const y = this.year();
    // Stryker disable next-line EqualityOperator: the year 0 takes the first branch, so y < 0 and y <= 0 are the same in the second
    const year = y >= 0 && y <= 9999 ? String(y).padStart(4, "0") : `${y < 0 ? "-" : "+"}${String(Math.abs(y)).padStart(6, "0")}`;
    return `${year}-${String(this.month()).padStart(2, "0")}-${String(this.day()).padStart(2, "0")}`;
  }
}

/** The test for the values of `LocalDate`, also of another copy of this package (DOMAIN.COPIES). */
const isLocalDate = markOf(LocalDate, "LocalDate");

/** The ops of `DateDomain`. */
export type DateOps = OpTable<LocalDate, "add" | "subtract" | "addMonths" | "endOfMonth" | "min" | "max" | "year" | "month" | "day" | "weekday" | "gt" | "gte" | "lt" | "lte" | "eq">;

/**
 * The domain of dates. `add` takes a count of days. `subtract` takes a date, for the days between the two dates, or a
 * count of days. A valid date is a whole count of days, within `MAX_DAYS` of 1970-01-01.
 */
export const DateDomain: Domain<"Date", LocalDate, DateOps> = defineDomain<"Date", LocalDate, DateOps>({
  name: "Date",
  // LOOP.SIZE.OPS: each value has a fixed size, so each op has a size rule.
  size: "fixed",
  is: isLocalDate,
  valid: (d: LocalDate): boolean => Number.isSafeInteger(d.days) && Math.abs(d.days) <= MAX_DAYS,
  show: (d: LocalDate): string => d.toString(),
  encode: (d: LocalDate): string => d.toString(),
  decode: (u: unknown): LocalDate => (typeof u === "string" ? LocalDate.parse(u) : undefined) ?? new LocalDate(Number.NaN),
  ops: {
    add: { params: ["number"], returns: "domain" },
    // The result is a number of days for a date, and a date for a number of days. So the op declares no kind.
    subtract: { params: ["any"] },
    addMonths: { params: ["number"], returns: "domain" },
    endOfMonth: { params: ["number"], returns: "domain" },
    min: { laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
    max: { laws: ["commutative", "associative", "idempotent"], params: ["domain"], returns: "domain" },
    year: { params: [], returns: "number" },
    month: { params: [], returns: "number" },
    day: { params: [], returns: "number" },
    weekday: { params: [], returns: "number" },
    gt: { params: ["domain"], returns: "boolean" },
    gte: { params: ["domain"], returns: "boolean" },
    lt: { params: ["domain"], returns: "boolean" },
    lte: { params: ["domain"], returns: "boolean" },
    eq: { laws: ["commutative"], params: ["domain"], returns: "boolean" },
  },
});

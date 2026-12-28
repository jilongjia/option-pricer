/**
 * Dates: from calendar dates (valuation, expiration, ex-dividend) to the time
 * in years that the engines work with. Written once, so that every engine
 * counts time in the same way. Used inside the package, not exported from it.
 *
 * A date is "YYYY-MM-DD" text and stands for a whole day. JavaScript's Date is
 * kept out of the public API, because the same Date can fall on different days
 * in different time zones.
 */
import { checkGiven, show } from "../checks.js";

const MILLISECONDS_PER_DAY = 86_400_000;

/** Calendar days in a year, for turning days into years. */
export const DAYS_PER_YEAR = 365;

/** The number of a day, counted from 1970-01-01, so that days can be subtracted. */
export function dayNumber(name: string, date: unknown): number {
  checkGiven(name, date);
  const parts = typeof date === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (parts) {
    const time = Date.parse(`${date}T00:00:00Z`);
    // A day that does not exist, such as 2027-02-30, is refused or moved to another day.
    if (!Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === date) {
      return time / MILLISECONDS_PER_DAY;
    }
  }
  throw new RangeError(`${name} must be a date written as "YYYY-MM-DD", but is ${show(date)}.`);
}

/** Calendar days divided by 365, the convention known as Actual/365 Fixed. */
export function yearsBetween(fromDay: number, toDay: number): number {
  return (toDay - fromDay) / DAYS_PER_YEAR;
}

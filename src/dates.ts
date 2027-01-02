/**
 * Dates: from calendar dates (valuation, expiration, ex-dividend), with or
 * without a time of day, to the time in years that the engines work with.
 * Written once, so that every engine counts time in the same way. Used inside
 * the package, not exported from it.
 *
 * Dates are text and times are those of a clock where the option is traded.
 * JavaScript's Date is kept out of the public API, because the same Date can
 * fall on different days in different time zones.
 *
 * Inside, a moment is a number of seconds on that clock, counted from
 * 1970-01-01, so that moments can be subtracted. A date without a time is its
 * start: between two of them lie whole days.
 */
import { checkGiven, show } from "./checks.js";

const SECONDS_PER_DAY = 86_400;

/** Calendar days in a year, for turning days into years. */
export const DAYS_PER_YEAR = 365;

/** The start of a day written as "YYYY-MM-DD". */
export function dayOf(name: string, date: unknown): number {
  checkGiven(name, date);
  const start = startOfDay(date);
  if (start === undefined) {
    throw new RangeError(`${name} must be a date written as "YYYY-MM-DD", but is ${show(date)}.`);
  }
  return start;
}

/**
 * A moment written as "YYYY-MM-DD", or with a time as "YYYY-MM-DD HH:MM", where
 * the seconds may follow.
 */
export function momentOf(name: string, date: unknown): { at: number; hasTime: boolean } {
  checkGiven(name, date);
  const parts =
    typeof date === "string"
      ? /^(\S+)(?: ([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/.exec(date)
      : null;
  const start = startOfDay(parts?.[1]);
  if (!parts || start === undefined) {
    throw new RangeError(
      `${name} must be a date written as "YYYY-MM-DD", or a date and a 24-hour time written as "YYYY-MM-DD HH:MM", but is ${show(date)}.`,
    );
  }
  const [hours, minutes, seconds] = [parts[2], parts[3], parts[4]].map((part) => Number(part ?? 0));
  return {
    at: start + hours! * 3600 + minutes! * 60 + seconds!,
    hasTime: parts[2] !== undefined,
  };
}

function startOfDay(date: unknown): number | undefined {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const time = Date.parse(`${date}T00:00:00Z`);
  // A day that does not exist, such as 2027-02-30, is refused or moved to another day.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) return undefined;
  return time / 1000;
}

/**
 * The last close before a day starts, leaving out Saturdays and Sundays. The
 * market is taken to close at the time of day at which the option expires.
 */
export function lastCloseBefore(day: number, expiration: number): number {
  let close = day - SECONDS_PER_DAY + timeOfDay(expiration);
  while (isWeekend(close)) close -= SECONDS_PER_DAY;
  return close;
}

/** The closes after `from` and before the expiration, leaving out Saturdays and Sundays. */
export function closesBetween(from: number, expiration: number): number[] {
  const closes = [];
  let close = from - timeOfDay(from) + timeOfDay(expiration);
  for (; close < expiration; close += SECONDS_PER_DAY) {
    if (close > from && !isWeekend(close)) closes.push(close);
  }
  return closes;
}

/** The seconds since the day of this moment started. */
function timeOfDay(moment: number): number {
  return moment - Math.floor(moment / SECONDS_PER_DAY) * SECONDS_PER_DAY;
}

function isWeekend(moment: number): boolean {
  const weekday = new Date(moment * 1000).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/**
 * The time between two moments, counting nights and weekends too, with 365 days
 * to a year: the convention known as Actual/365 Fixed.
 */
export function yearsBetween(from: number, to: number): number {
  return (to - from) / (DAYS_PER_YEAR * SECONDS_PER_DAY);
}

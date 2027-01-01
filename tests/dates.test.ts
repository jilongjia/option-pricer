import { expect, test } from "vitest";
import { dayNumber, lastWeekdayBefore, weekdaysBetween, yearsBetween } from "../src/dates.js";

const day = (date: string) => dayNumber("date", date);

test("days between dates", () => {
  const days = (from: string, to: string) => day(to) - day(from);
  expect(days("2026-12-28", "2027-01-27")).toBe(30);
  expect(days("2028-02-28", "2028-03-01")).toBe(2); // A leap year.
  expect(days("2027-02-28", "2027-03-01")).toBe(1);
  expect(days("2027-03-13", "2027-03-15")).toBe(2); // Summer time starts in New York.
  expect(yearsBetween(0, 73)).toBe(0.2);
});

test.each([
  ["Tuesday", "2027-01-12", "2027-01-11"],
  ["Monday", "2027-01-11", "2027-01-08"],
  ["Sunday", "2027-01-10", "2027-01-08"],
  ["Saturday", "2027-01-09", "2027-01-08"],
  ["Friday", "2027-01-08", "2027-01-07"],
  ["Monday after New Year's Day", "2027-01-04", "2027-01-01"],
])("the last weekday before a %s", (_name, date, before) => {
  expect(lastWeekdayBefore(day(date))).toBe(day(before));
});

test("the weekdays between two days, without these two", () => {
  const between = (from: string, to: string) => weekdaysBetween(day(from), day(to));
  expect(between("2027-01-07", "2027-01-13")).toEqual(
    ["2027-01-08", "2027-01-11", "2027-01-12"].map(day),
  );
  expect(between("2027-01-08", "2027-01-11")).toEqual([]);
  expect(between("2027-01-08", "2027-01-08")).toEqual([]);
});

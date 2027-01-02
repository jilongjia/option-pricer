import { describe, expect, test } from "vitest";
import { closesBetween, dayOf, lastCloseBefore, momentOf, yearsBetween } from "../src/dates.js";

const at = (date: string) => momentOf("date", date).at;
const days = (from: string, to: string) => (at(to) - at(from)) / 86_400;

test("days between dates", () => {
  expect(days("2026-12-28", "2027-01-27")).toBe(30);
  expect(days("2028-02-28", "2028-03-01")).toBe(2); // A leap year.
  expect(days("2027-02-28", "2027-03-01")).toBe(1);
  expect(days("2027-03-13", "2027-03-15")).toBe(2); // Summer time starts in New York.
  expect(yearsBetween(at("2026-12-28"), at("2027-03-11"))).toBe(0.2);
});

test("a time of day counts as a part of a day", () => {
  expect(days("2026-12-28 10:00", "2026-12-28 16:00")).toBe(0.25);
  expect(days("2026-12-28 16:00", "2026-12-31 10:00")).toBe(2.75);
  expect(at("2026-12-28 10:05:30") - at("2026-12-28 10:05")).toBe(30);
  expect(at("2026-12-28 00:00")).toBe(at("2026-12-28"));
  expect(yearsBetween(at("2026-12-28 15:59"), at("2026-12-28 16:00"))).toBe(1 / 525_600);
});

test("whether there is a time is told apart from midnight", () => {
  expect(momentOf("date", "2026-12-28").hasTime).toBe(false);
  expect(momentOf("date", "2026-12-28 00:00").hasTime).toBe(true);
});

describe("the last close before a day", () => {
  test.each([
    ["Tuesday", "2027-01-12", "2027-01-11"],
    ["Monday", "2027-01-11", "2027-01-08"],
    ["Sunday", "2027-01-10", "2027-01-08"],
    ["Saturday", "2027-01-09", "2027-01-08"],
    ["Friday", "2027-01-08", "2027-01-07"],
    ["Monday after New Year's Day", "2027-01-04", "2027-01-01"],
  ])("a %s", (_name, date, before) => {
    const day = dayOf("date", date);
    expect(lastCloseBefore(day, at("2027-01-27"))).toBe(at(before));
    expect(lastCloseBefore(day, at("2027-01-27 16:00"))).toBe(at(`${before} 16:00`));
  });
});

describe("the closes until the expiration, without the expiration itself", () => {
  const closes = (from: string, to: string) => closesBetween(at(from), at(to));

  test("between whole days", () => {
    expect(closes("2027-01-07", "2027-01-13")).toEqual(
      ["2027-01-08", "2027-01-11", "2027-01-12"].map(at),
    );
    expect(closes("2027-01-08", "2027-01-11")).toEqual([]);
    expect(closes("2027-01-08", "2027-01-08")).toEqual([]);
  });

  test("with times, today's is one of them until it is over", () => {
    const later = ["2027-01-08 16:00", "2027-01-11 16:00"].map(at);
    const today = at("2027-01-07 16:00");
    expect(closes("2027-01-07 10:00", "2027-01-12 16:00")).toEqual([today, ...later]);
    expect(closes("2027-01-07 16:00", "2027-01-12 16:00")).toEqual(later);
    expect(closes("2027-01-07 17:00", "2027-01-12 16:00")).toEqual(later);
    expect(closes("2027-01-09 10:00", "2027-01-11 16:00")).toEqual([]); // From a Saturday.
    expect(closes("2027-01-07 10:00", "2027-01-07 16:00")).toEqual([]);
  });

  test("before 1970 too", () => {
    expect(closes("1960-01-07 10:00", "1960-01-08 16:00")).toEqual([at("1960-01-07 16:00")]);
  });
});

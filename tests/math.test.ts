import { expect, test } from "vitest";
import { dayNumber, yearsBetween } from "../src/dates/index.js";
import { findRoot, normalCdf } from "../src/math/index.js";

test("days between dates", () => {
  const days = (from: string, to: string) => dayNumber("to", to) - dayNumber("from", from);
  expect(days("2026-12-28", "2027-01-27")).toBe(30);
  expect(days("2028-02-28", "2028-03-01")).toBe(2); // A leap year.
  expect(days("2027-02-28", "2027-03-01")).toBe(1);
  expect(days("2027-03-13", "2027-03-15")).toBe(2); // Summer time starts in New York.
  expect(yearsBetween(0, 73)).toBe(0.2);
});

// From mpmath 1.4.1 with 40 digits: mp.ncdf(x).
test.each([
  [-30, 4.9067139271481871e-198],
  [-10, 7.6198530241605261e-24],
  [-7.95, 9.3255757716812416e-16],
  [-5, 2.8665157187919391e-7],
  [-2.5, 0.0062096653257761352],
  [-2.499, 0.0062272155519885183],
  [-1, 0.15865525393145705],
  [-0.1, 0.46017216272297102],
  [0, 0.5],
  [0.1, 0.53982783727702898],
  [1, 0.84134474606854295],
  [2.5, 0.99379033467422386],
  [6, 0.99999999901341235],
])("the chance of a normal variable being below %d", (x, expected) => {
  expect(Math.abs(normalCdf(x) / expected - 1)).toBeLessThan(1e-13);
});

test("the root finder", () => {
  expect(findRoot((x) => x * x - 2, 0, 10)).toBeCloseTo(Math.SQRT2, 14);
  expect(findRoot((x) => 1 - x, 0, 10)).toBeCloseTo(1, 14);
  expect(findRoot((x) => x ** 9, -1, 2)).toBeCloseTo(0, 1);
  expect(findRoot((x) => (x < 3 ? -1 : 1), 0, 10)).toBeCloseTo(3, 12);
  expect(findRoot((x) => x, 0, 1)).toBe(0);
  expect(() => findRoot((x) => x + 1, 0, 1)).toThrow(RangeError);
});

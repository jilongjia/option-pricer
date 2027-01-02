import { describe, expect, test } from "vitest";
import {
  type BarrierOption,
  type BinaryOption,
  type Underlying,
  type VanillaOption,
  createOptionPricer,
  createStrategyPricer,
  priceOption,
  priceStrategy,
  solveImpliedVolatility,
} from "../src/index.js";
import { methodFor } from "../src/method.js";
import { SLOW, apart } from "./helpers.js";
import reference from "./reference/hours.json" with { type: "json" };

// Dates with a time of day. 2026-12-28 is a Monday.

type AnyOption = VanillaOption | BinaryOption | BarrierOption;

const call: VanillaOption = {
  type: "call",
  style: "european",
  strike: 100,
  expirationDate: "2026-12-28 16:00",
};
const stock: Underlying = { spot: 100, volatility: 0.3 };
const at = (valuationDate: string, rate = 0.04) => ({ valuationDate, rate });

/** One of each kind, by the formula, on the grid and by integration. */
const KINDS: [name: string, option: (expirationDate: string) => AnyOption][] = [
  ["a European call", (expirationDate) => ({ ...call, expirationDate })],
  [
    "an American put",
    (expirationDate) => ({ ...call, type: "put", style: "american", expirationDate }),
  ],
  [
    "a binary put",
    (expirationDate) => ({ ...call, type: "put", style: "european", payout: 10, expirationDate }),
  ],
  ...(["continuous", "daily"] as const).map(
    (monitoring): [string, (expirationDate: string) => AnyOption] => [
      `a barrier, ${monitoring}`,
      (expirationDate) => ({
        ...call,
        style: "european",
        expirationDate,
        barrier: { level: 101, type: "up-and-out", monitoring, rebate: 1 },
      }),
    ],
  ),
];

test("254 options, by QuantLib with the time changed to a year and by second methods", SLOW, () => {
  expect(reference.cases).toHaveLength(254);
  for (const { method, price, ...given } of reference.cases) {
    const { type, style, strike, expirationDate, barrier, ...rest } = given;
    const option = {
      type,
      style,
      strike,
      expirationDate,
      ...(barrier && { barrier }),
    } as AnyOption;
    const inputs = { valuationDate: reference.valuationDate, spot: reference.spot, ...rest };
    const error = Math.abs(methodFor(option, ...apart(inputs)).priceAt(rest.volatility) - price);
    expect(error, JSON.stringify({ method, ...given })).toBeLessThan(0.00005);
  }
});

describe("how time counts", () => {
  test.each(KINDS)("between equal times of day, %s is the one over whole days", (_name, option) => {
    expect(priceOption(option("2027-01-27 16:00"), stock, at("2026-12-28 16:00"))).toEqual(
      priceOption(option("2027-01-27"), stock, at("2026-12-28")),
    );
  });

  test.each(KINDS)("six hours of %s are a day with half the volatility", (_name, option) => {
    const hours = priceOption(option("2026-12-28 16:00"), stock, at("2026-12-28 10:00"));
    const day = priceOption(
      option("2026-12-29"),
      { ...stock, volatility: 0.15 },
      at("2026-12-28", 0.01),
    );
    expect(hours.price).toBeGreaterThan(0.1);
    expect(hours.price).toBeCloseTo(day.price, 10);
    expect(hours.delta).toBeCloseTo(day.delta, 8);
    // A day is four times as long as the six hours.
    expect(hours.theta).toBeCloseTo(4 * day.theta, 6);
  });

  test.each(KINDS)("theta of %s is the pace at which the price falls", (_name, option) => {
    const price = (time: string) =>
      priceOption(option("2026-12-30 16:00"), stock, at(`2026-12-28 ${time}`)).price;
    const { theta } = priceOption(option("2026-12-30 16:00"), stock, at("2026-12-28 11:00"));
    expect(price("11:30") - price("10:30")).toBeCloseTo(theta / 24, 4);
  });

  test("a second before the end there is little left but what exercising pays", () => {
    for (const style of ["european", "american"] as const) {
      const option: VanillaOption = { ...call, type: "put", style, strike: 103 };
      const result = priceOption(option, stock, at("2026-12-28 15:59:59"));
      expect(result.price).toBeCloseTo(3, 4);
      expect(result.delta).toBeCloseTo(-1, 6);
    }
  });

  test("at the end, it is what exercising pays", () => {
    const option: VanillaOption = { ...call, style: "american", strike: 97 };
    expect(priceOption(option, stock, at("2026-12-28 16:00"))).toMatchObject({
      price: 3,
      exerciseNow: true,
    });
  });
});

describe("dividends", () => {
  const exDate = "2027-01-04"; // A Monday.
  const option: VanillaOption = {
    ...call,
    style: "american",
    strike: 80,
    expirationDate: "2027-01-15 16:00",
  };
  const paying = { ...stock, dividends: [{ exDate, amount: 2 }] };

  test("the share price drops when the ex-dividend date starts", () => {
    const price = (from: Underlying, time: string) =>
      priceOption({ ...option, style: "european" }, from, at(time)).price;
    expect(price(paying, "2027-01-04 00:00")).toBe(price(stock, "2027-01-04 00:00"));
    expect(price(stock, "2027-01-03 23:59") - price(paying, "2027-01-03 23:59")).toBeCloseTo(2, 2);
  });

  test("the last chance to exercise ahead of it is the close on Friday", () => {
    const now = (time: string) => priceOption(option, paying, at(time));
    // Until then, waiting earns a little interest on the strike.
    expect(now("2027-01-01 10:00").exerciseNow).toBe(false);
    expect(now("2027-01-01 10:00").price).toBeGreaterThan(20);
    expect(now("2027-01-01 10:00").price).toBeLessThan(20.01);
    expect(now("2027-01-01 16:00")).toMatchObject({ price: 20, exerciseNow: true });
    expect(now("2027-01-04 10:00").exerciseNow).toBe(false);
  });
});

test("today's close counts for a barrier as long as it is ahead", () => {
  const price = (time: string, type: "up-and-out" | "up-and-in") =>
    priceOption(
      {
        ...call,
        expirationDate: "2026-12-29 16:00",
        barrier: { level: 101, type, monitoring: "daily" },
      } as BarrierOption,
      stock,
      at(`2026-12-28 ${time}`),
    ).price;
  // A minute before the close both are left, but the price will hardly get that far by then.
  expect(price("15:59", "up-and-out")).toBeCloseTo(price("16:01", "up-and-out"), 3);
  // In the morning it may well, and after the close only tomorrow's is left.
  expect(price("10:00", "up-and-out")).toBeLessThan(price("16:01", "up-and-out") - 0.01);
  expect(price("10:00", "up-and-in")).toBeGreaterThan(price("16:01", "up-and-in") + 0.01);
});

describe("every function takes them", () => {
  const paying = { ...stock, dividends: [{ exDate: "2026-12-30", amount: 0.5 }] };

  test.each(KINDS)("createOptionPricer, for %s", (_name, option) => {
    for (const expirationDate of ["2026-12-28 16:00", "2026-12-31 16:00"]) {
      const pricer = createOptionPricer(option(expirationDate), paying, at("2026-12-28 10:00"));
      for (const spot of [95, 99.5, 100, 100.9, 104]) {
        const one = priceOption(
          option(expirationDate),
          { ...paying, spot },
          at("2026-12-28 10:00"),
        );
        expect(Math.abs(pricer.priceAt(spot) - one.price)).toBeLessThan(0.0002);
      }
    }
  });

  test("the two for strategies, with legs that end at different times", () => {
    const legs = [
      { ...call, quantity: -1 },
      { ...call, quantity: 1, expirationDate: "2026-12-31 16:00" },
    ];
    const market = at("2026-12-28 10:00");
    const result = priceStrategy(legs, stock, market);
    expect(result.legs.map(({ price }) => price)).toEqual(
      legs.map(({ quantity, ...option }) => priceOption(option, stock, market).price),
    );
    expect(createStrategyPricer(legs, stock, market).priceAt(100)).toBeCloseTo(result.price, 10);
  });

  test("solveImpliedVolatility finds the volatility back", () => {
    for (const style of ["european", "american"] as const) {
      const option: VanillaOption = { ...call, type: "put", style };
      const { price } = priceOption(option, stock, at("2026-12-28 10:00"));
      expect(solveImpliedVolatility(option, stock, at("2026-12-28 10:00"), price)).toBeCloseTo(
        0.3,
        6,
      );
    }
  });
});

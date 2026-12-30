import { describe, expect, test } from "vitest";
import {
  type Market,
  type StrategyLeg,
  type Underlying,
  createOptionPricer,
  createStrategyPricer,
  priceStrategy,
} from "../src/index.js";
import { SLOW } from "./helpers.js";

const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };
const volatile = { volatility: 0.3 };
const stock = { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 1 }] };

const put: StrategyLeg = {
  type: "put",
  style: "american",
  strike: 95,
  expiration: "2027-01-27",
  quantity: 1,
};
const call: StrategyLeg = { ...put, type: "call" };
const binary: StrategyLeg = { ...call, style: "european", payout: 10 };

const condor: StrategyLeg[] = [
  { ...put, strike: 90, quantity: 1, volatility: 0.34 },
  { ...put, strike: 95, quantity: -1, volatility: 0.32 },
  { ...call, strike: 105, quantity: -1, volatility: 0.28 },
  { ...call, strike: 110, quantity: 1, volatility: 0.27 },
];
const calendar: StrategyLeg[] = [
  { ...put, strike: 100, quantity: -1 },
  { ...put, strike: 100, quantity: 1, expiration: "2027-06-28" },
];

describe("the prices are those that priceStrategy gives at each spot price", () => {
  test.each<[string, StrategyLeg[], Partial<Underlying>]>([
    ["an iron condor with a dividend, each leg with a volatility of its own", condor, stock],
    ["the same without any other volatility", condor, { dividends: stock.dividends }],
    ["a calendar spread with a dividend", calendar, stock],
    [
      "two puts for each call, some with a volatility of their own",
      [
        { ...put, quantity: 2, volatility: 0.35 },
        { ...call, quantity: -1 },
      ],
      stock,
    ],
    [
      "a binary option next to ordinary ones",
      [
        { ...binary, quantity: -3 },
        { ...call, quantity: 1 },
        { ...put, style: "european", quantity: 0.5 },
      ],
      stock,
    ],
    [
      "by the formula, on an index",
      condor.map((leg) => ({ ...leg, style: "european" as const })),
      {
        dividendYield: 0.015,
      },
    ],
    ["one leg", [put], volatile],
  ])("%s", SLOW, (_name, legs, underlying) => {
    const { priceAt } = createStrategyPricer(legs, underlying, market);
    for (const spot of [5, 60, 88, 95, 100, 104.7, 112, 160, 600]) {
      const { price } = priceStrategy(legs, { ...underlying, spot }, market);
      expect(Math.abs(priceAt(spot) - price), `at ${spot}`).toBeLessThan(0.00001);
    }
  });

  test("on the last day, exactly what exercising pays", () => {
    const { priceAt } = createStrategyPricer(
      condor,
      {},
      { ...market, valuationDate: "2027-01-27" },
    );
    const spots = [0, 80, 90, 93, 95, 100, 105, 108, 110, 130];
    expect(spots.map(priceAt)).toEqual([-5, -5, -5, -2, 0, 0, 0, -3, -5, -5]);
  });
});

test("it is the sum of the legs' own pricers, each times its quantity", () => {
  const { priceAt } = createStrategyPricer(calendar, stock, market);
  const [near, far] = calendar.map(({ quantity: _, ...option }) =>
    createOptionPricer(option, stock, market),
  );
  // Also at 0 and below the dividend, where priceStrategy gives an error.
  for (const spot of [0, 0.4, 70, 100, 130])
    expect(priceAt(spot), `at ${spot}`).toBe(far!.priceAt(spot) - near!.priceAt(spot));
});

test("a spot price already filled in is not used", () => {
  const { priceAt } = createStrategyPricer(condor, { ...stock, spot: 80 }, market);
  expect(priceAt(100)).toBe(createStrategyPricer(condor, stock, market).priceAt(100));
});

test("legs changed afterwards change nothing", () => {
  const legs = condor.map((leg) => ({ ...leg }));
  const { priceAt } = createStrategyPricer(legs, stock, market);
  const before = priceAt(100);
  legs[0]!.quantity = 50;
  legs.pop();
  expect(priceAt(100)).toBe(before);
});

describe("something wrong", () => {
  const { priceAt } = createStrategyPricer([put], volatile, market);

  test.each([
    [-1, "spot must not be below 0, but is -1."],
    [NaN, "spot must be a number, but is NaN."],
    [undefined, "spot is missing."],
  ])("priceAt(%s)", (spot, message) => {
    expect(() => priceAt(spot as number)).toThrow(message);
  });

  test.each<[string, object, object, object]>([
    ["legs[1].strike must be above 0, but is 0.", { strike: 0 }, volatile, {}],
    ["legs[1].quantity is missing.", { quantity: undefined }, volatile, {}],
    ["legs[1].volatility is 30, which means 3000%. Write 30% as 0.3.", { volatility: 30 }, {}, {}],
    [
      "legs[1].volatility is missing, and there is no underlying.volatility either.",
      { volatility: undefined },
      {},
      {},
    ],
    ["underlying.volatility is 30, which means 3000%.", {}, { volatility: 30 }, {}],
    ["underlying.dividend is not a known field.", {}, { ...volatile, dividend: 1 }, {}],
    ["market.rate is 4, which means 400%. Write 4% as 0.04.", {}, volatile, { rate: 4 }],
    [
      "legs[1].expiration (2026-12-27) is before market.valuationDate (2026-12-28).",
      { expiration: "2026-12-27" },
      volatile,
      {},
    ],
  ])("%s", (message, leg, underlying, on) => {
    const legs = [
      { ...put, volatility: 0.3 },
      { ...put, ...leg },
    ];
    expect(() => createStrategyPricer(legs, underlying, { ...market, ...on })).toThrow(message);
  });

  test("no legs", () => {
    expect(() => createStrategyPricer([], volatile, market)).toThrow(
      "legs must be a list of at least one option with its quantity.",
    );
  });
});

import { describe, expect, test } from "vitest";
import { type VanillaOption, priceOption, solveImpliedVolatility } from "../src/index.js";
import { apart } from "./helpers.js";
import quantlib from "./reference/european-quantlib.json" with { type: "json" };

const put: VanillaOption = {
  type: "put",
  style: "european",
  strike: 95,
  expirationDate: "2027-01-27",
};
const base = { valuationDate: "2026-12-28", spot: 100, rate: 0.04 };

test("it finds the volatility again that QuantLib priced with", () => {
  let found = 0;
  for (const {
    type,
    strike,
    expirationDate,
    volatility,
    rate,
    dividendYield,
    price,
  } of quantlib.cases) {
    const option = {
      type: type as "call" | "put",
      style: "european",
      strike,
      expirationDate,
    } as const;
    const inputs = {
      valuationDate: quantlib.valuationDate,
      spot: quantlib.spot,
      rate,
      dividendYield,
    };
    const label = JSON.stringify({ ...option, volatility, rate, dividendYield });
    const answer = solveImpliedVolatility(option, ...apart(inputs), price);

    const overLowest = price - priceOption(option, ...apart({ ...inputs, volatility: 0 })).price;
    // Below this only rounding is left of what volatility adds to the price.
    if (overLowest < 1e-12 * Math.max(quantlib.spot, strike)) {
      expect(answer, label).toBeUndefined();
    } else if (overLowest > 1e-6) {
      found++;
      expect(answer, label).toBeCloseTo(volatility, 8);
    } else {
      // So little of the price depends on volatility that fewer digits are left.
      expect(answer, label).toBeCloseTo(volatility, 4);
    }
  }
  expect(found).toBeGreaterThan(300);
});

test("a volatility already filled in is not used", () => {
  const { price } = priceOption(put, ...apart({ ...base, volatility: 0.3 }));
  expect(solveImpliedVolatility(put, ...apart(base), price)).toBeCloseTo(0.3, 12);
  expect(solveImpliedVolatility(put, ...apart({ ...base, volatility: 0.7 }), price)).toBeCloseTo(
    0.3,
    12,
  );
});

describe("no answer", () => {
  const deepPut: VanillaOption = { ...put, strike: 150 };
  const lowest = 150 * Math.exp((-0.04 * 30) / 365) - 100;

  test.each([
    ["the price is below the lowest possible one", deepPut, lowest - 0.01],
    ["the price is exactly the lowest possible one", deepPut, lowest],
    ["an option that costs nothing", put, 0],
    ["a call that costs more than the share", { ...put, type: "call" } as VanillaOption, 100.01],
    ["a put that costs more than its strike", put, 95.01],
  ])("%s", (_name, option, price) => {
    expect(solveImpliedVolatility(option, ...apart(base), price)).toBeUndefined();
  });

  test("on the expiration date", () => {
    expect(
      solveImpliedVolatility(put, ...apart({ ...base, valuationDate: "2027-01-27" }), 1),
    ).toBeUndefined();
  });
});

test("the highest answer is 1000%", () => {
  const at = (volatility: number) => priceOption(put, ...apart({ ...base, volatility })).price;
  expect(solveImpliedVolatility(put, ...apart(base), at(9.9))).toBeCloseTo(9.9, 8);
  expect(solveImpliedVolatility(put, ...apart(base), (at(10) + 95) / 2)).toBeUndefined();
});

describe("options without a formula", () => {
  const stock = { ...base, dividends: [{ exDate: "2027-01-12", amount: 1 }] };

  test.each([
    ["an American put", { ...put, style: "american" }, { ...base, volatility: 0.3 }],
    [
      "an American put on a stock with a dividend",
      { ...put, style: "american" },
      { ...stock, volatility: 0.3 },
    ],
    [
      "a European call on a stock with a dividend",
      { ...put, type: "call" },
      { ...stock, volatility: 0.12 },
    ],
    [
      "an American call at 250%",
      { ...put, type: "call", style: "american" },
      { ...stock, volatility: 2.5 },
    ],
  ] as [string, VanillaOption, typeof base & { volatility: number }][])(
    "%s",
    (_name, option, inputs) => {
      const { price } = priceOption(option, ...apart(inputs));
      expect(solveImpliedVolatility(option, ...apart(inputs), price)).toBeCloseTo(
        inputs.volatility,
        6,
      );
    },
  );

  test("many volatilities fit a put that is best exercised now", () => {
    const deep: VanillaOption = { ...put, style: "american", strike: 125 };
    expect(priceOption(deep, ...apart({ ...base, volatility: 0.1 })).price).toBe(25);
    expect(priceOption(deep, ...apart({ ...base, volatility: 0.3 })).price).toBe(25);
    expect(solveImpliedVolatility(deep, ...apart(base), 25)).toBeUndefined();
    expect(solveImpliedVolatility(deep, ...apart(base), 24.9)).toBeUndefined();
    const volatility = solveImpliedVolatility(deep, ...apart(base), 25.05)!;
    expect(priceOption(deep, ...apart({ ...base, volatility })).price).toBeCloseTo(25.05, 5);
  });
});

test("a price filled in wrongly is an error, not a missing answer", () => {
  expect(() => solveImpliedVolatility(put, ...apart(base), -1)).toThrow(
    "marketPrice must not be below 0, but is -1.",
  );
  expect(() => solveImpliedVolatility(put, ...apart(base), NaN)).toThrow(
    "marketPrice must be a number, but is NaN.",
  );
  expect(() => solveImpliedVolatility(put, ...apart(base), undefined as never)).toThrow(
    "marketPrice is missing.",
  );
});

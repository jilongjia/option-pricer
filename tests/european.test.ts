import { describe, expect, test } from "vitest";
import { blackScholes } from "../src/engines/index.js";
import { type VanillaOption, priceOption } from "../src/index.js";
import { type Inputs, apart } from "./helpers.js";
import books from "./reference/european-books.json" with { type: "json" };
import quantlib from "./reference/european-quantlib.json" with { type: "json" };

const put: VanillaOption = {
  type: "put",
  style: "european",
  strike: 95,
  expirationDate: "2027-01-27",
};
const call: VanillaOption = { ...put, type: "call" };
const base: Inputs = { valuationDate: "2026-12-28", spot: 100, rate: 0.04, volatility: 0.3 };
const index: Inputs = { ...base, dividendYield: 0.015 };

describe("answers from elsewhere", () => {
  test.each(books.cases)("$from", ({ answers, from: _from, type, ...inputs }) => {
    const value = blackScholes({ ...inputs, type: type as "call" | "put" });
    for (const [name, printed] of Object.entries(answers)) {
      const decimals = printed.split(".")[1]?.length ?? 0;
      expect(value[name as keyof typeof value].toFixed(decimals), name).toBe(printed);
    }
  });

  test("QuantLib, 450 options", () => {
    expect(quantlib.cases).toHaveLength(450);
    for (const {
      type,
      strike,
      expirationDate,
      volatility,
      rate,
      dividendYield,
      ...answer
    } of quantlib.cases) {
      const option = {
        type: type as "call" | "put",
        style: "european",
        strike,
        expirationDate,
      } as const;
      const result = priceOption(
        option,
        ...apart({
          valuationDate: quantlib.valuationDate,
          spot: quantlib.spot,
          rate,
          volatility,
          dividendYield,
        }),
      );
      const label = JSON.stringify({ ...option, volatility, rate, dividendYield });
      expect(result.price, `price of ${label}`).toBeCloseTo(answer.price, 10);
      expect(result.delta, `delta of ${label}`).toBeCloseTo(answer.delta, 10);
      expect(result.gamma, `gamma of ${label}`).toBeCloseTo(answer.gamma, 10);
      // QuantLib gives theta per year, and vega and rho per 1.00.
      expect(result.theta, `theta of ${label}`).toBeCloseTo(answer.theta / 365, 10);
      expect(result.vega, `vega of ${label}`).toBeCloseTo(answer.vega / 100, 10);
      expect(result.rho, `rho of ${label}`).toBeCloseTo(answer.rho / 100, 10);
      expect(result.exerciseNow).toBe(false);
    }
  });
});

describe("the Greeks say what the price does", () => {
  // Each Greek against prices worked out again with one input moved both ways.
  test.each([
    ["call", call],
    ["put", put],
  ])("%s", (_name, option) => {
    const result = priceOption(option, ...apart(index));
    const price = (change: Partial<Inputs>) =>
      priceOption(option, ...apart({ ...index, ...change })).price;

    expect((price({ spot: 100.01 }) - price({ spot: 99.99 })) / 0.02).toBeCloseTo(result.delta, 6);
    expect((price({ spot: 100.1 }) - 2 * result.price + price({ spot: 99.9 })) / 0.01).toBeCloseTo(
      result.gamma,
      5,
    );
    expect((price({ volatility: 0.305 }) - price({ volatility: 0.295 })) / 1).toBeCloseTo(
      result.vega,
      4,
    );
    expect((price({ rate: 0.045 }) - price({ rate: 0.035 })) / 1).toBeCloseTo(result.rho, 5);
    expect(
      (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
    ).toBeCloseTo(result.theta, 4);
  });
});

test("a call less a put is a share less the strike", () => {
  const time = 30 / 365;
  const difference =
    priceOption(call, ...apart(index)).price - priceOption(put, ...apart(index)).price;
  expect(difference).toBeCloseTo(100 * Math.exp(-0.015 * time) - 95 * Math.exp(-0.04 * time), 12);
});

describe("limits", () => {
  const today = { ...base, valuationDate: "2027-01-27" };

  test("on the expiration date only the payoff is left", () => {
    const nothing = { gamma: 0, theta: 0, vega: 0, rho: 0, exerciseNow: false };
    expect(priceOption(call, ...apart(today))).toEqual({ ...nothing, price: 5, delta: 1 });
    expect(priceOption(put, ...apart(today))).toEqual({ ...nothing, price: 0, delta: 0 });
    expect(priceOption(put, ...apart({ ...today, spot: 90 }))).toEqual({
      ...nothing,
      price: 5,
      delta: -1,
    });
    expect(priceOption(put, ...apart({ ...today, spot: 95 }))).toEqual({
      ...nothing,
      price: 0,
      delta: -0.5,
    });
  });

  test("without volatility the outcome is certain", () => {
    const certain = priceOption(call, ...apart({ ...base, volatility: 0 }));
    expect(certain.price).toBeCloseTo(100 - 95 * Math.exp((-0.04 * 30) / 365), 12);
    expect(certain).toMatchObject({ delta: 1, gamma: 0, vega: 0 });
    expect(priceOption(put, ...apart({ ...base, volatility: 0 })).price).toBe(0);
    // The forward price is exactly the strike.
    const even = priceOption(
      { ...call, strike: 100 },
      ...apart({ ...base, rate: 0, volatility: 0 }),
    );
    expect(even).toMatchObject({ price: 0, delta: 0.5, gamma: 0 });
  });

  test("a put that can no longer pay gives 0, not -0", () => {
    const result = priceOption({ ...put, strike: 0.01 }, ...apart(base));
    expect(result).toEqual({
      price: 0,
      delta: 0,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
      exerciseNow: false,
    });
  });

  test("far from the strike every number stays finite, and no price is below 0", () => {
    for (const type of ["call", "put"] as const) {
      for (const strike of [0.01, 1, 50, 99, 101, 200, 1e4, 1e6]) {
        for (const volatility of [1e-9, 0.001, 0.05, 1, 10]) {
          for (const expirationDate of ["2026-12-29", "2027-12-28", "2066-12-28"]) {
            const result = priceOption(
              { type, style: "european", strike, expirationDate },
              ...apart({ ...index, volatility }),
            );
            const label = JSON.stringify({ type, strike, volatility, expirationDate });
            for (const [name, value] of Object.entries(result)) {
              if (typeof value === "number")
                expect(Number.isFinite(value), `${name} of ${label}`).toBe(true);
            }
            expect(result.price, label).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });
});

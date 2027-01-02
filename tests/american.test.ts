import { describe, expect, test } from "vitest";
import { type VanillaOption, priceOption } from "../src/index.js";
import { methodFor } from "../src/method.js";
import { type Inputs, SLOW, apart } from "./helpers.js";
import quantlib from "./reference/american-quantlib.json" with { type: "json" };

const put: VanillaOption = {
  type: "put",
  style: "american",
  strike: 100,
  expirationDate: "2027-12-28",
};
const call: VanillaOption = { ...put, type: "call" };
const base: Inputs = { valuationDate: "2026-12-28", spot: 100, rate: 0.05, volatility: 0.3 };

const european = (option: VanillaOption): VanillaOption => ({ ...option, style: "european" });

describe("QuantLib, 375 options", () => {
  const cases = quantlib.cases.map(
    ({ type, strike, expirationDate, volatility, rate, dividendYield, ...answer }) => {
      const option = {
        type: type as "call" | "put",
        style: "american",
        strike,
        expirationDate,
      } as const;
      const inputs = {
        valuationDate: quantlib.valuationDate,
        spot: quantlib.spot,
        rate,
        volatility,
        dividendYield,
      };
      const payoff = type === "call" ? quantlib.spot - strike : strike - quantlib.spot;
      return { option, inputs, answer, payoff, label: JSON.stringify({ ...option, ...inputs }) };
    },
  );

  test("prices", SLOW, () => {
    expect(cases).toHaveLength(375);
    const errors = cases.map(({ option, inputs, answer, label }) => {
      const error = Math.abs(
        methodFor(option, ...apart(inputs)).priceAt(inputs.volatility) - answer.price,
      );
      expect(error, label).toBeLessThan(0.001);
      return error;
    });
    expect(errors.filter((error) => error < 0.0001).length).toBeGreaterThan(0.95 * 375);
  });

  test("Greeks and whether to exercise, every third option", SLOW, () => {
    for (const { option, inputs, answer, payoff, label } of cases.filter((_, i) => i % 3 === 0)) {
      const result = priceOption(option, ...apart(inputs));
      const over = answer.price - Math.max(0, payoff);
      if (payoff > 0 && over < 1e-6) {
        expect(result, label).toMatchObject({
          price: payoff,
          gamma: 0,
          theta: 0,
          vega: 0,
          rho: 0,
          exerciseNow: true,
        });
        expect(Math.abs(result.delta), label).toBe(1);
      } else if (payoff <= 0 || over > 0.01) {
        expect(result.exerciseNow, label).toBe(false);
        expect(Math.abs(result.delta - answer.delta), `delta of ${label}`).toBeLessThan(0.0005);
        expect(Math.abs(result.gamma - answer.gamma), `gamma of ${label}`).toBeLessThan(0.0002);
        // QuantLib's are per year and per 1.00.
        expect(Math.abs(result.theta - answer.theta / 365), `theta of ${label}`).toBeLessThan(
          0.0001,
        );
        expect(Math.abs(result.vega - answer.vega / 100), `vega of ${label}`).toBeLessThan(0.002);
        expect(Math.abs(result.rho - answer.rho / 100), `rho of ${label}`).toBeLessThan(0.002);
      }
    }
  });
});

describe("compared with a European option", () => {
  test("a call without dividends is worth the same", () => {
    expect(priceOption(call, ...apart(base))).toEqual(priceOption(european(call), ...apart(base)));
  });

  test("so is a put when cash earns no interest", () => {
    expect(priceOption(put, ...apart({ ...base, rate: 0 }))).toEqual(
      priceOption(european(put), ...apart({ ...base, rate: 0 })),
    );
  });

  test("otherwise it is worth more", () => {
    expect(priceOption(put, ...apart(base)).price).toBeGreaterThan(
      priceOption(european(put), ...apart(base)).price + 0.1,
    );
    const index = { ...base, dividendYield: 0.06 };
    expect(priceOption(call, ...apart(index)).price).toBeGreaterThan(
      priceOption(european(call), ...apart(index)).price + 0.1,
    );
  });

  test("so it is below 0: a call when cash costs interest, a put when the yield is negative", () => {
    const costly = { ...base, rate: -0.05 };
    expect(priceOption(call, ...apart(costly)).price).toBeGreaterThan(
      priceOption(european(call), ...apart(costly)).price + 0.1,
    );
    const negative = { ...base, rate: 0, dividendYield: -0.05 };
    expect(priceOption(put, ...apart(negative)).price).toBeGreaterThan(
      priceOption(european(put), ...apart(negative)).price + 0.1,
    );
  });
});

test("a call is a put with the share and the strike, and the rate and the yield, trading places", () => {
  const one = priceOption(
    { ...call, strike: 90 },
    ...apart({ ...base, spot: 105, rate: 0.03, dividendYield: 0.06 }),
  );
  const other = priceOption(
    { ...put, strike: 105 },
    ...apart({ ...base, spot: 90, rate: 0.06, dividendYield: 0.03 }),
  );
  expect(one.price).toBeCloseTo(other.price, 4);
  expect(one.vega).toBeCloseTo(other.vega, 4);
});

test("the Greeks say what the price does", () => {
  const result = priceOption(put, ...apart(base));
  const price = (change: Partial<Inputs>) =>
    priceOption(put, ...apart({ ...base, ...change })).price;
  expect((price({ spot: 100.1 }) - price({ spot: 99.9 })) / 0.2).toBeCloseTo(result.delta, 5);
  expect(price({ spot: 101 }) - 2 * result.price + price({ spot: 99 })).toBeCloseTo(
    result.gamma,
    4,
  );
  expect(price({ volatility: 0.305 }) - price({ volatility: 0.295 })).toBeCloseTo(result.vega, 3);
  expect(price({ rate: 0.055 }) - price({ rate: 0.045 })).toBeCloseTo(result.rho, 3);
  expect(
    (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
  ).toBeCloseTo(result.theta, 4);
});

describe("exercising now", () => {
  test("a put far in the money pays its strike at once", () => {
    expect(priceOption({ ...put, strike: 200 }, ...apart(base))).toEqual({
      price: 100,
      delta: -1,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
      exerciseNow: true,
    });
  });

  test("from the strike where that is best, nothing but the share price matters any more", () => {
    expect(priceOption({ ...put, strike: 144.6 }, ...apart(base))).toMatchObject({
      exerciseNow: false,
    });
    expect(priceOption({ ...put, strike: 144.9 }, ...apart(base))).toEqual({
      price: expect.closeTo(44.9, 10),
      delta: -1,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
      exerciseNow: true,
    });
  });

  test("on the expiration date it is all that is left, if it pays", () => {
    const today = { ...base, valuationDate: put.expirationDate, spot: 90 };
    expect(priceOption(put, ...apart(today))).toMatchObject({ price: 10, exerciseNow: true });
    expect(priceOption(call, ...apart(today))).toMatchObject({ price: 0, exerciseNow: false });
    expect(priceOption(european(put), ...apart(today))).toMatchObject({
      price: 10,
      exerciseNow: false,
    });
  });
});

test("extreme inputs give finite numbers within bounds", SLOW, () => {
  for (const type of ["call", "put"] as const) {
    for (const strike of [0.01, 50, 101, 1e4]) {
      for (const volatility of [0, 1e-6, 0.01, 10]) {
        for (const expirationDate of ["2026-12-29", "2066-12-28"]) {
          const option = { type, style: "american", strike, expirationDate } as const;
          const result = priceOption(
            option,
            ...apart({ ...base, dividendYield: 0.03, volatility }),
          );
          const label = JSON.stringify({ ...option, volatility });
          for (const [name, value] of Object.entries(result)) {
            if (typeof value === "number")
              expect(Number.isFinite(value), `${name} of ${label}`).toBe(true);
          }
          const payoff = type === "call" ? 100 - strike : strike - 100;
          expect(result.price, label).toBeGreaterThanOrEqual(Math.max(0, payoff) - 1e-9);
          expect(result.price, label).toBeLessThanOrEqual(
            (type === "call" ? 100 : strike) * 1.0001,
          );
          expect(Math.abs(result.delta), label).toBeLessThanOrEqual(1.001);
        }
      }
    }
  }
});

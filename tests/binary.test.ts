import { describe, expect, test } from "vitest";
import { blackScholesBinary } from "../src/engines/index.js";
import {
  type BinaryOption,
  type VanillaOption,
  createOptionPricer,
  priceOption,
  priceStrategy,
  solveImpliedVolatility,
} from "../src/index.js";
import { methodFor } from "../src/method.js";
import { type Inputs, SLOW, apart } from "./helpers.js";
import reference from "./reference/binary.json" with { type: "json" };

const call: BinaryOption = {
  type: "call",
  style: "european",
  strike: 100,
  expirationDate: "2027-01-27",
  payout: 10,
};
const put: BinaryOption = { ...call, type: "put" };
const base: Inputs = { valuationDate: "2026-12-28", spot: 100, rate: 0.04, volatility: 0.3 };
const stock: Inputs = { ...base, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
const greeks = ["delta", "gamma", "theta", "vega", "rho"] as const;
const discount = Math.exp((-0.04 * 30) / 365);

describe("answers from elsewhere", () => {
  const optionOf = ({
    type,
    strike,
    expirationDate,
  }: (typeof reference)["quantlib" | "dividends"][0]) =>
    ({
      ...call,
      type: type as "call" | "put",
      strike,
      expirationDate,
      payout: reference.payout,
    }) as const;
  const { valuationDate, spot } = reference;

  test("QuantLib, 288 options", () => {
    expect(reference.quantlib).toHaveLength(288);
    for (const one of reference.quantlib) {
      const { volatility, rate, dividendYield } = one;
      const inputs = { valuationDate, spot, rate, volatility, dividendYield };
      const result = priceOption(optionOf(one), ...apart(inputs));
      const label = JSON.stringify(one);
      expect(result.price, `price of ${label}`).toBeCloseTo(one.price, 10);
      expect(result.delta, `delta of ${label}`).toBeCloseTo(one.delta, 10);
      expect(result.gamma, `gamma of ${label}`).toBeCloseTo(one.gamma, 10);
      // QuantLib gives theta per year, and vega and rho per 1.00.
      expect(result.theta, `theta of ${label}`).toBeCloseTo(one.theta / 365, 10);
      expect(result.vega, `vega of ${label}`).toBeCloseTo(one.vega / 100, 10);
      expect(result.rho, `rho of ${label}`).toBeCloseTo(one.rho / 100, 10);
      expect(result.exerciseNow).toBe(false);
    }
  });

  test("56 options with one or two dividends, priced without a grid", SLOW, () => {
    expect(reference.dividends).toHaveLength(56);
    for (const one of reference.dividends) {
      const { volatility, rate, dividends } = one;
      const [underlying, market] = apart({ valuationDate, rate, volatility, dividends });
      const option = optionOf(one);
      const { priceAt } = methodFor(option, { ...underlying, spot }, market);
      const label = JSON.stringify(one);
      expect(Math.abs(priceAt(volatility) - one.price), label).toBeLessThan(0.00001);
      const pricer = createOptionPricer(option, underlying, market);
      expect(Math.abs(pricer.priceAt(spot) - one.price), label).toBeLessThan(0.00001);
    }
  });

  // On a futures contract, whose price has no drift: a yield as high as the rate.
  // From mathworks.com/help/fininst/cashbybls.html, read on 2026-12-30.
  test.each([
    ["call", "7.6716"],
    ["put", "1.9965"],
  ] as const)("the example in MATLAB's documentation, %s", (type, printed) => {
    const same = { strike: 90, time: 0.75, spot: 110, rate: 0.045, dividendYield: 0.045 };
    const { price } = blackScholesBinary({ ...same, type, volatility: 0.25, payout: 10 });
    expect(price.toFixed(4)).toBe(printed);
  });
});

describe("what has to hold for any of them", () => {
  test.each([
    ["by the formula", base, 12],
    ["with a dividend", stock, 8],
  ] as const)("a call and a put together always pay, %s", (_name, inputs, digits) => {
    const both = priceStrategy(
      [
        { ...call, quantity: 1 },
        { ...put, quantity: 1 },
      ],
      ...apart(inputs),
    );
    expect(both.price).toBeCloseTo(10 * discount, digits);
    expect(both.delta).toBeCloseTo(0, digits);
    expect(both.gamma).toBeCloseTo(0, digits);
    expect(both.vega).toBeCloseTo(0, digits);
    expect(both.theta).toBeCloseTo((0.04 * 10 * discount) / 365, digits);
  });

  test("ten times the payout is ten times the price and the Greeks", () => {
    for (const inputs of [base, stock]) {
      const one = priceOption(call, ...apart(inputs));
      const ten = priceOption({ ...call, payout: 100 }, ...apart(inputs));
      for (const name of ["price", ...greeks] as const) {
        expect(ten[name], name).toBeCloseTo(10 * one[name], 8);
      }
    }
  });

  test("two ordinary options with strikes close together come to the same", () => {
    // Between the strikes they pay a part, so this is close and not exact.
    const { payout, ...rest } = call;
    const plain: VanillaOption = rest;
    for (const inputs of [base, stock]) {
      const spread = priceStrategy(
        [
          { ...plain, strike: 99.5, quantity: payout },
          { ...plain, strike: 100.5, quantity: -payout },
        ],
        ...apart(inputs),
      );
      const result = priceOption(call, ...apart(inputs));
      expect(spread.price).toBeCloseTo(result.price, 3);
      for (const name of greeks) expect(spread[name], name).toBeCloseTo(result[name], 3);
    }
  });

  test("a dividend on the expiration date moves the strike", () => {
    for (const option of [call, put]) {
      const dividends = [{ exDate: "2027-01-27", amount: 5 }];
      const result = priceOption({ ...option, strike: 95 }, ...apart({ ...base, dividends }));
      const moved = priceOption(option, ...apart(base));
      for (const name of ["price", ...greeks] as const) {
        expect(result[name], name).toBeCloseTo(moved[name], 5);
      }
    }
  });
});

describe("the Greeks say what the price does", () => {
  // Each Greek against prices worked out again with one input moved both ways.
  test.each([
    ["by the formula", { ...base, dividendYield: 0.015 }],
    ["with a dividend", stock],
  ])("%s", (_name, inputs: Inputs) => {
    for (const option of [
      { ...call, strike: 95 },
      { ...put, strike: 95 },
    ]) {
      const result = priceOption(option, ...apart(inputs));
      const price = (change: Partial<Inputs>) =>
        priceOption(option, ...apart({ ...inputs, ...change })).price;
      const [up, down] = [price({ spot: 100.1 }), price({ spot: 99.9 })];
      expect((up - down) / 0.2).toBeCloseTo(result.delta, 4);
      expect((up - 2 * result.price + down) / 0.01).toBeCloseTo(result.gamma, 3);
      expect(price({ volatility: 0.305 }) - price({ volatility: 0.295 })).toBeCloseTo(
        result.vega,
        4,
      );
      expect(price({ rate: 0.045 }) - price({ rate: 0.035 })).toBeCloseTo(result.rho, 4);
      expect(
        (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
      ).toBeCloseTo(result.theta, 3);
    }
  });
});

describe("limits", () => {
  const nothing = { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, exerciseNow: false };

  test("on the expiration date it pays or it does not, and exactly at the strike the call does", () => {
    const priced = (option: BinaryOption, spot: number) =>
      priceOption(option, ...apart({ ...base, valuationDate: "2027-01-27", spot }));
    const pays = { ...nothing, price: 10 };
    const paysNothing = { ...nothing, price: 0 };
    for (const spot of [100, 100.01, 150]) {
      expect(priced(call, spot)).toEqual(pays);
      expect(priced(put, spot)).toEqual(paysNothing);
    }
    for (const spot of [50, 99.99]) {
      expect(priced(call, spot)).toEqual(paysNothing);
      expect(priced(put, spot)).toEqual(pays);
    }
  });

  test("without volatility the outcome is certain", () => {
    const still = { ...base, volatility: 0 };
    const certain = priceOption(call, ...apart(still));
    expect(certain.price).toBeCloseTo(10 * discount, 12);
    expect(certain.theta).toBeCloseTo((0.04 * certain.price) / 365, 12);
    expect(certain.rho).toBeCloseTo((-30 / 365) * (certain.price / 100), 12);
    expect(certain).toMatchObject({ delta: 0, gamma: 0, vega: 0 });
    expect(priceOption(put, ...apart(still))).toEqual({ ...nothing, price: 0 });
    // The forward price is exactly the strike.
    expect(priceOption(call, ...apart({ ...still, rate: 0 })).price).toBe(10);
    expect(priceOption(put, ...apart({ ...still, rate: 0 })).price).toBe(0);
    // With the dividend, the share ends below the strike.
    expect(priceOption(call, ...apart({ ...stock, volatility: 0 })).price).toBe(0);
    expect(priceOption(put, ...apart({ ...stock, volatility: 0 })).price).toBeCloseTo(
      10 * discount,
      12,
    );
  });

  test("far from the strike every number stays finite, and the price between 0 and the payout", () => {
    for (const type of ["call", "put"] as const) {
      for (const strike of [0.01, 1, 50, 99, 101, 200, 1e4, 1e6]) {
        for (const volatility of [1e-9, 0.001, 0.05, 1, 10]) {
          for (const expirationDate of ["2026-12-29", "2027-12-28", "2066-12-28"]) {
            const option = { ...call, type, strike, expirationDate };
            const result = priceOption(option, ...apart({ ...base, volatility }));
            const label = JSON.stringify({ type, strike, volatility, expirationDate });
            for (const name of ["price", ...greeks] as const) {
              expect(Number.isFinite(result[name]), `${name} of ${label}`).toBe(true);
            }
            expect(result.price, label).toBeGreaterThanOrEqual(0);
            expect(result.price, label).toBeLessThanOrEqual(10);
          }
        }
      }
    }
  });
});

test("in a strategy, next to an ordinary option with a volatility of its own", () => {
  const { payout: _payout, ...plain } = put;
  const [underlying, market] = apart(base);
  const result = priceStrategy(
    [
      { ...call, quantity: -2 },
      { ...plain, quantity: 1, volatility: 0.35 },
    ],
    underlying,
    market,
  );
  const binary = priceOption(call, underlying, market);
  const ordinary = priceOption(plain, { ...underlying, volatility: 0.35 }, market);
  expect(result.legs).toEqual([binary, ordinary]);
  expect(result.price).toBeCloseTo(ordinary.price - 2 * binary.price, 12);
  expect(result.vega).toBeCloseTo(ordinary.vega - 2 * binary.vega, 12);
});

test("its implied volatility is refused, as two of them can give the same price", () => {
  const [underlying, market] = apart({ ...base, spot: 95 });
  const year = { ...call, expirationDate: "2027-12-28" };
  const price = (volatility: number) =>
    priceOption(year, { ...underlying, volatility }, market).price;
  expect(price(0.0342)).toBeCloseTo(3.5, 2);
  expect(price(0.6598)).toBeCloseTo(3.5, 2);
  expect(() => solveImpliedVolatility(year, underlying, market, 3.5)).toThrow(
    "option.payout is given, but solveImpliedVolatility does not take binary options",
  );
});

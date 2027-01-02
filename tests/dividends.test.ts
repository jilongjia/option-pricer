import { describe, expect, test } from "vitest";
import { type VanillaOption, priceOption } from "../src/index.js";
import { methodFor } from "../src/method.js";
import { type Inputs, SLOW, apart } from "./helpers.js";
import reference from "./reference/dividends.json" with { type: "json" };

const put: VanillaOption = {
  type: "put",
  style: "american",
  strike: 95,
  expirationDate: "2027-01-27",
};
const call: VanillaOption = { ...put, type: "call" };
const base: Inputs = { valuationDate: "2026-12-28", spot: 100, rate: 0.04, volatility: 0.3 };
const dividend = { exDate: "2027-01-12", amount: 1 };
const stock: Inputs = { ...base, dividends: [dividend] };

const european = (option: VanillaOption): VanillaOption => ({ ...option, style: "european" });

test("112 options with one or two dividends, priced without a grid or by QuantLib", SLOW, () => {
  expect(reference.cases).toHaveLength(112);
  for (const { method, type, style, strike, expirationDate, price, ...rest } of reference.cases) {
    const option = {
      type: type as "call" | "put",
      style: style as "american" | "european",
      strike,
      expirationDate,
    };
    const inputs = { valuationDate: reference.valuationDate, spot: reference.spot, ...rest };
    const error = Math.abs(methodFor(option, ...apart(inputs)).priceAt(rest.volatility) - price);
    expect(error, JSON.stringify({ method, ...option, ...rest })).toBeLessThan(0.0002);
  }
});

test("a European call less a put is a share less its dividends and the strike", () => {
  const later = { exDate: "2027-01-20", amount: 2 };
  const inputs = { ...base, dividends: [dividend, later] };
  const worth = (amount: number, days: number) => amount * Math.exp((-0.04 * days) / 365);
  const difference =
    priceOption(european(call), ...apart(inputs)).price -
    priceOption(european(put), ...apart(inputs)).price;
  expect(difference).toBeCloseTo(100 - worth(1, 15) - worth(2, 23) - worth(95, 30), 5);
});

describe("the ex-dividend date", () => {
  const large = (exDate: string) => ({ ...base, dividends: [{ exDate, amount: 5 }] });

  test("on the expiration date, a European option is one with the strike moved by the dividend", () => {
    for (const option of [european(call), european(put)]) {
      const moved = priceOption({ ...option, strike: 100 }, ...apart(base));
      const result = priceOption(option, ...apart(large("2027-01-27")));
      expect(result.price).toBeCloseTo(moved.price, 5);
      expect(result.delta).toBeCloseTo(moved.delta, 5);
      expect(result.vega).toBeCloseTo(moved.vega, 4);
    }
  });

  test("on the expiration date, an American call is worth about one that ends the day before", () => {
    const { price } = priceOption(call, ...apart(large("2027-01-27")));
    expect(price).toBeGreaterThan(
      priceOption({ ...call, expirationDate: "2027-01-26" }, ...apart(base)).price - 0.0001,
    );
    expect(price).toBeLessThan(priceOption(call, ...apart(base)).price);
  });

  test("tomorrow, today is the last chance to exercise a call before it", () => {
    const inputs = { ...large("2026-12-29"), spot: 110 };
    expect(priceOption({ ...call, strike: 90 }, ...apart(inputs))).toMatchObject({
      price: 20,
      delta: 1,
      exerciseNow: true,
    });
    expect(priceOption({ ...put, strike: 130 }, ...apart(inputs)).exerciseNow).toBe(false);
  });

  describe("the last chance to exercise a call before it is the last day the market is open", () => {
    const exercise = (exDate: string, valuationDate: string) => {
      const inputs = { ...base, valuationDate, dividends: [{ exDate, amount: 1 }] };
      return priceOption({ ...call, strike: 80 }, ...apart(inputs)).exerciseNow;
    };

    test("on a Tuesday, that is Monday", () => {
      expect(exercise("2027-01-12", "2027-01-08")).toBe(false);
      expect(exercise("2027-01-12", "2027-01-11")).toBe(true);
      expect(exercise("2027-01-12", "2027-01-12")).toBe(false);
    });

    test("on a Monday, that is Friday", () => {
      expect(exercise("2027-01-11", "2027-01-07")).toBe(false);
      expect(exercise("2027-01-11", "2027-01-08")).toBe(true);
      expect(exercise("2027-01-11", "2027-01-11")).toBe(false);
    });

    test("on the weekend in between, the answer is as if the market were open", () => {
      expect(exercise("2027-01-11", "2027-01-09")).toBe(true);
      expect(exercise("2027-01-11", "2027-01-10")).toBe(true);
    });

    test("after a holiday, the day after the last open one can be filled in as the ex-date", () => {
      // The market is closed on Monday, 2027-01-18.
      expect(exercise("2027-01-16", "2027-01-14")).toBe(false);
      expect(exercise("2027-01-16", "2027-01-15")).toBe(true);
    });
  });

  test("today, the price has dropped already", () => {
    expect(priceOption(put, ...apart(large("2026-12-28")))).toEqual(
      priceOption(put, ...apart(base)),
    );
  });
});

test("the order of the list does not matter, nor does splitting a dividend", () => {
  const later = { exDate: "2027-01-20", amount: 2 };
  const price = (dividends: Inputs["dividends"]) =>
    priceOption(put, ...apart({ ...base, dividends })).price;
  expect(price([later, dividend])).toBe(price([dividend, later]));
  expect(price([dividend, { ...later, amount: 0.5 }, { ...later, amount: 1.5 }])).toBeCloseTo(
    price([dividend, later]),
    5,
  );
});

test("dividends that take away nearly the whole price", () => {
  const dividends = [
    { exDate: "2026-12-29", amount: 90 },
    { exDate: "2026-12-30", amount: 9 },
  ];
  const option: VanillaOption = { ...put, strike: 100, expirationDate: "2027-01-04" };
  const { price, delta } = priceOption(
    option,
    ...apart({ ...base, rate: 0, volatility: 0.01, dividends }),
  );
  expect(price).toBeCloseTo(99, 2);
  expect(delta).toBeCloseTo(-1, 2);
});

test("the Greeks say what the price does", () => {
  const result = priceOption(put, ...apart(stock));
  const price = (change: Partial<Inputs>) =>
    priceOption(put, ...apart({ ...stock, ...change })).price;
  expect((price({ spot: 100.1 }) - price({ spot: 99.9 })) / 0.2).toBeCloseTo(result.delta, 4);
  expect(price({ spot: 101 }) - 2 * result.price + price({ spot: 99 })).toBeCloseTo(
    result.gamma,
    3,
  );
  expect(price({ volatility: 0.305 }) - price({ volatility: 0.295 })).toBeCloseTo(result.vega, 4);
  expect(price({ rate: 0.045 }) - price({ rate: 0.035 })).toBeCloseTo(result.rho, 4);
  expect(
    (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
  ).toBeCloseTo(result.theta, 3);
});

test("the price runs smoothly over volatility, also where exercising before a dividend starts to pay", () => {
  const option: VanillaOption = { ...call, strike: 80, expirationDate: "2029-12-27" };
  const { priceAt } = methodFor(
    option,
    ...apart({ ...base, dividends: [{ exDate: "2028-02-01", amount: 25 }] }),
  );
  const p = Array.from({ length: 24 }, (_, k) => priceAt(0.3 + k * 0.0005));
  for (let k = 2; k < 22; k++) {
    const ripple = p[k - 2]! - 4 * p[k - 1]! + 6 * p[k]! - 4 * p[k + 1]! + p[k + 2]!;
    expect(Math.abs(ripple)).toBeLessThan(1e-5);
  }
});

test("without volatility the best day to exercise a put is right after the dividend", () => {
  const discount = Math.exp((-0.04 * 15) / 365);
  const { price, delta } = priceOption(
    { ...put, strike: 101 },
    ...apart({ ...stock, volatility: 0 }),
  );
  expect(price).toBeCloseTo(101 * discount - 100 + discount, 6);
  expect(delta).toBeCloseTo(-1, 6);
});

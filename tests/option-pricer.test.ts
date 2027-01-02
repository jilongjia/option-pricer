import { describe, expect, test } from "vitest";
import {
  type BinaryOption,
  type Market,
  type UnderlyingWithoutSpot,
  type VanillaOption,
  createOptionPricer,
  priceOption,
} from "../src/index.js";
import { methodFor } from "../src/method.js";
import { SLOW, apart } from "./helpers.js";
import quantlib from "./reference/american-quantlib.json" with { type: "json" };
import reference from "./reference/dividends.json" with { type: "json" };

const put: VanillaOption = {
  type: "put",
  style: "american",
  strike: 100,
  expirationDate: "2027-03-28",
};
const call: VanillaOption = { ...put, type: "call" };
const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };
const underlying = { volatility: 0.3 };
const stock = { volatility: 0.3, dividends: [{ exDate: "2027-02-08", amount: 1 }] };

const european = (option: VanillaOption): VanillaOption => ({ ...option, style: "european" });
const binary = (option: VanillaOption): BinaryOption => ({
  ...option,
  style: "european",
  payout: 100,
});

/** The price that the option gets by itself, without the Greeks, which take most of the time. */
function alone(
  option: VanillaOption | BinaryOption,
  inputs: UnderlyingWithoutSpot,
  spot: number,
  on = market,
) {
  return methodFor(option, { ...inputs, spot }, on).priceAt(inputs.volatility);
}

/** Every price from one end to the other. */
const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

const quarterly = (count: number, amount: number) =>
  Array.from({ length: count }, (_, i) => ({
    exDate: `${2027 + Math.floor(i / 4)}-${["02", "05", "08", "11"][i % 4]}-08`,
    amount,
  }));

describe("the prices are those that each spot price gets by itself", () => {
  test.each<[string, VanillaOption | BinaryOption, UnderlyingWithoutSpot]>([
    ["a put", put, underlying],
    ["a call, by the formula", call, underlying],
    ["a European put, by the formula", european(put), underlying],
    ["a call with a dividend", call, stock],
    ["a put with a dividend", put, stock],
    ["a European call with a dividend", european(call), stock],
    ["a European put with a dividend", european(put), stock],
    ["a binary call, by the formula", binary(call), underlying],
    ["a binary call with a dividend", binary(call), stock],
    ["a binary put with a dividend", binary(put), stock],
    [
      "a binary put on a share nearly used up by its dividends",
      binary({ ...put, expirationDate: "2027-12-28" }),
      { volatility: 0.3, dividends: quarterly(3, 15) },
    ],
    ["a put that ends tomorrow", { ...put, expirationDate: "2026-12-29" }, underlying],
    [
      "a call two days before the end, with a dividend tomorrow",
      { ...call, expirationDate: "2026-12-30" },
      { ...stock, dividends: [{ exDate: "2026-12-29", amount: 1 }] },
    ],
    ["on the last day", { ...put, expirationDate: "2026-12-28" }, underlying],
    [
      "a put over two years with eight dividends",
      { ...put, expirationDate: "2028-12-28" },
      { volatility: 0.3, dividends: quarterly(8, 1) },
    ],
    [
      "a call over two years with eight dividends",
      { ...call, expirationDate: "2028-12-28" },
      { volatility: 0.3, dividends: quarterly(8, 1) },
    ],
    [
      "a put with a dividend of a fifth of the strike",
      put,
      { ...stock, dividends: [{ exDate: "2027-02-08", amount: 20 }] },
    ],
    [
      "a put on a share nearly used up by its dividends",
      { ...put, expirationDate: "2027-12-28" },
      { volatility: 0.3, dividends: quarterly(3, 15) },
    ],
    ["a call on an index", call, { volatility: 0.15, dividendYield: 0.015 }],
    [
      "a call best exercised at a price far above the strike",
      { ...call, expirationDate: "2036-12-28" },
      { volatility: 0.05, dividendYield: 0.015 },
    ],
    [
      "a put best exercised at a price far below the strike",
      { ...put, expirationDate: "2029-12-28" },
      { volatility: 0.1, dividendYield: 0.12 },
    ],
    [
      "a call best exercised at a price far off the table",
      call,
      { volatility: 0.05, dividendYield: 0.004 },
    ],
    [
      "a call with a dividend so large that the strike is at the end of the usual table",
      { ...call, expirationDate: "2027-01-11" },
      { volatility: 0.1, dividends: [{ exDate: "2027-01-06", amount: 15 }] },
    ],
    [
      "a call with the strike at the end of even the tallest table",
      { ...call, expirationDate: "2026-12-31" },
      { volatility: 0.02, dividends: [{ exDate: "2026-12-30", amount: 9.03 }] },
    ],
    [
      "a put with more interest until expiration than the share price moves",
      { ...put, expirationDate: "2035-12-28" },
      { volatility: 0.02 },
    ],
    [
      "a call with more yield until expiration than the share price moves",
      { ...call, expirationDate: "2035-12-28" },
      { volatility: 0.02, dividendYield: 0.08 },
    ],
    ["without volatility", put, { ...stock, volatility: 0 }],
    ["at a volatility of 300%", put, { ...stock, volatility: 3 }],
  ])("%s", SLOW, (_name, option, inputs) => {
    const { priceAt } = createOptionPricer(option, inputs, market);
    const paid = (inputs.dividends ?? []).reduce((sum, { amount }) => sum + amount, 0);
    for (const spot of [
      2, 5, 10, 20, 30, 38, 46, 55, 65, 75, 85, 92, 97, 100, 101.3, 104, 110, 118, 126, 140, 160,
      190, 250, 400, 1000,
    ]) {
      if (spot <= paid) continue;
      const error = Math.abs(priceAt(spot) - alone(option, inputs, spot));
      expect(error, `at ${spot}`).toBeLessThan(0.000002);
    }
  });

  test("whatever the option is: 100 of them, drawn at random", SLOW, () => {
    for (const { option, inputs, on, spots } of drawn(100, 2026)) {
      const { priceAt } = createOptionPricer(option, inputs, on);
      for (const spot of spots) {
        const error = Math.abs(priceAt(spot) - alone(option, inputs, spot, on));
        expect(error, JSON.stringify({ spot, option, inputs, on })).toBeLessThan(0.0002);
      }
    }
  });

  test("binary options too: 40 of them", SLOW, () => {
    for (const { option, inputs, on, spots } of drawn(40, 2028)) {
      const { priceAt } = createOptionPricer(binary(option), inputs, on);
      for (const spot of spots) {
        const error = Math.abs(priceAt(spot) - alone(binary(option), inputs, spot, on));
        expect(error, JSON.stringify({ spot, option, inputs, on })).toBeLessThan(0.0002);
      }
    }
  });
});

describe("without volatility, when the share price can only move in one way", () => {
  const still = { ...underlying, volatility: 0 };
  const paying = { ...stock, volatility: 0 };
  const later = (amount: number, days: number) => amount * Math.exp((-0.04 * days) / 365);

  test("a put is exercised now or never, and worth exactly nothing from the strike up", () => {
    const { priceAt } = createOptionPricer(put, still, market);
    expect(priceAt(60)).toBeCloseTo(40, 10);
    expect(priceAt(99.99)).toBeCloseTo(0.01, 10);
    for (const spot of [100, 100.01, 101, 140]) expect(priceAt(spot)).toBe(0);
  });

  test("with a dividend, the best moment to exercise is right before or right after it", () => {
    // The ex-dividend date is a Monday, 42 days on, so the last chance before it is after 39.
    const before = 100 - later(100, 39);
    const after = later(100, 42) + later(1, 42) - 100;
    expect(createOptionPricer(call, paying, market).priceAt(100)).toBeCloseTo(before, 10);
    expect(createOptionPricer(put, paying, market).priceAt(100)).toBeCloseTo(after, 10);
  });

  test("a binary option pays if the share is at the strike or above, less its dividends", () => {
    const { priceAt } = createOptionPricer(binary(call), paying, market);
    const strike = later(100, 90) + later(1, 42);
    expect(priceAt(strike - 0.001)).toBe(0);
    expect(priceAt(strike + 0.001)).toBeCloseTo(later(100, 90), 10);
  });

  test("a European option waits until expiration", () => {
    const { priceAt } = createOptionPricer(european(put), paying, market);
    expect(priceAt(90)).toBeCloseTo(later(100, 90) + later(1, 42) - 90, 10);
    expect(priceAt(101)).toBe(0);
  });

  test("the grid gives the same at a volatility of next to nothing", SLOW, () => {
    for (const { option, inputs, on, spots } of drawn(40, 2027)) {
      const { priceAt } = createOptionPricer(option, { ...inputs, volatility: 0 }, on);
      for (const spot of [...spots, 100].filter((spot) => spot >= 1.05 * paidBy(inputs))) {
        const label = JSON.stringify({ spot, option, inputs, on });
        const nearly = alone(option, { ...inputs, volatility: 1e-7 }, spot, on);
        expect(Math.abs(priceAt(spot) - nearly), label).toBeLessThan(0.0005);
        const byItself = alone(option, { ...inputs, volatility: 0 }, spot, on);
        expect(Math.abs(priceAt(spot) - byItself), label).toBeLessThan(1e-10);
      }
    }
  });
});

describe("answers from elsewhere", () => {
  test("QuantLib, every third American option", SLOW, () => {
    for (const { price, type, strike, expirationDate, ...rest } of quantlib.cases.filter(
      (_, i) => i % 3 === 0,
    )) {
      const option = {
        type: type as "call" | "put",
        style: "american",
        strike,
        expirationDate,
      } as const;
      const { volatility, rate, dividendYield } = rest;
      const on = { valuationDate: quantlib.valuationDate, rate };
      const { priceAt } = createOptionPricer(option, { volatility, dividendYield }, on);
      const label = JSON.stringify({ ...option, volatility, rate, dividendYield });
      expect(Math.abs(priceAt(quantlib.spot) - price), label).toBeLessThan(0.001);
    }
  });

  test("112 options with one or two dividends", SLOW, () => {
    for (const { method, type, style, strike, expirationDate, price, ...rest } of reference.cases) {
      const option = {
        type: type as "call" | "put",
        style: style as "american" | "european",
        strike,
        expirationDate,
      };
      const inputs = { valuationDate: reference.valuationDate, ...rest };
      const { priceAt } = createOptionPricer(option, ...apart(inputs));
      const label = JSON.stringify({ method, ...option, ...rest });
      expect(Math.abs(priceAt(reference.spot) - price), label).toBeLessThan(0.0002);
    }
  });
});

describe("what has to hold for any option", () => {
  const large = { volatility: 0.3, dividends: quarterly(3, 15) };
  const later = "2027-12-28";

  test.each<[string, VanillaOption, UnderlyingWithoutSpot]>([
    ["a put", put, underlying],
    ["a put with a dividend", put, stock],
    ["a call with a dividend", call, stock],
    ["a put with large dividends", { ...put, expirationDate: later }, large],
    ["a European put with large dividends", european({ ...put, expirationDate: later }), large],
    ["a call with large dividends", { ...call, expirationDate: later }, large],
    [
      "a call on an index",
      { ...call, expirationDate: later },
      { volatility: 0.1, dividendYield: 0.02 },
    ],
  ])(
    "%s never gains or loses more than the share does, from 0 up",
    SLOW,
    (_name, option, inputs) => {
      const { priceAt } = createOptionPricer(option, inputs, market);
      const sign = option.type === "call" ? 1 : -1;
      const step = 2;
      const prices = range(0, 300, step).map(priceAt);
      for (let i = 1; i < prices.length; i++) {
        const gain = sign * (prices[i]! - prices[i - 1]!);
        expect(gain, `up to ${i * step}`).toBeGreaterThan(-0.0002);
        expect(gain, `up to ${i * step}`).toBeLessThan(step + 0.0002);
      }
    },
  );

  test("on a share worth nothing, a call is too, and a put pays its strike", () => {
    const discounted = 100 * Math.exp((-0.04 * 90) / 365);
    for (const inputs of [underlying, stock]) {
      expect(createOptionPricer(call, inputs, market).priceAt(0)).toBe(0);
      expect(createOptionPricer(european(call), inputs, market).priceAt(0)).toBe(0);
      expect(createOptionPricer(put, inputs, market).priceAt(0)).toBeCloseTo(100, 10);
      expect(createOptionPricer(european(put), inputs, market).priceAt(0)).toBeCloseTo(
        discounted,
        10,
      );
    }
  });

  test("a share that cannot pay its whole dividend is worth nothing afterwards", () => {
    const discounted = 100 * Math.exp((-0.04 * 90) / 365);
    expect(createOptionPricer(european(put), stock, market).priceAt(0.2)).toBeCloseTo(
      discounted,
      5,
    );
    expect(createOptionPricer(european(call), stock, market).priceAt(0.2)).toBeCloseTo(0, 5);
    // Exercising now, or right after the dividend.
    const waited = 100 * Math.exp((-0.04 * 42) / 365);
    expect(createOptionPricer(put, stock, market).priceAt(0.2)).toBeCloseTo(99.8, 5);
    expect(createOptionPricer(put, stock, market).priceAt(0.6)).toBeCloseTo(waited, 2);
  });
});

test("a spot price already filled in is not used", () => {
  const { priceAt } = createOptionPricer(put, { ...stock, spot: 80 }, market);
  expect(priceAt(100)).toBe(createOptionPricer(put, stock, market).priceAt(100));
});

test("where exercising now is best, it is exactly what that pays", () => {
  const { priceAt } = createOptionPricer(put, underlying, market);
  expect(priceOption(put, { ...underlying, spot: 70 }, market).exerciseNow).toBe(true);
  expect(priceAt(70)).toBe(30);
});

describe("something wrong", () => {
  const { priceAt } = createOptionPricer(put, underlying, market);

  test.each([
    [-1, "spot must not be below 0, but is -1."],
    [NaN, "spot must be a number, but is NaN."],
    ["90", 'spot must be a number, but is "90".'],
    [undefined, "spot is missing."],
  ])("priceAt(%s)", (spot, message) => {
    expect(() => priceAt(spot as number)).toThrow(message);
  });

  test("in the option, the underlying or the market, before any price is asked for", () => {
    const create = (option: object, inputs: object, on: object) => () =>
      createOptionPricer(option as VanillaOption, inputs as UnderlyingWithoutSpot, on as Market);
    expect(create({ ...put, strike: 0 }, underlying, market)).toThrow(
      "option.strike must be above 0, but is 0.",
    );
    expect(create(put, {}, market)).toThrow("underlying.volatility is missing.");
    expect(create(put, { volatility: 30 }, market)).toThrow("Write 30% as 0.3.");
    expect(create(put, { ...underlying, dividend: 1 }, market)).toThrow(
      "underlying.dividend is not a known field.",
    );
    expect(create(put, underlying, { ...market, rate: 4 })).toThrow("Write 4% as 0.04.");
    expect(create(put, underlying, { ...market, valuationDate: "2027-03-29" })).toThrow(
      "option.expirationDate (2027-03-28) is before market.valuationDate (2027-03-29).",
    );
  });
});

function paidBy({ dividends = [] }: UnderlyingWithoutSpot): number {
  return dividends.reduce((sum, { amount }) => sum + amount, 0);
}

/** Options of all kinds with some spot prices for each, drawn at random. */
function drawn(count: number, seed: number) {
  const random = randomFrom(seed);
  const spread = (low: number, high: number) => low * (high / low) ** random();
  const dayAfter = (days: number) =>
    new Date(Date.UTC(2026, 11, 28 + days)).toISOString().slice(0, 10);
  return Array.from({ length: count }, () => {
    const days = Math.ceil(spread(1, 1100));
    const option: VanillaOption = {
      type: random() < 0.5 ? "put" : "call",
      style: random() < 0.8 ? "american" : "european",
      strike: 100,
      expirationDate: dayAfter(days),
    };
    // Ordinary dividends, very large ones, a yield or nothing.
    const kind = random();
    const [low, high] = random() < 0.7 ? [0.05, 3] : [3, 25];
    const dividends = Array.from({ length: Math.ceil(random() * 6) }, () => ({
      exDate: dayAfter(1 + Math.floor(random() * days)),
      amount: spread(low!, high!),
    }));
    const inputs: UnderlyingWithoutSpot = {
      volatility: spread(0.05, 1.5),
      ...(kind < 0.6 ? { dividends } : kind < 0.9 ? { dividendYield: random() * 0.09 - 0.01 } : {}),
    };
    const on = { ...market, rate: random() * 0.11 - 0.01 };
    const paid = paidBy(inputs);
    const spots = [spread(1, 1500), spread(40, 250), spread(40, 250)];
    if (paid > 0) spots.push(paid * (1.05 + random()));
    return { option, inputs, on, spots: spots.filter((spot) => spot >= 1.05 * paid) };
  });
}

/** Numbers from 0 up to 1 that look random but are the same in every run (mulberry32). */
function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

import { describe, expect, test } from "vitest";
import {
  type Market,
  type StrategyLeg,
  type UnderlyingWithoutVolatility,
  type VanillaOption,
  priceOption,
  priceStrategy,
} from "../src/index.js";
import { apart } from "./helpers.js";
import american from "./reference/american-quantlib.json" with { type: "json" };
import european from "./reference/european-quantlib.json" with { type: "json" };

const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };
const share = { spot: 100 };
const volatile = { ...share, volatility: 0.3 };
const put: VanillaOption = { type: "put", style: "european", strike: 95, expiration: "2027-01-27" };
const call: VanillaOption = { ...put, type: "call" };

const greeks = ["delta", "gamma", "theta", "vega", "rho"] as const;

describe("QuantLib's prices of the legs, added up", () => {
  // Four legs with different strikes, expirations and volatilities, bought and sold.
  test.each([
    ["European", "european", european, 9],
    ["American", "american", american, 3],
  ] as const)("%s", (_name, style, reference, digits) => {
    const wanted = [
      { type: "put", strike: 90, expiration: "2027-06-28", volatility: 0.3, quantity: 1 },
      { type: "put", strike: 100, expiration: "2027-06-28", volatility: 0.1, quantity: -2 },
      { type: "call", strike: 110, expiration: "2027-12-28", volatility: 0.3, quantity: -1 },
      { type: "call", strike: 160, expiration: "2029-12-27", volatility: 0.8, quantity: 3 },
    ] as const;
    const answers = wanted.map((leg) => {
      const found = reference.cases.filter(
        (one) =>
          one.type === leg.type &&
          one.strike === leg.strike &&
          one.expiration === leg.expiration &&
          one.volatility === leg.volatility &&
          one.rate === 0.05 &&
          one.dividendYield === 0.015,
      );
      expect(found).toHaveLength(1);
      return found[0]!;
    });
    const sum = (name: "price" | (typeof greeks)[number]) =>
      wanted.reduce((total, { quantity }, i) => total + quantity * answers[i]![name], 0);

    const result = priceStrategy(
      wanted.map((leg) => ({ ...leg, style })),
      { spot: reference.spot, dividendYield: 0.015 },
      { valuationDate: reference.valuationDate, rate: 0.05 },
    );
    expect(result.price).toBeCloseTo(sum("price"), digits);
    expect(result.delta).toBeCloseTo(sum("delta"), digits);
    expect(result.gamma).toBeCloseTo(sum("gamma"), digits);
    // QuantLib gives theta per year, and vega and rho per 1.00.
    expect(result.theta).toBeCloseTo(sum("theta") / 365, digits);
    expect(result.vega).toBeCloseTo(sum("vega") / 100, digits);
    expect(result.rho).toBeCloseTo(sum("rho") / 100, digits);
  });
});

describe("combinations whose worth is known without a model", () => {
  const discount = Math.exp((-0.04 * 30) / 365);

  test("a call bought and a put sold are a share less the strike", () => {
    const result = priceStrategy(
      [
        { ...call, quantity: 1 },
        { ...put, quantity: -1 },
      ],
      volatile,
      market,
    );
    expect(result.price).toBeCloseTo(100 - 95 * discount, 12);
    expect(result.delta).toBeCloseTo(1, 12);
    expect(result.gamma).toBeCloseTo(0, 12);
    expect(result.vega).toBeCloseTo(0, 12);
  });

  test("a box pays the distance between its strikes, whatever happens", () => {
    const box = [
      { ...call, quantity: 1 },
      { ...put, quantity: -1 },
      { ...call, strike: 105, quantity: -1 },
      { ...put, strike: 105, quantity: 1 },
    ];
    const result = priceStrategy(box, volatile, market);
    expect(result.price).toBeCloseTo(10 * discount, 12);
    for (const name of ["delta", "gamma", "vega"] as const)
      expect(result[name], name).toBeCloseTo(0, 12);
    expect(result.theta).toBeCloseTo((0.04 * 10 * discount) / 365, 12);
    expect(result.rho).toBeCloseTo((-30 / 365) * 10 * discount * 0.01, 12);
  });

  // An iron condor on the expiration date: nothing between the sold strikes,
  // and never more than 5 to pay.
  test.each([
    [80, -5],
    [90, -5],
    [93, -2],
    [95, 0],
    [100, 0],
    [105, 0],
    [108, -3],
    [110, -5],
    [130, -5],
  ])("an iron condor with the share at %d on the last day is worth %d", (spot, worth) => {
    const legs = [
      { ...put, strike: 90, quantity: 1 },
      { ...put, strike: 95, quantity: -1 },
      { ...call, strike: 105, quantity: -1 },
      { ...call, strike: 110, quantity: 1 },
    ];
    const result = priceStrategy(
      legs,
      { ...volatile, spot },
      { ...market, valuationDate: "2027-01-27" },
    );
    expect(result.price).toBe(worth);
  });
});

describe("the legs", () => {
  const stock = { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
  const sold: StrategyLeg = { ...call, style: "american", quantity: -2 };
  const bought: StrategyLeg = { ...put, style: "american", quantity: 1, volatility: 0.35 };

  test("each is given as priceOption gives it, in order and for one option bought", () => {
    const { legs } = priceStrategy([sold, bought], stock, market);
    expect(legs).toEqual([
      priceOption({ ...call, style: "american" }, stock, market),
      priceOption({ ...put, style: "american" }, { ...stock, volatility: 0.35 }, market),
    ]);
  });

  test("one option bought is worth what priceOption says, and one sold the opposite", () => {
    const { exerciseNow: _, ...single } = priceOption(put, volatile, market);
    expect(priceStrategy([{ ...put, quantity: 1 }], volatile, market)).toMatchObject(single);
    const opposite = priceStrategy([{ ...put, quantity: -1 }], volatile, market);
    for (const name of ["price", ...greeks] as const)
      expect(opposite[name], name).toBe(-single[name]);
  });

  test("each says by itself whether to exercise now", () => {
    const { legs } = priceStrategy(
      [
        { ...bought, strike: 150 },
        { ...bought, quantity: -1 },
      ],
      share,
      market,
    );
    expect(legs.map(({ exerciseNow }) => exerciseNow)).toEqual([true, false]);
  });

  test("a volatility of its own goes before the one of the underlying", () => {
    const price = (leg: number | undefined, shared: number | undefined) =>
      priceStrategy(
        [{ ...put, quantity: 1, volatility: leg }],
        { ...share, volatility: shared } as UnderlyingWithoutVolatility,
        market,
      ).price;
    const expected = priceOption(put, { ...share, volatility: 0.4 }, market).price;
    expect(price(0.4, 0.2)).toBe(expected);
    expect(price(0.4, undefined)).toBe(expected);
    expect(price(undefined, 0.4)).toBe(expected);
    // 0 is a volatility too, not a missing one.
    expect(price(0, 0.4)).toBe(priceOption(put, { ...share, volatility: 0 }, market).price);
  });
});

test("the Greeks of a calendar spread say what its price does", () => {
  const legs: StrategyLeg[] = [
    { ...call, strike: 100, quantity: -1, volatility: 0.35 },
    { ...call, strike: 100, expiration: "2027-03-19", quantity: 1, volatility: 0.3 },
  ];
  const result = priceStrategy(legs, share, market);
  const price = (change: Partial<Market & typeof share>, more = 0) =>
    priceStrategy(
      legs.map((leg) => ({ ...leg, volatility: leg.volatility! + more })),
      ...apart({ ...share, ...market, ...change }),
    ).price;
  expect((price({ spot: 100.01 }) - price({ spot: 99.99 })) / 0.02).toBeCloseTo(result.delta, 6);
  expect(price({}, 0.005) - price({}, -0.005)).toBeCloseTo(result.vega, 5);
  expect(price({ rate: 0.045 }) - price({ rate: 0.035 })).toBeCloseTo(result.rho, 5);
  expect(
    (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
  ).toBeCloseTo(result.theta, 4);
});

describe("mistakes name the leg", () => {
  const leg: StrategyLeg = { ...put, quantity: 1 };
  const message = (wrong: object, underlying: object = volatile): string => {
    try {
      priceStrategy([leg, { ...leg, ...wrong }], underlying as UnderlyingWithoutVolatility, market);
    } catch (error) {
      return (error as Error).message;
    }
    return "no error";
  };

  test.each([
    [{ quantity: undefined }, "legs[1].quantity is missing."],
    [{ quantity: "2" }, 'legs[1].quantity must be a number, but is "2".'],
    [
      { quantity: 0 },
      "legs[1].quantity must not be 0. It is above 0 for options bought and below 0 for options sold.",
    ],
    [{ type: "stock" }, 'legs[1].type must be "call" or "put", but is "stock".'],
    [{ style: undefined }, "legs[1].style is missing."],
    [{ strike: -5 }, "legs[1].strike must be above 0, but is -5."],
    [
      { expiration: "2027-02-30" },
      'legs[1].expiration must be a date written as "YYYY-MM-DD", or a date and a 24-hour time written as "YYYY-MM-DD HH:MM", but is "2027-02-30".',
    ],
    [
      { expiration: "2026-12-27" },
      "legs[1].expiration (2026-12-27) is before market.valuationDate (2026-12-28).",
    ],
    [{ volatility: 30 }, "legs[1].volatility is 30, which means 3000%. Write 30% as 0.3."],
    [{ volatility: -1 }, "legs[1].volatility must not be below 0, but is -1."],
    [
      { volatilty: 0.5 },
      "legs[1].volatilty is not a known field. The fields of legs[1] are type, style, strike, expiration, payout, barrier, quantity, volatility.",
    ],
  ])("$1", (wrong, expected) => {
    expect(message(wrong)).toBe(expected);
  });

  test("the underlying's mistakes are the underlying's", () => {
    expect(message({}, { ...volatile, spot: undefined })).toBe("underlying.spot is missing.");
    expect(message({}, { ...volatile, volatility: 30 })).toBe(
      "underlying.volatility is 30, which means 3000%. Write 30% as 0.3.",
    );
    expect(message({}, { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 101 }] })).toBe(
      "underlying.dividends until legs[0].expiration add up to more than underlying.spot (100). They are cash per share.",
    );
  });

  test("a volatility that is nowhere", () => {
    expect(() => priceStrategy([{ ...leg, volatility: 0.3 }, leg], share, market)).toThrow(
      "legs[1].volatility is missing, and there is no underlying.volatility either.",
    );
  });

  test("no legs", () => {
    expect(() => priceStrategy([], volatile, market)).toThrow(
      "legs must be a list of at least one option with its quantity.",
    );
    expect(() => priceStrategy(leg as never, volatile, market)).toThrow(
      "legs must be a list of at least one option with its quantity.",
    );
    expect(() => priceStrategy(undefined as never, volatile, market)).toThrow("legs is missing.");
    expect(() => priceStrategy([undefined] as never, volatile, market)).toThrow(
      "legs[0] is missing.",
    );
  });
});

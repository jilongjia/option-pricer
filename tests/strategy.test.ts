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
const put: VanillaOption = {
  type: "put",
  style: "european",
  strike: 95,
  expirationDate: "2027-01-27",
};
const call: VanillaOption = { ...put, type: "call" };

const greeks = ["delta", "gamma", "theta", "vega", "rho"] as const;

describe("QuantLib's prices of the legs, added up", () => {
  // Four legs with different strikes, expirations and volatilities, bought and sold.
  test.each([
    ["European", "european", european, 9],
    ["American", "american", american, 3],
  ] as const)("%s", (_name, style, reference, digits) => {
    const wanted = [
      { type: "put", strike: 90, expirationDate: "2027-06-28", volatility: 0.3, quantity: 1 },
      { type: "put", strike: 100, expirationDate: "2027-06-28", volatility: 0.1, quantity: -2 },
      { type: "call", strike: 110, expirationDate: "2027-12-28", volatility: 0.3, quantity: -1 },
      { type: "call", strike: 160, expirationDate: "2029-12-27", volatility: 0.8, quantity: 3 },
    ] as const;
    const answers = wanted.map((leg) => {
      const found = reference.cases.filter(
        (one) =>
          one.type === leg.type &&
          one.strike === leg.strike &&
          one.expirationDate === leg.expirationDate &&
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

describe("shares of the underlying", () => {
  const nothing = { gamma: 0, theta: 0, vega: 0, rho: 0 };

  test.each([
    ["one", 1, 100],
    ["a hundred", 100, 10000],
    ["half a share, sold", -0.5, -50],
  ])("%s: the spot price, and a delta of 1 for each", (_name, quantity, price) => {
    // There is no option, so the volatility is not missed.
    expect(priceStrategy([{ quantity, type: "underlying" }], share, market)).toEqual({
      price,
      delta: quantity,
      ...nothing,
      legs: [{ price: 100, delta: 1, ...nothing, exerciseNow: false }],
    });
  });

  test("with a put bought and a call sold they are the strike, whatever happens", () => {
    const discount = Math.exp((-0.04 * 30) / 365);
    const result = priceStrategy(
      [
        { quantity: 1, type: "underlying" },
        { ...put, quantity: 1 },
        { ...call, quantity: -1 },
      ],
      volatile,
      market,
    );
    expect(result.price).toBeCloseTo(95 * discount, 12);
    for (const name of ["delta", "gamma", "vega"] as const)
      expect(result[name], name).toBeCloseTo(0, 12);
    expect(result.theta).toBeCloseTo((0.04 * 95 * discount) / 365, 12);
    expect(result.rho).toBeCloseTo((-30 / 365) * 95 * discount * 0.01, 12);
  });

  test("the same with a dividend until then: they are less by what it is worth", () => {
    const paying = { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
    const { price } = priceStrategy(
      [
        { quantity: 1, type: "underlying" },
        { ...put, quantity: 1 },
        { ...call, quantity: -1 },
      ],
      paying,
      market,
    );
    // The share brings the strike at the end and the dividend on the way.
    const worth = 95 * Math.exp((-0.04 * 30) / 365) + Math.exp((-0.04 * 15) / 365);
    expect(price).toBeCloseTo(worth, 5);
  });

  test.each([
    [0.01, 0.01],
    [90, 90],
    [105, 105],
    [130, 105],
  ])("a covered call with the share at %d on the last day is worth %d", (spot, worth) => {
    const legs: StrategyLeg[] = [
      { quantity: 1, type: "underlying" },
      { ...call, style: "american", strike: 105, quantity: -1 },
    ];
    const last = { ...market, valuationDate: "2027-01-27" };
    expect(priceStrategy(legs, { ...volatile, spot }, last).price).toBe(worth);
  });

  test("the options next to them are priced as without them", () => {
    const options: StrategyLeg[] = [
      { ...call, style: "american", strike: 105, quantity: -1 },
      { ...put, style: "american", quantity: 1, volatility: 0.35 },
    ];
    const paying = { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
    const without = priceStrategy(options, paying, market);
    const result = priceStrategy(
      [options[0]!, { quantity: 1, type: "underlying" }, options[1]!],
      paying,
      market,
    );
    expect(result.price).toBeCloseTo(100 + without.price, 12);
    expect(result.delta).toBeCloseTo(1 + without.delta, 12);
    for (const name of ["gamma", "theta", "vega", "rho"] as const)
      expect(result[name], name).toBe(without[name]);
    expect([result.legs[0], result.legs[2]]).toEqual(without.legs);
  });

  test("the other inputs are looked at without an option too", () => {
    const shares: StrategyLeg[] = [{ quantity: 1, type: "underlying" }];
    const given = (underlying: object, on: object) => () =>
      priceStrategy(shares, { ...share, ...underlying }, { ...market, ...on });
    expect(given({ spot: undefined }, {})).toThrow("underlying.spot is missing.");
    expect(given({ dividend: 1 }, {})).toThrow("underlying.dividend is not a known field.");
    expect(given({}, { rate: 4 })).toThrow("market.rate is 4, which means 400%.");
  });
});

test("the Greeks of a calendar spread say what its price does", () => {
  const legs = [
    { ...call, strike: 100, quantity: -1, volatility: 0.35 },
    { ...call, strike: 100, expirationDate: "2027-03-19", quantity: 1, volatility: 0.3 },
  ];
  const result = priceStrategy(legs, share, market);
  const price = (change: Partial<Market & typeof share>, more = 0) =>
    priceStrategy(
      legs.map((leg) => ({ ...leg, volatility: leg.volatility + more })),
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
      "legs[1].quantity must not be 0. It is above 0 for what is bought and below 0 for what is sold.",
    ],
    [{ type: "stock" }, 'legs[1].type must be "call", "put" or "underlying", but is "stock".'],
    [{ style: undefined }, "legs[1].style is missing."],
    [{ strike: -5 }, "legs[1].strike must be above 0, but is -5."],
    [
      { expirationDate: "2027-02-30" },
      'legs[1].expirationDate must be a date written as "YYYY-MM-DD", or a date and a 24-hour time written as "YYYY-MM-DD HH:MM", but is "2027-02-30".',
    ],
    [
      { expirationDate: "2026-12-27" },
      "legs[1].expirationDate (2026-12-27) is before market.valuationDate (2026-12-28).",
    ],
    [{ volatility: 30 }, "legs[1].volatility is 30, which means 3000%. Write 30% as 0.3."],
    [{ volatility: -1 }, "legs[1].volatility must not be below 0, but is -1."],
    [
      { volatilty: 0.5 },
      "legs[1].volatilty is not a known field. The fields of legs[1] are type, style, strike, expirationDate, payout, barrier, quantity, volatility.",
    ],
  ])("$1", (wrong, expected) => {
    expect(message(wrong)).toBe(expected);
  });

  const ofShares = "The fields of legs[1] are type, quantity.";
  test.each([
    [{ quantity: undefined }, "legs[1].quantity is missing."],
    [
      { quantity: 0 },
      "legs[1].quantity must not be 0. It is above 0 for what is bought and below 0 for what is sold.",
    ],
    [{ strike: 95 }, `legs[1].strike is not a known field. ${ofShares}`],
    [{ volatility: 0.3 }, `legs[1].volatility is not a known field. ${ofShares}`],
    [{ price: 98 }, `legs[1].price is not a known field. ${ofShares}`],
  ])("shares: $1", (wrong, expected) => {
    const shares = { quantity: 1, type: "underlying", ...wrong } as StrategyLeg;
    expect(() => priceStrategy([leg, shares], volatile, market)).toThrow(
      expect.objectContaining({ message: expected }),
    );
  });

  test("the underlying's mistakes are the underlying's", () => {
    expect(message({}, { ...volatile, spot: undefined })).toBe("underlying.spot is missing.");
    expect(message({}, { ...volatile, volatility: 30 })).toBe(
      "underlying.volatility is 30, which means 3000%. Write 30% as 0.3.",
    );
    expect(message({}, { ...volatile, dividends: [{ exDate: "2027-01-12", amount: 101 }] })).toBe(
      "underlying.dividends until legs[0].expirationDate add up to more than underlying.spot (100). They are cash per share.",
    );
  });

  test("a volatility that is nowhere", () => {
    expect(() => priceStrategy([{ ...leg, volatility: 0.3 }, leg], share, market)).toThrow(
      "legs[1].volatility is missing, and there is no underlying.volatility either.",
    );
  });

  test("no legs", () => {
    expect(() => priceStrategy([], volatile, market)).toThrow(
      "legs must be a list of at least one leg with its quantity.",
    );
    expect(() => priceStrategy(leg as never, volatile, market)).toThrow(
      "legs must be a list of at least one leg with its quantity.",
    );
    expect(() => priceStrategy(undefined as never, volatile, market)).toThrow("legs is missing.");
    expect(() => priceStrategy([undefined] as never, volatile, market)).toThrow(
      "legs[0] is missing.",
    );
  });
});

import { describe, expect, test } from "vitest";
import * as api from "../src/index.js";
import {
  type Market,
  type Underlying,
  type VanillaOption,
  priceOption,
  priceStrategy,
  solveImpliedVolatility,
} from "../src/index.js";

const option: VanillaOption = {
  type: "put",
  style: "european",
  strike: 95,
  expirationDate: "2027-01-27",
};
const underlying: Underlying = { spot: 100, volatility: 0.3 };
const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };

/** The message when something else is filled in. */
function message(changes: { option?: object; underlying?: object; market?: object }): string {
  try {
    priceOption(
      { ...option, ...changes.option },
      { ...underlying, ...changes.underlying },
      { ...market, ...changes.market },
    );
  } catch (error) {
    return (error as Error).message;
  }
  return "no error";
}

test("only these names are public", () => {
  expect(Object.keys(api).sort()).toEqual([
    "createOptionPricer",
    "createStrategyPricer",
    "priceOption",
    "priceStrategy",
    "solveImpliedVolatility",
  ]);
});

describe("something missing", () => {
  test.each(["type", "style", "strike", "expirationDate"])("option.%s", (name) => {
    expect(message({ option: { [name]: undefined } })).toBe(`option.${name} is missing.`);
  });
  test.each(["spot", "volatility"])("underlying.%s", (name) => {
    expect(message({ underlying: { [name]: undefined } })).toBe(`underlying.${name} is missing.`);
  });
  test.each(["valuationDate", "rate"])("market.%s", (name) => {
    expect(message({ market: { [name]: undefined } })).toBe(`market.${name} is missing.`);
  });
  test("null counts as missing, unless the field is optional", () => {
    const optional = "is null. It is optional, so leave it out if there is none.";
    expect(message({ underlying: { spot: null } })).toBe("underlying.spot is missing.");
    expect(message({ option: { payout: null } })).toBe(`option.payout ${optional}`);
    expect(message({ option: { barrier: null } })).toBe(`option.barrier ${optional}`);
    expect(message({ underlying: { dividends: null } })).toBe(`underlying.dividends ${optional}`);
    expect(message({ underlying: { dividendYield: null } })).toBe(
      `underlying.dividendYield ${optional}`,
    );
    const leg = { ...option, quantity: 1, volatility: null } as never;
    expect(() => priceStrategy([leg], underlying, market)).toThrow(
      `legs[0].volatility ${optional}`,
    );
  });
  test("one of the three itself", () => {
    expect(() => priceOption(undefined as never, underlying, market)).toThrow("option is missing.");
    expect(() => priceOption(option, undefined as never, market)).toThrow("underlying is missing.");
    expect(() => priceOption(option, underlying, undefined as never)).toThrow("market is missing.");
  });
});

describe("something wrong", () => {
  test("text in place of one of the three", () => {
    expect(() => priceOption("AAPL" as never, underlying, market)).toThrow(
      'option must be an object, but is "AAPL".',
    );
    expect(() => priceOption(option, "AAPL" as never, market)).toThrow(
      'underlying must be an object, but is "AAPL".',
    );
    expect(() => priceOption(option, underlying, "2026-12-28" as never)).toThrow(
      'market must be an object, but is "2026-12-28".',
    );
  });

  test.each([
    [{ option: { type: "Put" } }, 'option.type must be "call" or "put", but is "Put".'],
    [
      { option: { style: "bermudan" } },
      'option.style must be "american" or "european", but is "bermudan".',
    ],
    [{ option: { strike: 0 } }, "option.strike must be above 0, but is 0."],
    [{ option: { strike: "95" } }, 'option.strike must be a number, but is "95".'],
    [
      { option: { expirationDate: "2026-12-27" } },
      "option.expirationDate (2026-12-27) is before market.valuationDate (2026-12-28).",
    ],
    [{ option: { payout: 0 } }, "option.payout must be above 0, but is 0."],
    [{ option: { payout: "10" } }, 'option.payout must be a number, but is "10".'],
    [
      { option: { payout: 10, style: "american" } },
      'option.style is "american", but an option with a payout can only be "european".',
    ],
    [{ underlying: { spot: NaN } }, "underlying.spot must be a number, but is NaN."],
    [{ underlying: { spot: -5 } }, "underlying.spot must be above 0, but is -5."],
    [
      { underlying: { volatility: -0.3 } },
      "underlying.volatility must not be below 0, but is -0.3.",
    ],
    [
      { underlying: { volatility: 30 } },
      "underlying.volatility is 30, which means 3000%. Write 30% as 0.3.",
    ],
    [{ market: { rate: 4 } }, "market.rate is 4, which means 400%. Write 4% as 0.04."],
    [{ market: { rate: -4 } }, "market.rate is -4, which means -400%. Write -4% as -0.04."],
    [
      { underlying: { dividendYield: 1.5 } },
      "underlying.dividendYield is 1.5, which means 150%. Write 1.5% as 0.015.",
    ],
  ])("$1", (changes, expected) => {
    expect(message(changes)).toBe(expected);
  });

  test.each([
    "2027-1-27",
    "27/01/2027",
    "2027-02-30",
    "2027-13-01",
    "2027-01-27T00:00:00Z",
    "2027-01-27T16:00",
    "2027-01-27 4:00 PM",
    "2027-01-27 04:00 PM",
    "2027-01-27 9:30",
    "2027-01-27 24:00",
    "2027-01-27 16:60",
    "2027-01-27 16:00Z",
    "2027-01-27 16:00:00.000",
    "2027-01-27 16",
    "2027-01-27 ",
    "2027-02-30 16:00",
    "16:00",
    "",
    new Date("2027-01-27"),
    20270127,
  ])("the date %j", (date) => {
    const expected =
      /^(option\.expirationDate|market\.valuationDate) must be a date written as "YYYY-MM-DD", or a date and a 24-hour time written as "YYYY-MM-DD HH:MM", but is /;
    expect(message({ option: { expirationDate: date } })).toMatch(expected);
    expect(message({ market: { valuationDate: date } })).toMatch(expected);
  });

  test("an ex-dividend date with a time", () => {
    const dividends = [{ exDate: "2027-01-12 09:30", amount: 1 }];
    expect(message({ underlying: { dividends } })).toBe(
      'underlying.dividends[0].exDate must be a date written as "YYYY-MM-DD", but is "2027-01-12 09:30".',
    );
  });
});

describe("times of day", () => {
  test("only one of the two dates has one", () => {
    expect(message({ market: { valuationDate: "2026-12-28 10:00" } })).toBe(
      'market.valuationDate (2026-12-28 10:00) has a time, but option.expirationDate (2027-01-27) has none. Add the time at which the option ends, such as "2027-01-27 16:00", or leave both without one.',
    );
    expect(message({ option: { expirationDate: "2027-01-27 16:00" } })).toBe(
      'option.expirationDate (2027-01-27 16:00) has a time, but market.valuationDate (2026-12-28) has none. Add the time to value the option at, such as "2026-12-28 10:00", or leave both without one.',
    );
  });

  test("in a strategy, the message names the leg", () => {
    const legs = ["2027-01-27 16:00", "2027-01-28"].map((expirationDate) => ({
      ...option,
      quantity: 1,
      expirationDate,
    }));
    expect(() =>
      priceStrategy(legs, underlying, { ...market, valuationDate: "2026-12-28 10:00" }),
    ).toThrow("market.valuationDate (2026-12-28 10:00) has a time, but legs[1].expirationDate");
  });

  test("the option has ended earlier on the same day", () => {
    expect(
      message({
        option: { expirationDate: "2026-12-28 16:00" },
        market: { valuationDate: "2026-12-28 16:00:01" },
      }),
    ).toBe(
      "option.expirationDate (2026-12-28 16:00) is before market.valuationDate (2026-12-28 16:00:01).",
    );
  });
});

describe("a field that is not known", () => {
  const ofOption = "The fields of option are type, style, strike, expirationDate, payout, barrier.";
  const ofUnderlying = "The fields of underlying are spot, volatility, dividends, dividendYield.";
  const ofMarket = "The fields of market are valuationDate, rate.";
  test.each([
    [
      { underlying: { dividendYeild: 0.02 } },
      `underlying.dividendYeild is not a known field. ${ofUnderlying}`,
    ],
    [{ underlying: { rate: 0.04 } }, `underlying.rate is not a known field. ${ofUnderlying}`],
    [{ market: { spot: 100 } }, `market.spot is not a known field. ${ofMarket}`],
    [{ option: { dividends: [] } }, `option.dividends is not a known field. ${ofOption}`],
    [{ option: { volatility: 0.5 } }, `option.volatility is not a known field. ${ofOption}`],
    [{ option: { quantity: -1 } }, `option.quantity is not a known field. ${ofOption}`],
    // Every object has something called this, without anyone giving it.
    [{ option: { toString: 1 } }, `option.toString is not a known field. ${ofOption}`],
    [
      { underlying: { dividends: [{ exDate: "2027-01-12", amount: 1, payDate: "2027-01-20" }] } },
      "underlying.dividends[0].payDate is not a known field. The fields of underlying.dividends[0] are exDate, amount.",
    ],
  ])("$1", (changes, expected) => {
    expect(message(changes)).toBe(expected);
  });

  test("a misspelled field is named, not only the one that is then missing", () => {
    const { expirationDate, ...rest } = option;
    expect(() =>
      priceOption({ ...rest, expiry: expirationDate } as never, underlying, market),
    ).toThrow(`option.expiry is not a known field. ${ofOption}`);
  });

  test("the name that expirationDate had until 0.3.0", () => {
    const { expirationDate, ...rest } = option;
    expect(() =>
      priceOption({ ...rest, expiration: expirationDate } as never, underlying, market),
    ).toThrow(`option.expiration is not a known field. ${ofOption}`);
  });

  test("undefined counts as not given, whatever the field is called", () => {
    const more = { dividendYeild: undefined, dividends: undefined, dividendYield: undefined };
    expect(
      priceOption(
        { ...option, note: undefined, payout: undefined, barrier: undefined } as never,
        { ...underlying, ...more },
        market,
      ),
    ).toEqual(priceOption(option, underlying, market));
  });

  test("solveImpliedVolatility looks for them too", () => {
    expect(() =>
      solveImpliedVolatility({ ...option, dividends: [] } as never, underlying, market, 1.8),
    ).toThrow(ofOption);
    expect(() =>
      solveImpliedVolatility(option, { ...underlying, dividendYeild: 0.02 } as never, market, 1.8),
    ).toThrow(ofUnderlying);
    expect(() =>
      solveImpliedVolatility(option, underlying, { ...market, spot: 100 } as never, 1.8),
    ).toThrow(ofMarket);
  });

  test("the underlying and the market trading places", () => {
    expect(() => priceOption(option, market as never, underlying as never)).toThrow(
      `underlying.valuationDate is not a known field. ${ofUnderlying}`,
    );
  });
});

describe("a barrier", () => {
  const barrier = { level: 80, type: "down-and-out", monitoring: "daily", rebate: 2 };

  test.each([
    [{ level: undefined }, "option.barrier.level is missing."],
    [{ type: undefined }, "option.barrier.type is missing."],
    [{ monitoring: undefined }, "option.barrier.monitoring is missing."],
    [{ level: 0 }, "option.barrier.level must be above 0, but is 0."],
    [
      { type: "down-and-over" },
      'option.barrier.type must be "up-and-out", "up-and-in", "down-and-out" or "down-and-in", but is "down-and-over".',
    ],
    [
      { monitoring: "weekly" },
      'option.barrier.monitoring must be "continuous" or "daily", but is "weekly".',
    ],
    [{ rebate: -1 }, "option.barrier.rebate must not be below 0, but is -1."],
    [{ rebate: "2" }, 'option.barrier.rebate must be a number, but is "2".'],
    [
      { rebate: null },
      "option.barrier.rebate is null. It is optional, so leave it out if there is none.",
    ],
    [
      { strike: 80 },
      "option.barrier.strike is not a known field. The fields of option.barrier are level, type, monitoring, rebate.",
    ],
  ])("$1", (change, expected) => {
    expect(message({ option: { barrier: { ...barrier, ...change } } })).toBe(expected);
  });

  test("a number in place of it", () => {
    expect(message({ option: { barrier: 80 } })).toBe(
      "option.barrier must be an object, but is 80.",
    );
  });

  test("on an option that cannot have one", () => {
    expect(message({ option: { barrier, style: "american" } })).toBe(
      'option.style is "american", but an option with a barrier can only be "european".',
    );
    expect(message({ option: { barrier, payout: 10 } })).toBe(
      "option.payout and option.barrier are both given. Binary options with a barrier are not supported.",
    );
  });

  test("in a strategy, the message names the leg", () => {
    const leg = { ...option, quantity: 1, barrier: { ...barrier, level: -1 } } as never;
    expect(() => priceStrategy([leg], underlying, market)).toThrow(
      "legs[0].barrier.level must be above 0, but is -1.",
    );
  });
});

describe("dividends", () => {
  const within = { exDate: "2027-01-12", amount: 1 };

  test("both kinds given", () => {
    expect(message({ underlying: { dividends: [within], dividendYield: 0.01 } })).toMatch(
      "are both given. Give only one of them.",
    );
  });

  test.each([
    [
      { dividends: { exDate: "2027-01-12", amount: 1 } },
      "underlying.dividends must be a list of { exDate, amount }.",
    ],
    [{ dividends: [within, { amount: 1 }] }, "underlying.dividends[1].exDate is missing."],
    [{ dividends: [{ exDate: "2027-01-12" }] }, "underlying.dividends[0].amount is missing."],
    [
      { dividends: [{ ...within, amount: -1 }] },
      "underlying.dividends[0].amount must not be below 0, but is -1.",
    ],
  ])("$1", (change, expected) => {
    expect(message({ underlying: change })).toBe(expected);
  });

  test("more than the share price", () => {
    const dividends = [within, { exDate: "2027-01-27", amount: 100 }];
    expect(message({ underlying: { dividends } })).toBe(
      "underlying.dividends until option.expirationDate add up to more than underlying.spot (100). They are cash per share.",
    );
  });

  test("those outside the option's life change nothing", () => {
    const dividends = [
      { exDate: "2026-11-10", amount: 1 },
      { exDate: "2026-12-28", amount: 1 }, // The spot price has dropped already.
      { exDate: "2027-01-28", amount: 1 },
    ];
    expect(priceOption(option, { ...underlying, dividends }, market)).toEqual(
      priceOption(option, underlying, market),
    );
  });
});

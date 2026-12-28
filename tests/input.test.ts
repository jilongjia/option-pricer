import { describe, expect, test } from "vitest";
import * as api from "../src/index.js";
import { type Market, type VanillaOption, priceOption } from "../src/index.js";

const option: VanillaOption = { type: "put", style: "european", strike: 95, expiration: "2027-01-27" };
const market: Market = { valuationDate: "2026-12-28", spot: 100, rate: 0.04, volatility: 0.3 };

/** The message for an option or a market with something else filled in. */
function message(changes: { option?: object; market?: object }): string {
  try {
    priceOption({ ...option, ...changes.option }, { ...market, ...changes.market });
  } catch (error) {
    return (error as Error).message;
  }
  return "no error";
}

test("only these names are public", () => {
  expect(Object.keys(api).sort()).toEqual(["priceOption", "solveImpliedVolatility"]);
});

describe("something missing", () => {
  test.each(["type", "style", "strike", "expiration"])("option.%s", (name) => {
    expect(message({ option: { [name]: undefined } })).toBe(`option.${name} is missing.`);
  });
  test.each(["valuationDate", "spot", "rate", "volatility"])("market.%s", (name) => {
    expect(message({ market: { [name]: undefined } })).toBe(`market.${name} is missing.`);
  });
  test("the option or the market itself", () => {
    expect(() => priceOption(undefined as never, market)).toThrow("option is missing.");
    expect(() => priceOption(option, undefined as never)).toThrow("market is missing.");
  });
});

describe("something wrong", () => {
  test.each([
    [{ option: { type: "Put" } }, 'option.type must be "call" or "put", but is "Put".'],
    [{ option: { style: "bermudan" } }, 'option.style must be "american" or "european", but is "bermudan".'],
    [{ option: { strike: 0 } }, "option.strike must be above 0, but is 0."],
    [{ option: { strike: "95" } }, 'option.strike must be a number, but is "95".'],
    [{ option: { expiration: "2026-12-27" } }, "option.expiration (2026-12-27) is before market.valuationDate (2026-12-28)."],
    [{ market: { spot: NaN } }, "market.spot must be a number, but is NaN."],
    [{ market: { spot: -5 } }, "market.spot must be above 0, but is -5."],
    [{ market: { volatility: -0.3 } }, "market.volatility must not be below 0, but is -0.3."],
    [{ market: { volatility: 30 } }, "market.volatility is 30, which means 3000%. Write 30% as 0.3."],
    [{ market: { rate: 4 } }, "market.rate is 4, which means 400%. Write 4% as 0.04."],
    [{ market: { dividendYield: 1.5 } }, "market.dividendYield is 1.5, which means 150%. Write 1.5% as 0.015."],
  ])("%j", (changes, expected) => {
    expect(message(changes)).toBe(expected);
  });

  test.each(["2027-1-27", "27/01/2027", "2027-02-30", "2027-13-01", "2027-01-27T00:00:00Z", "", new Date("2027-01-27"), 20270127])(
    "the date %j",
    (date) => {
      expect(message({ option: { expiration: date } })).toMatch(/^option\.expiration must be a date written as "YYYY-MM-DD", but is /);
    },
  );
});

describe("dividends", () => {
  const within = { exDate: "2027-01-12", amount: 1 };

  test("both kinds given", () => {
    expect(message({ market: { dividends: [within], dividendYield: 0.01 } })).toMatch("are both given. Give only one of them.");
  });

  test.each([
    [{ dividends: { exDate: "2027-01-12", amount: 1 } }, "market.dividends must be a list of { exDate, amount }."],
    [{ dividends: [within, { amount: 1 }] }, "market.dividends[1].exDate is missing."],
    [{ dividends: [{ exDate: "2027-01-12" }] }, "market.dividends[0].amount is missing."],
    [{ dividends: [{ ...within, amount: -1 }] }, "market.dividends[0].amount must not be below 0, but is -1."],
  ])("%j", (change, expected) => {
    expect(message({ market: change })).toBe(expected);
  });

  test("those outside the option's life change nothing", () => {
    const dividends = [
      { exDate: "2026-11-10", amount: 1 },
      { exDate: "2026-12-28", amount: 1 }, // The spot price has dropped already.
      { exDate: "2027-01-28", amount: 1 },
    ];
    expect(priceOption(option, { ...market, dividends })).toEqual(priceOption(option, market));
  });
});

describe("not priced yet", () => {
  test("American options", () => {
    expect(message({ option: { style: "american" } })).toMatch("cannot be priced yet");
  });
  test.each(["2026-12-29", "2027-01-27"])("a cash dividend on %s, within the option's life", (exDate) => {
    expect(message({ market: { dividends: [{ exDate, amount: 1 }] } })).toMatch("cannot be priced yet");
  });
});

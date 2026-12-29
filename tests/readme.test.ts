import { expect, test } from "vitest";
import { type Market, type Underlying, type VanillaOption, priceOption, priceStrategy, solveImpliedVolatility } from "../src/index.js";

// The examples in README.md. When this test changes, the README has to as well.
test("the README's example", () => {
  const option: VanillaOption = { type: "put", style: "american", strike: 95, expiration: "2027-01-27" };
  const underlying: Underlying = {
    spot: 100,
    volatility: 0.3,
    dividends: [{ exDate: "2027-01-12", amount: 1 }],
  };
  const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };

  const { exerciseNow, ...numbers } = priceOption(option, underlying, market);
  const rounded = Object.fromEntries(Object.entries(numbers).map(([name, value]) => [name, value.toFixed(3)]));
  expect(rounded).toEqual({
    price: "1.624", delta: "-0.290", gamma: "0.040", theta: "-0.046", vega: "0.098", rho: "-0.022",
  });
  expect(exerciseNow).toBe(false);
  expect(solveImpliedVolatility(option, underlying, market, 1.8)?.toFixed(3)).toBe("0.318");
});

test("the README's iron condor", () => {
  const expiration = "2027-01-27";
  const result = priceStrategy(
    [
      { quantity: 1, type: "put", style: "american", strike: 90, expiration, volatility: 0.34 },
      { quantity: -1, type: "put", style: "american", strike: 95, expiration, volatility: 0.32 },
      { quantity: -1, type: "call", style: "american", strike: 105, expiration, volatility: 0.28 },
      { quantity: 1, type: "call", style: "american", strike: 110, expiration, volatility: 0.27 },
    ],
    { spot: 100, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
    { valuationDate: "2026-12-28", rate: 0.04 },
  );
  expect(result.price.toFixed(3)).toBe("-1.906");
  expect(result.theta.toFixed(3)).toBe("0.038");
  expect(result.legs[1]?.price.toFixed(3)).toBe("1.821");
});

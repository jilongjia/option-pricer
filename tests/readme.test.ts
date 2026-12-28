import { expect, test } from "vitest";
import { type Market, type VanillaOption, priceOption, solveImpliedVolatility } from "../src/index.js";

// The example in README.md. When this test changes, the README has to as well.
test("the README's example", () => {
  const option: VanillaOption = { type: "put", style: "european", strike: 4800, expiration: "2027-03-19" };
  const market: Market = { valuationDate: "2026-12-28", spot: 5000, rate: 0.04, volatility: 0.18, dividendYield: 0.015 };

  const result = priceOption(option, market);
  expect(result.price.toFixed(2)).toBe("75.82");
  expect(result.delta.toFixed(4)).toBe("-0.2769");
  expect(result.gamma.toFixed(6)).toBe("0.000788");
  expect(result.theta.toFixed(4)).toBe("-0.7716");
  expect(result.vega.toFixed(3)).toBe("7.873");
  expect(result.rho.toFixed(3)).toBe("-3.241");
  expect(result.exerciseNow).toBe(false);
  expect(solveImpliedVolatility(option, market, 85)?.toFixed(4)).toBe("0.1916");
});

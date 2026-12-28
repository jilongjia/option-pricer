import { MAX_VOLATILITY, checkNotNegative } from "../checks.js";
import type { MarketWithoutVolatility } from "../market/index.js";
import { findRoot } from "../math/index.js";
import { methodFor } from "../price.js";
import type { VanillaOption } from "../products/index.js";

/**
 * The volatility at which the option is worth `marketPrice`, as a decimal: 0.3
 * is 30%. `marketPrice` is per share. A volatility in `market` is not used.
 *
 * It gives `undefined` when no single volatility fits the price:
 * - the price is below what the option is worth without any volatility,
 * - the price is that, to within rounding, so that many volatilities fit, or
 * - the price is above what the option is worth at a volatility of 1000%.
 *
 * It is `undefined` and not `null`, because `null` counts as 0 in a sum and
 * would pass for a real answer.
 */
export function solveImpliedVolatility(
  option: VanillaOption,
  market: MarketWithoutVolatility,
  marketPrice: number,
): number | undefined {
  const { priceAt, precision } = methodFor(option, market);
  checkNotNegative("marketPrice", marketPrice);

  // What is left of a price this close to the lowest possible one is mostly
  // error, and so would the volatility be.
  const margin = precision * Math.max(market.spot, option.strike);
  const excess = (volatility: number) => priceAt(volatility) - marketPrice;
  if (excess(0) > -margin) return undefined;

  // Go up until the option costs too much. Few options get far, and very high
  // volatilities are where a grid is least exact.
  let low = 0;
  let high = 0.5;
  while (excess(high) < 0) {
    if (high === MAX_VOLATILITY) return undefined;
    low = high;
    high = Math.min(2 * high, MAX_VOLATILITY);
  }
  return findRoot(excess, low, high, precision / 100);
}

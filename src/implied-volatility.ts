import { MAX_VOLATILITY, checkNotNegative } from "./checks.js";
import type { Market } from "./market.js";
import { findRoot } from "./math/index.js";
import { methodFor } from "./method.js";
import { type VanillaOption, hasBarrier, isBinary } from "./products/index.js";
import type { UnderlyingWithoutVolatility } from "./underlying.js";

/**
 * The volatility at which the option is worth `marketPrice`, as a decimal: 0.3
 * is 30%. `marketPrice` is per share. A volatility in `underlying` is not used.
 *
 * It gives `undefined` when no single volatility fits the price:
 * - the price is below what the option is worth without any volatility,
 * - the price is that, to within rounding, so that many volatilities fit, or
 * - the price is above what the option is worth at a volatility of 1000%.
 *
 * Binary options and those with a barrier are refused: the same price often fits
 * two volatilities.
 *
 * It is `undefined` and not `null`, because `null` counts as 0 in a sum and
 * would pass for a real answer.
 */
export function solveImpliedVolatility(
  option: VanillaOption,
  underlying: UnderlyingWithoutVolatility,
  market: Market,
  marketPrice: number,
): number | undefined {
  const { priceAt, precision } = methodFor(option, underlying, market);
  if (isBinary(option)) {
    throw new TypeError(
      "option.payout is given, but solveImpliedVolatility does not take binary options, as the same price often fits two volatilities.",
    );
  }
  if (hasBarrier(option)) {
    throw new TypeError(
      "option.barrier is given, but solveImpliedVolatility does not take options with a barrier, as the same price often fits two volatilities.",
    );
  }
  checkNotNegative("marketPrice", marketPrice);

  // What is left of a price this close to the lowest possible one is mostly
  // error, and so would the volatility be.
  const margin = precision * Math.max(underlying.spot, option.strike);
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

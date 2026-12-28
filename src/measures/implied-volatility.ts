import { MAX_VOLATILITY, checkNotNegative } from "../checks.js";
import type { MarketWithoutVolatility } from "../market/index.js";
import { findRoot } from "../math/index.js";
import { valuer } from "../price.js";
import type { VanillaOption } from "../products/index.js";

/**
 * How much more than its lowest possible price an option must cost before a
 * volatility is worked out, as a share of the spot or strike price. Below it,
 * what is left of the price is rounding, and so would the answer be.
 */
const SMALLEST_MARGIN = 1e-12;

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
  const valueAt = valuer(option, market);
  checkNotNegative("marketPrice", marketPrice);

  const excess = (volatility: number) => valueAt(volatility).price - marketPrice;
  const margin = SMALLEST_MARGIN * Math.max(market.spot, option.strike);
  if (excess(0) > -margin || excess(MAX_VOLATILITY) < 0) return undefined;
  return findRoot(excess, 0, MAX_VOLATILITY);
}

import { checkNotNegative } from "./checks.js";
import type { Market } from "./market.js";
import { pricesAtAnySpot } from "./method.js";
import type { BinaryOption, VanillaOption } from "./products/index.js";
import type { UnderlyingWithoutSpot } from "./underlying.js";

/** One option, ready to be priced at many spot prices. */
export interface OptionPricer {
  /** The price of the option at this spot price, from 0 up. It is in the unit of `priceOption`. */
  readonly priceAt: (spot: number) => number;
}

/**
 * For the price of one option at many spot prices, as in a chart: the work that
 * they share is done once, here. A spot price in `underlying` is not used.
 *
 * The prices are those of `priceOption`. Two kinds of spot price are allowed on
 * top: 0, and one below what the dividends add up to. The share then pays what
 * it has, and is worth nothing afterwards.
 */
export function createOptionPricer(
  option: VanillaOption | BinaryOption,
  underlying: UnderlyingWithoutSpot,
  market: Market,
): OptionPricer {
  const pricesAt = pricesAtAnySpot(option, underlying, market);
  return {
    priceAt: (spot) => {
      checkNotNegative("spot", spot);
      return pricesAt(spot);
    },
  };
}

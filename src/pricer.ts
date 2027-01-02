import { checkNotNegative } from "./checks.js";
import { type Market, checkMarket } from "./market.js";
import { legVolatility, pricesAtAnySpot } from "./method.js";
import {
  type BarrierOption,
  type BinaryOption,
  type StrategyLeg,
  type VanillaOption,
  checkStrategy,
} from "./products/index.js";
import {
  type Underlying,
  type UnderlyingWithoutSpot,
  checkUnderlying,
  checkVolatility,
} from "./underlying.js";

/** One option, ready to be priced at many spot prices. */
export interface OptionPricer {
  /** The price that `priceOption` gives at this spot price, from 0 up. */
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
  option: VanillaOption | BinaryOption | BarrierOption,
  underlying: UnderlyingWithoutSpot,
  market: Market,
): OptionPricer {
  const pricesWith = pricesAtAnySpot(option, underlying, market);
  checkVolatility(underlying.volatility);
  const priceAt = pricesWith(underlying.volatility);
  return {
    priceAt: (spot) => {
      checkNotNegative("spot", spot);
      return priceAt(spot);
    },
  };
}

/** A strategy, ready to be priced at many spot prices. */
export interface StrategyPricer {
  /** The price that `priceStrategy` gives at this spot price, from 0 up. */
  readonly priceAt: (spot: number) => number;
}

/**
 * For the price of a strategy at many spot prices, as in a chart: what
 * `createOptionPricer` does for one option. The prices are the totals that
 * `priceStrategy` gives.
 *
 * A spot price in `underlying` is not used, and a volatility there only for the
 * options without one of their own.
 */
export function createStrategyPricer(
  legs: readonly StrategyLeg[],
  underlying: Partial<Underlying>,
  market: Market,
): StrategyPricer {
  checkStrategy(legs);
  checkUnderlying(underlying);
  checkMarket(market);
  const pricers = legs.map((leg, index) => {
    if (leg.type === "underlying") {
      return { quantity: leg.quantity, priceAt: (spot: number) => spot };
    }
    const { quantity, volatility, ...option } = leg;
    const name = `legs[${index}]`;
    const pricesWith = pricesAtAnySpot(option, underlying, market, name);
    return { quantity, priceAt: pricesWith(legVolatility(volatility, underlying, name)) };
  });
  return {
    priceAt: (spot) => {
      checkNotNegative("spot", spot);
      return pricers.reduce((sum, { quantity, priceAt }) => sum + quantity * priceAt(spot), 0);
    },
  };
}

import { DAYS_PER_YEAR } from "./dates.js";
import { type Market, checkMarket } from "./market.js";
import { type Method, legVolatility, methodFor } from "./method.js";
import {
  type BarrierOption,
  type BinaryOption,
  type StrategyLeg,
  type VanillaOption,
  checkStrategy,
} from "./products/index.js";
import {
  type Underlying,
  type UnderlyingWithoutVolatility,
  checkSpot,
  checkUnderlying,
  checkVolatility,
} from "./underlying.js";

/**
 * What an option is worth to its buyer, and how that changes: per share, or in
 * the unit of the payout for a binary option.
 */
export interface OptionResult {
  readonly price: number;
  /** Change of the price when the spot price rises by 1. */
  readonly delta: number;
  /** Change of delta when the spot price rises by 1. */
  readonly gamma: number;
  /**
   * Change of the price when one calendar day passes. With less than a day left it
   * is still the pace of a whole day, and can be more than the price.
   */
  readonly theta: number;
  /** Change of the price when volatility rises by 1 percentage point. */
  readonly vega: number;
  /** Change of the price when the rate rises by 1 percentage point. */
  readonly rho: number;
  /** Whether exercising now is worth at least as much as keeping the option. */
  readonly exerciseNow: boolean;
}

/**
 * The main way in: the price and Greeks of one option.
 *
 * The Greeks are slopes at the present point, so each is a close estimate of
 * the change it describes, not the exact change.
 */
export function priceOption(
  option: VanillaOption | BinaryOption | BarrierOption,
  underlying: Underlying,
  market: Market,
): OptionResult {
  const method = methodFor(option, underlying, market);
  checkVolatility(underlying.volatility);
  return resultAt(method, underlying.volatility);
}

/**
 * What a strategy is worth to whoever holds it, and how that changes: the sums
 * over its legs, each times its quantity. Below 0, the price is money received
 * for setting the strategy up.
 */
export interface StrategyResult extends Omit<OptionResult, "exerciseNow"> {
  /**
   * Each leg by itself, in the order given, as `priceOption` gives it: for the
   * buyer of one option, whatever the quantity is. A share has the spot price, a
   * delta of 1, and 0 and `false` for all else.
   */
  readonly legs: readonly OptionResult[];
}

/**
 * The price and Greeks of several options held together, with shares of the
 * underlying if there are any. Each option is priced by itself, with its own
 * volatility if it has one, and exercised by itself.
 */
export function priceStrategy(
  legs: readonly StrategyLeg[],
  underlying: UnderlyingWithoutVolatility,
  market: Market,
): StrategyResult {
  checkStrategy(legs);
  checkUnderlying(underlying);
  checkMarket(market);
  checkSpot(underlying.spot);
  const results = legs.map((leg, index) => {
    if (leg.type === "underlying") return oneShare(underlying.spot);
    const { quantity, volatility, ...option } = leg;
    const name = `legs[${index}]`;
    const method = methodFor(option, underlying, market, name);
    return resultAt(method, legVolatility(volatility, underlying, name));
  });

  const total = (name: Exclude<keyof OptionResult, "exerciseNow">) =>
    legs.reduce((sum, { quantity }, index) => sum + quantity * results[index]![name], 0);
  return {
    price: total("price"),
    delta: total("delta"),
    gamma: total("gamma"),
    theta: total("theta"),
    vega: total("vega"),
    rho: total("rho"),
    legs: results,
  };
}

/** One share of the underlying. Only the spot price moves what it is worth. */
function oneShare(spot: number): OptionResult {
  return { price: spot, delta: 1, gamma: 0, theta: 0, vega: 0, rho: 0, exerciseNow: false };
}

/** The method's answer in the units that users see. */
function resultAt(method: Method, volatility: number): OptionResult {
  const value = method.valueAt(volatility);
  return {
    price: value.price,
    // Adding 0 turns -0 into 0.
    delta: value.delta + 0,
    gamma: value.gamma + 0,
    theta: value.theta / DAYS_PER_YEAR + 0,
    vega: value.vega / 100 + 0,
    rho: value.rho / 100 + 0,
    exerciseNow: value.exerciseNow,
  };
}

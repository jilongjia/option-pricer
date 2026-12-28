import { DAYS_PER_YEAR, dayNumber, yearsBetween } from "./dates/index.js";
import { type Valuation, blackScholes } from "./engines/index.js";
import {
  type Market,
  type MarketWithoutVolatility,
  checkMarket,
  checkVolatility,
  dividendsWithin,
} from "./market/index.js";
import { type VanillaOption, checkVanillaOption } from "./products/index.js";

/** What an option is worth to its buyer, per share, and how that changes. */
export interface OptionResult {
  readonly price: number;
  /** Change of the price when the spot price rises by 1. */
  readonly delta: number;
  /** Change of delta when the spot price rises by 1. */
  readonly gamma: number;
  /** Change of the price when one calendar day passes. */
  readonly theta: number;
  /** Change of the price when volatility rises by 1 percentage point. */
  readonly vega: number;
  /** Change of the price when the rate rises by 1 percentage point. */
  readonly rho: number;
  /** Whether exercising now is worth at least as much as keeping the option. */
  readonly exerciseNow: boolean;
}

/**
 * The main way in: the price and Greeks of one option. It picks the method.
 *
 * The Greeks are slopes at the present point, so each is a close estimate of
 * the change it describes, not the exact change.
 */
export function priceOption(option: VanillaOption, market: Market): OptionResult {
  const valueAt = valuer(option, market);
  checkVolatility(market.volatility);
  const value = valueAt(market.volatility);
  return {
    price: value.price,
    // Adding 0 turns -0 into 0.
    delta: value.delta + 0,
    gamma: value.gamma,
    theta: value.theta / DAYS_PER_YEAR + 0,
    vega: value.vega / 100,
    rho: value.rho / 100 + 0,
    exerciseNow: false,
  };
}

/**
 * Checks the option and the market, picks the method, and gives back the
 * option's value as a function of volatility, the one input that
 * `solveImpliedVolatility` has to look for.
 */
export function valuer(
  option: VanillaOption,
  market: MarketWithoutVolatility,
): (volatility: number) => Valuation {
  checkVanillaOption(option);
  checkMarket(market);

  const valuationDay = dayNumber("market.valuationDate", market.valuationDate);
  const expirationDay = dayNumber("option.expiration", option.expiration);
  if (expirationDay < valuationDay) {
    throw new RangeError(
      `option.expiration (${option.expiration}) is before market.valuationDate (${market.valuationDate}).`,
    );
  }

  if (option.style === "american") {
    throw new Error('option.style "american" cannot be priced yet, only "european".');
  }
  if (dividendsWithin(market.dividends ?? [], valuationDay, expirationDay).length > 0) {
    throw new Error(
      "market.dividends cannot be priced yet, only market.dividendYield: a cash dividend falls within the option's life.",
    );
  }

  const inputs = {
    type: option.type,
    strike: option.strike,
    time: yearsBetween(valuationDay, expirationDay),
    spot: market.spot,
    rate: market.rate,
    dividendYield: market.dividendYield ?? 0,
  };
  return (volatility) => blackScholes({ ...inputs, volatility });
}

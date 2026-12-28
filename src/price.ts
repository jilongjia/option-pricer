import { DAYS_PER_YEAR, dayNumber, yearsBetween } from "./dates/index.js";
import {
  type FiniteDifferenceInputs,
  type Valuation,
  blackScholes,
  finiteDifferences,
} from "./engines/index.js";
import {
  type Market,
  type MarketWithoutVolatility,
  checkMarket,
  checkVolatility,
  dividendsWithin,
} from "./market/index.js";
import { vegaAndRho } from "./measures/sensitivities.js";
import { type OptionType, type VanillaOption, checkVanillaOption } from "./products/index.js";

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
  const method = methodFor(option, market);
  checkVolatility(market.volatility);
  const value = method.valueAt(market.volatility);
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

/** A way to price one option in one market, with only the volatility left open. */
export interface Method {
  readonly priceAt: (volatility: number) => number;
  readonly valueAt: (volatility: number) => Valuation & { readonly exerciseNow: boolean };
  /** How far off a price may be, as a share of the spot or strike price. */
  readonly precision: number;
}

/**
 * Checks the option and the market and picks the method: the formula where
 * there is one, because it is exact and fast, and finite differences otherwise.
 */
export function methodFor(option: VanillaOption, market: MarketWithoutVolatility): Method {
  checkVanillaOption(option);
  checkMarket(market);

  const valuationDay = dayNumber("market.valuationDate", market.valuationDate);
  const expirationDay = dayNumber("option.expiration", option.expiration);
  if (expirationDay < valuationDay) {
    throw new RangeError(
      `option.expiration (${option.expiration}) is before market.valuationDate (${market.valuationDate}).`,
    );
  }

  const dividends = dividendsWithin(market.dividends ?? [], valuationDay, expirationDay).map(
    ({ exDate, amount }) => {
      const exDay = dayNumber("market.dividends", exDate);
      return {
        time: yearsBetween(valuationDay, exDay),
        // Whoever holds the share on the day before the ex-date gets the dividend.
        lastExercise: yearsBetween(valuationDay, exDay - 1),
        amount,
      };
    },
  );
  const worthToday = dividends.reduce(
    (sum, { time, amount }) => sum + amount * Math.exp(-market.rate * time),
    0,
  );
  if (worthToday >= market.spot) {
    throw new RangeError(
      `market.dividends until option.expiration add up to more than market.spot (${market.spot}). They are cash per share.`,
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
  const american = option.style === "american";
  const earlyExercise = american && canPayToExerciseEarly({ ...inputs, dividends });

  if (inputs.time === 0 || (dividends.length === 0 && !earlyExercise)) {
    const valueAt = (volatility: number) => {
      const value = blackScholes({ ...inputs, volatility });
      // On the last day, exercising is all that is left to do.
      return { ...value, exerciseNow: american && inputs.time === 0 && value.price > 0 };
    };
    return { priceAt: (volatility) => valueAt(volatility).price, valueAt, precision: 1e-12 };
  }

  const priceOf = (moved: FiniteDifferenceInputs) => finiteDifferences(moved).price;
  const inputsAt = (volatility: number) => ({ ...inputs, volatility, earlyExercise, dividends });
  return {
    priceAt: (volatility) => priceOf(inputsAt(volatility)),
    valueAt: (volatility) => {
      const value = finiteDifferences(inputsAt(volatility));
      // Where exercising now is best, the price is what that pays, whatever
      // volatility and rate do.
      const others = value.exerciseNow
        ? { vega: 0, rho: 0 }
        : vegaAndRho(inputsAt(volatility), priceOf);
      return { ...value, ...others };
    },
    precision: 1e-6,
  };
}

/**
 * Whether an American option can be worth more than a European one.
 *
 * Exercising a call early pays the strike sooner, which costs interest, and
 * only brings the dividends in return. Exercising a put early brings in the
 * strike sooner, and gives up the dividends' push on the price. Without any
 * gain from it, waiting is always at least as good.
 */
function canPayToExerciseEarly(inputs: {
  readonly type: OptionType;
  readonly rate: number;
  readonly dividendYield: number;
  readonly dividends: readonly unknown[];
}): boolean {
  const { type, rate, dividendYield, dividends } = inputs;
  return type === "call"
    ? dividends.length > 0 || dividendYield > 0 || rate < 0
    : rate > 0 || dividendYield < 0;
}

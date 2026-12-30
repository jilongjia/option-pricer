import { dayNumber, lastWeekdayBefore, yearsBetween } from "./dates.js";
import {
  type BlackScholesInputs,
  type FiniteDifferenceInputs,
  type TimedDividend,
  type Valuation,
  blackScholes,
  blackScholesBinary,
  finiteDifferences,
  finiteDifferencesAtAnySpot,
  vegaAndRho,
} from "./engines/index.js";
import { type Market, checkMarket } from "./market.js";
import { type AnyOption, type OptionType, checkOption, isBinary } from "./products/index.js";
import {
  type Underlying,
  type UnderlyingWithoutVolatility,
  checkSpot,
  checkUnderlying,
  checkVolatility,
  dividendsWithin,
} from "./underlying.js";

/** A way to price one option, with only the volatility left open. */
export interface Method {
  readonly priceAt: (volatility: number) => number;
  readonly valueAt: (volatility: number) => Valuation & { readonly exerciseNow: boolean };
  /** How far off a price may be, as a share of the spot or strike price. */
  readonly precision: number;
}

/**
 * Checks what was filled in and picks the method. `name` is what the option is
 * called in messages.
 */
export function methodFor(
  option: AnyOption,
  underlying: UnderlyingWithoutVolatility,
  market: Market,
  name = "option",
): Method {
  const { hasFormula, ...terms } = termsOf(option, underlying, market, name);
  const { spot } = underlying;
  checkSpot(spot);
  const worthToday = terms.dividends.reduce(
    (sum, { time, amount }) => sum + amount * Math.exp(-market.rate * time),
    0,
  );
  if (worthToday >= spot) {
    throw new RangeError(
      `underlying.dividends until ${name}.expiration add up to more than underlying.spot (${spot}). They are cash per share.`,
    );
  }

  if (hasFormula) {
    const valueAt = (volatility: number) => {
      const value = byFormula({ ...terms, spot, volatility });
      // On the last day, exercising is all that is left to do.
      const lastDay = option.style === "american" && terms.time === 0;
      return { ...value, exerciseNow: lastDay && value.price > 0 };
    };
    return { priceAt: (volatility) => valueAt(volatility).price, valueAt, precision: 1e-12 };
  }

  const priceOf = (moved: FiniteDifferenceInputs) => finiteDifferences(moved).price;
  const inputsAt = (volatility: number) => ({ ...terms, spot, volatility });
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
 * The same with the spot price left open too, from 0 up. Once it gets the
 * volatility, it does the work that all spot prices share.
 */
export function pricesAtAnySpot(
  option: AnyOption,
  underlying: Partial<Underlying>,
  market: Market,
  name = "option",
): (volatility: number) => (spot: number) => number {
  const { hasFormula, ...terms } = termsOf(option, underlying, market, name);
  return (volatility) =>
    hasFormula
      ? (spot) => byFormula({ ...terms, spot, volatility }).price
      : finiteDifferencesAtAnySpot({ ...terms, volatility });
}

/** The volatility for a leg, checked: its own if it has one, or else that of the underlying. */
export function legVolatility(
  own: number | undefined,
  underlying: Partial<Underlying>,
  name: string,
): number {
  if (own !== undefined) {
    checkVolatility(own, `${name}.volatility`);
    return own;
  }
  if (underlying.volatility === undefined) {
    throw new TypeError(
      `${name}.volatility is missing, and there is no underlying.volatility either.`,
    );
  }
  checkVolatility(underlying.volatility);
  return underlying.volatility;
}

/** What was filled in, checked, as the engines take it: all but the spot price and the volatility. */
interface Terms {
  readonly type: OptionType;
  readonly strike: number;
  /** Only a binary option has one. */
  readonly payout: number | undefined;
  readonly time: number;
  readonly rate: number;
  readonly dividendYield: number;
  readonly earlyExercise: boolean;
  readonly dividends: readonly TimedDividend[];
  /** Whether there is a formula, which is exact and fast. Finite differences do the rest. */
  readonly hasFormula: boolean;
}

/** The option's value by the formula for its kind. */
function byFormula(inputs: BlackScholesInputs & Pick<Terms, "payout">): Valuation {
  const { payout } = inputs;
  return payout === undefined ? blackScholes(inputs) : blackScholesBinary({ ...inputs, payout });
}

function termsOf(
  option: AnyOption,
  underlying: Partial<Underlying>,
  market: Market,
  name: string,
): Terms {
  checkOption(option, name);
  checkUnderlying(underlying);
  checkMarket(market);

  const valuationDay = dayNumber("market.valuationDate", market.valuationDate);
  const expirationDay = dayNumber(`${name}.expiration`, option.expiration);
  if (expirationDay < valuationDay) {
    throw new RangeError(
      `${name}.expiration (${option.expiration}) is before market.valuationDate (${market.valuationDate}).`,
    );
  }

  const dividends = dividendsWithin(underlying.dividends ?? [], valuationDay, expirationDay).map(
    ({ exDate, amount }) => {
      const exDay = dayNumber("underlying.dividends", exDate);
      return {
        time: yearsBetween(valuationDay, exDay),
        // Whoever exercises before the ex-date gets the dividend, and that takes
        // an open market. On a weekend, the answer is as if it were open.
        lastExercise: yearsBetween(valuationDay, Math.max(valuationDay, lastWeekdayBefore(exDay))),
        amount,
      };
    },
  );

  const terms = {
    type: option.type,
    strike: option.strike,
    payout: isBinary(option) ? option.payout : undefined,
    time: yearsBetween(valuationDay, expirationDay),
    rate: market.rate,
    dividendYield: underlying.dividendYield ?? 0,
    dividends,
  };
  const earlyExercise = option.style === "american" && canPayToExerciseEarly(terms);
  const hasFormula = terms.time === 0 || (dividends.length === 0 && !earlyExercise);
  return { ...terms, earlyExercise, hasFormula };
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

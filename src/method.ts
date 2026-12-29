import { dayNumber, lastWeekdayBefore, yearsBetween } from "./dates/index.js";
import {
  type FiniteDifferenceInputs,
  type Valuation,
  blackScholes,
  finiteDifferences,
  vegaAndRho,
} from "./engines/index.js";
import { type Market, checkMarket } from "./market/index.js";
import { type OptionType, type VanillaOption, checkVanillaOption } from "./products/index.js";
import {
  type UnderlyingWithoutVolatility,
  checkUnderlying,
  dividendsWithin,
} from "./underlying/index.js";

/** A way to price one option, with only the volatility left open. */
export interface Method {
  readonly priceAt: (volatility: number) => number;
  readonly valueAt: (volatility: number) => Valuation & { readonly exerciseNow: boolean };
  /** How far off a price may be, as a share of the spot or strike price. */
  readonly precision: number;
}

/**
 * Checks what was filled in and picks the method: the formula where
 * there is one, because it is exact and fast, and finite differences otherwise.
 * `name` is what the option is called in messages.
 */
export function methodFor(
  option: VanillaOption,
  underlying: UnderlyingWithoutVolatility,
  market: Market,
  name = "option",
): Method {
  checkVanillaOption(option, name);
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
  const worthToday = dividends.reduce(
    (sum, { time, amount }) => sum + amount * Math.exp(-market.rate * time),
    0,
  );
  if (worthToday >= underlying.spot) {
    throw new RangeError(
      `underlying.dividends until ${name}.expiration add up to more than underlying.spot (${underlying.spot}). They are cash per share.`,
    );
  }

  const inputs = {
    type: option.type,
    strike: option.strike,
    time: yearsBetween(valuationDay, expirationDay),
    spot: underlying.spot,
    rate: market.rate,
    dividendYield: underlying.dividendYield ?? 0,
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

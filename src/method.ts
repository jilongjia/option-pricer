import { closesBetween, dayOf, lastCloseBefore, momentOf, yearsBetween } from "./dates.js";
import {
  type BlackScholesInputs,
  type FiniteDifferenceInputs,
  type KnockOutInputs,
  type TimedDividend,
  type Valuation,
  blackScholes,
  blackScholesBinary,
  finiteDifferences,
  finiteDifferencesAtAnySpot,
  knockOut,
  knockOutAtAnySpot,
  vegaAndRho,
} from "./engines/index.js";
import { type Market, checkMarket } from "./market.js";
import {
  type AnyOption,
  type Barrier,
  type OptionType,
  checkOption,
  hasBarrier,
  isBinary,
} from "./products/index.js";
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
  const terms = termsOf(option, underlying, market, name);
  const { spot } = underlying;
  checkSpot(spot);
  const worthToday = terms.dividends.reduce(
    (sum, { time, amount }) => sum + amount * Math.exp(-market.rate * time),
    0,
  );
  if (worthToday >= spot) {
    throw new RangeError(
      `underlying.dividends until ${name}.expirationDate add up to more than underlying.spot (${spot}). They are cash per share.`,
    );
  }

  const plain = plainMethod(terms, spot, option.style === "american");
  return terms.barrier ? barrierMethod(terms, terms.barrier, spot, plain) : plain;
}

/** The method for an option without a barrier. */
function plainMethod(terms: Terms, spot: number, american: boolean): Method {
  if (terms.hasFormula) {
    const valueAt = (volatility: number) => {
      const value = byFormula({ ...terms, spot, volatility });
      // At the very end, exercising is all that is left to do.
      const ends = american && terms.time === 0;
      return { ...value, exerciseNow: ends && value.price > 0 };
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
 * The method for an option with a barrier, from that for the same option without
 * one. An option that ends at the barrier is integrated. One that starts there is
 * what is left: exactly one of the two counts in the end, so both together are
 * the plain option.
 */
function barrierMethod(terms: Terms, barrier: BarrierTerms, spot: number, plain: Method): Method {
  const inputsAt = (volatility: number) => ({ ...terms, barrier, volatility });
  const endingAt = (inputs: KnockOutInputs) => knockOut(inputs, spot).price;
  const priceWith = (ending: number, volatility: number) =>
    Math.max(0, barrier.starts ? plain.priceAt(volatility) - ending : ending);
  return {
    priceAt: (volatility) => priceWith(endingAt(inputsAt(volatility)), volatility),
    valueAt: (volatility) => {
      const inputs = inputsAt(volatility);
      const ending = { ...knockOut(inputs, spot), ...vegaAndRho(inputs, endingAt) };
      const price = priceWith(ending.price, volatility);
      if (!barrier.starts) return { ...ending, price, exerciseNow: false };
      const whole = plain.valueAt(volatility);
      return {
        price,
        delta: whole.delta - ending.delta,
        gamma: whole.gamma - ending.gamma,
        theta: whole.theta - ending.theta,
        vega: whole.vega - ending.vega,
        rho: whole.rho - ending.rho,
        exerciseNow: false,
      };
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
  const terms = termsOf(option, underlying, market, name);
  const { barrier } = terms;
  return (volatility) => {
    const plain = terms.hasFormula
      ? (spot: number) => byFormula({ ...terms, spot, volatility }).price
      : finiteDifferencesAtAnySpot({ ...terms, volatility });
    if (!barrier) return plain;
    const ending = knockOutAtAnySpot({ ...terms, barrier, volatility });
    return (spot) => Math.max(0, barrier.starts ? plain(spot) - ending(spot) : ending(spot));
  };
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
  /** Only an option with a barrier has one. */
  readonly barrier: BarrierTerms | undefined;
  /**
   * Whether there is a formula, which is exact and fast, for the option without
   * its barrier. Finite differences do the rest.
   */
  readonly hasFormula: boolean;
}

/** A barrier as the engine takes it, where every option ends at it. */
type BarrierTerms = KnockOutInputs["barrier"] & {
  /** Whether the option starts at the barrier, and is what the one that ends there leaves. */
  readonly starts: boolean;
};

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

  const [valuation, expiration] = lifeOf(option, market, name);
  const dividends = dividendsWithin(underlying.dividends ?? [], valuation, expiration).map(
    ({ exDate, amount }) => {
      const drop = dayOf("underlying.dividends", exDate);
      return {
        time: yearsBetween(valuation, drop),
        // Whoever exercises before the ex-date gets the dividend, and that takes
        // an open market. After the close, the answer is as if it were open.
        lastExercise: yearsBetween(
          valuation,
          Math.max(valuation, lastCloseBefore(drop, expiration)),
        ),
        amount,
      };
    },
  );

  const terms = {
    type: option.type,
    strike: option.strike,
    payout: isBinary(option) ? option.payout : undefined,
    time: yearsBetween(valuation, expiration),
    rate: market.rate,
    dividendYield: underlying.dividendYield ?? 0,
    dividends,
    barrier: hasBarrier(option) ? barrierTerms(option.barrier, valuation, expiration) : undefined,
  };
  const earlyExercise = option.style === "american" && canPayToExerciseEarly(terms);
  const hasFormula = terms.time === 0 || (dividends.length === 0 && !earlyExercise);
  return { ...terms, earlyExercise, hasFormula };
}

/** From which moment until which the option is priced. Both have a time of day, or neither has. */
function lifeOf(
  option: AnyOption,
  market: Market,
  name: string,
): [valuation: number, expiration: number] {
  const valuation = momentOf("market.valuationDate", market.valuationDate);
  const expiration = momentOf(`${name}.expirationDate`, option.expirationDate);
  const from = `market.valuationDate (${market.valuationDate})`;
  const until = `${name}.expirationDate (${option.expirationDate})`;
  if (valuation.hasTime !== expiration.hasTime) {
    throw new TypeError(
      valuation.hasTime
        ? `${from} has a time, but ${until} has none. Add the time at which the option ends, such as "${option.expirationDate} 16:00", or leave both without one.`
        : `${until} has a time, but ${from} has none. Add the time to value the option at, such as "${market.valuationDate} 10:00", or leave both without one.`,
    );
  }
  if (expiration.at < valuation.at) throw new RangeError(`${until} is before ${from}.`);
  return [valuation.at, expiration.at];
}

/**
 * The rebate of an option that ends at the barrier is paid when it does. For one
 * that starts there it is paid at expiration if the barrier was never hit, which
 * is when the other one counts: what that pays is then less by the rebate.
 */
function barrierTerms(
  { level, type, monitoring, rebate = 0 }: Barrier,
  valuation: number,
  expiration: number,
): BarrierTerms {
  const starts = type === "up-and-in" || type === "down-and-in";
  const closes = [...closesBetween(valuation, expiration), expiration];
  return {
    level,
    side: type === "up-and-out" || type === "up-and-in" ? 1 : -1,
    checks:
      monitoring === "daily" ? closes.map((close) => yearsBetween(valuation, close)) : undefined,
    atHit: starts ? 0 : rebate,
    lessAtExpiration: starts ? rebate : 0,
    starts,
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

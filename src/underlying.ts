import {
  type Fields,
  MAX_VOLATILITY,
  checkDecimal,
  checkNotNegative,
  checkNotNull,
  checkObject,
  checkPositive,
} from "./checks.js";
import { dayOf } from "./dates.js";

/** A cash dividend of a stock or ETF. */
export interface Dividend {
  /** The ex-dividend date, not the payment date, as "YYYY-MM-DD". It never has a time. */
  readonly exDate: string;
  /** Cash per share. */
  readonly amount: number;
}

/** What the option is on, a stock, an ETF or an index, as it is on the valuation date. */
export interface Underlying {
  /** The price of the stock or ETF, or the level of the index. */
  readonly spot: number;
  /** Yearly volatility as a decimal: 0.3 is 30%. */
  readonly volatility: number;
  /**
   * Cash dividends, for a stock or ETF. The share price drops by the amount on the
   * ex-date, and the last day before it that is not a Saturday or Sunday is
   * the last chance to exercise an American option ahead of it. Dividends
   * outside the option's life are ignored, so one list serves options with
   * different expirations. With neither this nor `dividendYield`, no dividends
   * are assumed.
   */
  readonly dividends?: readonly Dividend[] | undefined;
  /** Average yearly dividend yield, continuously compounded, for an index: 0.015 is 1.5%. */
  readonly dividendYield?: number | undefined;
}

/** An underlying that may leave its volatility out. */
export type UnderlyingWithoutVolatility = Omit<Underlying, "volatility"> &
  Partial<Pick<Underlying, "volatility">>;

/** An underlying that may leave its spot price out. */
export type UnderlyingWithoutSpot = Omit<Underlying, "spot"> & Partial<Pick<Underlying, "spot">>;

const UNDERLYING_FIELDS: Fields<Underlying> = {
  spot: true,
  volatility: true,
  dividends: true,
  dividendYield: true,
};

const DIVIDEND_FIELDS: Fields<Dividend> = { exDate: true, amount: true };

/** All but the spot price and the volatility, as not every function uses both. */
export function checkUnderlying(underlying: Partial<Underlying>): void {
  checkObject("underlying", underlying, UNDERLYING_FIELDS);
  const { dividends, dividendYield } = underlying;
  checkNotNull("underlying.dividends", dividends);
  checkNotNull("underlying.dividendYield", dividendYield);
  if (dividendYield !== undefined) {
    checkDecimal("underlying.dividendYield", dividendYield, 1);
  }
  if (dividends !== undefined) {
    if (!Array.isArray(dividends)) {
      throw new TypeError("underlying.dividends must be a list of { exDate, amount }.");
    }
    dividends.forEach((dividend: Dividend, index) => {
      const name = `underlying.dividends[${index}]`;
      checkObject(name, dividend, DIVIDEND_FIELDS);
      dayOf(`${name}.exDate`, dividend.exDate);
      checkNotNegative(`${name}.amount`, dividend.amount);
    });
    if (dividends.length > 0 && dividendYield !== undefined) {
      throw new TypeError(
        "underlying.dividends and underlying.dividendYield are both given. Give only one of them.",
      );
    }
  }
}

export function checkSpot(spot: unknown): asserts spot is number {
  checkPositive("underlying.spot", spot);
}

export function checkVolatility(
  volatility: unknown,
  name = "underlying.volatility",
): asserts volatility is number {
  checkNotNegative(name, volatility);
  checkDecimal(name, volatility, MAX_VOLATILITY);
}

/**
 * The dividends that matter to an option: the share price still has to drop
 * for them, and does so no later than the expiration date. On the ex-date
 * itself the spot price has dropped already, as it does when that day starts.
 */
export function dividendsWithin(
  dividends: readonly Dividend[],
  valuation: number,
  expiration: number,
): Dividend[] {
  return dividends.filter(({ exDate, amount }) => {
    const drop = dayOf("exDate", exDate);
    return amount > 0 && drop > valuation && drop <= expiration;
  });
}

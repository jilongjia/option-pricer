import {
  MAX_VOLATILITY,
  checkDecimal,
  checkNotNegative,
  checkObject,
  checkPositive,
} from "../checks.js";
import { dayNumber } from "../dates/index.js";

/** A cash dividend of a stock. */
export interface Dividend {
  /** The ex-dividend date, not the payment date, as "YYYY-MM-DD". */
  readonly exDate: string;
  /** Cash per share. */
  readonly amount: number;
}

/** What the market looks like on the day the option is valued. */
export interface Market {
  /** The day to value the option on, as "YYYY-MM-DD". */
  readonly valuationDate: string;
  /** The price of the stock, or the level of the index. */
  readonly spot: number;
  /** Yearly risk-free rate, continuously compounded, as a decimal: 0.04 is 4%. */
  readonly rate: number;
  /** Yearly volatility as a decimal: 0.3 is 30%. */
  readonly volatility: number;
  /**
   * Cash dividends, for a stock. The share price drops by the amount on the
   * ex-date, and the day before is the last chance to exercise an American
   * option ahead of it. Dividends outside the option's life are ignored,
   * so one list serves options with different expirations. With neither this
   * nor `dividendYield`, no dividends are assumed.
   */
  readonly dividends?: readonly Dividend[] | undefined;
  /** Average yearly dividend yield, continuously compounded, for an index: 0.015 is 1.5%. */
  readonly dividendYield?: number | undefined;
}

/** The market without its volatility, which may be there but is not looked at. */
export type MarketWithoutVolatility = Omit<Market, "volatility"> &
  Partial<Pick<Market, "volatility">>;

export function checkMarket(market: MarketWithoutVolatility): void {
  checkObject("market", market);
  dayNumber("market.valuationDate", market.valuationDate);
  checkPositive("market.spot", market.spot);
  checkDecimal("market.rate", market.rate, 1);

  const { dividends, dividendYield } = market;
  if (dividendYield !== undefined) {
    checkDecimal("market.dividendYield", dividendYield, 1);
  }
  if (dividends !== undefined) {
    if (!Array.isArray(dividends)) {
      throw new TypeError("market.dividends must be a list of { exDate, amount }.");
    }
    dividends.forEach((dividend: Dividend, index) => {
      const name = `market.dividends[${index}]`;
      checkObject(name, dividend);
      dayNumber(`${name}.exDate`, dividend.exDate);
      checkNotNegative(`${name}.amount`, dividend.amount);
    });
    if (dividends.length > 0 && dividendYield !== undefined) {
      throw new TypeError(
        "market.dividends and market.dividendYield are both given. Give only one of them.",
      );
    }
  }
}

export function checkVolatility(volatility: unknown): asserts volatility is number {
  checkNotNegative("market.volatility", volatility);
  checkDecimal("market.volatility", volatility, MAX_VOLATILITY);
}

/**
 * The dividends that matter to an option: the share price still has to drop
 * for them, and does so no later than the expiration date. On the ex-date
 * itself the spot price has dropped already.
 */
export function dividendsWithin(
  dividends: readonly Dividend[],
  valuationDay: number,
  expirationDay: number,
): Dividend[] {
  return dividends.filter(({ exDate, amount }) => {
    const day = dayNumber("exDate", exDate);
    return amount > 0 && day > valuationDay && day <= expirationDay;
  });
}

import { type Fields, checkDecimal, checkObject } from "./checks.js";
import { momentOf } from "./dates.js";

/** The moment that is looked at, and what does not depend on the underlying. */
export interface Market {
  /**
   * The day to value the option on, as "YYYY-MM-DD". For the last days of an
   * option it can have a time too, as "YYYY-MM-DD HH:MM", with 24 hours to a day
   * and on the clock where the option is traded. `expirationDate` then needs one
   * as well. Seconds may follow.
   */
  readonly valuationDate: string;
  /** Yearly risk-free rate, continuously compounded, as a decimal: 0.04 is 4%. */
  readonly rate: number;
}

const MARKET_FIELDS: Fields<Market> = { valuationDate: true, rate: true };

export function checkMarket(market: Market): void {
  checkObject("market", market, MARKET_FIELDS);
  momentOf("market.valuationDate", market.valuationDate);
  checkDecimal("market.rate", market.rate, 1);
}

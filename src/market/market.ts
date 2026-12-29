import { type Fields, checkDecimal, checkObject } from "../checks.js";
import { dayNumber } from "../dates/index.js";

/** The day that is looked at, and what does not depend on the underlying. */
export interface Market {
  /** The day to value the option on, as "YYYY-MM-DD". */
  readonly valuationDate: string;
  /** Yearly risk-free rate, continuously compounded, as a decimal: 0.04 is 4%. */
  readonly rate: number;
}

const MARKET_FIELDS: Fields<Market> = { valuationDate: true, rate: true };

export function checkMarket(market: Market): void {
  checkObject("market", market, MARKET_FIELDS);
  dayNumber("market.valuationDate", market.valuationDate);
  checkDecimal("market.rate", market.rate, 1);
}

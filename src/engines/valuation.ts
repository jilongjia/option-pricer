/**
 * What every engine gives back, for the buyer of an option on one share. The
 * Greeks are plain derivatives here: per year, and per 1.00 of volatility or
 * rate. They get the units that users see in one place only, `price.ts`.
 */
export interface Valuation {
  readonly price: number;
  readonly delta: number;
  readonly gamma: number;
  /** Change of the price per year that passes. */
  readonly theta: number;
  /** Change of the price per 1.00 (100 percentage points) of volatility. */
  readonly vega: number;
  /** Change of the price per 1.00 (100 percentage points) of the rate. */
  readonly rho: number;
}

import type { Market, Underlying } from "../src/index.js";

/** The underlying and the market in one object, so that a test can move any one input. */
export interface Inputs extends Underlying, Market {}

/** The two apart again, as the functions take them. Works without a volatility too. */
export function apart<T extends Market>({
  valuationDate,
  rate,
  ...underlying
}: T): [underlying: Omit<T, keyof Market>, market: Market] {
  return [underlying, { valuationDate, rate }];
}

/**
 * For tests that price hundreds of options on a grid. They take a few seconds,
 * and on a busy computer more than the 5 that a test gets otherwise.
 */
export const SLOW = { timeout: 60_000 };

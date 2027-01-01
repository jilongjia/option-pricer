import { type Fields, checkGiven, checkNotNull, checkNumber } from "../checks.js";
import {
  type BarrierOption,
  type BinaryOption,
  OPTION_FIELDS,
  type VanillaOption,
  checkOption,
} from "./option.js";

/**
 * One leg of a strategy: an option, and how many of it are held.
 *
 * A strategy is a list of these, such as the four legs of an iron condor. There
 * is no separate function for each named strategy.
 */
export type StrategyLeg = (VanillaOption | BinaryOption | BarrierOption) & Holding;

interface Holding {
  /** How many options: above 0 for bought, below 0 for sold. */
  readonly quantity: number;
  /**
   * The volatility of this leg, as a decimal: 0.3 is 30%. Without it, the one
   * of the underlying is taken. Options with different strikes or expirations
   * usually have different volatilities.
   */
  readonly volatility?: number | undefined;
}

const LEG_FIELDS: Fields<VanillaOption & BinaryOption & BarrierOption & Holding> = {
  ...OPTION_FIELDS,
  quantity: true,
  volatility: true,
};

export function checkStrategy(legs: readonly StrategyLeg[]): void {
  checkGiven("legs", legs);
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new TypeError("legs must be a list of at least one option with its quantity.");
  }
  legs.forEach((leg: StrategyLeg, index) => {
    const name = `legs[${index}]`;
    checkOption(leg, name, LEG_FIELDS);
    checkNotNull(`${name}.volatility`, leg.volatility);
    checkNumber(`${name}.quantity`, leg.quantity);
    if (leg.quantity === 0) {
      throw new RangeError(
        `${name}.quantity must not be 0. It is above 0 for options bought and below 0 for options sold.`,
      );
    }
  });
}

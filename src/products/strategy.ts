import {
  type Fields,
  checkGiven,
  checkNotNull,
  checkNumber,
  checkObject,
  checkOneOf,
} from "../checks.js";
import {
  type BarrierOption,
  type BinaryOption,
  OPTION_FIELDS,
  type VanillaOption,
  checkOption,
} from "./option.js";

/**
 * One leg of a strategy: an option, or the underlying itself, and how many of it
 * are held.
 *
 * A strategy is a list of these, such as the four legs of an iron condor, or a
 * share and the call sold on it. There is no separate function for each named
 * strategy.
 */
export type StrategyLeg = OptionLeg | UnderlyingLeg;

type OptionLeg = (VanillaOption | BinaryOption | BarrierOption) & OptionHolding;

interface OptionHolding {
  /** How many options: above 0 for bought, below 0 for sold. */
  readonly quantity: number;
  /**
   * The volatility of this leg, as a decimal: 0.3 is 30%. Without it, the one
   * of the underlying is taken. Options with different strikes or expirations
   * usually have different volatilities.
   */
  readonly volatility?: number | undefined;
}

/**
 * Shares of the stock or ETF that the options are on, at what they are worth now.
 * Dividends received before are not part of that.
 */
interface UnderlyingLeg {
  /**
   * How many shares: above 0 for bought, below 0 for sold. Options are counted
   * per share, so one share goes with one option.
   */
  readonly quantity: number;
  /** Sets it apart from an option. Its price is the `spot` of the underlying. */
  readonly type: "underlying";
}

const OPTION_LEG_FIELDS: Fields<VanillaOption & BinaryOption & BarrierOption & OptionHolding> = {
  ...OPTION_FIELDS,
  quantity: true,
  volatility: true,
};

const UNDERLYING_LEG_FIELDS: Fields<UnderlyingLeg> = { type: true, quantity: true };

export function checkStrategy(legs: readonly StrategyLeg[]): void {
  checkGiven("legs", legs);
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new TypeError("legs must be a list of at least one leg with its quantity.");
  }
  legs.forEach((leg: StrategyLeg, index) => {
    const name = `legs[${index}]`;
    const fields = leg?.type === "underlying" ? UNDERLYING_LEG_FIELDS : OPTION_LEG_FIELDS;
    checkObject(name, leg, fields);
    checkOneOf(`${name}.type`, leg.type, ["call", "put", "underlying"]);
    if (leg.type !== "underlying") {
      checkOption(leg, name, fields);
      checkNotNull(`${name}.volatility`, leg.volatility);
    }
    checkNumber(`${name}.quantity`, leg.quantity);
    if (leg.quantity === 0) {
      throw new RangeError(
        `${name}.quantity must not be 0. It is above 0 for what is bought and below 0 for what is sold.`,
      );
    }
  });
}

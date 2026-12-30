import type { OptionType } from "./vanilla.js";

/**
 * An option that pays a fixed amount or nothing, also called a digital or
 * cash-or-nothing option. The `payout` is what sets it apart from a plain one.
 */
export interface BinaryOption {
  /** At expiration, a call pays from the strike up, and a put below the strike. */
  readonly type: OptionType;
  /** Only the share price at expiration counts. American ones are not supported. */
  readonly style: "european";
  readonly strike: number;
  /** The last day of the option, as "YYYY-MM-DD". */
  readonly expiration: string;
  /** What it pays if it does. The price is in the same unit: per contract, if this is. */
  readonly payout: number;
}

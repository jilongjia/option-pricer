import {
  type Fields,
  checkNotNull,
  checkObject,
  checkOneOf,
  checkPositive,
  show,
} from "../checks.js";
import { momentOf } from "../dates.js";
import { type Barrier, checkBarrier } from "./barrier.js";

export type OptionType = "call" | "put";

/** An American option can be exercised at any time, a European one only at expiration. */
export type OptionStyle = "american" | "european";

/** A plain call or put on one share. */
export interface VanillaOption {
  readonly type: OptionType;
  /** Options on US stocks and ETFs are American; many on indices are European. */
  readonly style: OptionStyle;
  readonly strike: number;
  /**
   * The last day of the option, as "YYYY-MM-DD". If `valuationDate` has a time,
   * this needs one too: when the option ends, such as "2027-01-27 16:00".
   */
  readonly expirationDate: string;
}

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
  /**
   * The last day of the option, as "YYYY-MM-DD". If `valuationDate` has a time,
   * this needs one too: when the option ends, such as "2027-01-27 16:00".
   */
  readonly expirationDate: string;
  /** What it pays if it does. The price is in the same unit: per contract, if this is. */
  readonly payout: number;
}

/**
 * A call or put that ends, or only starts to count, when the share price hits a
 * barrier. The `barrier` is what sets it apart from a plain one.
 */
export interface BarrierOption {
  readonly type: OptionType;
  /** American ones are not supported. */
  readonly style: "european";
  readonly strike: number;
  /**
   * The last day of the option, as "YYYY-MM-DD". If `valuationDate` has a time,
   * this needs one too: when the option ends, such as "2027-01-27 16:00".
   */
  readonly expirationDate: string;
  /** Where the barrier is, what hitting it does, and when the share price is looked at. */
  readonly barrier: Barrier;
}

/**
 * An option of any kind, inside the package. The public functions spell the
 * kinds out, so that users see which ones they take.
 */
export type AnyOption = VanillaOption | BinaryOption | BarrierOption;

/** The fields of all kinds of option together. */
export const OPTION_FIELDS: Fields<VanillaOption & BinaryOption & BarrierOption> = {
  type: true,
  style: true,
  strike: true,
  expirationDate: true,
  payout: true,
  barrier: true,
};

export function isBinary(option: AnyOption): option is BinaryOption {
  return "payout" in option && option.payout !== undefined;
}

export function hasBarrier(option: AnyOption): option is BarrierOption {
  return "barrier" in option && option.barrier !== undefined;
}

/** `name` is what the option is called in messages, and `fields` are those it may have. */
export function checkOption(
  option: AnyOption,
  name = "option",
  fields: Readonly<Record<string, true>> = OPTION_FIELDS,
): void {
  checkObject(name, option, fields);
  checkOneOf(`${name}.type`, option.type, ["call", "put"]);
  checkOneOf(`${name}.style`, option.style, ["american", "european"]);
  checkPositive(`${name}.strike`, option.strike);
  momentOf(`${name}.expirationDate`, option.expirationDate);
  if (isBinary(option)) {
    checkNotNull(`${name}.payout`, option.payout);
    checkPositive(`${name}.payout`, option.payout);
    checkEuropean(option.style, name, "a payout");
  }
  if (hasBarrier(option)) {
    checkNotNull(`${name}.barrier`, option.barrier);
    checkBarrier(`${name}.barrier`, option.barrier);
    checkEuropean(option.style, name, "a barrier");
    if (isBinary(option)) {
      throw new TypeError(
        `${name}.payout and ${name}.barrier are both given. Binary options with a barrier are not supported.`,
      );
    }
  }
}

/** The style is looked at again, as JavaScript lets through what the type rules out. */
function checkEuropean(style: OptionStyle, name: string, kind: string) {
  if (style !== "european") {
    throw new TypeError(
      `${name}.style is ${show(style)}, but an option with ${kind} can only be "european".`,
    );
  }
}

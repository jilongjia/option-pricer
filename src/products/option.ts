import {
  type Fields,
  checkNotNull,
  checkObject,
  checkOneOf,
  checkPositive,
  show,
} from "../checks.js";
import { dayNumber } from "../dates.js";

export type OptionType = "call" | "put";

/** An American option can be exercised on any day, a European one only at expiration. */
export type OptionStyle = "american" | "european";

/** A plain call or put on one share. */
export interface VanillaOption {
  readonly type: OptionType;
  /** Options on single US stocks are American; many on indices are European. */
  readonly style: OptionStyle;
  readonly strike: number;
  /** The last day of the option, as "YYYY-MM-DD". */
  readonly expiration: string;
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
  /** The last day of the option, as "YYYY-MM-DD". */
  readonly expiration: string;
  /** What it pays if it does. The price is in the same unit: per contract, if this is. */
  readonly payout: number;
}

/**
 * An option of any kind, inside the package. The public functions spell the
 * kinds out, so that users see which ones they take.
 */
export type AnyOption = VanillaOption | BinaryOption;

/** The fields of all kinds of option together. */
export const OPTION_FIELDS: Fields<VanillaOption & BinaryOption> = {
  type: true,
  style: true,
  strike: true,
  expiration: true,
  payout: true,
};

export function isBinary(option: AnyOption): option is BinaryOption {
  return "payout" in option && option.payout !== undefined;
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
  dayNumber(`${name}.expiration`, option.expiration);
  if (isBinary(option)) checkBinary(option, name);
}

/** The style is looked at again, as JavaScript lets through what the type rules out. */
function checkBinary({ style, payout }: { style: OptionStyle; payout: number }, name: string) {
  checkNotNull(`${name}.payout`, payout);
  checkPositive(`${name}.payout`, payout);
  if (style !== "european") {
    throw new TypeError(
      `${name}.style is ${show(style)}, but an option with a payout can only be "european".`,
    );
  }
}

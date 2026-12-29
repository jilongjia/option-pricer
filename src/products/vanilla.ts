import { type Fields, checkObject, checkOneOf, checkPositive } from "../checks.js";
import { dayNumber } from "../dates/index.js";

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

export const VANILLA_FIELDS: Fields<VanillaOption> = {
  type: true,
  style: true,
  strike: true,
  expiration: true,
};

/** `name` is what the option is called in messages, and `fields` are those it may have. */
export function checkVanillaOption(
  option: VanillaOption,
  name = "option",
  fields: Fields<VanillaOption> = VANILLA_FIELDS,
): void {
  checkObject(name, option, fields);
  checkOneOf(`${name}.type`, option.type, ["call", "put"]);
  checkOneOf(`${name}.style`, option.style, ["american", "european"]);
  checkPositive(`${name}.strike`, option.strike);
  dayNumber(`${name}.expiration`, option.expiration);
}

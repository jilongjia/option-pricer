import { checkObject, checkOneOf, checkPositive } from "../checks.js";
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

export function checkVanillaOption(option: VanillaOption): void {
  checkObject("option", option);
  checkOneOf("option.type", option.type, ["call", "put"]);
  checkOneOf("option.style", option.style, ["american", "european"]);
  checkPositive("option.strike", option.strike);
  dayNumber("option.expiration", option.expiration);
}

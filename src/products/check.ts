import {
  type Fields,
  checkNotNull,
  checkObject,
  checkOneOf,
  checkPositive,
  show,
} from "../checks.js";
import { dayNumber } from "../dates.js";
import type { BinaryOption } from "./binary.js";
import type { VanillaOption } from "./vanilla.js";

/** The fields of an option of any kind. */
export const OPTION_FIELDS: Fields<VanillaOption & BinaryOption> = {
  type: true,
  style: true,
  strike: true,
  expiration: true,
  payout: true,
};

export function isBinary(option: VanillaOption | BinaryOption): option is BinaryOption {
  return "payout" in option && option.payout !== undefined;
}

/** `name` is what the option is called in messages, and `fields` are those it may have. */
export function checkOption(
  option: VanillaOption | BinaryOption,
  name = "option",
  fields: Readonly<Record<string, true>> = OPTION_FIELDS,
): void {
  checkObject(name, option, fields);
  checkOneOf(`${name}.type`, option.type, ["call", "put"]);
  checkOneOf(`${name}.style`, option.style, ["american", "european"]);
  checkPositive(`${name}.strike`, option.strike);
  dayNumber(`${name}.expiration`, option.expiration);
  if (!isBinary(option)) return;

  checkNotNull(`${name}.payout`, option.payout);
  checkPositive(`${name}.payout`, option.payout);
  const style: string = option.style;
  if (style !== "european") {
    throw new TypeError(
      `${name}.style is ${show(style)}, but an option with a payout can only be "european".`,
    );
  }
}

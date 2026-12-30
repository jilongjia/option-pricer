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

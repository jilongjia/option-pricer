import {
  type Fields,
  checkNotNegative,
  checkNotNull,
  checkObject,
  checkOneOf,
  checkPositive,
} from "../checks.js";

/**
 * Where the barrier is, and what hitting it does. An "up" barrier is hit at its
 * level or above, a "down" barrier at its level or below. With "out" the option
 * ends there, and with "in" it only counts from there on.
 */
export type BarrierType = "up-and-out" | "up-and-in" | "down-and-out" | "down-and-in";

/**
 * When the share price is held against the barrier: at every moment, or at the
 * close of every weekday and when the option ends. Holidays are not known, and
 * count as days with a close. If dates have times, the close is at the time of day
 * of the expiration.
 */
export type BarrierMonitoring = "continuous" | "daily";

/** The barrier of an option, which holds from the valuation date to the expiration. */
export interface Barrier {
  /** The share price at which the barrier is. */
  readonly level: number;
  /** From which side it is hit, and whether the option then ends ("out") or starts ("in"). */
  readonly type: BarrierType;
  /**
   * When the share price is held against it: "continuous" for every moment, "daily"
   * for the close of every weekday. This changes the price, and the contract says it.
   */
  readonly monitoring: BarrierMonitoring;
  /**
   * What the holder gets if the option comes to nothing because of the barrier,
   * per share: with "out" when the barrier is hit, and with "in" at expiration,
   * if it never was. Without it, nothing.
   */
  readonly rebate?: number | undefined;
}

const BARRIER_FIELDS: Fields<Barrier> = {
  level: true,
  type: true,
  monitoring: true,
  rebate: true,
};

export function checkBarrier(name: string, barrier: Barrier): void {
  checkObject(name, barrier, BARRIER_FIELDS);
  checkPositive(`${name}.level`, barrier.level);
  checkOneOf(`${name}.type`, barrier.type, [
    "up-and-out",
    "up-and-in",
    "down-and-out",
    "down-and-in",
  ]);
  checkOneOf(`${name}.monitoring`, barrier.monitoring, ["continuous", "daily"]);
  checkNotNull(`${name}.rebate`, barrier.rebate);
  if (barrier.rebate !== undefined) checkNotNegative(`${name}.rebate`, barrier.rebate);
}

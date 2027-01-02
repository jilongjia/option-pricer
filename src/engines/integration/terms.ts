import { DAYS_PER_YEAR } from "../../dates.js";
import type { OptionType } from "../../products/index.js";
import type { Step } from "./daily-step.js";

/** A European option that ends when the share price hits a barrier. */
export interface KnockOutInputs {
  readonly type: OptionType;
  readonly strike: number;
  /** Years to expiration. */
  readonly time: number;
  /** Continuously compounded, as a decimal. */
  readonly rate: number;
  /** Continuously compounded, as a decimal. */
  readonly dividendYield: number;
  readonly volatility: number;
  /** Cash dividends, in any order, with the years until the share price drops: above 0, up to `time`. */
  readonly dividends: readonly { readonly time: number; readonly amount: number }[];
  readonly barrier: {
    readonly level: number;
    /** 1 if it is hit from below, -1 if from above. */
    readonly side: 1 | -1;
    /**
     * Years from now to each moment the price is held against it, in rising
     * order and with the expiration as the last. Without it, at every moment.
     */
    readonly checks: readonly number[] | undefined;
    /** What is paid when it is hit. */
    readonly atHit: number;
    /** What is taken off at expiration if it never was, next to what the option pays. */
    readonly lessAtExpiration: number;
  };
}

/** How far the share price is followed to each side, in standard deviations. */
export const REACH = 7;

/** The widest panel, in standard deviations and in the logarithm of the price. */
export const PANEL = 2;

/**
 * Below the first, the volatility is as good as 0. Above the second, in
 * standard deviations until expiration, more of it hardly changes anything.
 */
const SMALLEST_VOLATILITY = 1e-7;
const LARGEST_DEVIATION = 20;

/**
 * Closes are at least this far apart, in years, a little less for rounding. Only
 * the first one, and those next to a dividend, can be closer to another moment.
 */
const DAY = 0.999 / DAYS_PER_YEAR;

/** A moment at which something happens, and the time from the one before it. */
export interface Moment {
  readonly time: number;
  /** The moment before, or 0 for today, and the years since then. */
  readonly before: number;
  readonly step: number;
  /** The standard deviation of the logarithm of the price over that time. */
  readonly spread: number;
  /** By how much the distance to the barrier grows over that time, on average. */
  readonly drift: number;
  readonly discount: number;
  /** The dividend by which the share price drops, or 0. */
  readonly drop: number;
  /** Whether the price is held against the barrier after that. */
  readonly checked: boolean;
  /**
   * The price right after the moment before, or today, below which it is certain
   * how the option ends, and when that comes out. See `endAfter`.
   */
  readonly floor: number;
  readonly end: number;
}

export interface KnockOutTerms extends KnockOutInputs {
  readonly moments: readonly Moment[];
  /** Width of the panels that checks share, counted from the barrier: see `isShared`. */
  readonly width: number;
  /** How one such check follows from the next, by the time between them. */
  readonly steps: Map<number, Step>;
}

export function termsOf(inputs: KnockOutInputs): KnockOutTerms {
  const { time, rate, dividendYield, dividends, barrier } = inputs;
  const volatility = Math.min(
    Math.max(inputs.volatility, SMALLEST_VOLATILITY),
    LARGEST_DEVIATION / Math.sqrt(time),
  );
  const checks = new Set(barrier.checks);
  const times = new Set([...checks, ...dividends.map((dividend) => dividend.time), time]);
  const growth = rate - dividendYield;
  const pace = -barrier.side * (growth - (volatility * volatility) / 2);
  let before = 0;
  const moments = [...times]
    .sort((a, b) => a - b)
    .map((moment): Moment => {
      const previous = before;
      before = moment;
      const step = moment - previous;
      return {
        time: moment,
        before: previous,
        step,
        spread: volatility * Math.sqrt(step),
        drift: pace * step,
        discount: Math.exp(-rate * step),
        drop: dropAt(dividends, moment),
        checked: barrier.checks === undefined || checks.has(moment),
        ...endAfter(inputs, volatility, previous),
      };
    });
  const spreads = moments.filter(({ step }) => step >= DAY).map(({ spread }) => spread);
  const width = PANEL * Math.min(1, ...spreads);
  return { ...inputs, volatility, moments, width, steps: new Map() };
}

/**
 * Whether the panels at a moment can be those that the checks share: at a check
 * without a dividend, with at least a day to the moments before and after it. A
 * shorter time needs panels of its own, as narrow as the price moves little in it.
 */
export function isShared({ moments, barrier }: KnockOutTerms, index: number): boolean {
  const { checked, drop, step } = moments[index]!;
  const next = moments[index + 1];
  return (
    barrier.checks !== undefined &&
    checked &&
    drop === 0 &&
    step >= DAY &&
    next !== undefined &&
    next.step >= DAY
  );
}

/**
 * Below some price it is certain how the option ends. With a barrier above, either
 * the next dividend takes all that is left of the share, or no dividend comes and
 * the price stays below the strike and the barrier. With a barrier below, the next
 * check finds it hit.
 */
function endAfter(
  inputs: KnockOutInputs,
  volatility: number,
  now: number,
): { readonly floor: number; readonly end: number } {
  const { strike, time, rate, dividendYield, dividends, barrier } = inputs;
  const ends =
    barrier.side > 0 ? dividends.map((dividend) => dividend.time) : (barrier.checks ?? []);
  const end = ends.reduce((first, one) => (one > now ? Math.min(first, one) : first), time);
  const turn =
    barrier.side > 0
      ? Math.min(strike, barrier.level, dropAt(dividends, end) || Infinity)
      : barrier.level;
  const years = end - now;
  return { floor: turn * Math.exp((dividendYield - rate) * years - away(volatility, years)), end };
}

/** The dividends at a moment, added up. */
function dropAt(dividends: KnockOutInputs["dividends"], moment: number): number {
  return dividends.reduce((sum, { time, amount }) => sum + (time === moment ? amount : 0), 0);
}

/** How far the price can get from its forward price in this time, in logarithms. */
export function away(volatility: number, time: number): number {
  return REACH * volatility * Math.sqrt(time) + (volatility * volatility * time) / 2;
}

export function isHit({ level, side }: KnockOutInputs["barrier"], price: number): boolean {
  return side > 0 ? price >= level : price <= level;
}

export function payoff({ type, strike }: KnockOutInputs, price: number): number {
  return Math.max(0, type === "call" ? price - strike : strike - price);
}

/** How far a price is from the barrier in logarithms, above 0 where it has not been hit. */
export function distanceOf({ barrier }: KnockOutInputs, price: number): number {
  return -barrier.side * Math.log(price / barrier.level);
}

export function priceOf({ barrier }: KnockOutInputs, distance: number): number {
  return barrier.level * Math.exp(-barrier.side * distance);
}

/** The distance at which the price is just at the barrier once the dividend is off. */
export function edgeOf({ barrier }: KnockOutInputs, { drop }: Moment): number {
  return -barrier.side * Math.log1p(drop / barrier.level);
}

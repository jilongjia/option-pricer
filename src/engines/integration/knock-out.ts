import { type Values, farBelow, pointsFrom, readAt } from "./march.js";
import { type KnockOutInputs, REACH, distanceOf, isHit, payoff, termsOf } from "./terms.js";

export type { KnockOutInputs } from "./terms.js";

/** What the integration gives directly. Vega and rho take more passes with an input moved. */
export interface KnockOutValuation {
  readonly price: number;
  readonly delta: number;
  readonly gamma: number;
  /** Change of the price per year that passes. */
  readonly theta: number;
}

/**
 * The value for one spot price.
 *
 * It goes back from the expiration to today, from one moment at which something
 * happens to the one before: a check of the barrier, or a dividend. What the
 * option is worth at a moment is an average of what it is worth at the next one,
 * over where the share price may be then. That is a normal distribution in the
 * logarithm of the price, so one step goes all the way, and nothing is lost on
 * the time between. Finite differences would need many small steps for each day.
 */
export function knockOut(inputs: KnockOutInputs, spot: number): KnockOutValuation {
  const { rate, dividendYield, barrier } = inputs;
  if (isHit(barrier, spot)) return { price: barrier.atHit, delta: 0, gamma: 0, theta: 0 };
  const growth = rate - dividendYield;
  if (isCertain(inputs)) {
    const move = 1e-6 * spot;
    const price = certain(inputs, spot);
    const delta = (certain(inputs, spot + move) - certain(inputs, spot - move)) / (2 * move);
    const theta = inputs.time > 0 ? rate * price - growth * spot * delta : 0;
    return { price, delta, gamma: 0, theta };
  }

  const terms = termsOf(inputs);
  const distance = distanceOf(terms, spot);
  const points = pointsFrom(terms, distance, distance);
  const { value, slope, curvature } = readAt(terms, 0, spot, points);
  // By the logarithm of the price, in place of the distance to the barrier.
  const rise = -barrier.side * slope;
  const bend = curvature - rise;
  return {
    price: value,
    delta: rise / spot,
    gamma: bend / (spot * spot),
    theta: rate * value - growth * rise - (terms.volatility ** 2 / 2) * bend,
  };
}

/**
 * The price for any number of spot prices, from 0 up. They are taken together in
 * ranges, and the work that a range shares is done when the first price in it is
 * asked for. Most charts fit in one or two.
 */
export function knockOutAtAnySpot(inputs: KnockOutInputs): (spot: number) => number {
  const { barrier } = inputs;
  if (isCertain(inputs)) {
    return (spot) => (isHit(barrier, spot) ? barrier.atHit : certain(inputs, spot));
  }
  const terms = termsOf(inputs);
  const width = 2 * REACH * terms.volatility * Math.sqrt(inputs.time);
  const ranges = new Map<number, readonly Values[]>();
  return (spot) => {
    if (isHit(barrier, spot)) return barrier.atHit;
    if (spot === 0) return farBelow(terms, 0, 0).value;
    const range = Math.floor(distanceOf(terms, spot) / width);
    let points = ranges.get(range);
    if (!points) {
      points = pointsFrom(terms, range * width, (range + 1) * width);
      ranges.set(range, points);
    }
    return readAt(terms, 0, spot, points).value;
  };
}

/** Whether the share price can only move in one way until the expiration, or not at all. */
function isCertain({ volatility, time }: KnockOutInputs): boolean {
  return volatility <= 0 || time === 0;
}

/** The value if the share price moves in the one way that is certain. */
function certain(inputs: KnockOutInputs, spot: number): number {
  const { rate, dividendYield, barrier } = inputs;
  const growth = rate - dividendYield;
  let price = spot;
  let now = 0;
  for (const { time, drop, checked } of termsOf(inputs).moments) {
    const grown = price * Math.exp(growth * (time - now));
    if (!barrier.checks && price > 0 && isHit(barrier, grown)) {
      return barrier.atHit * Math.exp(-rate * (now + Math.log(barrier.level / price) / growth));
    }
    price = Math.max(0, grown - drop);
    now = time;
    if (checked && isHit(barrier, price)) return barrier.atHit * Math.exp(-rate * time);
  }
  return (payoff(inputs, price) - barrier.lessAtExpiration) * Math.exp(-rate * now);
}

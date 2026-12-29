import type { OptionType } from "../../products/index.js";
import { type Grid, cellOf, pointsOf, readAt } from "./grid.js";
import { march } from "./march.js";

export interface FiniteDifferenceInputs {
  readonly type: OptionType;
  readonly strike: number;
  /** Years to expiration, above 0. */
  readonly time: number;
  readonly spot: number;
  /** Continuously compounded, as a decimal. */
  readonly rate: number;
  /** Continuously compounded, as a decimal. */
  readonly dividendYield: number;
  readonly volatility: number;
  /** Whether the option can be exercised before expiration. */
  readonly earlyExercise: boolean;
  /** Cash dividends, in any order. */
  readonly dividends: readonly TimedDividend[];
}

export interface TimedDividend {
  /** Years from now until the share price drops: above 0, and no more than `time`. */
  readonly time: number;
  /** Years from now until the last chance to exercise before that: from 0 up to `time`. */
  readonly lastExercise: number;
  readonly amount: number;
}

/** What the grid gives directly. Vega and rho take more passes with an input moved. */
export interface GridValuation {
  readonly price: number;
  readonly delta: number;
  readonly gamma: number;
  /** Change of the price per year that passes. */
  readonly theta: number;
  readonly exerciseNow: boolean;
}

export interface Resolution {
  /** Spaces between grid points, over the whole width of the grid. Even. */
  readonly spaces: number;
  /** Time steps. Even. */
  readonly steps: number;
}

export const RESOLUTION: Resolution = { spaces: 1200, steps: 120 };

/** Time steps between two dividends, however close they are. */
const FEWEST_STEPS = 10;

/** How far the grid reaches to each side, in standard deviations. */
const REACH = 6;

/**
 * Standard deviations until expiration between which the grid is exact enough.
 * Outside them the price hardly changes any more: the outcome is certain, or a
 * call is worth the whole share and a put its whole strike.
 */
const SMALLEST_DEVIATION = 1e-5;
const LARGEST_DEVIATION = 10;

/**
 * Prices an option step by step, from expiration back to today, for a whole
 * grid of share prices at once. At every step an American option is worth at
 * least what exercising pays. On an ex-dividend date a share price turns into
 * that price less the dividend.
 *
 * The error shrinks to a quarter when the grid is made twice as fine. Two grids
 * therefore show where the values are heading, and most of the error can be
 * taken off (Richardson extrapolation).
 */
export function finiteDifferences(
  inputs: FiniteDifferenceInputs,
  { spaces, steps }: Resolution = RESOLUTION,
): GridValuation {
  const fine = onePass(inputs, spaces, steps);
  const sign = inputs.type === "call" ? 1 : -1;
  const payoff = sign * (inputs.spot - inputs.strike);
  if (fine.exerciseNow) {
    return { price: payoff, delta: sign, gamma: 0, theta: 0, exerciseNow: true };
  }

  const coarse = onePass(inputs, spaces / 2, steps / 2);
  const refined = (name: "price" | "delta" | "gamma" | "theta") =>
    fine[name] + (fine[name] - coarse[name]) / 3;
  return {
    price: Math.max(0, refined("price"), inputs.earlyExercise ? payoff : 0),
    delta: refined("delta"),
    gamma: refined("gamma"),
    theta: refined("theta"),
    exerciseNow: false,
  };
}

/**
 * Prices are counted in strikes here, and the values are those at expiration,
 * not discounted. The grid is even in the logarithm of the forward price: what
 * the share would cost at expiration if no more dividends came. In these terms
 * the interest rate drops out of the equation,
 *
 *     U_t = volatility^2 / 2 * (U_yy - U_y),
 *
 * and the grid can stay close around the share price, however small the
 * volatility is.
 */
function onePass(inputs: FiniteDifferenceInputs, spaces: number, steps: number): GridValuation {
  const { strike, time, spot, rate, dividendYield, earlyExercise } = inputs;
  const sign = inputs.type === "call" ? 1 : -1;
  const growth = rate - dividendYield;

  const deviation = Math.min(
    Math.max(inputs.volatility * Math.sqrt(time), SMALLEST_DEVIATION),
    LARGEST_DEVIATION,
  );
  const variance = (deviation * deviation) / time;
  const reach = REACH * deviation + (deviation * deviation) / 2;

  // From the first dividend to the last, with the time left to expiration: at
  // the drop, and at the last chance to exercise before it.
  const drops = inputs.dividends
    .map((dividend) => {
      const left = Math.max(0, time - dividend.time);
      return {
        left,
        exercisable: Math.min(time, time - dividend.lastExercise),
        amount: (dividend.amount / strike) * Math.exp(growth * left),
      };
    })
    .sort((one, other) => other.left - one.left);
  const between = drops.filter(({ left }) => left > 0);
  const last = drops.filter(({ left }) => left === 0);
  const atExpiration = last.reduce((sum, { amount }) => sum + amount, 0);

  const today = Math.log(spot / strike) + growth * time;
  const grids = gridsAround(today, reach, (2 * reach) / spaces, between, 1 + atExpiration);

  /** What exercising pays at these prices with this time left, or below 0 what it costs. */
  const exercise = (
    left: number,
    prices: Float64Array,
    pays: Float64Array = new Float64Array(prices.length),
  ) => {
    const share = sign * Math.exp(dividendYield * left);
    const cash = sign * Math.exp(rate * left);
    for (let j = 0; j < prices.length; j++) pays[j] = prices[j]! * share - cash;
    return pays;
  };
  /** The share price does not drop below 0. */
  const drop = (prices: Float64Array, amount: number) =>
    prices.map((price) => Math.max(0, price - amount));

  let grid = grids[between.length]!;
  let values: Float64Array = new Float64Array(0);
  let exercised: Uint8Array = new Uint8Array(0);
  let left = 0;
  let dropsAhead = 0;
  for (let i = between.length; i >= 0; i--) {
    const next = i === between.length ? last[0] : between[i];
    const amount = i === between.length ? atExpiration : next!.amount;
    const after = { grid, values };
    grid = grids[i]!;
    const prices = pointsOf(grid).map(Math.exp);

    // The value right before the dividend is the one after it, at the lower
    // price. At expiration, and for prices off the grid, that is what the option
    // is then certain to pay, at the end or, if that is better, at once.
    const dropped = drop(prices, amount);
    const atEnd = exercise(0, drop(dropped, dropsAhead));
    const atOnce = earlyExercise ? exercise(left, dropped) : atEnd;
    values = dropped.map((price, j) =>
      i < between.length && covers(after.grid, Math.log(price))
        ? readAt(after.values, after.grid, Math.log(price)).value
        : Math.max(0, atEnd[j]!, atOnce[j]!),
    );
    dropsAhead += amount;

    const to = i > 0 ? between[i - 1]!.left : time;
    const marchTo = (until: number, allowed: boolean) => {
      if (until <= left) return;
      const share = Math.sqrt((until - left) / time);
      exercised = march(values, grid, {
        prices,
        variance,
        from: left,
        to: until,
        steps: Math.max(FEWEST_STEPS, Math.ceil(steps * share)),
        exercise: allowed ? exercise : undefined,
      });
      left = until;
    };
    if (earlyExercise) {
      // From the last chance to exercise until the drop there is only waiting.
      marchTo(Math.min(to, next?.exercisable ?? left), false);
      exercised = raiseTo(exercise(left, prices), values);
    }
    marchTo(to, earlyExercise);
  }

  const { value, slope, curvature } = readAt(values, grid, today);
  const discount = strike * Math.exp(-rate * time);
  const cell = cellOf(grid, today);
  return {
    price: discount * value,
    delta: (discount * slope) / spot,
    gamma: (discount * (curvature - slope)) / (spot * spot),
    theta: discount * (rate * value - growth * slope - (variance / 2) * (curvature - slope)),
    exerciseNow: exercised[cell] === 1 && exercised[cell + 1] === 1,
  };
}

/**
 * One grid for each stretch of time between dividends, the earliest first, each
 * around the forward price in that stretch.
 */
function gridsAround(
  today: number,
  reach: number,
  spacing: number,
  dividends: readonly { readonly amount: number }[],
  bend: number,
): Grid[] {
  const grids: Grid[] = [];
  let forward = Math.exp(today);
  let top = today + reach;
  for (let i = 0; i <= dividends.length; i++) {
    const middle = Math.log(forward);
    const bottom = middle - reach;
    // The payoff bends in one place, and that has to be a point of the last
    // grid, or the error would change with where it falls.
    const fixed = i === dividends.length ? Math.log(bend) : middle;
    const start = fixed - Math.ceil((fixed - bottom) / spacing) * spacing;
    // The highest prices drop by less than the forward price does, relatively,
    // so the grid gets taller. The limit is for a dividend of nearly the whole price.
    const size =
      Math.min(Math.ceil((top - start) / spacing), Math.round((8 * reach) / spacing)) + 1;
    grids.push({ start, spacing, size });

    if (i < dividends.length) {
      const { amount } = dividends[i]!;
      top = Math.log(Math.max(Math.exp(top) - amount, forward * 1e-6));
      forward = Math.max(forward - amount, forward * 1e-6);
    }
  }
  return grids;
}

/**
 * Raises the values to at least `floor`, and gives back where that was at least
 * as high. Around the point where the two cross, the higher one bends, and its
 * average over the space around each grid point is taken: otherwise the error
 * would change with where the crossing falls.
 */
function raiseTo(floor: Float64Array, values: Float64Array): Uint8Array {
  const over = floor.map((pays, j) => pays - values[j]!);
  for (let j = 0; j < values.length; j++) {
    const here = over[j]!;
    const before = over[j - 1] ?? here;
    const after = over[j + 1] ?? here;
    const half = before * after < 0 ? Math.abs(after - before) / 4 : 0;
    values[j]! += Math.abs(here) < half ? (here + half) ** 2 / (4 * half) : Math.max(0, here);
  }
  return Uint8Array.from(over, (difference) => (difference >= 0 ? 1 : 0));
}

function covers(grid: Grid, y: number): boolean {
  return y >= grid.start && y <= grid.start + (grid.size - 1) * grid.spacing;
}

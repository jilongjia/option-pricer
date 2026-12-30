import type { OptionType } from "../../products/index.js";
import { type Grid, covers, pointsOf, readAt } from "./grid.js";
import { march } from "./march.js";

/** Everything about an option but the spot price. */
export interface TableInputs {
  readonly type: OptionType;
  readonly strike: number;
  /** Only a binary option has one, and no early exercise. */
  readonly payout: number | undefined;
  /** Years to expiration, above 0. */
  readonly time: number;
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

export interface Resolution {
  /** Spaces between grid points, over the usual width of the grid. Even. */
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
 * An option in the terms of the table. Prices are counted in strikes, and so are
 * the values, or in payouts for a binary option. The values are those at
 * expiration, not discounted. The grid is even in the logarithm of the forward
 * price: what the share would cost at expiration if no more dividends came. In
 * these terms the interest rate drops out of the equation,
 *
 *     U_t = volatility^2 / 2 * (U_yy - U_y),
 *
 * and the grid can stay close around one price, however small the volatility is.
 */
export interface TableTerms extends TableInputs {
  /** 1 for a call and -1 for a put. */
  readonly sign: 1 | -1;
  /** What a value of 1 in the table is worth today: the strike or the payout, discounted. */
  readonly unit: number;
  /** How fast the forward price is above the spot price, per year. */
  readonly growth: number;
  /** The standard deviation until expiration. */
  readonly deviation: number;
  /** How far the grid reaches to each side. */
  readonly reach: number;
  /** The dividends, the earliest first. */
  readonly drops: readonly Drop[];
}

/** A dividend, with the time left to expiration: at the drop, and at the last chance to exercise before it. */
export interface Drop {
  readonly left: number;
  readonly exercisable: number;
  readonly amount: number;
}

export function termsOf(inputs: TableInputs): TableTerms {
  const { strike, time, payout } = inputs;
  const growth = inputs.rate - inputs.dividendYield;
  const deviation = Math.min(
    Math.max(inputs.volatility * Math.sqrt(time), SMALLEST_DEVIATION),
    LARGEST_DEVIATION,
  );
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
  return {
    ...inputs,
    sign: inputs.type === "call" ? 1 : -1,
    unit: (payout ?? strike) * Math.exp(-inputs.rate * time),
    growth,
    deviation,
    reach: REACH * deviation + (deviation * deviation) / 2,
    drops,
  };
}

/** The drops that part the time to expiration into stretches, each with a grid of its own. */
export function dropsBetween({ drops }: TableTerms): readonly Drop[] {
  return drops.filter(({ left }) => left > 0);
}

/** By how much the share price drops on the expiration date itself. */
export function dropAtExpiration({ drops }: TableTerms): number {
  return drops.reduce((sum, { left, amount }) => (left === 0 ? sum + amount : sum), 0);
}

/** The last column of the table: today's, for every share price of the first grid. */
export interface Table {
  readonly grid: Grid;
  readonly values: Float64Array;
  /** 1 where exercising now is best. */
  readonly exercised: Uint8Array;
}

/**
 * Fills the table step by step, from expiration back to today, for a whole grid
 * of share prices at once. At every step an American option is worth at least
 * what exercising pays. On an ex-dividend date a share price turns into that
 * price less the dividend. There is one grid for each stretch of time between
 * dividends, the earliest first.
 */
export function fillTable(terms: TableTerms, grids: readonly Grid[], steps: number): Table {
  const { time, rate, dividendYield, earlyExercise, sign, deviation, drops } = terms;
  const between = dropsBetween(terms);
  const atExpiration = dropAtExpiration(terms);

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

  let grid = grids[between.length]!;
  let values: Float64Array = new Float64Array(0);
  let exercised: Uint8Array = new Uint8Array(0);
  let left = 0;
  for (let i = between.length; i >= 0; i--) {
    const next = drops[i];
    const amount = i === between.length ? atExpiration : next!.amount;
    const after = { grid, values };
    grid = grids[i]!;
    const prices = pointsOf(grid).map(Math.exp);

    // The value right before the dividend is the one after it, at the lower
    // price. At expiration, and for prices off the grid, that is what the option
    // is then certain to pay.
    const ahead = i === between.length ? [] : drops.slice(i + 1);
    values = prices.map((price) => {
      // The share price does not drop below 0.
      const dropped = Math.max(0, price - amount);
      return i < between.length && covers(after.grid, Math.log(dropped))
        ? readAt(after.values, after.grid, Math.log(dropped)).value
        : certainPay(terms, dropped, left, ahead);
    });
    if (i === between.length && terms.payout !== undefined) {
      // What a binary option pays jumps at one grid point, if that is on the
      // grid. It gets the average of both sides: otherwise the error would shrink
      // more slowly on a finer grid.
      const jump = Math.round((Math.log(1 + atExpiration) - grid.start) / grid.spacing);
      values[jump] = 1 / 2;
    }

    const to = i > 0 ? between[i - 1]!.left : time;
    const marchTo = (until: number, allowed: boolean) => {
      if (until <= left) return;
      const share = Math.sqrt((until - left) / time);
      exercised = march(values, grid, {
        prices,
        variance: (deviation * deviation) / time,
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
  return { grid, values, exercised };
}

/** What the option is worth today if the share price moves in the way that is certain. */
export function certainPrice(terms: TableTerms, spot: number): number {
  const { strike, time, unit, growth, drops } = terms;
  const forward = (spot / strike) * Math.exp(growth * time);
  return unit * certainPay(terms, forward, time, drops);
}

/**
 * What the option pays if the share price moves in the way that is certain, up
 * with its forward price and down by the dividends, and it is exercised at the
 * best moment. `ahead` are the drops still to come, the earliest first.
 */
function certainPay(
  { rate, dividendYield, earlyExercise, sign, payout }: TableTerms,
  forward: number,
  left: number,
  ahead: readonly Drop[],
): number {
  const pays = (moment: number) =>
    sign * (forward * Math.exp(dividendYield * moment) - Math.exp(rate * moment));
  let best = 0;
  let from = left;
  for (const drop of ahead) {
    if (earlyExercise) best = Math.max(best, bestBetween(from, drop.exercisable));
    forward = Math.max(0, forward - drop.amount);
    from = drop.left;
  }
  if (payout !== undefined) {
    // Exactly at the strike, the call pays.
    const wins = sign > 0 ? forward >= 1 : forward < 1;
    return wins ? 1 : 0;
  }
  return Math.max(best, earlyExercise ? bestBetween(from, 0) : pays(0));

  /** The best moment is the first or the last, or where the yield starts to outrun the interest. */
  function bestBetween(first: number, last: number): number {
    if (last > first) return 0;
    const turn = Math.log((dividendYield * forward) / rate) / (rate - dividendYield);
    return Math.max(pays(first), pays(last), turn > last && turn < first ? pays(turn) : 0);
  }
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

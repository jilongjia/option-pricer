import { finiteDifferences } from "./finite-differences.js";
import { type Grid, cellOf, covers, readAt } from "./grid.js";
import {
  RESOLUTION,
  type Resolution,
  type TableInputs,
  type TableTerms,
  certainPrice,
  dropAtExpiration,
  dropsBetween,
  fillTable,
  termsOf,
} from "./table.js";

/** How many times its usual reach a grid is made taller to one side at most. */
const TALLEST = 8;

/** How far off the certain price may be to be taken, in strikes or payouts. */
const CERTAIN = 1e-7;

/**
 * Standard deviations from a spot price down to where the dividends may use up
 * the share: the least for its row of the table to be exact, and the least from
 * the bottom of the table, where the value filled in is then only a guess.
 */
const CLEAR_OF_ZERO = 3;
const CLEAR_OF_BOTTOM = 5;

/**
 * Prices an option for any number of spot prices, from one table around the
 * strike: every row of it is the answer for one share price. The function that
 * comes back takes a spot price of 0 or more.
 *
 * A spot price off the table is so far from the strike that the outcome is
 * mostly certain, and the price is then what the option is certain to pay. That
 * is only taken where it can be shown to be right. In all other cases the spot
 * price gets a table of its own, which is slower, but as exact as ever.
 */
export function finiteDifferencesAtAnySpot(
  inputs: TableInputs,
  { spaces, steps }: Resolution = RESOLUTION,
): (spot: number) => number {
  const { strike, time, earlyExercise, payout } = inputs;
  const terms = termsOf(inputs);
  const { sign, unit, growth } = terms;
  const certainAt = (spot: number) => certainPrice(terms, spot);
  // Without volatility nothing else can happen.
  if (inputs.volatility === 0) return certainAt;

  const fill = (spaces: number, steps: number) =>
    fillTable(terms, gridsAroundStrike(terms, spaces), steps);
  const fine = fill(spaces, steps);
  const coarse = fill(spaces / 2, steps / 2);
  const forwardOf = (spot: number) => (spot / strike) * Math.exp(growth * time);

  /**
   * How far off the certain price can be at a spot price off the table, going by
   * the nearest price on it. The value never moves by more than the share price
   * does, and a put is worth most at a share price of 0. That of a binary option
   * lies between the certain price and the one on the table.
   */
  const largestError = (spot: number, certain: number) => {
    const { grid, values } = fine;
    const middle = grid.start + ((grid.size - 1) * grid.spacing) / 2;
    const edge = Math.log(forwardOf(spot)) < middle ? 0 : grid.size - 1;
    const value = unit * values[edge]!;
    if (payout !== undefined) return Math.abs(value - certain);
    const beyond = spot - strike * Math.exp(grid.start + edge * grid.spacing - growth * time);
    // With a yield below 0, it can move by slightly more than the share price.
    const pace = Math.max(1, Math.exp(-inputs.dividendYield * time));
    const bound = value + pace * Math.max(0, sign * beyond);
    return (sign < 0 ? Math.min(bound, certainAt(0)) : bound) - certain;
  };

  return (spot) => {
    const y = Math.log(forwardOf(spot));
    if (!mayRunOut(terms, y, fine.grid.start) && !mayBeExercised(terms, y, fine.grid)) {
      if (covers(fine.grid, y) && covers(coarse.grid, y)) {
        const payoff = earlyExercise ? sign * (spot - strike) : 0;
        const cell = cellOf(fine.grid, y);
        if (fine.exercised[cell] === 1 && fine.exercised[cell + 1] === 1) return payoff;
        const value = readAt(fine.values, fine.grid, y).value;
        const error = (value - readAt(coarse.values, coarse.grid, y).value) / 3;
        return Math.max(0, payoff, unit * (value + error));
      }
      const certain = certainAt(spot);
      if (largestError(spot, certain) <= CERTAIN * (payout ?? strike)) return certain;
    }
    return finiteDifferences({ ...inputs, spot }, { spaces, steps }).price;
  };
}

/**
 * Whether the dividends may use up the share price, or may just not. The price
 * then stops at 0, and what a put is worth depends on how likely that is. A call
 * is worth nothing there either way, and a binary put its payout.
 */
function mayRunOut(terms: TableTerms, y: number, bottom: number): boolean {
  const { sign, drops, deviation, payout } = terms;
  if (sign > 0 || payout !== undefined || drops.length === 0) return false;
  if (y < Math.log(drops[0]!.amount) - away(CLEAR_OF_BOTTOM, deviation)) return false;
  return (
    y < zeroWithin(terms, CLEAR_OF_ZERO) ||
    (bottom < zeroWithin(terms, CLEAR_OF_BOTTOM) && y < bottom + away(CLEAR_OF_BOTTOM, deviation))
  );
}

/**
 * Whether the option may still be exercised at a profit from a price that the
 * table does not reach, or only just. Close to its end the table takes for
 * certain that an option out of the money comes to nothing.
 */
function mayBeExercised(terms: TableTerms, y: number, grid: Grid): boolean {
  if (!terms.earlyExercise) return false;
  const clear = away(CLEAR_OF_BOTTOM, terms.deviation);
  /** How far out of the money: down for a call, and up for a put. */
  const out = (at: number) => -terms.sign * at;
  const end = out(terms.sign > 0 ? grid.start : grid.start + (grid.size - 1) * grid.spacing);
  const furthest = out(furthestExercise(terms)) + clear;
  return end < furthest && out(y) < furthest && out(y) > end - clear;
}

/**
 * The price furthest out of the money at which exercising can ever pay. That is
 * where the share price is the strike, now or at expiration: with interest and
 * yield the forward price is another one.
 */
function furthestExercise({ sign, growth, time }: TableTerms): number {
  return sign > 0 ? Math.min(0, growth * time) : Math.max(0, growth * time);
}

/** The price from which the dividends use up the share if it falls by this many standard deviations. */
function zeroWithin({ drops, deviation }: TableTerms, deviations: number): number {
  const all = drops.reduce((sum, { amount }) => sum + amount, 0);
  return Math.log(all) + away(deviations, deviation);
}

/** This many standard deviations as a distance on the grid. */
function away(deviations: number, deviation: number): number {
  return deviations * deviation + (deviation * deviation) / 2;
}

/**
 * The grids for each stretch of time, the earliest first, each around the
 * forward price that ends at the strike.
 */
function gridsAroundStrike(terms: TableTerms, spaces: number): Grid[] {
  const { rate, dividendYield, earlyExercise, sign, growth, time, reach } = terms;
  const spacing = (2 * reach) / spaces;
  const usual = Math.ceil(reach / spacing);

  // Whether to exercise early also turns on the share price at which the yield
  // on the share is as much as the interest on the strike. If that is further
  // from the strike than the grid reaches, the grid is made taller.
  let further = 0;
  if (earlyExercise && rate / dividendYield > 0) {
    const turn = sign * Math.log(rate / dividendYield);
    if (turn > 0) further = turn + Math.max(0, sign * growth * time);
  }
  let middle = 1 + dropAtExpiration(terms);
  const between = dropsBetween(terms);
  // The same goes for a put on a share that its dividends may use up.
  const all = Math.log(between.reduce((sum, { amount }) => sum + amount, middle));
  if (sign < 0 && terms.drops.length > 0 && all - reach < zeroWithin(terms, CLEAR_OF_BOTTOM)) {
    further = Math.max(further, reach);
  }
  // On the other side it has to reach all prices at which exercising can pay. Ahead
  // of dividends, for a call, that is down to the strike, and so below the middle.
  let other = 0;
  if (earlyExercise) other = Math.max(0, sign * ((sign > 0 ? all : 0) - furthestExercise(terms)));
  const sizeFor = (distance: number) =>
    Math.min(TALLEST * usual, Math.ceil((distance + reach) / spacing));
  const below = sizeFor(sign < 0 ? further : other);
  const above = sizeFor(sign > 0 ? further : other);

  // The payoff bends at the strike, so that is a point of the last grid.
  const grids: Grid[] = [];
  for (let i = between.length; i >= 0; i--) {
    if (i < between.length) middle += between[i]!.amount;
    grids[i] = { start: Math.log(middle) - below * spacing, spacing, size: below + above + 1 };
  }
  return grids;
}

import { type Grid, cellOf, readAt } from "./grid.js";
import {
  type Drop,
  RESOLUTION,
  type Resolution,
  type TableInputs,
  certainPrice,
  dropAtExpiration,
  dropsBetween,
  fillTable,
  termsOf,
} from "./table.js";

export interface FiniteDifferenceInputs extends TableInputs {
  readonly spot: number;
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

/**
 * Prices an option for one spot price, with a table around that price.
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
  // Without volatility the price is certain, and does not need the grid.
  const price =
    inputs.volatility === 0
      ? certainPrice(termsOf(inputs), inputs.spot)
      : Math.max(0, refined("price"), inputs.earlyExercise ? payoff : 0);
  return {
    price,
    delta: refined("delta"),
    gamma: refined("gamma"),
    theta: refined("theta"),
    exerciseNow: false,
  };
}

function onePass(inputs: FiniteDifferenceInputs, spaces: number, steps: number): GridValuation {
  const { strike, time, spot, rate } = inputs;
  const terms = termsOf(inputs);
  const { growth, reach, deviation } = terms;
  const today = Math.log(spot / strike) + growth * time;
  const spacing = (2 * reach) / spaces;
  const grids = gridsAround(
    today,
    reach,
    spacing,
    dropsBetween(terms),
    1 + dropAtExpiration(terms),
  );
  const { grid, values, exercised } = fillTable(terms, grids, steps);

  const { value, slope, curvature } = readAt(values, grid, today);
  const discount = strike * Math.exp(-rate * time);
  const variance = (deviation * deviation) / time;
  const cell = cellOf(grid, today);
  return {
    price: discount * value,
    delta: (discount * slope) / spot,
    gamma: (discount * (curvature - slope)) / (spot * spot),
    theta: discount * (rate * value - growth * slope - (variance / 2) * (curvature - slope)),
    exerciseNow: exercised[cell] === 1 && exercised[cell + 1] === 1,
  };
}

/** The grids for each stretch of time, each around the forward price in that stretch. */
function gridsAround(
  today: number,
  reach: number,
  spacing: number,
  drops: readonly Drop[],
  bend: number,
): Grid[] {
  const grids: Grid[] = [];
  let forward = Math.exp(today);
  let top = today + reach;
  for (let i = 0; i <= drops.length; i++) {
    const middle = Math.log(forward);
    const bottom = middle - reach;
    // The payoff bends in one place, and that has to be a point of the last
    // grid, or the error would change with where it falls.
    const fixed = i === drops.length ? Math.log(bend) : middle;
    const start = fixed - Math.ceil((fixed - bottom) / spacing) * spacing;
    // The highest prices drop by less than the forward price does, relatively,
    // so the grid gets taller. The limit is for a dividend of nearly the whole price.
    const size =
      Math.min(Math.ceil((top - start) / spacing), Math.round((8 * reach) / spacing)) + 1;
    grids.push({ start, spacing, size });

    if (i < drops.length) {
      const { amount } = drops[i]!;
      top = Math.log(Math.max(Math.exp(top) - amount, forward * 1e-6));
      forward = Math.max(forward - amount, forward * 1e-6);
    }
  }
  return grids;
}

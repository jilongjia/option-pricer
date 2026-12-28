import type { Grid } from "./grid.js";

export interface MarchSettings {
  /** Forward prices at the grid points. */
  readonly prices: Float64Array;
  /** Variance per year: volatility squared. */
  readonly variance: number;
  /** Years to expiration where the march starts and where it ends, `from` below `to`. */
  readonly from: number;
  readonly to: number;
  readonly steps: number;
  /** Fills in what exercising pays at each grid point with this time left; absent if not allowed. */
  readonly exercise: ((left: number, prices: Float64Array, pays: Float64Array) => void) | undefined;
}

/**
 * Moves `values` from one time to an earlier one, in place, and gives back at
 * which points exercising is best at the end.
 *
 * The steps are short at first and grow, evenly spaced in the square root of
 * the time marched, because the values change fastest where the march starts: at
 * expiration, or before a dividend.
 *
 * Each step looks back at the two before it (second-order backward
 * differences). The better known Crank-Nicolson steps are as exact for prices,
 * but leave ripples that spoil gamma and theta close to where exercising
 * becomes best.
 */
export function march(values: Float64Array, grid: Grid, settings: MarchSettings): Uint8Array {
  const { prices, variance, from, to, steps, exercise } = settings;
  const last = grid.size - 1;
  const right = new Float64Array(grid.size);
  const older = new Float64Array(grid.size);
  const pays = new Float64Array(grid.size);
  const factor = new Float64Array(grid.size);
  const offset = new Float64Array(grid.size);
  const exercised = new Uint8Array(grid.size);

  // Weights of the neighbours. Their ratio makes a constant and the forward
  // price itself exact solutions, so nothing is lost on a plain share or cash,
  // and both are positive for any spacing, so the values cannot start to swing.
  const h = grid.spacing;
  const weight = variance / (4 * h * Math.sinh(h / 2));
  const up = weight * Math.exp(-h / 2);
  const down = weight * Math.exp(h / 2);

  for (let step = 1; step <= steps; step++) {
    const left = from + (to - from) * (step / steps) ** 2;
    // The first step has only one before it.
    const back = step === 1 ? 0 : 1 / 3;
    const size = ((1 + back) * (to - from) * step) / (steps * steps);
    for (let j = 1; j < last; j++) {
      right[j] = values[j]! + back * (values[j]! - older[j]!);
    }
    older.set(values);

    // At the edges the option is as good as a share, cash or nothing, which stay as they are.
    if (exercise) {
      exercise(left, prices, pays);
      for (const edge of [0, last]) {
        exercised[edge] = pays[edge]! >= values[edge]! ? 1 : 0;
        values[edge] = Math.max(values[edge]!, pays[edge]!);
      }
    }

    // Solve for the new values with a guess of where exercising is best, then
    // mend the guess until it fits. The guess from the step before is close.
    const a = size * up;
    const b = size * down;
    const middle = 1 + a + b;
    for (let round = 0; round < 100; round++) {
      factor[0] = 0;
      offset[0] = values[0]!;
      for (let j = 1; j < last; j++) {
        if (exercised[j]) {
          factor[j] = 0;
          offset[j] = pays[j]!;
        } else {
          const scale = 1 / (middle - b * factor[j - 1]!);
          factor[j] = a * scale;
          offset[j] = (right[j]! + b * offset[j - 1]!) * scale;
        }
      }
      for (let j = last - 1; j > 0; j--) {
        values[j] = offset[j]! + factor[j]! * values[j + 1]!;
      }
      if (!exercise) break;

      let mended = false;
      for (let j = 1; j < last; j++) {
        const rounding = 1e-14 * (1 + prices[j]!);
        if (exercised[j]) {
          const kept = right[j]! + a * values[j + 1]! + b * values[j - 1]! - middle * pays[j]!;
          if (kept > rounding * middle) {
            exercised[j] = 0;
            mended = true;
          }
        } else if (values[j]! < pays[j]! - rounding) {
          exercised[j] = 1;
          mended = true;
        }
      }
      if (!mended) break;
    }
  }
  return exercised;
}

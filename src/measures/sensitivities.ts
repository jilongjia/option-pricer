/** The inputs that vega and rho are about. */
interface Movable {
  readonly rate: number;
  readonly volatility: number;
}

// Large enough to stand out from the small errors of a grid, small enough for a slope.
/** As a share of the volatility, so that the volatility stays above 0. */
const VOLATILITY_MOVE = 0.01;
const SMALLEST_VOLATILITY_MOVE = 1e-6;
const RATE_MOVE = 0.001;

/**
 * Vega and rho for a method that does not give them: the slope of the price
 * between the input moved a little up and a little down. Both are per 1.00 of
 * volatility or rate.
 */
export function vegaAndRho<Inputs extends Movable>(
  inputs: Inputs,
  price: (inputs: Inputs) => number,
): { vega: number; rho: number } {
  const slope = (name: "rate" | "volatility", move: number) => {
    const up = price({ ...inputs, [name]: inputs[name] + move });
    const down = price({ ...inputs, [name]: inputs[name] - move });
    return (up - down) / (2 * move);
  };
  return {
    vega: slope(
      "volatility",
      Math.max(VOLATILITY_MOVE * inputs.volatility, SMALLEST_VOLATILITY_MOVE),
    ),
    rho: slope("rate", RATE_MOVE),
  };
}

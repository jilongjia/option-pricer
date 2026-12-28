const SQRT_2_PI = Math.sqrt(2 * Math.PI);

/** The density of the standard normal distribution. */
export function normalDensity(x: number): number {
  return Math.exp((-x * x) / 2) / SQRT_2_PI;
}

/**
 * The chance that a standard normal variable is below x.
 *
 * It works out the smaller of the two tails and takes the other from it, so
 * that very small chances keep their digits too.
 */
export function normalCdf(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const tail = lowerTail(Math.abs(x));
  return x > 0 ? 1 - tail : tail;
}

/** The chance of being below -z, for z of 0 or more. */
function lowerTail(z: number): number {
  if (z > 38) return 0;
  const density = normalDensity(z);

  if (z < 2.5) {
    // 1/2 minus the area from 0 to z: density * (z + z^3/3 + z^5/(3*5) + ...).
    let term = z;
    let sum = z;
    for (let n = 3; term > sum * 1e-17; n += 2) {
      term *= (z * z) / n;
      sum += term;
    }
    return 0.5 - density * sum;
  }

  // Laplace's continued fraction: density / (z + 1/(z + 2/(z + 3/(z + ...)))).
  // The nearer z is to 0, the more levels it takes.
  const levels = Math.ceil(20 + 600 / (z * z));
  let fraction = z;
  for (let n = levels; n >= 1; n--) {
    fraction = z + n / fraction;
  }
  return density / fraction;
}

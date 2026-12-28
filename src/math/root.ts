/**
 * Finds where a continuous function crosses zero between `low` and `high`,
 * where its values must have opposite signs (or be zero). Brent's method: it
 * takes fast steps where the function is smooth and halves the interval where
 * those would not help, so it always gets there.
 *
 * R. P. Brent, "Algorithms for Minimization without Derivatives", 1973, ch. 4.
 */
export function findRoot(
  f: (x: number) => number,
  low: number,
  high: number,
  tolerance = 1e-14,
): number {
  let a = low;
  let b = high;
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa > 0 === fb > 0) {
    throw new RangeError("findRoot: the function has the same sign at both ends.");
  }

  // b is the best guess so far, a the one before it; the root is between b and c.
  let c = a;
  let fc = fa;
  let step = b - a;
  let previousStep = step;

  for (let i = 0; i < 200; i++) {
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }
    const smallest = 2 * Number.EPSILON * Math.abs(b) + tolerance / 2;
    const half = (c - b) / 2;
    if (Math.abs(half) <= smallest || fb === 0) return b;

    let useHalf = true;
    if (Math.abs(previousStep) >= smallest && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        // Two points: a straight line through them.
        p = 2 * half * s;
        q = 1 - s;
      } else {
        // Three points: a curve through them.
        const r = fb / fc;
        const t = fa / fc;
        p = s * (2 * half * t * (t - r) - (b - a) * (r - 1));
        q = (t - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      else p = -p;
      if (2 * p < Math.min(3 * half * q - Math.abs(smallest * q), Math.abs(previousStep * q))) {
        previousStep = step;
        step = p / q;
        useHalf = false;
      }
    }
    if (useHalf) {
      step = half;
      previousStep = half;
    }

    a = b;
    fa = fb;
    b += Math.abs(step) > smallest ? step : Math.sign(half) * smallest;
    fb = f(b);
    if (fb > 0 === fc > 0) {
      c = a;
      fc = fa;
      step = b - a;
      previousStep = step;
    }
  }
  return b;
}

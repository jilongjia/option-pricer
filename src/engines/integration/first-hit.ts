import { normalDensity } from "../../math/index.js";
import { edgesBetween, pointsBetween } from "./panels.js";

/** A value with its first and second derivative. */
export interface Reading {
  readonly value: number;
  readonly slope: number;
  readonly curvature: number;
}

/** Standard deviations beyond which nothing is left to count. */
const TAIL = 8;

/**
 * What 1 is worth today if it is paid at the moment a barrier is hit, and not at
 * all if that takes longer than `time`. The barrier is `distance` away in the
 * logarithm of the price, above 0, which moves towards it by `pace` a year. The
 * derivatives are those by the distance.
 *
 * It is an average over the moment of the hit, whose distribution is known. With
 * u = distance / (volatility * sqrt(moment)) in place of the moment itself, that
 * is an integral over a normal density. There is a closed formula too, but not
 * for every rate below 0.
 */
export function paidAtFirstHit(
  distance: number,
  pace: number,
  volatility: number,
  rate: number,
  time: number,
): Reading {
  const pull = pace / (volatility * volatility);
  const turn = pull * distance;
  const root = Math.sqrt(Math.max(0, TAIL * TAIL + 4 * turn));
  const latest = distance / (volatility * Math.sqrt(time));
  const from = Math.max(latest, (2 * Math.abs(turn)) / (TAIL + root));
  const to = (TAIL + root) / 2;

  let value = 0;
  let slope = 0;
  let curvature = 0;
  if (from < to && TAIL * TAIL + 4 * turn > 0) {
    const { at, weight } = pointsBetween(panels(from, to, Math.abs(turn)));
    for (let j = 0; j < at.length; j++) {
      const u = at[j]!;
      const moment = (distance / (volatility * u)) ** 2;
      const share = 2 * weight[j]! * normalDensity(u - turn / u) * Math.exp(-rate * moment);
      const change = (1 - u * u) / distance + pull;
      value += share;
      slope += share * change;
      curvature += share * (change * change - (1 + u * u) / (distance * distance));
    }
  }
  return { value, slope, curvature };
}

/** Narrow where the moment of the hit, or the normal density, changes fast with u. */
function panels(from: number, to: number, turn: number): number[] {
  const edges = [from];
  let u = from;
  while (u < to) {
    const width = Math.min(u, (2 * u * u) / (u * u + turn));
    const next = Math.min(to, u + width);
    edges.push(...edgesBetween(u, next, width).slice(1));
    u = next;
  }
  return edges;
}

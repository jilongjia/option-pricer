import { normalCdf, normalDensity } from "../../math/index.js";
import { stepBack } from "./daily-step.js";
import { type Reading, paidAtFirstHit } from "./first-hit.js";
import { edgesBetween, pointsBetween } from "./panels.js";
import {
  type KnockOutTerms,
  type Moment,
  PANEL,
  REACH,
  away,
  distanceOf,
  edgeOf,
  isHit,
  payoff,
  priceOf,
} from "./terms.js";

/** In place of a price of 0 where its logarithm is needed. */
const LEAST_PRICE = 1e-300;

/** The points at one moment, each with its value times its weight. */
export interface Values {
  readonly at: Float64Array;
  readonly mass: Float64Array;
  /** If the panels are counted from the barrier, all of one width: the number of the first. */
  readonly first: number | undefined;
}

/**
 * What the option is worth at each moment from the last back to the first, for
 * all prices that can matter to a spot price between two distances.
 */
export function pointsFrom(
  terms: KnockOutTerms,
  nearest: number,
  furthest: number,
): readonly Values[] {
  const { moments, barrier } = terms;
  const points: Values[] = [];
  for (let i = moments.length - 1; i >= 0; i--) {
    const moment = moments[i]!;
    const next = moments[i + 1];
    const [near, far] = boundsAt(terms, i, nearest, furthest);
    const start = barrier.checks ? (moment.checked ? edgeOf(terms, moment) : near) : 0;

    if (barrier.checks && moment.checked && moment.drop === 0 && next) {
      const first = Math.max(0, Math.floor(near / terms.width));
      const size = Math.max(0, Math.ceil(far / terms.width) - first);
      const edges = Array.from({ length: size + 1 }, (_, k) => (first + k) * terms.width);
      const { at, weight } = pointsBetween(size > 0 ? edges : []);
      const end = barrier.side > 0 ? firstFrom(at, distanceOf(terms, next.floor)) : at.length;
      const known = at.subarray(0, end);
      const mass = new Float64Array(at.length);
      if (points[i + 1]!.first === undefined) {
        known.forEach((distance, j) => (mass[j] = look(terms, distance, i + 1, points).value));
      } else {
        stepBack(terms, i + 1, first, known, points[i + 1]!, mass);
      }
      for (let j = known.length; j < at.length; j++) {
        mass[j] = farBelow(terms, i + 1, priceOf(terms, at[j]!)).value;
      }
      for (let j = 0; j < mass.length; j++) mass[j]! *= weight[j]!;
      points[i] = { at, mass, first };
      continue;
    }

    // A dividend moves low prices by more than high ones, relatively. What
    // counts is how much that is at the lowest price where anything turns.
    const lowest = Math.min(terms.strike, barrier.level);
    const squeeze = Math.max(0.05, lowest / (lowest + moment.drop));
    const width = PANEL * Math.min(moment.spread, next ? next.spread * squeeze : Infinity, 1);
    const bends = [edgeOf(terms, moment)];
    if (moment.drop > 0) bends.push(distanceOf(terms, moment.drop));
    if (!next) bends.push(distanceOf(terms, terms.strike + moment.drop));
    if (!barrier.checks) bends.push(...edgesAtBarrier(moment, width));
    const { at, weight } = pointsBetween(edgesBetween(Math.max(near, start), far, width, bends));
    const mass = at.map((distance, j) => weight[j]! * worth(terms, i, distance, points));
    points[i] = { at, mass, first: undefined };
  }
  return points;
}

/**
 * Edges for ever narrower panels towards the barrier, if it counts at every
 * moment. The share of paths that touched it then falls off quickly with the
 * distance at the end, the more so for those that start further away.
 */
function edgesAtBarrier({ spread, drift }: Moment, width: number): number[] {
  const furthest = REACH * spread + Math.abs(drift);
  const edges = [];
  for (let edge = width / 2; edge > (spread * spread) / furthest; edge /= 2) edges.push(edge);
  return edges;
}

/** The nearest and furthest distance to follow at a moment, before its dividend. */
function boundsAt(
  terms: KnockOutTerms,
  index: number,
  nearest: number,
  furthest: number,
): [near: number, far: number] {
  const { moments, barrier, rate, dividendYield, volatility, dividends } = terms;
  const { time, step, floor } = moments[index]!;
  const growth = rate - dividendYield;
  const reach = away(volatility, time);
  /** What the dividends before have taken off by then, if the price fell by this much since. */
  const paid = (fall: (years: number) => number) =>
    dividends.reduce((sum, { time: then, amount }) => {
      const years = time - then;
      return years > 0 ? sum + amount * Math.exp(growth * years - fall(years)) : sum;
    }, 0);
  const [low, high] = barrier.side > 0 ? [furthest, nearest] : [nearest, furthest];
  const least = priceOf(terms, low) * Math.exp(growth * time - reach) - paid(() => 0);
  // From the floor on, one step further down is enough.
  const enough = floor * Math.exp(growth * step - away(volatility, step));
  const bottom = distanceOf(terms, Math.max(least, enough, LEAST_PRICE));
  const most =
    priceOf(terms, high) * Math.exp(growth * time + reach) -
    paid((years) => away(volatility, years));
  const top = distanceOf(terms, Math.max(most, LEAST_PRICE));
  return barrier.side > 0 ? [top, bottom] : [bottom, top];
}

/** What the option is worth at a moment, just before its dividend and check. */
function worth(
  terms: KnockOutTerms,
  index: number,
  distance: number,
  points: readonly Values[],
): number {
  const { moments, barrier } = terms;
  const { drop, checked } = moments[index]!;
  const price = drop > 0 ? Math.max(0, priceOf(terms, distance) - drop) : priceOf(terms, distance);
  if (checked && isHit(barrier, price)) return barrier.atHit;
  if (index === moments.length - 1) return payoff(terms, price) - barrier.lessAtExpiration;
  return readAt(terms, index + 1, price, points).value;
}

/** The value at a price right after the moment before `index`, or today. */
export function readAt(
  terms: KnockOutTerms,
  index: number,
  price: number,
  points: readonly Values[],
): Reading {
  return price <= terms.moments[index]!.floor
    ? farBelow(terms, index, price)
    : look(terms, distanceOf(terms, price), index, points);
}

/** The value right after the moment before `index` at a price below the floor: see `Moment`. */
export function farBelow(terms: KnockOutTerms, index: number, price: number): Reading {
  const { type, strike, time, rate, dividendYield, dividends, moments, barrier } = terms;
  const now = moments[index]!.before;
  if (barrier.side < 0) {
    const value = barrier.atHit * Math.exp(-rate * (moments[index]!.end - now));
    return { value, slope: 0, curvature: 0 };
  }
  const cash = Math.exp(-rate * (time - now));
  const less = barrier.lessAtExpiration * cash;
  if (type === "call") return { value: -less, slope: 0, curvature: 0 };
  const lost = dividends.some((dividend) => dividend.time > now);
  const share = lost ? 0 : price * Math.exp(-dividendYield * (time - now));
  return { value: strike * cash - share - less, slope: share, curvature: -share };
}

/**
 * The value at a distance from the barrier, right after the moment before
 * `index`: the average of the values at that moment.
 *
 * If the barrier counts at every moment, paths that touch it in between are left
 * out. Between two points they are a share exp(-2 * from * to / spread^2) of all.
 */
function look(
  terms: KnockOutTerms,
  distance: number,
  index: number,
  points: readonly Values[],
): Reading {
  const { barrier, volatility, rate } = terms;
  const { step, spread, drift, discount } = terms.moments[index]!;
  const { at, mass } = points[index]!;
  const middle = distance + drift;
  const reach = REACH * spread + spread * spread;
  const mirror = barrier.checks ? 0 : 2 / (spread * spread);

  let value = 0;
  let slope = 0;
  let curvature = 0;
  for (let j = firstFrom(at, middle - reach); j < at.length && at[j]! <= middle + reach; j++) {
    const u = (at[j]! - middle) / spread;
    const share = mass[j]! * Math.exp((-u * u) / 2);
    value += share;
    slope += share * u;
    curvature += share * (u * u - 1);
    if (mirror > 0) {
      const touched = share * Math.exp(-mirror * distance * at[j]!);
      const turned = u - mirror * at[j]! * spread;
      value -= touched;
      slope -= touched * turned;
      curvature -= touched * (turned * turned - 1);
    }
  }
  const scale = discount / (spread * Math.sqrt(2 * Math.PI));
  value *= scale;
  slope *= scale / spread;
  curvature *= scale / (spread * spread);

  const { atHit } = barrier;
  if (atHit > 0 && barrier.checks && terms.moments[index]!.checked) {
    const z = (edgeOf(terms, terms.moments[index]!) - middle) / spread;
    const cash = atHit * discount;
    value += cash * normalCdf(z);
    slope -= (cash * normalDensity(z)) / spread;
    curvature -= (cash * z * normalDensity(z)) / (spread * spread);
  } else if (atHit > 0 && !barrier.checks) {
    const hit = paidAtFirstHit(distance, -drift / step, volatility, rate, step);
    value += atHit * hit.value;
    slope += atHit * hit.slope;
    curvature += atHit * hit.curvature;
  }
  return { value, slope, curvature };
}

/** The index of the first point from `least` up. */
function firstFrom(at: Float64Array, least: number): number {
  let low = 0;
  let high = at.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (at[middle]! < least) low = middle + 1;
    else high = middle;
  }
  return low;
}

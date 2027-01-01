import { normalCdf } from "../../math/index.js";
import type { Values } from "./march.js";
import { POINTS_PER_PANEL, POSITIONS } from "./panels.js";
import { type KnockOutTerms, type Moment, REACH } from "./terms.js";

/** The weights from panel to panel, which only depend on how many panels they are apart. */
export interface Step {
  /** How many panels further the first block of weights reaches. */
  readonly offset: number;
  readonly blocks: number;
  readonly weights: Float64Array;
}

function stepOf({ width }: KnockOutTerms, { spread, drift, discount }: Moment): Step {
  const reach = REACH * spread + spread * spread;
  const offset = Math.floor((drift - reach) / width);
  const blocks = Math.ceil((drift + reach) / width) - offset + 1;
  const scale = discount / (spread * Math.sqrt(2 * Math.PI));
  const weights = new Float64Array(blocks * POINTS_PER_PANEL * POINTS_PER_PANEL);
  let w = 0;
  for (let from = 0; from < POINTS_PER_PANEL; from++) {
    for (let block = offset; block < offset + blocks; block++) {
      for (let to = 0; to < POINTS_PER_PANEL; to++) {
        const u = ((block + POSITIONS[to]! - POSITIONS[from]!) * width - drift) / spread;
        weights[w++] = scale * Math.exp((-u * u) / 2);
      }
    }
  }
  return { offset, blocks, weights };
}

/**
 * The values of `look` for all points of a check at once, if that and the next
 * one have their panels counted from the barrier. The weights are then the same
 * from day to day, and most of the work is saved.
 */
export function stepBack(
  terms: KnockOutTerms,
  index: number,
  first: number,
  at: Float64Array,
  next: Values,
  values: Float64Array,
): void {
  const moment = terms.moments[index]!;
  const { step, spread, drift, discount } = moment;
  let known = terms.steps.get(step);
  if (!known) {
    known = stepOf(terms, moment);
    terms.steps.set(step, known);
  }
  const { offset, blocks, weights } = known;
  const { mass } = next;
  const row = blocks * POINTS_PER_PANEL;
  for (let j = 0; j < at.length; j++) {
    const panel = first + Math.floor(j / POINTS_PER_PANEL);
    const shift = (panel + offset - next.first!) * POINTS_PER_PANEL;
    const line = (j % POINTS_PER_PANEL) * row;
    const from = Math.max(0, -shift);
    const to = Math.min(row, mass.length - shift);
    let sum = 0;
    for (let k = from; k < to; k++) sum += weights[line + k]! * mass[shift + k]!;
    const z = -(at[j]! + drift) / spread;
    if (terms.barrier.atHit > 0 && z > -REACH) {
      sum += terms.barrier.atHit * discount * normalCdf(z);
    }
    values[j] = sum;
  }
}

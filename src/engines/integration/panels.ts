/**
 * Integration by Gauss-Legendre: a stretch is cut into panels, and in each the
 * function is only needed at eight points. For a smooth function that is exact
 * to about twelve digits, if no panel is wider than two standard deviations.
 */
export const POINTS_PER_PANEL = 8;

/** Where the points of a panel lie, from 0 at its start to 1 at its end. */
export const POSITIONS: readonly number[] = [
  -0.9602898564975363, -0.7966664774136267, -0.525532409916329, -0.1834346424956498,
  0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363,
].map((x) => (1 + x) / 2);

/** What the points count for. Together they make 1. */
export const WEIGHTS: readonly number[] = [
  0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362, 0.362683783378362,
  0.3137066458778873, 0.2223810344533745, 0.1012285362903763,
].map((w) => w / 2);

/** Points to integrate with: where they lie, in rising order, and what each counts for. */
export interface Points {
  readonly at: Float64Array;
  readonly weight: Float64Array;
}

/** Points for panels with these edges, in rising order. */
export function pointsBetween(edges: readonly number[]): Points {
  const size = Math.max(0, edges.length - 1) * POINTS_PER_PANEL;
  const at = new Float64Array(size);
  const weight = new Float64Array(size);
  for (let j = 0; j < size; j++) {
    const panel = Math.floor(j / POINTS_PER_PANEL);
    const point = j % POINTS_PER_PANEL;
    const start = edges[panel]!;
    const width = edges[panel + 1]! - start;
    at[j] = start + width * POSITIONS[point]!;
    weight[j] = width * WEIGHTS[point]!;
  }
  return { at, weight };
}

/**
 * Edges of panels from `from` to `to`, none wider than `width`. Each of the
 * `bends`, where the function is not smooth, is an edge too.
 */
export function edgesBetween(
  from: number,
  to: number,
  width: number,
  bends: readonly number[] = [],
): number[] {
  if (!(from < to)) return [];
  const stops = [...bends.filter((bend) => bend > from && bend < to), to].sort((a, b) => a - b);
  const edges = [from];
  let start = from;
  for (const stop of stops) {
    const panels = Math.ceil((stop - start) / width);
    for (let i = 1; i < panels; i++) edges.push(start + ((stop - start) * i) / panels);
    if (stop > start) edges.push(stop);
    start = stop;
  }
  return edges;
}

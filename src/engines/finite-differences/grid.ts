/** Evenly spaced points: the first one, the distance between two, and how many there are. */
export interface Grid {
  readonly start: number;
  readonly spacing: number;
  readonly size: number;
}

export function pointsOf({ start, spacing, size }: Grid): Float64Array {
  return Float64Array.from({ length: size }, (_, j) => start + j * spacing);
}

export function covers(grid: Grid, y: number): boolean {
  return y >= grid.start && y <= grid.start + (grid.size - 1) * grid.spacing;
}

/** The index of the grid point at or just before y, away from the edges of the grid. */
export function cellOf(grid: Grid, y: number): number {
  const index = Math.floor((y - grid.start) / grid.spacing);
  return Math.min(Math.max(index, 1), grid.size - 3);
}

/**
 * The value at y with its first and second derivative, along the cubic curve
 * through the four nearest grid points.
 */
export function readAt(
  values: Float64Array,
  grid: Grid,
  y: number,
): { value: number; slope: number; curvature: number } {
  const j = cellOf(grid, y);
  const h = grid.spacing;
  const t = (y - grid.start) / h - j;
  const before = values[j - 1]!;
  const left = values[j]!;
  const right = values[j + 1]!;
  const after = values[j + 2]!;

  // left + b t + c t^2 + d t^3
  const b = right - left / 2 - before / 3 - after / 6;
  const c = (before + right) / 2 - left;
  const d = (after - before) / 6 + (left - right) / 2;
  return {
    value: left + t * (b + t * (c + t * d)),
    slope: (b + t * (2 * c + t * 3 * d)) / h,
    curvature: (2 * c + t * 6 * d) / (h * h),
  };
}

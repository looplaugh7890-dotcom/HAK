import {
  LUDO_HOME,
  LUDO_MAIN_TRACK_LAST,
  LUDO_YARD,
  type LudoColor,
  type LudoSeatCount,
  LUDO_SEAT_COLORS,
} from "./types";

/**
 * Board geometry on the classic 15×15 Ludo grid.
 *
 * Coordinates are `(row, col)` with row 0 at the top. The four 6×6 yards sit
 * in the corners, the three-cell-wide arms form the cross, and the central
 * 3×3 square holds the home triangles. The ring has 52 cells; each player's
 * tokens walk 51 of them (start square + 50 steps) before turning into their
 * private five-cell home lane and finally home.
 */

export type GridCell = readonly [row: number, col: number];

/** 52-cell clockwise ring, indexed from Red's start square at (6, 1). */
export const LUDO_TRACK: readonly GridCell[] = [
  // Left arm, top row moving toward the centre.
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  // Top arm, left column moving up.
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  // Top arm, outer middle cell.
  [0, 7],
  // Top arm, right column moving down.
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  // Right arm, top row moving right.
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  // Right arm, outer middle cell.
  [7, 14],
  // Right arm, bottom row moving left.
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  // Bottom arm, right column moving down.
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  // Bottom arm, outer middle cell.
  [14, 7],
  // Bottom arm, left column moving up.
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  // Left arm, bottom row moving left.
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  // Left arm, outer middle cell, then the corner cell that closes the ring.
  [7, 0], [6, 0],
];

export const LUDO_RING_LENGTH = LUDO_TRACK.length;

/** Ring index of each colour's start square. */
export const LUDO_START_INDEX: Record<LudoColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

/**
 * Safe ring cells: the four coloured start squares and the four star cells
 * eight steps after each start. Tokens on these cells cannot be captured.
 */
export const LUDO_SAFE_RING_INDICES: ReadonlySet<number> = new Set([
  0, 8, 13, 21, 26, 34, 39, 47,
]);

/** Private five-cell home lanes, ordered from the track entry toward home. */
export const LUDO_HOME_LANES: Record<LudoColor, readonly GridCell[]> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

/** Top-left cell of each 6×6 yard. */
export const LUDO_YARD_ORIGINS: Record<LudoColor, GridCell> = {
  red: [0, 0],
  green: [0, 9],
  yellow: [9, 9],
  blue: [9, 0],
};

/**
 * Token resting spots inside a yard, in grid units relative to the yard's
 * top-left corner. Grid units put cell (r, c) at [r, r + 1] × [c, c + 1], so
 * (2, 2) is the centre of the inner plate's top-left quadrant.
 */
export const LUDO_YARD_SPOTS: readonly GridCell[] = [
  [2, 2],
  [2, 4],
  [4, 2],
  [4, 4],
];

export const LUDO_COLOR_LABELS: Record<LudoColor, string> = {
  red: "Red",
  green: "Green",
  yellow: "Yellow",
  blue: "Blue",
};

export const LUDO_BOT_NAMES: Record<LudoColor, string> = {
  red: "Ruby Bot",
  green: "Jade Bot",
  yellow: "Amber Bot",
  blue: "Cobalt Bot",
};

export function seatColorsForCount(count: LudoSeatCount): readonly LudoColor[] {
  return LUDO_SEAT_COLORS[count];
}

export function yardOrigin(color: LudoColor): GridCell {
  return LUDO_YARD_ORIGINS[color];
}

/**
 * Ring index for a progress value on the main track (0..50), or null for a
 * token in the yard, home lane or home.
 */
export function ringIndexFor(color: LudoColor, progress: number): number | null {
  if (progress < 0 || progress > LUDO_MAIN_TRACK_LAST) return null;
  return (LUDO_START_INDEX[color] + progress) % LUDO_RING_LENGTH;
}

/** Grid cell for a progress value, or null for the yard / home triangle. */
export function cellForProgress(color: LudoColor, progress: number): GridCell | null {
  if (progress < 0 || progress >= LUDO_HOME) return null;
  if (progress <= LUDO_MAIN_TRACK_LAST) {
    return LUDO_TRACK[ringIndexFor(color, progress) as number];
  }
  return LUDO_HOME_LANES[color][progress - (LUDO_MAIN_TRACK_LAST + 1)];
}

/** Whether a token at `progress` is immune to capture. */
export function isSafeProgress(color: LudoColor, progress: number): boolean {
  if (progress <= LUDO_YARD) return true;
  if (progress > LUDO_MAIN_TRACK_LAST) return true; // private lane / home
  const ring = ringIndexFor(color, progress);
  return ring !== null && LUDO_SAFE_RING_INDICES.has(ring);
}

/** True when a ring cell is one of the eight safe cells. */
export function isSafeRingIndex(ringIndex: number): boolean {
  return LUDO_SAFE_RING_INDICES.has(ringIndex);
}

/** The colour whose start square is at this ring index, if any. */
export function startColorAtRingIndex(ringIndex: number): LudoColor | null {
  for (const color of Object.keys(LUDO_START_INDEX) as LudoColor[]) {
    if (LUDO_START_INDEX[color] === ringIndex) return color;
  }
  return null;
}

/** Ring index -> cell lookup used by the renderer. */
export function trackCell(ringIndex: number): GridCell {
  return LUDO_TRACK[((ringIndex % LUDO_RING_LENGTH) + LUDO_RING_LENGTH) % LUDO_RING_LENGTH];
}

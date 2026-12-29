import {
  LUDO_YARD_ORIGINS,
  LUDO_YARD_SPOTS,
  cellForProgress,
  ringIndexFor,
} from "./board";
import {
  LUDO_HOME,
  LUDO_TOKENS_PER_PLAYER,
  LUDO_YARD,
  type LudoColor,
  type LudoState,
} from "./types";

/**
 * Pure token layout in grid units (the board is 15 × 15 units; cell (r, c)
 * spans [c, c + 1] × [r, r + 1], so its centre is (r + 0.5, c + 0.5)).
 * Shared by every Ludo board renderer so animations and hit targets agree.
 */

export type LudoTokenZone = "yard" | "track" | "lane" | "home";

export interface TokenLayout {
  color: LudoColor;
  tokenIndex: number;
  /** Grid-unit centre (row, col). */
  row: number;
  col: number;
  /** Token diameter in grid units. */
  size: number;
  zone: LudoTokenZone;
  progress: number;
  /** Shared-cell key for stacking (`null` in the yard and home triangle). */
  cellKey: string | null;
  stackIndex: number;
  stackSize: number;
}

const HOME_DIRECTION: Record<LudoColor, readonly [row: number, col: number]> = {
  red: [0, -1],
  green: [-1, 0],
  yellow: [0, 1],
  blue: [1, 0],
};

const BASE_YARD_SIZE = 0.82;
const BASE_TRACK_SIZE = 0.8;
const HOME_SIZE = 0.52;

function groupOffsets(count: number): Array<readonly [row: number, col: number]> {
  switch (count) {
    case 1:
      return [[0, 0]];
    case 2:
      return [
        [-0.17, 0],
        [0.17, 0],
      ];
    case 3:
      return [
        [-0.18, -0.15],
        [-0.18, 0.15],
        [0.18, 0],
      ];
    case 4:
      return [
        [-0.18, -0.16],
        [-0.18, 0.16],
        [0.18, -0.16],
        [0.18, 0.16],
      ];
    default: {
      const offsets: Array<readonly [row: number, col: number]> = [];
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
        offsets.push([Math.sin(angle) * 0.2, Math.cos(angle) * 0.2]);
      }
      return offsets;
    }
  }
}

function groupedSize(count: number): number {
  if (count <= 1) return BASE_TRACK_SIZE;
  if (count === 2) return 0.66;
  if (count === 3) return 0.56;
  if (count === 4) return 0.5;
  return 0.42;
}

/** Home-triangle resting spot for token `index` of `color`. */
function homeSpot(color: LudoColor, index: number): { row: number; col: number } {
  const [dr, dc] = HOME_DIRECTION[color];
  const perp: readonly [number, number] = [-dc, dr];
  const along = 0.3 + 0.4 * Math.floor(index / 2);
  const side = index % 2 === 0 ? -0.19 : 0.19;
  return {
    row: 7.5 + dr * along + perp[0] * side,
    col: 7.5 + dc * along + perp[1] * side,
  };
}

/** Layout every token of the active players for a state. */
export function computeTokenLayouts(state: LudoState): TokenLayout[] {
  const layouts: TokenLayout[] = [];

  for (const player of state.players) {
    const { color } = player;
    for (let tokenIndex = 0; tokenIndex < LUDO_TOKENS_PER_PLAYER; tokenIndex += 1) {
      const progress = state.tokens[color][tokenIndex];
      let row: number;
      let col: number;
      let zone: LudoTokenZone;
      let cellKey: string | null = null;
      let size: number;

      if (progress <= LUDO_YARD) {
        const [originRow, originCol] = LUDO_YARD_ORIGINS[color];
        const [spotRow, spotCol] = LUDO_YARD_SPOTS[tokenIndex];
        row = originRow + spotRow;
        col = originCol + spotCol;
        zone = "yard";
        size = BASE_YARD_SIZE;
      } else if (progress >= LUDO_HOME) {
        const spot = homeSpot(color, tokenIndex);
        row = spot.row;
        col = spot.col;
        zone = "home";
        size = HOME_SIZE;
      } else {
        const cell = cellForProgress(color, progress);
        if (!cell) {
          const [originRow, originCol] = LUDO_YARD_ORIGINS[color];
          const [spotRow, spotCol] = LUDO_YARD_SPOTS[tokenIndex];
          row = originRow + spotRow;
          col = originCol + spotCol;
          zone = "yard";
          size = BASE_YARD_SIZE;
        } else {
          row = cell[0] + 0.5;
          col = cell[1] + 0.5;
          if (progress <= 50) {
            zone = "track";
            cellKey = `t:${ringIndexFor(color, progress)}`;
          } else {
            zone = "lane";
            cellKey = `l:${color}:${progress}`;
          }
          size = BASE_TRACK_SIZE;
        }
      }

      layouts.push({
        color,
        tokenIndex,
        row,
        col,
        size,
        zone,
        progress,
        cellKey,
        stackIndex: 0,
        stackSize: 1,
      });
    }
  }

  // Group tokens sharing a track/lane cell for stacking offsets.
  const groups = new Map<string, TokenLayout[]>();
  for (const layout of layouts) {
    if (!layout.cellKey) continue;
    const list = groups.get(layout.cellKey);
    if (list) list.push(layout);
    else groups.set(layout.cellKey, [layout]);
  }
  for (const group of groups.values()) {
    const offsets = groupOffsets(group.length);
    const size = groupedSize(group.length);
    group.forEach((layout, index) => {
      const offset = offsets[index] ?? [0, 0];
      layout.stackSize = group.length;
      layout.stackIndex = index;
      layout.size = size;
      layout.row += offset[0];
      layout.col += offset[1];
    });
  }

  return layouts;
}

/** Board cell centre as percentages of the board width (for CSS). */
export function gridToPercent(row: number, col: number): { x: number; y: number } {
  return { x: (col / 15) * 100, y: (row / 15) * 100 };
}

export function sizeToPercent(size: number): number {
  return (size / 15) * 100;
}

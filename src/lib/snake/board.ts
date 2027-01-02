import {
  SNAKE_COLORS,
  SNAKE_SEAT_COLORS,
  type SnakeColor,
  type SnakePortal,
  type SnakeSeatCount,
} from "./types";

/**
 * Board geometry and the classic portal set for Snakes & Ladders.
 *
 * The logical board is a 10 x 10 serpentine grid numbered 1..100: square 1
 * sits bottom-left, rows zig-zag left-to-right and right-to-left, and square
 * 100 sits top-left. All coordinates below are in viewBox units: the board
 * is 1000 x 1000 and an 80-unit Start tray sits underneath it (total viewBox
 * 1000 x 1080). HTML tiles and tokens are positioned in percentages derived
 * from these units, so the same geometry works at any rendered size.
 */

export const SNAKE_BOARD_SIZE = 1000;
export const SNAKE_CELL_SIZE = 100;
export const SNAKE_TRAY_HEIGHT = 80;
export const SNAKE_VIEWBOX_WIDTH = SNAKE_BOARD_SIZE;
export const SNAKE_VIEWBOX_HEIGHT = SNAKE_BOARD_SIZE + SNAKE_TRAY_HEIGHT;

/** Classic ladders: foot -> top. */
export const SNAKE_LADDERS: ReadonlyArray<readonly [number, number]> = [
  [1, 38],
  [4, 14],
  [9, 31],
  [21, 42],
  [28, 84],
  [36, 44],
  [51, 67],
  [71, 91],
  [80, 100],
];

/** Classic snakes: head -> tail. */
export const SNAKE_SNAKES: ReadonlyArray<readonly [number, number]> = [
  [16, 6],
  [47, 26],
  [49, 11],
  [56, 53],
  [62, 19],
  [64, 60],
  [87, 24],
  [93, 73],
  [95, 75],
  [98, 78],
];

export const SNAKE_PORTALS: readonly SnakePortal[] = [
  ...SNAKE_LADDERS.map(
    ([from, to]): SnakePortal => ({ kind: "ladder", from, to }),
  ),
  ...SNAKE_SNAKES.map(([from, to]): SnakePortal => ({ kind: "snake", from, to })),
];

export const SNAKE_PORTAL_BY_FROM: ReadonlyMap<number, SnakePortal> = new Map(
  SNAKE_PORTALS.map((portal) => [portal.from, portal]),
);

export function snakePortalAt(square: number): SnakePortal | null {
  return SNAKE_PORTAL_BY_FROM.get(square) ?? null;
}

export const SNAKE_COLOR_LABELS: Record<SnakeColor, string> = {
  red: "Red",
  green: "Green",
  yellow: "Yellow",
  blue: "Blue",
};

export const SNAKE_BOT_NAMES: Record<SnakeColor, string> = {
  red: "Rattler Bot",
  green: "Mamba Bot",
  yellow: "Cobra Bot",
  blue: "Viper Bot",
};

export function seatColorsForCount(count: SnakeSeatCount): readonly SnakeColor[] {
  return SNAKE_SEAT_COLORS[count];
}

export interface Point {
  x: number;
  y: number;
}

export interface SnakeCell {
  row: number;
  col: number;
}

/** Row (0 = top) and column (0 = left) of a board square 1..100. */
export function squareToCell(square: number): SnakeCell {
  const s = Math.min(100, Math.max(1, Math.floor(square)));
  const k = Math.floor((s - 1) / 10);
  const offset = (s - 1) % 10;
  return {
    row: 9 - k,
    col: k % 2 === 0 ? offset : 9 - offset,
  };
}

/** Inverse of `squareToCell`: board square at a row/column. */
export function cellToSquare(row: number, col: number): number {
  const r = Math.min(9, Math.max(0, row));
  const c = Math.min(9, Math.max(0, col));
  const k = 9 - r;
  const offset = k % 2 === 0 ? c : 9 - c;
  return k * 10 + offset + 1;
}

/** Centre of a board square in viewBox units. */
export function cellCenter(square: number): Point {
  const { row, col } = squareToCell(square);
  return { x: col * SNAKE_CELL_SIZE + 50, y: row * SNAKE_CELL_SIZE + 50 };
}

/** Resting spot of the `index`-th token in the Start tray, in viewBox units. */
export function traySlot(index: number, count: number): Point {
  const slots = Math.max(1, count);
  const spacing = 136;
  return {
    x: 540 + (index - (slots - 1) / 2) * spacing,
    y: 1040,
  };
}

/** Visual tone (0..3) of a cell, cycling a 2x2-block checker in pairs. */
export function cellTone(row: number, col: number): number {
  return ((row % 2) * 2 + Math.floor(col / 2)) % 4;
}

/** Token disc diameter (viewBox units) for a solo token at a table size. */
export function baseTokenSize(playerCount: number): number {
  if (playerCount <= 2) return 58;
  if (playerCount === 3) return 50;
  return 44;
}

/** Token disc diameter when several tokens share one square. */
export function stackedTokenSize(count: number): number {
  if (count >= 4) return 34;
  if (count === 3) return 38;
  if (count === 2) return 44;
  return 58;
}

export interface SnakeTokenLayout {
  color: SnakeColor;
  name: string;
  isBot: boolean;
  position: number;
  /** Token centre in viewBox units. */
  x: number;
  y: number;
  size: number;
}

export interface SnakeTokenLayoutInput {
  players: ReadonlyArray<{ color: SnakeColor; name: string; isBot: boolean }>;
  positions: Record<SnakeColor, number>;
}

/**
 * Token centres for every seated player. Off-board tokens sit in the Start
 * tray; tokens on the same square fan out around the cell centre so none is
 * hidden.
 */
export function computeTokenLayouts(
  state: SnakeTokenLayoutInput,
): SnakeTokenLayout[] {
  const count = state.players.length;
  const base = baseTokenSize(count);
  const bySquare = new Map<number, SnakeColor[]>();
  for (const player of state.players) {
    const position = state.positions[player.color] ?? 0;
    if (position <= 0) continue;
    const list = bySquare.get(position) ?? [];
    list.push(player.color);
    bySquare.set(position, list);
  }

  return state.players.map((player, index) => {
    const position = state.positions[player.color] ?? 0;
    if (position <= 0) {
      const slot = traySlot(index, count);
      return {
        color: player.color,
        name: player.name,
        isBot: player.isBot,
        position,
        x: slot.x,
        y: slot.y,
        size: base,
      };
    }
    const center = cellCenter(position);
    const group = bySquare.get(position) ?? [player.color];
    if (group.length <= 1) {
      return {
        color: player.color,
        name: player.name,
        isBot: player.isBot,
        position,
        x: center.x,
        y: center.y,
        size: base,
      };
    }
    const stackIndex = group.indexOf(player.color);
    const angle = -Math.PI / 2 + (stackIndex * 2 * Math.PI) / group.length;
    const radius = group.length === 2 ? 22 : 24;
    return {
      color: player.color,
      name: player.name,
      isBot: player.isBot,
      position,
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
      size: stackedTokenSize(group.length),
    };
  });
}

/** Tray positions for a plain count (used by previews and tests). */
export function traySlots(count: number): Point[] {
  return Array.from({ length: count }, (_, index) => traySlot(index, count));
}

/* -------------------------------------------------------------------------
 * Portal geometry (SVG paths and ladder rails)
 * ------------------------------------------------------------------------- */

export interface LadderGeometry {
  kind: "ladder";
  portal: SnakePortal;
  start: Point;
  end: Point;
  railLeft: { x1: number; y1: number; x2: number; y2: number };
  railRight: { x1: number; y1: number; x2: number; y2: number };
  rungs: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

export interface SnakeGeometry {
  kind: "snake";
  portal: SnakePortal;
  start: Point;
  end: Point;
  c1: Point;
  c2: Point;
  path: string;
  /** Direction of travel at the head (unit vector). */
  dir: Point;
  eyes: [Point, Point];
}

export type PortalGeometry = LadderGeometry | SnakeGeometry;

const LADDER_FOOT_HALF = 14;
const LADDER_TOP_HALF = 9;
const SNAKE_HEAD_RADIUS = 12;

export function portalGeometry(portal: SnakePortal): PortalGeometry {
  const start = cellCenter(portal.from);
  const end = cellCenter(portal.to);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;

  if (portal.kind === "ladder") {
    const ux = dx / length;
    const uy = dy / length;
    // Left-hand perpendicular in screen coordinates.
    const px = -uy;
    const py = ux;
    const rail = (side: 1 | -1, footHalf: number, topHalf: number) => {
      const startHalf = footHalf * side;
      const endHalf = topHalf * side;
      return {
        x1: start.x + px * startHalf,
        y1: start.y + py * startHalf,
        x2: end.x + px * endHalf,
        y2: end.y + py * endHalf,
      };
    };
    const rungCount = Math.max(3, Math.floor(length / 46));
    const rungs: LadderGeometry["rungs"] = [];
    for (let i = 1; i <= rungCount; i += 1) {
      const t = i / (rungCount + 1);
      const half =
        LADDER_FOOT_HALF + (LADDER_TOP_HALF - LADDER_FOOT_HALF) * t;
      const cx = start.x + dx * t;
      const cy = start.y + dy * t;
      rungs.push({
        x1: cx + px * half,
        y1: cy + py * half,
        x2: cx - px * half,
        y2: cy - py * half,
      });
    }
    return {
      kind: "ladder",
      portal,
      start,
      end,
      railLeft: rail(1, LADDER_FOOT_HALF, LADDER_TOP_HALF),
      railRight: rail(-1, LADDER_FOOT_HALF, LADDER_TOP_HALF),
      rungs,
    };
  }

  const amp = Math.min(70, Math.max(26, length * 0.2));
  const sign = portal.from % 2 === 0 ? 1 : -1;
  const px = (-dy / length) * amp * sign;
  const py = (dx / length) * amp * sign;
  const c1 = {
    x: start.x + dx / 3 + px,
    y: start.y + dy / 3 + py,
  };
  const c2 = {
    x: start.x + (2 * dx) / 3 + px,
    y: start.y + (2 * dy) / 3 + py,
  };
  const path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)}, ${c2.x.toFixed(2)} ${c2.y.toFixed(2)}, ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  // Snakes drop from `from` to `to`: the head sits on `from` (the start of
  // the path) and the tail tapers out on `to`. The head tangent points back
  // along the curve toward the first control point.
  const tx = start.x - c1.x;
  const ty = start.y - c1.y;
  const tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl;
  const uy = ty / tl;
  // Perpendicular at the head.
  const hx = -uy;
  const hy = ux;
  const back = SNAKE_HEAD_RADIUS * 0.55;
  const eyes: [Point, Point] = [
    {
      x: start.x + hx * 5 + ux * back,
      y: start.y + hy * 5 + uy * back,
    },
    {
      x: start.x - hx * 5 + ux * back,
      y: start.y - hy * 5 + uy * back,
    },
  ];
  return {
    kind: "snake",
    portal,
    start,
    end,
    c1,
    c2,
    path,
    dir: { x: ux, y: uy },
    eyes,
  };
}

export const SNAKE_PORTAL_GEOMETRY: readonly PortalGeometry[] =
  SNAKE_PORTALS.map(portalGeometry);

/** Point along a portal at `t` in 0..1 (linear ladders, bezier snakes). */
export function samplePortal(portal: SnakePortal, t: number): Point {
  const clamped = Math.min(1, Math.max(0, t));
  const start = cellCenter(portal.from);
  const end = cellCenter(portal.to);
  if (portal.kind === "ladder") {
    return {
      x: start.x + (end.x - start.x) * clamped,
      y: start.y + (end.y - start.y) * clamped,
    };
  }
  const geometry = portalGeometry(portal);
  if (geometry.kind !== "snake") return start;
  const { c1, c2 } = geometry;
  const u = 1 - clamped;
  const a = u * u * u;
  const b = 3 * u * u * clamped;
  const c = 3 * u * clamped * clamped;
  const d = clamped * clamped * clamped;
  return {
    x: a * start.x + b * c1.x + c * c2.x + d * end.x,
    y: a * start.y + b * c1.y + c * c2.y + d * end.y,
  };
}

/** Colours in seat order for a given player count (helper for displays). */
export function seatOrder(count: SnakeSeatCount): readonly SnakeColor[] {
  return SNAKE_SEAT_COLORS[count];
}

export { SNAKE_COLORS };

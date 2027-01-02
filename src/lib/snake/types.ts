/**
 * Core Snakes & Ladders types (shared by the pure engine, the bot-less
 * auto-roller, the socket server and the browser). No runtime dependencies
 * and no Node/DOM APIs in this file.
 */

export const SNAKE_COLORS = ["red", "green", "yellow", "blue"] as const;
export type SnakeColor = (typeof SNAKE_COLORS)[number];

export const SNAKE_SEAT_COUNTS = [2, 3, 4] as const;
export type SnakeSeatCount = (typeof SNAKE_SEAT_COUNTS)[number];

/**
 * Seat colours per table size. Snakes & Ladders has no corners, so seats are
 * simply the first N colours of the shared HAK palette, in turn order.
 */
export const SNAKE_SEAT_COLORS: Record<SnakeSeatCount, readonly SnakeColor[]> = {
  2: ["red", "blue"],
  3: ["red", "green", "blue"],
  4: ["red", "green", "yellow", "blue"],
};

/** Tokens start off the board in the Start tray (position 0). */
export const SNAKE_START = 0;
/** Square 100 is the finish; the first token there wins. */
export const SNAKE_FINISH = 100;

/** Recent actions kept in state so late joiners can animate the latest move. */
export const SNAKE_ACTION_HISTORY = 32;

/** Maximum cumulative action history is bounded by the ring above. */

export const SNAKE_BOT_PACES = ["quick", "normal", "relaxed"] as const;
export type SnakeBotPace = (typeof SNAKE_BOT_PACES)[number];

/**
 * Bot "pace" is purely how fast a bot rolls. Snakes & Ladders has no decisions
 * (the die moves you), so there is deliberately no difficulty setting that
 * would pretend to change the odds.
 */
export const SNAKE_BOT_PACE_MS: Record<SnakeBotPace, number> = {
  quick: 450,
  normal: 950,
  relaxed: 1500,
};

export interface SnakePortal {
  kind: "ladder" | "snake";
  /** Square where the portal starts. */
  from: number;
  /** Square where the portal drops or lifts you. */
  to: number;
}

export interface SnakePlayer {
  color: SnakeColor;
  name: string;
  isBot: boolean;
}

export type SnakePhase = "roll" | "finished";

export type SnakeActionKind = "roll" | "forfeit";

/**
 * One resolved turn action. Dice rolls and their consequences are a single
 * atomic action, so every client can replay the same walk, portal ride and
 * result from `recentActions` alone.
 */
export interface SnakeAction {
  /** Monotonic action id (matches `SnakeState.actions`). */
  id: number;
  kind: SnakeActionKind;
  color: SnakeColor;
  dice: number;
  /** Position before the roll. */
  from: number;
  /** Square reached by the die before any portal, or null when no walk applies. */
  landing: number | null;
  /** Portal taken from `landing`, if any. */
  portal: SnakePortal | null;
  /** Final position after walk + portal. */
  to: number;
  /** True when the roll overshot 100 and the token stayed put. */
  skipped: boolean;
  /** True when the same player rolls again (a 6, except the third six). */
  extraTurn: boolean;
  /** Whose turn it is next (null once the game is won). */
  next: SnakeColor | null;
  /** True when this action moved the player's token onto 100. */
  won: boolean;
}

export interface SnakeState {
  /** Active players in turn order. */
  players: SnakePlayer[];
  /** Position per seat colour (0 = Start tray, 100 = finished). */
  positions: Record<SnakeColor, number>;
  turn: SnakeColor;
  /** Last roll (1..6), kept for the die face after the action resolves. */
  dice: number | null;
  /** Consecutive sixes rolled by the current player in this turn chain. */
  sixStreak: number;
  phase: SnakePhase;
  winner: SnakeColor | null;
  lastAction: SnakeAction | null;
  /** Bounded ring of the most recent actions, oldest first. */
  recentActions: SnakeAction[];
  /** Total dice rolls so far (monotonic — used for dice animation keys). */
  rolls: number;
  /** Total resolved actions so far (monotonic — action ids and ring reset). */
  actions: number;
  /** Ladders climbed per colour (statistics). */
  ladders: Record<SnakeColor, number>;
  /** Snakes slid down per colour (statistics). */
  snakes: Record<SnakeColor, number>;
}

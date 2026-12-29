/**
 * Core Ludo types (shared by the pure engine, the bot, the socket server and
 * the browser). No runtime dependencies and no Node/DOM APIs in this file.
 */

export const LUDO_COLORS = ["red", "green", "yellow", "blue"] as const;
export type LudoColor = (typeof LUDO_COLORS)[number];

export const LUDO_BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type LudoBotLevel = (typeof LUDO_BOT_LEVELS)[number];

export const LUDO_SEAT_COUNTS = [2, 3, 4] as const;
export type LudoSeatCount = (typeof LUDO_SEAT_COUNTS)[number];

/**
 * Seat colours per table size. Two-player Ludo uses the diagonal corners
 * (Red and Yellow) so both players race the same distance; three players use
 * Red, Green and Yellow; four players use all four corners.
 */
export const LUDO_SEAT_COLORS: Record<LudoSeatCount, readonly LudoColor[]> = {
  2: ["red", "yellow"],
  3: ["red", "green", "yellow"],
  4: ["red", "green", "yellow", "blue"],
};

export const LUDO_TOKENS_PER_PLAYER = 4;

/** Progress value of a token waiting in its yard. */
export const LUDO_YARD = -1;
/** Progress values 0..50 walk the main ring, 51..55 the private home lane. */
export const LUDO_MAIN_TRACK_LAST = 50;
export const LUDO_HOME_LANE_FIRST = 51;
export const LUDO_HOME = 56;

export interface LudoPlayer {
  color: LudoColor;
  name: string;
  isBot: boolean;
}

export type LudoPhase = "roll" | "move" | "finished";

export type LudoActionKind = "roll" | "move" | "forfeit" | "no-moves";

/**
 * The latest thing that happened. Stored in the state so every client can
 * announce the same event without a separate event channel (and late
 * joiners see the current situation too).
 */
export interface LudoAction {
  kind: LudoActionKind;
  color: LudoColor;
  dice?: number;
  tokenIndex?: number;
  from?: number;
  to?: number;
  enters?: boolean;
  reachedHome?: boolean;
  /** Colours of the opponents whose token(s) were sent back. */
  captured?: LudoColor[];
  capturedCount?: number;
  extraTurn?: boolean;
  /** Whose turn it is next (null once the game is over). */
  next?: LudoColor | null;
}

export interface LudoState {
  /** Active players in clockwise turn order. */
  players: LudoPlayer[];
  /** Progress per token (-1 yard, 0..50 main ring, 51..55 lane, 56 home). */
  tokens: Record<LudoColor, number[]>;
  turn: LudoColor;
  /** Last roll (1..6); kept for display while a move is pending/after it. */
  dice: number | null;
  /** Consecutive sixes rolled by the current player in this turn chain. */
  sixStreak: number;
  phase: LudoPhase;
  winner: LudoColor | null;
  lastAction: LudoAction | null;
  /** Total dice rolls so far (monotonic — used for dice animation keys). */
  rolls: number;
  /** Captures made per colour (statistics). */
  captures: Record<LudoColor, number>;
  /** Moves applied so far (monotonic). */
  moves: number;
}

export interface LudoCapture {
  color: LudoColor;
  tokenIndex: number;
  progress: number;
}

export interface LudoMove {
  tokenIndex: number;
  color: LudoColor;
  from: number;
  to: number;
  /** True when the token leaves the yard for its start square. */
  enters: boolean;
  /** Opponent tokens this move would send back to their yards. */
  captures: LudoCapture[];
  /** True when the token reaches home (progress 56). */
  finishes: boolean;
  /** Destination cannot be captured (safe square or private lane). */
  safe: boolean;
}

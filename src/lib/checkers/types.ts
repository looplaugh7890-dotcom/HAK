/**
 * Core Checkers (English draughts) types shared by the pure engine, the bot,
 * the socket server and the browser. No runtime dependencies, Node or DOM APIs.
 */

export const CHECKERS_COLORS = ["red", "black"] as const;
export type CheckersColor = (typeof CHECKERS_COLORS)[number];

export const CHECKERS_COLOR_LABELS: Record<CheckersColor, string> = {
  red: "Red",
  black: "Black",
};

export const CHECKERS_BOT_NAMES: Record<CheckersColor, string> = {
  red: "Crimson Bot",
  black: "Onyx Bot",
};

export const CHECKERS_BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type CheckersBotLevel = (typeof CHECKERS_BOT_LEVELS)[number];

export const CHECKERS_BOARD_SIZE = 8;
export const CHECKERS_BOARD_CELLS =
  CHECKERS_BOARD_SIZE * CHECKERS_BOARD_SIZE;

/** Half-moves without a capture or a man moving (40 moves by each player). */
export const CHECKERS_QUIET_LIMIT = 80;
/** The same position occurring this many times is a draw. */
export const CHECKERS_REPETITION_LIMIT = 3;

export interface CheckersPiece {
  color: CheckersColor;
  king: boolean;
}

/** 64 cells, row-major from row 0 (top) to row 7 (bottom). */
export type CheckersBoard = Array<CheckersPiece | null>;

/** One legal step: a quiet diagonal move or a single jump. */
export interface CheckersMove {
  from: number;
  to: number;
  color: CheckersColor;
  /** Square indices of the captured pieces (empty for a quiet move). */
  captures: number[];
  isCapture: boolean;
  /** A man landing on the far row becomes a king. */
  isPromotion: boolean;
}

/** A forced multi-jump in progress. */
export interface CheckersChain {
  color: CheckersColor;
  /** Square the piece currently occupies (where the next jump starts). */
  square: number;
  /** Square the whole turn started from. */
  from: number;
  /** Landing squares visited so far, in order. */
  path: number[];
  /** All captured square indices so far. */
  captures: number[];
  /** True once the man has been crowned during this turn. */
  kinged: boolean;
  /** True when the moving piece was a man at the start of the turn. */
  manMoved: boolean;
}

/** Summary of the latest completed (or in-progress) turn. */
export interface CheckersLastMove {
  color: CheckersColor;
  from: number;
  to: number;
  /** Landing squares in order; length > 1 for a multi-jump. */
  path: number[];
  /** All captured square indices, aggregated across the turn. */
  captures: number[];
  kinged: boolean;
  chained: boolean;
}

export interface CheckersHistoryEntry extends CheckersLastMove {
  /** 1-based completed turn number. */
  moveNumber: number;
}

export type CheckersWinReason = "no-pieces" | "no-moves" | "resign";
export type CheckersDrawReason = "forty-move" | "repetition";

export interface CheckersState {
  board: CheckersBoard;
  turn: CheckersColor;
  /** Non-null while the player must continue a multi-jump. */
  chain: CheckersChain | null;
  winner: CheckersColor | null;
  winReason: CheckersWinReason | null;
  drawReason: CheckersDrawReason | null;
  lastMove: CheckersLastMove | null;
  history: CheckersHistoryEntry[];
  /** Half-moves since the last capture or man move (40-move rule). */
  quietPlies: number;
  /** Repetition counts keyed by `positionKey`. */
  positionCounts: Record<string, number>;
  /** Completed turns so far. */
  moves: number;
  /** Captures made per colour. */
  captures: Record<CheckersColor, number>;
}

export interface CreateCheckersOptions {
  /** Custom board for puzzles/tests; defaults to the standard start. */
  board?: CheckersBoard;
  turn?: CheckersColor;
  quietPlies?: number;
}

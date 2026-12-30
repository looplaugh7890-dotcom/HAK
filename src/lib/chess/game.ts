import { Chess, type Color, type Move, type Square } from "chess.js";

/**
 * Thin, defensive wrappers around chess.js.
 *
 * All chess rules in ChessVerse come from chess.js — this module exists only to
 * (a) stop exceptions leaking into UI code, and (b) expose the small set of
 * derived facts the board and game-over logic need.
 */

export type { Square, Color, Move };
export { Chess };

export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

export interface GameStatus {
  isGameOver: boolean;
  result: GameResult;
  /** Human-readable reason, e.g. "Checkmate", "Stalemate", "Threefold repetition". */
  reason: string;
  /** Set when the side to move is in check. */
  checkSquare: Square | null;
  /** Set on checkmate: the mated side. */
  matedColor: Color | null;
}

export function createChess(fen?: string): Chess {
  return new Chess(fen);
}

/** Destination squares a piece on `square` may legally move to. */
export function legalDestinations(chess: Chess, square: Square): Square[] {
  try {
    return chess.moves({ square, verbose: true }).map((m) => m.to);
  } catch {
    // chess.js throws when the square holds no piece of the side to move.
    return [];
  }
}

/**
 * Attempt a move. Returns `null` instead of throwing when it is illegal, so
 * callers never have to guard against chess.js exceptions.
 */
export function tryMove(
  chess: Chess,
  from: Square,
  to: Square,
  promotion?: "q" | "r" | "b" | "n",
): Move | null {
  try {
    return chess.move({ from, to, promotion });
  } catch {
    return null;
  }
}

/** True when the from→to move would require a promotion choice. */
export function needsPromotion(chess: Chess, from: Square, to: Square): boolean {
  try {
    return chess
      .moves({ square: from, verbose: true })
      .some((m) => m.to === to && m.promotion !== undefined);
  } catch {
    return false;
  }
}

/** The king square of the side currently in check, or `null`. */
export function checkedKingSquare(chess: Chess): Square | null {
  if (!chess.isCheck()) return null;
  const sideToMove = chess.turn();
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type === "k" && cell.color === sideToMove) {
        return cell.square as Square;
      }
    }
  }
  return null;
}

/**
 * Derive the terminal state of a position.
 *
 * Note: chess.js reports draws for stalemate, insufficient material,
 * threefold repetition and the 50-move rule collectively via `isDraw()`, so we
 * refine the reason here for display.
 */
export function getGameStatus(chess: Chess): GameStatus {
  const checkSquare = checkedKingSquare(chess);

  if (chess.isCheckmate()) {
    const matedColor = chess.turn();
    return {
      isGameOver: true,
      result: matedColor === "w" ? "0-1" : "1-0",
      reason: "Checkmate",
      checkSquare,
      matedColor,
    };
  }

  if (chess.isStalemate()) {
    return {
      isGameOver: true,
      result: "1/2-1/2",
      reason: "Stalemate",
      checkSquare: null,
      matedColor: null,
    };
  }

  if (chess.isThreefoldRepetition()) {
    return {
      isGameOver: true,
      result: "1/2-1/2",
      reason: "Draw by threefold repetition",
      checkSquare,
      matedColor: null,
    };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      isGameOver: true,
      result: "1/2-1/2",
      reason: "Draw by insufficient material",
      checkSquare: null,
      matedColor: null,
    };
  }

  if (chess.isDraw()) {
    return {
      isGameOver: true,
      result: "1/2-1/2",
      reason: "Draw by the 50-move rule",
      checkSquare,
      matedColor: null,
    };
  }

  return {
    isGameOver: false,
    result: "*",
    reason: chess.isCheck() ? "Check" : "",
    checkSquare,
    matedColor: null,
  };
}

/** Replay a list of SAN moves from the start position. Throws on bad input. */
export function replaySan(sans: string[], fen?: string): Chess {
  const chess = new Chess(fen);
  for (const san of sans) {
    chess.move(san);
  }
  return chess;
}

/**
 * Position after replaying `sans` from `startFen`, keeping chess.js's full
 * move history so history-dependent rules (threefold repetition, 50-move
 * draw) see every prior position. A bare `new Chess(fen)` has no history and
 * can never detect a repetition.
 */
export function positionAfterHistory(
  startFen: string,
  sans: readonly string[],
): Chess {
  const chess = new Chess(startFen);
  for (const san of sans) {
    try {
      chess.move(san);
    } catch {
      // Stop at the first move that cannot be replayed; callers only pass
      // SAN lists they have already validated.
      break;
    }
  }
  return chess;
}

/** Replay from a list of verbose moves (uses their recorded FENs). */
export function replayMoves(moves: Move[]): Chess {
  const chess = new Chess();
  for (const m of moves) {
    chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  }
  return chess;
}

export function squareColor(square: Square): "light" | "dark" {
  const file = square.charCodeAt(0) - 97; // 'a' -> 0
  const rank = square.charCodeAt(1) - 49; // '1' -> 0
  return (file + rank) % 2 === 0 ? "light" : "dark";
}

/** Squares the board should tint for the last move made. */
export function lastMoveSquares(move: Move | null): Square[] {
  return move ? [move.from, move.to] : [];
}

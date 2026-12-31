import { applyMove, getLegalMoves, squareToRowCol } from "./engine";
import {
  CHECKERS_BOARD_CELLS,
  type CheckersBoard,
  type CheckersBotLevel,
  type CheckersColor,
  type CheckersMove,
  type CheckersState,
} from "./types";

/**
 * Checkers bot opponent.
 *
 * Three levels share one positional evaluation function:
 *  - `easy` picks uniformly at random among legal moves.
 *  - `medium` searches 2 plies (its move + the opponent's best reply).
 *  - `hard` searches 4 plies with alpha-beta pruning.
 *
 * The bot only chooses among the moves `getLegalMoves` reports, so it can
 * never produce an illegal move at any difficulty and always respects
 * mandatory captures and chained jumps.
 */

const WIN_SCORE = 1_000_000;

const MAN_VALUE = 100;
const KING_VALUE = 165;

/** Row a colour's pieces start on (its back row). */
const HOME_ROW: Record<CheckersColor, number> = { red: 7, black: 0 };

/**
 * Static evaluation in centipawn-like units from `color`'s point of view:
 * material, promotion progress, central control and back-row defence.
 */
export function evaluateBoard(board: CheckersBoard, color: CheckersColor): number {
  let score = 0;
  for (let square = 0; square < CHECKERS_BOARD_CELLS; square += 1) {
    const piece = board[square];
    if (!piece) continue;
    const { row, col } = squareToRowCol(square);
    const sign = piece.color === color ? 1 : -1;
    let value: number;
    if (piece.king) {
      value = KING_VALUE + (3.5 - Math.abs(col - 3.5)) * 3;
    } else {
      // How far the man has travelled toward its promotion row.
      const advance =
        piece.color === "red"
          ? HOME_ROW.red - row
          : row - HOME_ROW.black;
      value =
        MAN_VALUE +
        advance * 5 +
        (3.5 - Math.abs(col - 3.5)) * 2;
      // Guarding the back row slows the opponent's runners.
      if (row === HOME_ROW[piece.color]) value += 8;
    }
    score += sign * value;
  }
  return score;
}

function terminalScore(state: CheckersState, rootColor: CheckersColor, depth: number): number {
  if (state.winner !== null) {
    return state.winner === rootColor ? WIN_SCORE + depth : -WIN_SCORE - depth;
  }
  return 0;
}

/**
 * Negamax-style search from `rootColor`'s point of view. Because a chained
 * jump keeps the same player to move, the sign is chosen from `state.turn`
 * rather than from the search depth.
 */
function search(
  state: CheckersState,
  depth: number,
  alpha: number,
  beta: number,
  rootColor: CheckersColor,
): number {
  if (state.winner !== null || state.drawReason !== null) {
    return terminalScore(state, rootColor, depth);
  }
  if (depth <= 0) {
    return evaluateBoard(state.board, rootColor);
  }
  const moves = getLegalMoves(state);
  if (moves.length === 0) {
    return terminalScore(state, rootColor, depth);
  }

  const maximizing = state.turn === rootColor;
  if (maximizing) {
    let best = -Infinity;
    for (const move of moves) {
      const next = applyMove(state, move.from, move.to);
      const score = search(next, depth - 1, alpha, beta, rootColor);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of moves) {
    const next = applyMove(state, move.from, move.to);
    const score = search(next, depth - 1, alpha, beta, rootColor);
    if (score < best) best = score;
    if (best < beta) beta = best;
    if (alpha >= beta) break;
  }
  return best;
}

const SEARCH_DEPTH: Record<CheckersBotLevel, number> = {
  easy: 0,
  medium: 2,
  hard: 4,
};

/** Try captures and promotions first so alpha-beta prunes sooner. */
function orderMoves(moves: CheckersMove[]): CheckersMove[] {
  return moves
    .map((move, index) => ({ move, index }))
    .sort((a, b) => {
      if (a.move.isCapture !== b.move.isCapture) return a.move.isCapture ? -1 : 1;
      if (a.move.isPromotion !== b.move.isPromotion) return a.move.isPromotion ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.move);
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Choose a legal move for the side to move. `level` selects the search depth;
 * `rng` breaks ties (and drives the easy bot) so games and tests are
 * repeatable. Throws only when the position has no legal move at all.
 */
export function chooseBotMove(
  state: CheckersState,
  level: CheckersBotLevel = "medium",
  rng: () => number = Math.random,
): CheckersMove {
  const moves = getLegalMoves(state);
  if (moves.length === 0) {
    throw new Error("The bot has no legal move to choose.");
  }
  if (moves.length === 1) return moves[0];

  if (level === "easy") {
    const pick = Math.min(moves.length - 1, Math.floor(rng() * moves.length));
    return moves[pick];
  }

  const rootColor = state.turn;
  const depth = SEARCH_DEPTH[level];
  const candidates = shuffled(orderMoves(moves), rng);
  let best = candidates[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;

  for (const move of candidates) {
    const next = applyMove(state, move.from, move.to);
    // A chained jump keeps the mover on turn, which the search handles via
    // `state.turn`; the remaining depth is one less than the level depth.
    const score = search(next, depth - 1, alpha, Infinity, rootColor);
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
    if (score > alpha) alpha = score;
  }
  return best;
}

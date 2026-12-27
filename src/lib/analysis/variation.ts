/**
 * Custom variation ("what if") lines on the analysis board.
 *
 * A variation never mutates the analysed game: it is a small side branch
 * anchored at a ply of the game (`basePly`) with its own list of played
 * moves and a view cursor. All moves are validated by chess.js before they
 * are stored — an illegal trial move returns `null`.
 */

import { Chess, type Square } from "chess.js";
import type { PromotionPiece } from "@/stores/game-store";

export interface VariationMove {
  san: string;
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  /** FEN immediately after this trial move. */
  fen: string;
}

export interface VariationState {
  /** Game ply whose position the variation starts from (0 = start position). */
  basePly: number;
  /** Trial moves played from that base position. */
  moves: VariationMove[];
  /** Which point of the variation the board shows (0 = base position). */
  viewIndex: number;
}

/** Engine evaluation of one variation position (real Stockfish output only). */
export interface VariationEvalState {
  /** FEN that was searched — guards against showing a stale evaluation. */
  fen: string;
  status: "searching" | "done" | "error";
  depth?: number;
  cp?: number;
  mate?: number;
  bestSan?: string | null;
  pv?: string[];
  error?: string;
}

function moveToVariationMove(move: {
  san: string;
  from: string;
  to: string;
  promotion?: string;
}, fen: string): VariationMove {
  return {
    san: move.san,
    from: move.from as Square,
    to: move.to as Square,
    ...(move.promotion
      ? { promotion: move.promotion as PromotionPiece }
      : {}),
    fen,
  };
}

/** Validate and play a from→to move in `fen`; null when illegal. */
export function playVariationMove(
  fen: string,
  from: Square,
  to: Square,
  promotion?: PromotionPiece,
): VariationMove | null {
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from,
      to,
      ...(promotion ? { promotion } : {}),
    });
    if (!move) return null;
    return moveToVariationMove(move, chess.fen());
  } catch {
    return null;
  }
}

/** Validate and play a SAN move in `fen`; null when illegal. */
export function playVariationSan(fen: string, san: string): VariationMove | null {
  try {
    const chess = new Chess(fen);
    const move = chess.move(san);
    if (!move) return null;
    return moveToVariationMove(move, chess.fen());
  } catch {
    return null;
  }
}

/** FEN shown by a variation at `viewIndex` (clamped to its moves). */
export function variationFen(
  baseFen: string,
  moves: VariationMove[],
  viewIndex: number,
): string {
  if (viewIndex <= 0 || moves.length === 0) return baseFen;
  const index = Math.min(viewIndex, moves.length);
  return moves[index - 1].fen;
}

/**
 * Append a trial move. When a variation already exists, anything after the
 * currently viewed move is discarded first, so moving from an earlier point
 * branches the trial line like a normal analysis board.
 */
export function appendVariationMove(
  current: VariationState | null,
  basePly: number,
  move: VariationMove,
): VariationState {
  if (!current) {
    return { basePly, moves: [move], viewIndex: 1 };
  }
  const kept = current.moves.slice(0, current.viewIndex);
  return {
    basePly: current.basePly,
    moves: [...kept, move],
    viewIndex: kept.length + 1,
  };
}

/** Format a variation as SAN with move numbers for display. */
export function formatVariationLine(
  basePly: number,
  moves: VariationMove[],
  max = 16,
): string {
  const parts: string[] = [];
  for (let i = 0; i < Math.min(moves.length, max); i++) {
    const ply = basePly + i;
    const moveNumber = Math.floor(ply / 2) + 1;
    const whiteMove = ply % 2 === 0;
    parts.push(whiteMove ? `${moveNumber}. ${moves[i].san}` : `${moveNumber}... ${moves[i].san}`);
  }
  if (moves.length > max) parts.push("…");
  return parts.join(" ");
}

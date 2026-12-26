import { Chess } from "chess.js";

/** Piece values used for the on-board material advantage indicator. */
export const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export interface MaterialSummary {
  /** Positive = White ahead, negative = Black ahead, in pawns. */
  advantage: number;
  /** Advantage rounded for display (e.g. +2, -1). */
  display: string;
  /** Pieces captured by White (Black pieces). */
  capturedByWhite: string[];
  /** Pieces captured by Black (White pieces). */
  capturedByBlack: string[];
}

const LETTER_TO_TYPE: Record<string, string> = {
  p: "p",
  n: "n",
  b: "b",
  r: "r",
  q: "q",
  k: "k",
};

/**
 * Compute material balance from a FEN by comparing each side's starting
 * material against what remains on the board. No heuristics, no estimates.
 */
export function getMaterialSummary(fen: string): MaterialSummary {
  const chess = new Chess(fen);

  const counts: Record<"w" | "b", Record<string, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
  };

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const type = LETTER_TO_TYPE[cell.type];
      if (type) counts[cell.color][type] += 1;
    }
  }

  const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };

  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];

  for (const type of ["q", "r", "b", "n", "p"]) {
    const missingBlack = START[type] - counts.b[type];
    const missingWhite = START[type] - counts.w[type];
    for (let i = 0; i < Math.max(0, missingBlack); i++) capturedByWhite.push(type);
    for (let i = 0; i < Math.max(0, missingWhite); i++) capturedByBlack.push(type);
  }

  let score = 0;
  for (const type of Object.keys(PIECE_VALUES)) {
    score += (counts.w[type] - counts.b[type]) * PIECE_VALUES[type];
  }

  return {
    advantage: score,
    display: score === 0 ? "" : score > 0 ? `+${score}` : `${score}`,
    capturedByWhite,
    capturedByBlack,
  };
}

/** Total material of one colour in centipawns (`PIECE_VALUES` × 100). */
function materialCpFor(fen: string, color: "w" | "b"): number {
  const chess = new Chess(fen);
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color) continue;
      total += (PIECE_VALUES[cell.type] ?? 0) * 100;
    }
  }
  return total;
}

/**
 * Change in one colour's material between two positions, in centipawns.
 * Positive = the colour gained material, negative = it lost material.
 *
 * This is a straight board comparison — no estimation. Promotions, captures
 * and en-passant all fall out of the FENs themselves, so a queen promotion
 * (+800) or a hung knight (−300) is read exactly.
 */
export function materialDeltaCp(
  fenBefore: string,
  fenAfter: string,
  color: "w" | "b",
): number {
  return materialCpFor(fenAfter, color) - materialCpFor(fenBefore, color);
}

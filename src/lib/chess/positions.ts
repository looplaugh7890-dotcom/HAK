import { Chess } from "chess.js";

/**
 * Every position of a game, derived from its SAN list.
 *
 * Both the browser (display) and the server (storage) build positions here,
 * so an analysis row and its stored record can never describe different
 * boards. The client never supplies a FEN: it comes from chess.js replaying
 * the moves.
 */

export interface Position {
  /** FEN of this position. */
  fen: string;
  /** Side to move. */
  turn: "w" | "b";
  /** Legal moves available here — 1 means the next move was forced. */
  legalMoveCount: number;
}

/** Start position plus one entry per move, in order. */
export function buildPositions(
  sans: string[],
  startFen?: string,
): Position[] {
  const chess = new Chess(startFen);
  const positions: Position[] = [
    { fen: chess.fen(), turn: chess.turn(), legalMoveCount: chess.moves().length },
  ];

  for (const san of sans) {
    const move = chess.move(san);
    positions.push({
      fen: move.after,
      turn: chess.turn(),
      legalMoveCount: chess.moves().length,
    });
  }

  return positions;
}

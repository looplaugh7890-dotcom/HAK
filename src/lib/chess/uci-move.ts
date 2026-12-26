import { Chess } from "chess.js";

/**
 * UCI ↔ SAN conversion for engine output.
 *
 * The engine speaks coordinate notation (`e2e4`, `e7e8q`) while everything
 * the user sees and everything stored is SAN. Both the browser (display) and
 * the server (storage) convert here, so a stored `bestMove` and the badge
 * next to it on screen are produced by the same code.
 *
 * Conversion is done by actually playing the move with chess.js: an illegal
 * move returns `null` rather than being re-spelled, and a principal variation
 * stops at the first move that does not fit the position.
 */

/** SAN for a UCI move in `fen`, or `null` when it is not legal there. */
export function uciToSan(fen: string, uci: string): string | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4] ?? "q",
    });
    return move ? move.san : null;
  } catch {
    return null;
  }
}

/**
 * Convert a UCI principal variation to SAN, stopping at the first move that
 * is not legal. The PV is display-only, so a truncated line is reported as a
 * shorter line rather than failing the whole analysis.
 */
export function pvToSan(fen: string, uci: string[]): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const move of uci) {
    try {
      const parsed = chess.move({
        from: move.slice(0, 2),
        to: move.slice(2, 4),
        promotion: move[4] ?? "q",
      });
      if (!parsed) break;
      sans.push(parsed.san);
    } catch {
      break;
    }
  }
  return sans;
}

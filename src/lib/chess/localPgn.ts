/**
 * PGN for a local Play game, built by replaying its SAN moves through
 * chess.js so every header and the movetext result are real.
 *
 * Used for Copy PGN and for the "Analyse this game" link after a local game
 * ends (checkmate, draw or resignation). A custom starting FEN is recorded
 * with the standard `SetUp` + `FEN` header pair so analysis restores the
 * exact starting position instead of assuming the initial array.
 */

import { Chess } from "chess.js";
import type { GameResult } from "./game";

export interface LocalPgnOptions {
  startFen?: string;
  /** Defaults to `*` (unfinished). */
  result?: GameResult;
  /** Injectable for deterministic tests; defaults to the current date. */
  date?: Date;
  /** Event header; defaults to "Local game". */
  event?: string;
  /** White player header; defaults to "White". */
  white?: string;
  /** Black player header; defaults to "Black". */
  black?: string;
}

export function formatPgnDate(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}.${month}.${day}`;
}

export function buildLocalPgn(
  sans: string[],
  options: LocalPgnOptions = {},
): string {
  const chess = new Chess(options.startFen);
  for (const san of sans) {
    if (!chess.move(san)) {
      throw new Error(`Could not replay local move ${san}`);
    }
  }

  const standardFen = new Chess().fen();
  if (options.startFen && options.startFen !== standardFen) {
    chess.setHeader("SetUp", "1");
    chess.setHeader("FEN", options.startFen);
  }

  chess.setHeader("Event", options.event ?? "Local game");
  chess.setHeader("Site", "HAK (Horse and King)");
  chess.setHeader("Date", formatPgnDate(options.date));
  chess.setHeader("Round", "-");
  chess.setHeader("White", options.white ?? "White");
  chess.setHeader("Black", options.black ?? "Black");
  chess.setHeader("Result", options.result ?? "*");

  return chess.pgn();
}

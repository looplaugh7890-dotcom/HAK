import { Chess } from "chess.js";
import { identifyOpening, formatOpening, type OpeningIdentification } from "./openings";
import type { GameResult } from "./game";

/**
 * PGN parsing / serialisation.
 *
 * Parsing is delegated to chess.js (`loadPgn`), which validates every move in
 * the game — we never accept a move sequence that chess.js rejects.
 */

export class PgnParseError extends Error {
  constructor(
    message: string,
    /** 1-based index of the game inside the submitted text, when known. */
    public readonly gameIndex?: number,
  ) {
    super(message);
    this.name = "PgnParseError";
  }
}

export interface PgnGame {
  /** Index of this game within the submitted text (0-based). */
  index: number;
  /** The raw PGN text of this single game. */
  pgn: string;
  headers: Record<string, string>;
  /** SAN move list, validated by chess.js. */
  sans: string[];
  /**
   * Starting position, present only for games that carry a `[FEN ...]` +
   * `[SetUp "1"]` pair (composed positions, problems, Chess960 start setups).
   * Undefined means the standard initial position.
   */
  initialFen?: string;
  finalFen: string;
  result: GameResult;
  whitePlayer: string;
  blackPlayer: string;
  event?: string;
  site?: string;
  date?: string;
  round?: string;
  timeControl?: string;
  eco?: string;
  opening?: string;
  openingInfo?: OpeningIdentification;
  totalMoves: number;
}

/**
 * Split a (possibly multi-game) PGN into individual game texts.
 *
 * Standard PGN separates games with a blank line and begins each with an
 * `[Event ...]` tag. We split on that tag at line start, which is more reliable
 * than counting blank lines (movetext also contains them).
 */
export function splitPgnGames(input: string): string[] {
  const text = input.replace(/^\uFEFF/, "").trim();
  if (!text) return [];

  if (!/^\[Event\s/m.test(text)) {
    // Single game without a full seven-tag roster.
    return [text];
  }

  const parts = text
    .split(/(?=^\[Event\s)/m)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [text];
}

const RESULT_PATTERN = /^(1-0|0-1|1\/2-1\/2|\*)$/;

function coerceResult(value: string | undefined): GameResult {
  return value && RESULT_PATTERN.test(value) ? (value as GameResult) : "*";
}

/** Parse exactly one PGN game. Throws `PgnParseError` when invalid. */
export function parsePgnGame(text: string, index = 0): PgnGame {
  const chess = new Chess();

  try {
    chess.loadPgn(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new PgnParseError(
      `Game ${index + 1} could not be parsed: ${detail}`,
      index,
    );
  }

  const headers = chess.getHeaders();
  const sans = chess.history();
  const result = coerceResult(headers.Result);
  const openingInfo = identifyOpening(sans);

  // Only trust the FEN header when the game declares a setup position; chess.js
  // has already validated it by successfully loading the game from it.
  const fenHeader = headers.FEN?.trim();
  const initialFen =
    headers.SetUp === "1" && fenHeader ? fenHeader : undefined;

  if (sans.length === 0 && result === "*") {
    throw new PgnParseError(
      `Game ${index + 1} contains no moves and no result.`,
      index,
    );
  }

  return {
    index,
    pgn: chess.pgn(),
    headers,
    sans,
    initialFen,
    finalFen: chess.fen(),
    result,
    whitePlayer: headers.White?.trim() || "White",
    blackPlayer: headers.Black?.trim() || "Black",
    event: headers.Event?.trim(),
    site: headers.Site?.trim(),
    date: headers.Date?.trim(),
    round: headers.Round?.trim(),
    timeControl: headers.TimeControl?.trim(),
    eco: openingInfo?.eco ?? headers.ECO?.trim(),
    opening: formatOpening(openingInfo) ?? headers.Opening?.trim(),
    openingInfo,
    // PGN counts a full move as a pair of plies.
    totalMoves: Math.ceil(sans.length / 2),
  };
}

export interface PgnParseResult {
  games: PgnGame[];
  errors: Array<{ index: number; message: string }>;
}

/**
 * Parse a PGN document that may contain several games.
 *
 * Valid games are returned even when others fail, so a user importing a large
 * file is not forced to fix every problem before keeping the good games.
 */
export function parsePgn(input: string): PgnParseResult {
  const chunks = splitPgnGames(input);
  const games: PgnGame[] = [];
  const errors: Array<{ index: number; message: string }> = [];

  chunks.forEach((chunk, i) => {
    try {
      games.push(parsePgnGame(chunk, i));
    } catch (error) {
      errors.push({
        index: i,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  return { games, errors };
}

/** Serialise a chess.js instance back to PGN with the given headers. */
export function toPgn(chess: Chess, headers: Record<string, string> = {}): string {
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null && value !== "") {
      chess.setHeader(key, value);
    }
  }
  return chess.pgn();
}

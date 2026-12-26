/**
 * UCI protocol parsing.
 *
 * Everything here is pure string/number handling with no DOM or Worker
 * dependency, so the exact code that interprets engine output can be unit
 * tested and reused. Nothing in this file invents a value: an unparseable
 * line returns `null` rather than a guess.
 *
 * Protocol reference: https://www.chessprogramming.org/UCI
 */

/** A score reported by the engine, still in side-to-move terms. */
export type EngineScore =
  | { kind: "cp"; value: number }
  | { kind: "mate"; value: number };

/** One `info` line, partially parsed — only the fields we actually show. */
export interface SearchInfo {
  depth?: number;
  seldepth?: number;
  multipv?: number;
  score?: EngineScore;
  nodes?: number;
  nps?: number;
  time?: number;
  /** Principal variation in UCI coordinate notation. */
  pv?: string[];
}

export interface BestMoveResult {
  bestmove?: string;
  ponder?: string;
}

/** Mate scores are mapped onto the centipawn scale for comparisons. */
export const MATE_CP = 10_000;
/** Each extra move to mate costs 10cp on that scale. */
const MATE_MOVE_COST = 10;

function toInt(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Parse an `info` line.
 *
 * Returns `null` for anything that is not an info line (including
 * `info string ...` chatter, which carries no evaluation).
 */
export function parseInfo(line: string): SearchInfo | null {
  if (!line.startsWith("info ")) return null;

  const tokens = line.split(/\s+/);
  const info: SearchInfo = {};

  for (let i = 1; i < tokens.length; i++) {
    const key = tokens[i];
    switch (key) {
      case "depth":
        info.depth = toInt(tokens[++i]);
        break;
      case "seldepth":
        info.seldepth = toInt(tokens[++i]);
        break;
      case "multipv":
        info.multipv = toInt(tokens[++i]);
        break;
      case "nodes":
        info.nodes = toInt(tokens[++i]);
        break;
      case "nps":
        info.nps = toInt(tokens[++i]);
        break;
      case "time":
        info.time = toInt(tokens[++i]);
        break;
      case "score": {
        const kind = tokens[++i];
        const value = toInt(tokens[i + 1]);
        if (value === undefined) break;
        i++; // consume the value
        if (kind === "cp") info.score = { kind: "cp", value };
        else if (kind === "mate") info.score = { kind: "mate", value };
        break;
      }
      case "pv": {
        const pv = tokens.slice(i + 1).filter((t) => isUciMove(t));
        if (pv.length > 0) info.pv = pv;
        i = tokens.length; // pv is always the last field we care about
        break;
      }
      default:
        // Skip the value of unknown numeric options (currmove, hashfull, …)
        // when the next token is a plain value rather than another key.
        break;
    }
  }

  // An info line without a score carries no evaluation.
  return info.score ? info : null;
}

/** Parse a `bestmove` line. Returns `null` when the line does not match. */
export function parseBestMove(line: string): BestMoveResult | null {
  if (!line.startsWith("bestmove")) return null;
  const tokens = line.split(/\s+/);
  const result: BestMoveResult = {};
  if (tokens[1] && tokens[1] !== "(none)") result.bestmove = tokens[1];
  if (tokens[2] === "ponder" && tokens[3]) result.ponder = tokens[3];
  return result;
}

/** Parse `id name …` / `id author …`. */
export function parseId(
  line: string,
): { key: "name" | "author"; value: string } | null {
  if (!line.startsWith("id ")) return null;
  const rest = line.slice(3);
  if (rest.startsWith("name ")) return { key: "name", value: rest.slice(5).trim() };
  if (rest.startsWith("author ")) return { key: "author", value: rest.slice(7).trim() };
  return null;
}

/** `e2e4`, `e7e8q` — the shape of a UCI move. */
export function isUciMove(token: string): boolean {
  return /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token);
}

/**
 * Convert an engine score to centipawns **from White's perspective**.
 *
 * UCI reports `cp`/`mate` relative to the side to move, so Black's
 * evaluations are negated. Mate scores are mapped to ±(10000 − 10·n) so they
 * sort correctly against centipawn scores while still reading as a mate in
 * the UI (which checks `kind === "mate"`).
 */
export function scoreToWhiteCp(score: EngineScore, turn: "w" | "b"): number {
  const sideSign = turn === "w" ? 1 : -1;

  if (score.kind === "cp") return score.value * sideSign;

  // `mate 3` = the side to move mates in 3; `mate -2` = is mated in 2.
  const whiteMates = score.value > 0 ? turn === "w" : turn === "b";
  const magnitude = Math.max(
    MATE_CP - MATE_MOVE_COST * Math.abs(score.value),
    MATE_CP / 2, // never let a long mate score below a plain winning eval
  );
  const sign = whiteMates ? 1 : -1;
  return sign * magnitude;
}

/**
 * Convert an engine score to White's perspective as `{ cp, mate? }`.
 *
 * This is the single conversion used by the analysis pipeline and by the
 * multiplayer live-evaluation bar, so both always read a position the same
 * way. `mate` is White's distance to mate (negative when White is getting
 * mated), matching `EvalBar`'s contract.
 */
export function scoreToWhite(
  score: EngineScore,
  turn: "w" | "b",
): { cp: number; mate?: number } {
  const cp = scoreToWhiteCp(score, turn);
  if (score.kind !== "mate") return { cp };
  const whiteMates = score.value > 0 ? turn === "w" : turn === "b";
  return { cp, mate: (whiteMates ? 1 : -1) * Math.abs(score.value) };
}

/** Human-readable evaluation for display, e.g. `+1.34`, `M4`, `-M12`. */
export function formatScore(score: EngineScore, turn: "w" | "b"): string {
  const cp = scoreToWhiteCp(score, turn);
  if (score.kind === "mate") {
    const moves = Math.abs(score.value);
    return `${cp > 0 ? "+" : "-"}M${moves}`;
  }
  const pawns = cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

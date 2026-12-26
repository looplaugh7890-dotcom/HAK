/**
 * Game analysis runner.
 *
 * Walks every position of a game (start position + one per move), asks the
 * engine to search each one, and collects the results in order. Positions
 * are built with chess.js from the SAN list the caller supplies — the same
 * list the server derives from the stored PGN — so the evaluations line up
 * with plies by construction.
 *
 * Nothing here fabricates a number: an unfinished run reports how many
 * positions it actually completed and is never padded out.
 */

import { Chess } from "chess.js";
import { buildPositions } from "@/lib/chess/positions";
import type { EngineSession } from "./stockfish";
import { MATE_CP, scoreToWhite, type SearchInfo } from "./uci";

export { buildPositions };

/** One alternative engine line, in White-perspective terms like `cp`. */
export interface PositionLine {
  /** Root move of the line, UCI notation. */
  move: string;
  /** Evaluation from White's perspective, centipawns (mate mapped). */
  cp: number;
  /** Moves to mate from White's perspective when the score was a mate. */
  mate?: number;
  /** Depth this line was reported at. */
  depth: number;
}

export interface PositionEval {
  /** 0-based ply index; 0 is the start position. */
  ply: number;
  /** The FEN that was searched. */
  fen: string;
  /** Side to move in that position. */
  turn: "w" | "b";
  /** Evaluation from White's perspective, centipawns (mate mapped). */
  cp: number;
  /** Moves to mate from White's perspective when the score was a mate. */
  mate?: number;
  /** Engine's first choice, UCI notation. */
  bestMove: string;
  /** Principal variation, UCI notation. */
  pv: string[];
  /** Depth this position was actually searched to. */
  depth: number;
  nodes?: number;
  /**
   * All searched lines (best first) when MultiPV was requested — the
   * classification engine measures move uniqueness from these. Absent for
   * single-line runs; nothing is ever synthesised to fill it.
   */
  lines?: PositionLine[];
  /**
   * True when the position is already decided by the rules (checkmate or
   * stalemate) and was not searched: `cp` / `mate` come from `terminalEval`,
   * `bestMove` is empty and `depth` is 0. Never set on searched positions.
   */
  terminal?: boolean;
}

export interface LiveProgress {
  /** Positions finished so far. */
  done: number;
  /** Positions in the game (start position included). */
  total: number;
  /** Position currently being searched. */
  currentPly: number;
  /** Live numbers from the in-flight search. */
  live: {
    depth?: number;
    nodes?: number;
    nps?: number;
    cp?: number;
    mate?: number;
    pv?: string[];
  };
}

export interface AnalyseGameOptions {
  session: EngineSession;
  startFen?: string;
  sans: string[];
  depth: number;
  /**
   * Lines per position (MultiPV). Defaults to 1; the classification engine
   * asks for more so uniqueness of the best move can be measured. Costs
   * search time, so it stays opt-in.
   */
  multiPv?: number;
  /** Called as each position finishes, so the UI can fill in rows. */
  onPosition?: (evalResult: PositionEval) => void;
  /** Called with live engine numbers while a position is searching. */
  onProgress?: (progress: LiveProgress) => void;
  /** Polled before each new search; the in-flight one must be stopped by the caller. */
  isCancelled?: () => boolean;
}

export interface AnalyseGameResult {
  evals: PositionEval[];
  /** How many positions were actually searched. */
  completed: number;
  cancelled: boolean;
}

/** White-perspective score of an info line; no score yet reads as level. */
function toWhiteCp(info: SearchInfo, turn: "w" | "b"): { cp: number; mate?: number } {
  if (!info.score) return { cp: 0 };
  return scoreToWhite(info.score, turn);
}

/**
 * Rule-determined evaluation of a finished position, or `null` when there
 * are still legal moves to search.
 *
 * Stockfish answers a checkmate/stalemate position with `bestmove (none)`,
 * which is not an engine failure — the rules fix the score:
 *
 * - checkmate: the side to move is mated, so the other side has won; the
 *   score is ±MATE_CP with `mate: 0` (mate already delivered);
 * - stalemate: a dead draw, `cp: 0`.
 *
 * These values are derived here from chess.js, never reported as engine
 * output: a terminal position carries `terminal: true`, `depth: 0` and an
 * empty `bestMove`, and the server re-checks them against the stored PGN.
 */
export function terminalEval(position: {
  fen: string;
  turn: "w" | "b";
}): { cp: number; mate?: number } | null {
  const chess = new Chess(position.fen);
  if (chess.moves().length > 0) return null;

  if (chess.isCheckmate()) {
    const whiteWon = position.turn === "b";
    return { cp: whiteWon ? MATE_CP : -MATE_CP, mate: 0 };
  }
  // No legal moves and not in check: stalemate (a draw).
  return { cp: 0 };
}

/** Search every position of a game, in order. */
export async function analyseGame(
  options: AnalyseGameOptions,
): Promise<AnalyseGameResult> {
  const { session, sans, depth, onPosition, onProgress, isCancelled } = options;
  const multiPv = options.multiPv ?? 1;
  const positions = buildPositions(sans, options.startFen);
  const total = positions.length;
  const evals: PositionEval[] = [];

  let cancelled = false;

  for (let ply = 0; ply < total; ply++) {
    if (isCancelled?.()) {
      cancelled = true;
      break;
    }

    const position = positions[ply];

    // A finished position has no move to search: record the rule-fixed
    // score instead of sending it to the engine (whose `(none)` reply would
    // otherwise be mistaken for a cancelled run).
    const terminal = terminalEval(position);
    if (terminal) {
      const terminalResult: PositionEval = {
        ply,
        fen: position.fen,
        turn: position.turn,
        cp: terminal.cp,
        ...(terminal.mate !== undefined ? { mate: terminal.mate } : {}),
        bestMove: "",
        pv: [],
        depth: 0,
        terminal: true,
      };
      evals.push(terminalResult);
      onPosition?.(terminalResult);
      onProgress?.({ done: evals.length, total, currentPly: ply, live: {} });
      continue;
    }

    let lastEmit = 0;

    const result = await session.analyze(position.fen, {
      depth,
      multiPv,
      // The session only forwards primary-line info, so the live numbers
      // below always describe the engine's first choice.
      onInfo: (info) => {
        if (!onProgress) return;
        const now = Date.now();
        if (now - lastEmit < 200 && info.depth !== depth) return;
        lastEmit = now;
        const { cp, mate } = toWhiteCp(info, position.turn);
        onProgress({
          done: ply,
          total,
          currentPly: ply,
          live: {
            depth: info.depth,
            nodes: info.nodes,
            nps: info.nps,
            cp: info.score ? cp : undefined,
            mate,
            pv: info.pv,
          },
        });
      },
    });

    // A stop issued by the caller resolves the search early; treat it as a
    // cancellation rather than recording a half-finished position.
    if (isCancelled?.()) {
      cancelled = true;
      break;
    }

    const { cp, mate } = toWhiteCp(result.info, position.turn);

    // Alternative lines for this position, converted to the same
    // White-perspective convention as `cp` so comparisons are uniform.
    const lines: PositionLine[] | undefined =
      multiPv > 1 && result.lines.length > 0
        ? result.lines.map((line) => {
            const score = scoreToWhite(line.score, position.turn);
            return {
              move: line.move,
              cp: score.cp,
              ...(score.mate !== undefined ? { mate: score.mate } : {}),
              depth: line.depth,
            };
          })
        : undefined;

    const evalResult: PositionEval = {
      ply,
      fen: position.fen,
      turn: position.turn,
      cp,
      mate,
      bestMove: result.bestmove ?? "",
      pv: result.info.pv ?? [],
      depth: result.info.depth ?? depth,
      nodes: result.info.nodes,
      ...(lines && lines.length > 0 ? { lines } : {}),
    };

    // An engine that produced no best move cannot be reported as analysed.
    if (!evalResult.bestMove) {
      cancelled = true;
      break;
    }

    evals.push(evalResult);
    onPosition?.(evalResult);
    onProgress?.({ done: evals.length, total, currentPly: ply, live: {} });
  }

  return { evals, completed: evals.length, cancelled };
}

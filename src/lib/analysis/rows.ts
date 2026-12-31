/**
 * Deriving a human-readable analysis from raw engine evaluations.
 *
 * This module is the single place where evaluations become rows: it is used
 * by the browser while you watch a run and by the server when an analysis is
 * saved, so the table on screen and the record in the database are produced
 * by identical code. It is pure — chess.js, the classifier and the opening
 * book, with no engine and no I/O — which is what makes that sharing safe.
 *
 * Nothing here invents an evaluation: `evals` must come from a real search,
 * and a run that stopped early simply produces fewer rows.
 */

import { buildPositions } from "@/lib/chess/positions";
import { identifyOpening, type OpeningIdentification } from "@/lib/chess/openings";
import {
  accuracyFromLosses,
  classifyMove,
  CLASSIFICATION_VERSION,
  isCriticalSwing,
  moverEval,
  type MoveClassification,
} from "@/lib/chess/classify";
import { materialDeltaCp } from "@/lib/chess/material";
import { pvToSan, uciToSan } from "@/lib/chess/uci-move";

/** One alternative engine line as it arrives from a run or a save. */
export interface EvalLine {
  /** Root move of the line, UCI notation. */
  move: string;
  /** Evaluation from White's perspective, centipawns (mate mapped). */
  cp: number;
  /** Moves to mate from White's perspective, when the score was a mate. */
  mate?: number;
  depth: number;
}

/** One searched position, as produced by `analyseGame` or accepted from a save. */
export interface EvalPoint {
  /** 0-based ply index; 0 is the start position. */
  ply: number;
  /** Evaluation from White's perspective, centipawns (mate mapped). */
  cp: number;
  /** Moves to mate from White's perspective, when the score was a mate. */
  mate?: number;
  /** Engine's first choice in this position, UCI notation. */
  bestMove: string;
  /** Principal variation in UCI notation. */
  pv?: string[];
  /** Depth this position was searched to. */
  depth: number;
  /**
   * All searched lines, best first, when the run used MultiPV. The
   * classifier measures move uniqueness from these; absent for single-line
   * runs, which silently skip the brilliant/great checks.
   */
  lines?: EvalLine[];
}

/** One classified move — the shape stored in `GameAnalysis.moveAnalyses`. */
export interface AnalysisRow {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  /** SAN of the move that was actually played. */
  playedMove: string;
  /** SAN of the engine's first choice in the position before the move. */
  bestMove: string;
  /** Evaluation from White's perspective before the move (centipawns). */
  evalBefore: number;
  /** Evaluation from White's perspective after the move (centipawns). */
  evalAfter: number;
  /**
   * When the score was a mate, the moves-to-mate from White's perspective
   * (positive = White mates in N, negative = Black does). Absent for ordinary
   * centipawn scores, which is what `evalBefore`/`evalAfter` hold.
   */
  evalBeforeMate?: number;
  evalAfterMate?: number;
  classification: MoveClassification;
  /** Principal variation in SAN, best continuation after the played move. */
  pv: string[];
  centipawnLoss: number;
  depth: number;
  /** SAN of the engine's second-best line, when MultiPV data exists. */
  alternativeMove?: string;
  /**
   * Mover-perspective gap between the best and second-best line in the
   * position before the move (centipawns, ≥ 0). Present only with MultiPV.
   */
  marginCp?: number;
  /** Material the mover gave up across the move and the reply (centipawns). */
  sacrificeCp?: number;
}

export interface DerivedAnalysis {
  /** One row per completed ply — `min(sans.length, evals.length - 1)` of them. */
  rows: AnalysisRow[];
  whiteAccuracy: number;
  blackAccuracy: number;
  /** Plies where the evaluation moved by at least the critical threshold. */
  criticalPositions: Array<{ ply: number; swing: number; fen: string }>;
  opening?: OpeningIdentification;
  /** Plies covered by the identified opening (0 when nothing matched). */
  bookPlyLimit: number;
  /** Positions rebuilt from the SAN list — also used for legality checks. */
  positions: Array<{ fen: string; turn: "w" | "b"; legalMoveCount: number }>;
  /** Version of the classification rules that produced these rows. */
  classificationVersion: number;
}

/**
 * Classify every ply the run actually completed.
 *
 * Positions are rebuilt from `sans` by chess.js, so the ply an evaluation is
 * matched against is the position it was really searched in. An evaluation
 * whose best move is not legal there yields `bestMove: null`, which the
 * classifier treats as "no engine choice" — the server rejects those outright
 * before calling this, the browser shows them as unclassified input it did
 * not produce itself.
 */
export function deriveAnalysis(
  evals: EvalPoint[],
  sans: string[],
  startFen?: string,
): DerivedAnalysis {
  const positions = buildPositions(sans, startFen);
  const opening = identifyOpening(sans);
  const bookPlyLimit = opening?.plies ?? 0;

  // A run that stopped early has fewer positions than the game needs; only
  // plies with both an "before" and an "after" evaluation can be judged.
  const completed = Math.max(0, Math.min(sans.length, evals.length - 1));

  const rows: AnalysisRow[] = [];
  const whiteLosses: number[] = [];
  const blackLosses: number[] = [];
  const criticalPositions: Array<{ ply: number; swing: number; fen: string }> = [];

  for (let ply = 0; ply < completed; ply++) {
    const before = evals[ply];
    const after = evals[ply + 1];
    const position = positions[ply];
    const color = position.turn;

    const bestSan = uciToSan(position.fen, before.bestMove);

    // --- Evidence gathering (all optional, all real) -----------------------

    // Second-best line: the uniqueness signal for brilliant/great. Only
    // lines reported at the same final search depth as the primary evaluation
    // are comparable; a stale shallower alternate line is ignored instead of
    // producing a misleading margin.
    const sameDepthLines =
      before.lines?.filter((line) => line.depth === before.depth) ?? [];
    const alternativeLine =
      sameDepthLines.length >= 2 ? sameDepthLines[1] : undefined;
    const secondEvalCp = alternativeLine?.cp;
    const alternativeSan = alternativeLine
      ? (uciToSan(position.fen, alternativeLine.move) ?? undefined)
      : undefined;

    // Material actually given up: measured from the board before the move to
    // the board after the opponent's *real* reply, because a sacrifice only
    // materialises once the exchange completes (Qxh7+ Kxh7 reads as −queen
    // only two plies in). The figure is the NET balance the exchange left
    // the mover without — an even trade reads 0, a bishop-for-pawn gift
    // reads 200 — so routine recaptures are never mistaken for sacrifices.
    // The final move of a game has no reply and can never show a loss;
    // its sacrifice path simply stays closed.
    const horizonFen =
      ply + 2 <= sans.length ? positions[ply + 2].fen : positions[ply + 1].fen;
    const ownDelta = materialDeltaCp(positions[ply].fen, horizonFen, color);
    const opponentDelta = materialDeltaCp(
      positions[ply].fen,
      horizonFen,
      color === "w" ? "b" : "w",
    );
    const netLoss = opponentDelta - ownDelta;
    const sacrificeCp = netLoss > 0 ? netLoss : 0;

    const marginCp =
      secondEvalCp !== undefined
        ? Math.max(
            0,
            moverEval(color, before.cp) - moverEval(color, secondEvalCp),
          )
        : undefined;

    const judgement = classifyMove({
      ply,
      color,
      playedSan: sans[ply],
      bestSan,
      legalMoveCount: position.legalMoveCount,
      evalBeforeCp: before.cp,
      evalAfterCp: after.cp,
      ...(secondEvalCp !== undefined ? { secondEvalCp } : {}),
      sacrificeCp,
      bookPlyLimit,
    });

    (color === "w" ? whiteLosses : blackLosses).push(judgement.centipawnLoss);

    if (isCriticalSwing(judgement.swingCp)) {
      criticalPositions.push({
        ply,
        swing: judgement.swingCp,
        fen: positions[ply + 1].fen,
      });
    }

    rows.push({
      ply,
      moveNumber: Math.floor(ply / 2) + 1,
      color,
      playedMove: sans[ply],
      // An illegal engine move never reaches storage; on screen it renders as
      // the played move's own row without a "best" claim.
      bestMove: bestSan ?? sans[ply],
      evalBefore: before.cp,
      evalAfter: after.cp,
      ...(before.mate !== undefined ? { evalBeforeMate: before.mate } : {}),
      ...(after.mate !== undefined ? { evalAfterMate: after.mate } : {}),
      classification: judgement.classification,
      pv: pvToSan(position.fen, before.pv ?? []),
      centipawnLoss: judgement.centipawnLoss,
      depth: before.depth,
      ...(alternativeSan !== undefined ? { alternativeMove: alternativeSan } : {}),
      ...(marginCp !== undefined ? { marginCp } : {}),
      ...(sacrificeCp > 0 ? { sacrificeCp } : {}),
    });
  }

  return {
    rows,
    whiteAccuracy: accuracyFromLosses(whiteLosses),
    blackAccuracy: accuracyFromLosses(blackLosses),
    criticalPositions,
    opening,
    bookPlyLimit,
    positions,
    classificationVersion: CLASSIFICATION_VERSION,
  };
}

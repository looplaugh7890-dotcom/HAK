/**
 * Plain-language move explanations, built strictly from one `AnalysisRow`.
 *
 * Every sentence and number below comes from fields the classifier already
 * derived from real Stockfish output (evaluations, played/best moves,
 * centipawn loss, MultiPV margin, measured material sacrifice, depth, PV).
 * The coach never invents a tactic the data does not contain — it explains
 * what the numbers mean and points the learner at the engine's move.
 */

import {
  CLASSIFICATION_THRESHOLDS,
  moverEval,
  winProbability,
  type MoveClassification,
} from "@/lib/chess/classify";
import type { AnalysisRow } from "./rows";

export interface CoachPoint {
  label: string;
  value: string;
}

export interface CoachInsight {
  classification: MoveClassification;
  /** Notation with move number, e.g. `12. Nf3` or `12... Nf3`. */
  moveLabel: string;
  headline: string;
  summary: string;
  points: CoachPoint[];
  tip: string | null;
}

const HEADLINES: Record<MoveClassification, string> = {
  brilliant: "Brilliant idea",
  great: "Great find",
  best: "Best move",
  excellent: "Excellent move",
  good: "Solid move",
  book: "Opening book",
  forced: "Forced move",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  blunder: "Blunder",
};

/** `+1.24`, `-M3`, `#` — same wording used on the board panel. */
export function formatEvalText(
  cp: number | undefined,
  mate: number | undefined,
): string {
  if (mate === 0) return "#";
  if (mate !== undefined) return `${mate > 0 ? "+" : "-"}M${Math.abs(mate)}`;
  if (cp === undefined) return "–";
  const pawns = cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

function pawnsText(cp: number): string {
  return `${(cp / 100).toFixed(2)} pawns`;
}

export function moveLabel(row: Pick<AnalysisRow, "moveNumber" | "color" | "playedMove">): string {
  return row.color === "w"
    ? `${row.moveNumber}. ${row.playedMove}`
    : `${row.moveNumber}... ${row.playedMove}`;
}

export interface CoachContext {
  /** Opening name shown for book moves, when the run identified one. */
  openingName?: string;
}

export function coachForMove(
  row: AnalysisRow,
  context: CoachContext = {},
): CoachInsight {
  const beforeText = formatEvalText(row.evalBefore, row.evalBeforeMate);
  const afterText = formatEvalText(row.evalAfter, row.evalAfterMate);
  const loss = row.centipawnLoss;
  const lossP = pawnsText(loss);
  const played = row.playedMove;
  const best = row.bestMove;
  const sameAsBest = played === best;

  const evidence: string[] = [];
  if (row.sacrificeCp !== undefined && row.sacrificeCp > 0) {
    evidence.push(
      `it gives up ${pawnsText(row.sacrificeCp)} of material and still keeps the position sound`,
    );
  }
  if (row.marginCp !== undefined) {
    evidence.push(
      `its best line is ${(row.marginCp / 100).toFixed(2)} pawns clear of the runner-up`,
    );
  }
  const evidenceSentence =
    evidence.length > 0 ? ` The numbers back it up: ${evidence.join("; ")}.` : "";

  let summary: string;
  switch (row.classification) {
    case "brilliant":
      summary = `${played} is Stockfish's first choice and a unique idea.${evidenceSentence}`;
      break;
    case "great": {
      const beforeWin = winProbability(moverEval(row.color, row.evalBefore));
      const afterWin = winProbability(moverEval(row.color, row.evalAfter));
      const save =
        beforeWin <= CLASSIFICATION_THRESHOLDS.great.saveBeforeWin &&
        afterWin >= CLASSIFICATION_THRESHOLDS.great.saveAfterWin;
      summary = `${played} is Stockfish's first choice. It is a uniquely strong move${save ? " that turns a difficult position around" : ""}.${evidenceSentence}`;
      break;
    }
    case "best":
      summary = `${played} is Stockfish's first choice in this position. It keeps the evaluation at ${afterText}.`;
      break;
    case "excellent":
      summary =
        loss === 0
          ? `${played} matches the engine's evaluation almost exactly — an excellent practical choice.`
          : `${played} is an excellent move: it gives up only ${loss}cp (${lossP}) compared with the engine's first choice.`;
      break;
    case "good":
      summary = `${played} is a solid, playable move. It gives up ${loss}cp (${lossP}) compared with the position before the move.`;
      break;
    case "book":
      summary = `${played} follows the established opening line${context.openingName ? ` — ${context.openingName}` : ""}. Moves inside the book are not graded for brilliance or errors.`;
      break;
    case "forced":
      summary = `${played} was the only legal move in the position, so there was no decision to grade.`;
      break;
    case "inaccuracy":
      summary = `${played} is an inaccuracy: it gives up ${loss}cp (${lossP}), swinging the evaluation from ${beforeText} to ${afterText}. The engine preferred ${best}, which would have kept roughly ${beforeText}.`;
      break;
    case "mistake":
      summary = `${played} is a mistake: it gives up ${loss}cp (${lossP}), swinging the evaluation from ${beforeText} to ${afterText}. The engine's choice was ${best}.`;
      break;
    case "blunder":
      summary = `${played} is a blunder: it gives up ${loss}cp (${lossP}), swinging the evaluation from ${beforeText} to ${afterText}. The engine's choice was ${best}.`;
      break;
  }

  const points: CoachPoint[] = [
    { label: "Evaluation", value: `${beforeText} → ${afterText}` },
    {
      label: "Engine's choice",
      value: sameAsBest ? `${best} (played)` : best,
    },
    {
      label: "Centipawn loss",
      value: loss === 0 ? "0 cp" : `${loss} cp (${lossP})`,
    },
  ];
  if (row.marginCp !== undefined) {
    points.push({ label: "Uniqueness margin", value: `${row.marginCp} cp` });
  }
  if (row.sacrificeCp !== undefined && row.sacrificeCp > 0) {
    points.push({
      label: "Material given up",
      value: `${pawnsText(row.sacrificeCp)} (${row.sacrificeCp} cp)`,
    });
  }
  if (row.alternativeMove) {
    points.push({ label: "Runner-up move", value: row.alternativeMove });
  }
  if (row.depth > 0) {
    points.push({ label: "Searched depth", value: `depth ${row.depth}` });
  }

  const line = row.pv.slice(0, 6).join(" ");
  let tip: string | null;
  if (
    row.classification === "blunder" ||
    row.classification === "mistake" ||
    row.classification === "inaccuracy"
  ) {
    tip = sameAsBest
      ? line
        ? `The engine's main line runs ${line}. Compare it with what happened in the game.`
        : "Step through the continuation to see why the evaluation changed."
      : `Compare ${played} with ${best}.${line ? ` The engine's main line runs ${line}.` : ""} Try playing ${best} on the board to feel the difference.`;
  } else if (
    row.classification === "brilliant" ||
    row.classification === "great" ||
    row.classification === "best"
  ) {
    tip = line ? `Study the engine's continuation: ${line}` : null;
  } else if (row.classification === "book") {
    tip = context.openingName
      ? `You are still following ${context.openingName}; deviations are graded normally once the book ends.`
      : "You are still inside the opening book; deviations are graded normally once the book ends.";
  } else if (!sameAsBest) {
    tip = `The engine's sharper option here was ${best}.`;
  } else {
    tip = null;
  }

  return {
    classification: row.classification,
    moveLabel: moveLabel(row),
    headline: HEADLINES[row.classification],
    summary,
    points,
    tip,
  };
}

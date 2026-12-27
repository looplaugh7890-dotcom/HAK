/**
 * Game-report arithmetic, derived from classified rows only.
 *
 * Every count here is a plain tally of `AnalysisRow.classification` coming
 * from `deriveAnalysis`; nothing is estimated or padded. The report UI renders
 * every classification in a fixed order, including zero counts, so the total
 * of the table is always exactly the number of analysed plies.
 */

import {
  CRITICAL_SWING_CP,
  MOVE_CLASSIFICATIONS,
  type MoveClassification,
} from "@/lib/chess/classify";
import type { AnalysisRow } from "./rows";

/** Canonical display order: best grades first, errors last. */
export const CLASSIFICATION_ORDER: readonly MoveClassification[] = MOVE_CLASSIFICATIONS;

/** Grades that describe sound / acceptable play. */
export const POSITIVE_CLASSIFICATIONS: readonly MoveClassification[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "forced",
];

/** Grades that describe an error. */
export const ERROR_CLASSIFICATIONS: readonly MoveClassification[] = [
  "inaccuracy",
  "mistake",
  "blunder",
];

export type ClassificationCounts = Record<MoveClassification, number>;

export function emptyClassificationCounts(): ClassificationCounts {
  const counts = {} as ClassificationCounts;
  for (const classification of CLASSIFICATION_ORDER) counts[classification] = 0;
  return counts;
}

export interface ClassificationBreakdownRow {
  classification: MoveClassification;
  white: number;
  black: number;
  total: number;
}

export interface BiggestSwing {
  ply: number;
  /** Signed change in White-perspective evaluation (centipawns). */
  swingCp: number;
}

export interface ClassificationReport {
  rows: ClassificationBreakdownRow[];
  whiteMoves: number;
  blackMoves: number;
  totalMoves: number;
  criticalCount: number;
  biggestSwing: BiggestSwing | null;
}

/** Tally every classification for White, Black and both sides together. */
export function buildClassificationReport(rows: AnalysisRow[]): ClassificationReport {
  const white = emptyClassificationCounts();
  const black = emptyClassificationCounts();
  let whiteMoves = 0;
  let blackMoves = 0;
  let criticalCount = 0;
  let biggestSwing: BiggestSwing | null = null;

  for (const row of rows) {
    if (row.color === "w") {
      white[row.classification] += 1;
      whiteMoves += 1;
    } else {
      black[row.classification] += 1;
      blackMoves += 1;
    }

    const swingCp = row.evalAfter - row.evalBefore;
    if (Math.abs(swingCp) >= CRITICAL_SWING_CP) criticalCount += 1;
    if (
      biggestSwing === null ||
      Math.abs(swingCp) > Math.abs(biggestSwing.swingCp)
    ) {
      biggestSwing = { ply: row.ply, swingCp };
    }
  }

  return {
    rows: CLASSIFICATION_ORDER.map((classification) => ({
      classification,
      white: white[classification],
      black: black[classification],
      total: white[classification] + black[classification],
    })),
    whiteMoves,
    blackMoves,
    totalMoves: rows.length,
    criticalCount,
    biggestSwing,
  };
}

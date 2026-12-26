import { Schema, model, models, type Model } from "mongoose";
import {
  CLASSIFICATION_VERSION,
  MOVE_CLASSIFICATIONS,
  type MoveClassification,
} from "@/lib/chess/classify";
import type { AnalysisRow } from "@/lib/analysis/rows";

/**
 * Move classifications are *heuristics computed by ChessVerse* from real
 * engine evaluations, not labels produced by Stockfish itself. The rules
 * live in `src/lib/chess/classify.ts` and `docs/CLASSIFICATION.md`; this
 * schema only mirrors them so a stored record can never disagree with the
 * classifier that produced it.
 */
export type { MoveClassification };

/**
 * A stored per-move record. The shape is defined by the pure derivation in
 * `src/lib/analysis/rows.ts` (shared with the browser), so the schema here
 * can never drift from the code that writes it.
 */
export type MoveAnalysisDocument = AnalysisRow;

export interface GameAnalysisDocument {
  _id: string;
  gameId: string;
  userId: string;
  engineName: string;
  engineVersion: string;
  analysisDepth: number;
  analysisSettings: Record<string, unknown>;
  /**
   * Version of the classification rules that produced `moveAnalyses`
   * (`CLASSIFICATION_VERSION`). Analyses stored before versioning existed
   * read as 1. Re-running the analysis after a rules change rewrites this,
   * which is how the UI knows a record is due for re-analysis.
   */
  classificationVersion: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  moveAnalyses: MoveAnalysisDocument[];
  criticalPositions: Array<{ ply: number; swing: number; fen: string }>;
  openingInformation?: { eco?: string; name?: string; variation?: string };
  createdAt: Date;
}

const MoveAnalysisSchema = new Schema<MoveAnalysisDocument>(
  {
    ply: { type: Number, required: true },
    moveNumber: { type: Number, required: true },
    color: { type: String, required: true, enum: ["w", "b"] },
    playedMove: { type: String, required: true },
    bestMove: { type: String, required: true },
    evalBefore: { type: Number, required: true },
    evalAfter: { type: Number, required: true },
    evalBeforeMate: { type: Number },
    evalAfterMate: { type: Number },
    classification: {
      type: String,
      required: true,
      enum: [...MOVE_CLASSIFICATIONS],
    },
    pv: { type: [String], default: [] },
    centipawnLoss: { type: Number, required: true, default: 0 },
    depth: { type: Number, required: true, default: 0 },
    // Evidence fields — present only when MultiPV data / a real material
    // change existed for the ply. Never populated with invented values.
    alternativeMove: { type: String },
    marginCp: { type: Number },
    sacrificeCp: { type: Number },
  },
  { _id: false },
);

const GameAnalysisSchema = new Schema<GameAnalysisDocument>(
  {
    gameId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    engineName: { type: String, required: true, default: "Stockfish" },
    engineVersion: { type: String, required: true, default: "unknown" },
    analysisDepth: { type: Number, required: true, default: 18 },
    analysisSettings: { type: Schema.Types.Mixed, default: {} },
    classificationVersion: {
      type: Number,
      required: true,
      default: CLASSIFICATION_VERSION,
    },
    whiteAccuracy: { type: Number, required: true, default: 0 },
    blackAccuracy: { type: Number, required: true, default: 0 },
    moveAnalyses: { type: [MoveAnalysisSchema], default: [] },
    criticalPositions: {
      type: [
        new Schema(
          { ply: Number, swing: Number, fen: String },
          { _id: false },
        ),
      ],
      default: [],
    },
    openingInformation: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);

// One analysis per game per user (re-analysis overwrites rather than appends).
GameAnalysisSchema.index({ gameId: 1, userId: 1 }, { unique: true });

export const GameAnalysis: Model<GameAnalysisDocument> =
  (models.GameAnalysis as Model<GameAnalysisDocument>) ??
  model("GameAnalysis", GameAnalysisSchema);

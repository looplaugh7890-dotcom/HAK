import { Schema, model, models, type Model } from "mongoose";

export type GameSource = "platform" | "import" | "multiplayer";
export type AnalysisStatus = "unanalysed" | "queued" | "analysing" | "complete" | "failed";

export interface GameDocument {
  _id: string;
  ownerId: string;
  whitePlayer: string;
  blackPlayer: string;
  source: GameSource;
  pgn: string;
  initialFen?: string;
  finalFen?: string;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  /** PGN `[Event ...]` tag, when the source declared one. */
  event?: string;
  opening?: string;
  date?: Date;
  timeControl?: string;
  totalMoves: number;
  analysisStatus: AnalysisStatus;
  /** SHA-256 of the canonical PGN, used for duplicate detection per owner. */
  contentHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const GameSchema = new Schema<GameDocument>(
  {
    ownerId: { type: String, required: true, index: true },
    whitePlayer: { type: String, required: true, default: "White" },
    blackPlayer: { type: String, required: true, default: "Black" },
    source: {
      type: String,
      required: true,
      enum: ["platform", "import", "multiplayer"],
      default: "import",
    },
    pgn: { type: String, required: true },
    initialFen: { type: String },
    finalFen: { type: String },
    result: {
      type: String,
      required: true,
      enum: ["1-0", "0-1", "1/2-1/2", "*"],
      default: "*",
    },
    opening: { type: String },
    event: { type: String },
    date: { type: Date },
    timeControl: { type: String },
    totalMoves: { type: Number, required: true, default: 0 },
    analysisStatus: {
      type: String,
      required: true,
      enum: ["unanalysed", "queued", "analysing", "complete", "failed"],
      default: "unanalysed",
    },
    contentHash: { type: String, required: true },
  },
  { timestamps: true },
);

/* --- Indexes tuned for the game library queries --------------------------- */

// Primary "my games" listing: newest first, per owner.
GameSchema.index({ ownerId: 1, createdAt: -1 });

// Filter by result / analysed state without a collection scan.
GameSchema.index({ ownerId: 1, result: 1, createdAt: -1 });
GameSchema.index({ ownerId: 1, analysisStatus: 1 });

// Free-text-ish search over player names and opening.
GameSchema.index(
  { whitePlayer: "text", blackPlayer: "text", opening: "text" },
  { name: "game_text_search", weights: { whitePlayer: 3, blackPlayer: 3, opening: 2 } },
);

// Duplicate detection: at most one copy of a given PGN per user.
GameSchema.index({ ownerId: 1, contentHash: 1 }, { unique: true });

export const Game: Model<GameDocument> =
  (models.Game as Model<GameDocument>) ?? model("Game", GameSchema);

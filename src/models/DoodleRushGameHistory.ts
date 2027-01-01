import { Schema, model, models, type Model } from "mongoose";
import type { DoodleAvatar } from "@/lib/doodlerush/types";

/**
 * Finished DoodleRush match history (D29).
 *
 * Written from the namespace's `onMatchFinished` hook when MongoDB is
 * configured. Matches the `DoodleHistoryRecord` contract exactly so the
 * realtime server stays storage-agnostic and the browser never needs a
 * database connection.
 */
export interface DoodleRushGameHistoryDocument {
  _id: string;
  gameId: string;
  roomId: string;
  roomName: string;
  playerResults: Array<{
    playerId: string;
    name: string;
    avatar: DoodleAvatar;
    score: number;
    correctGuesses: number;
    drawerPoints: number;
  }>;
  winnerId: string | null;
  winnerName: string | null;
  finalScores: Record<string, number>;
  rounds: number;
  totalTurnsCompleted: number;
  completedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DoodleHistoryPlayerSchema = new Schema(
  {
    playerId: { type: String, required: true },
    name: { type: String, required: true },
    avatar: { type: String, required: true },
    score: { type: Number, required: true, default: 0 },
    correctGuesses: { type: Number, required: true, default: 0 },
    drawerPoints: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const DoodleRushGameHistorySchema = new Schema<DoodleRushGameHistoryDocument>(
  {
    gameId: { type: String, required: true, unique: true, index: true },
    roomId: { type: String, required: true, index: true },
    roomName: { type: String, required: true },
    playerResults: { type: [DoodleHistoryPlayerSchema], default: [] },
    winnerId: { type: String, default: null },
    winnerName: { type: String, default: null },
    finalScores: { type: Map, of: Number, default: {} },
    rounds: { type: Number, required: true, default: 1 },
    totalTurnsCompleted: { type: Number, required: true, default: 0 },
    completedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

DoodleRushGameHistorySchema.index({ roomId: 1, completedAt: -1 });
DoodleRushGameHistorySchema.index({ completedAt: -1 });

export const DoodleRushGameHistory: Model<DoodleRushGameHistoryDocument> =
  (models.DoodleRushGameHistory as Model<DoodleRushGameHistoryDocument>) ??
  model<DoodleRushGameHistoryDocument>(
    "DoodleRushGameHistory",
    DoodleRushGameHistorySchema,
  );

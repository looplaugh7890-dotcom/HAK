import { Schema, model, models, type Model } from "mongoose";
import type {
  DoodleAvatar,
  DoodleCategory,
  DoodleDifficulty,
  DoodlePhase,
} from "@/lib/doodlerush/types";

/**
 * DoodleRush live/settled game snapshot (D29).
 *
 * One document per match (`gameId`), updated at match end with the final
 * standings. The live authority is always the in-memory namespace state; this
 * record is written when a match finishes so results survive a restart.
 */
export interface DoodleRushGameDocument {
  _id: string;
  gameId: string;
  roomCode: string;
  roomName: string;
  status: "playing" | "finished" | "abandoned";
  phase: DoodlePhase;
  round: number;
  totalRounds: number;
  turnNumber: number;
  totalTurnsPlanned: number;
  turnsCompleted: number;
  settings: {
    rounds: number;
    drawSeconds: number;
    wordChoices: number;
    hints: number;
    difficulty: DoodleDifficulty;
    category: DoodleCategory;
  };
  players: Array<{
    playerId: string;
    name: string;
    avatar: DoodleAvatar;
    score: number;
    correctGuesses: number;
    drawerPoints: number;
  }>;
  winnerId: string | null;
  winnerName: string | null;
  startedAt: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DoodleGamePlayerSchema = new Schema(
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

const DoodleRushGameSchema = new Schema<DoodleRushGameDocument>(
  {
    gameId: { type: String, required: true, unique: true, index: true },
    roomCode: { type: String, required: true, index: true },
    roomName: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["playing", "finished", "abandoned"],
      default: "playing",
      index: true,
    },
    phase: {
      type: String,
      required: true,
      enum: ["choosing", "drawing", "turn-results", "finished"],
      default: "choosing",
    },
    round: { type: Number, required: true, default: 0 },
    totalRounds: { type: Number, required: true, default: 3 },
    turnNumber: { type: Number, required: true, default: 0 },
    totalTurnsPlanned: { type: Number, required: true, default: 0 },
    turnsCompleted: { type: Number, required: true, default: 0 },
    settings: {
      rounds: { type: Number, required: true },
      drawSeconds: { type: Number, required: true },
      wordChoices: { type: Number, required: true },
      hints: { type: Number, required: true },
      difficulty: { type: String, required: true },
      category: { type: String, required: true },
    },
    players: { type: [DoodleGamePlayerSchema], default: [] },
    winnerId: { type: String, default: null },
    winnerName: { type: String, default: null },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
  },
  { timestamps: true },
);

DoodleRushGameSchema.index({ roomCode: 1, createdAt: -1 });
DoodleRushGameSchema.index({ status: 1, finishedAt: -1 });

export const DoodleRushGame: Model<DoodleRushGameDocument> =
  (models.DoodleRushGame as Model<DoodleRushGameDocument>) ??
  model<DoodleRushGameDocument>("DoodleRushGame", DoodleRushGameSchema);

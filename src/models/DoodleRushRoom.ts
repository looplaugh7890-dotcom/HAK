import { Schema, model, models, type Model } from "mongoose";
import type {
  DoodleCategory,
  DoodleDifficulty,
  DoodleRoomStatus,
} from "@/lib/doodlerush/types";

/**
 * DoodleRush room shell (D29).
 *
 * Live rooms are ephemeral and held in the Socket.IO server's memory; this
 * collection is the optional durable mirror of a room's configuration and
 * membership counts (no seat or invite secrets are ever stored in the clear).
 * Documents expire through the `expiresAt` TTL index once the room is gone.
 */
export interface DoodleRushRoomDocument {
  _id: string;
  code: string;
  name: string;
  hostName: string;
  status: DoodleRoomStatus;
  /** SHA-256 of the raw invitation token. The raw token is never stored. */
  inviteTokenHash: string;
  settings: {
    rounds: number;
    drawSeconds: number;
    wordChoices: number;
    hints: number;
    difficulty: DoodleDifficulty;
    category: DoodleCategory;
    customWordCount: number;
  };
  playerCount: number;
  maxPlayers: number;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

const DoodleRushRoomSchema = new Schema<DoodleRushRoomDocument>(
  {
    code: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    hostName: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["lobby", "playing", "finished"],
      default: "lobby",
      index: true,
    },
    inviteTokenHash: { type: String, required: true },
    settings: {
      rounds: { type: Number, required: true },
      drawSeconds: { type: Number, required: true },
      wordChoices: { type: Number, required: true },
      hints: { type: Number, required: true },
      difficulty: { type: String, required: true },
      category: { type: String, required: true },
      customWordCount: { type: Number, required: true, default: 0 },
    },
    playerCount: { type: Number, required: true, default: 0 },
    maxPlayers: { type: Number, required: true, default: 10 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// TTL cleanup for stale room mirrors (Mongo sweeps roughly once a minute).
DoodleRushRoomSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
DoodleRushRoomSchema.index({ status: 1, updatedAt: -1 });

export const DoodleRushRoom: Model<DoodleRushRoomDocument> =
  (models.DoodleRushRoom as Model<DoodleRushRoomDocument>) ??
  model<DoodleRushRoomDocument>("DoodleRushRoom", DoodleRushRoomSchema);

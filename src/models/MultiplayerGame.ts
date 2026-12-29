import { Schema, model, models, type Model } from "mongoose";
import {
  SIDE_PREFERENCES,
  type SidePreference,
} from "@/lib/multiplayer/sides";

export type MultiplayerStatus =
  | "waiting"
  | "active"
  | "finished"
  | "aborted";

export interface ClockState {
  whiteMs: number;
  blackMs: number;
  /** Epoch ms at which the active side's clock last started ticking. */
  startedAt: number | null;
  activeColor: "w" | "b" | null;
}

export interface MultiplayerGameDocument {
  _id: string;
  roomId: string;
  /** SHA-256 of the raw invitation token. The raw token is never stored. */
  invitationTokenHash: string;
  hostId: string;
  guestName?: string;
  /** The host may create the room as either colour, so either seat starts empty. */
  whitePlayer: { id: string; name: string } | null;
  blackPlayer: { id: string; name: string } | null;
  /** What the host asked for at creation ("random" is already resolved in the seats). */
  sidePreference?: SidePreference;
  initialFen?: string;
  currentFen: string;
  pgn: string;
  moves: Array<{
    ply: number;
    san: string;
    fen: string;
    color: "w" | "b";
    playedAt: number;
  }>;
  timeControl: string;
  clockState: ClockState;
  status: MultiplayerStatus;
  result?: "1-0" | "0-1" | "1/2-1/2" | "*";
  /** Monotonic move counter used to reject stale/duplicate client moves. */
  moveSequence: number;
  liveEvaluationEnabled: boolean;
  liveEvaluationConsent: Record<string, boolean>;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PlayerSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
  },
  { _id: false },
);

const MultiplayerGameSchema = new Schema<MultiplayerGameDocument>(
  {
    roomId: { type: String, required: true, unique: true, index: true },
    invitationTokenHash: { type: String, required: true, unique: true, index: true },
    hostId: { type: String, required: true, index: true },
    guestName: { type: String },
    whitePlayer: { type: PlayerSchema, default: null },
    blackPlayer: { type: PlayerSchema, default: null },
    sidePreference: {
      type: String,
      enum: [...SIDE_PREFERENCES],
      default: "white",
    },
    initialFen: { type: String },
    currentFen: { type: String, required: true },
    pgn: { type: String, default: "" },
    moves: {
      type: [
        new Schema(
          {
            ply: Number,
            san: String,
            fen: String,
            color: String,
            playedAt: Number,
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    timeControl: { type: String, required: true, default: "unlimited" },
    clockState: {
      type: {
        whiteMs: Number,
        blackMs: Number,
        startedAt: Number,
        activeColor: String,
      },
      required: true,
      default: () => ({
        whiteMs: 0,
        blackMs: 0,
        startedAt: null,
        activeColor: null,
      }),
    },
    status: {
      type: String,
      required: true,
      enum: ["waiting", "active", "finished", "aborted"],
      default: "waiting",
    },
    result: { type: String, enum: ["1-0", "0-1", "1/2-1/2", "*"] },
    moveSequence: { type: Number, required: true, default: 0 },
    liveEvaluationEnabled: { type: Boolean, required: true, default: false },
    liveEvaluationConsent: { type: Schema.Types.Mixed, default: {} },
    finishedAt: { type: Date },
  },
  { timestamps: true },
);

MultiplayerGameSchema.index({ hostId: 1, status: 1, updatedAt: -1 });

export const MultiplayerGame: Model<MultiplayerGameDocument> =
  (models.MultiplayerGame as Model<MultiplayerGameDocument>) ??
  model("MultiplayerGame", MultiplayerGameSchema);

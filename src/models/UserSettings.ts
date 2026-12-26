import { Schema, model, models, type Model } from "mongoose";

export interface EnginePreferences {
  enabled: boolean;
  /** Search depth in plies. */
  depth: number;
  /** Number of candidate lines (MultiPV) to display. */
  multiPv: number;
  /** "white" shows evaluations from White's perspective, "black" flips it. */
  evaluationPerspective: "white" | "black";
  /** Relative engine strength 1-100; 100 = full strength. */
  strength: number;
}

export interface UserSettingsDocument {
  _id: string;
  userId: string;
  boardTheme: string;
  pieceTheme: string;
  boardOrientation: "white" | "black";
  showCoordinates: boolean;
  moveSounds: boolean;
  evaluationBarEnabled: boolean;
  enginePreferences: EnginePreferences;
  createdAt: Date;
  updatedAt: Date;
}

const UserSettingsSchema = new Schema<UserSettingsDocument>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    boardTheme: { type: String, required: true, default: "classic-green" },
    pieceTheme: { type: String, required: true, default: "classic" },
    boardOrientation: {
      type: String,
      required: true,
      enum: ["white", "black"],
      default: "white",
    },
    showCoordinates: { type: Boolean, required: true, default: true },
    moveSounds: { type: Boolean, required: true, default: true },
    evaluationBarEnabled: { type: Boolean, required: true, default: true },
    enginePreferences: {
      type: {
        enabled: Boolean,
        depth: Number,
        multiPv: Number,
        evaluationPerspective: String,
        strength: Number,
      },
      required: true,
      default: () => ({
        enabled: true,
        depth: 18,
        multiPv: 3,
        evaluationPerspective: "white",
        strength: 100,
      }),
    },
  },
  { timestamps: true },
);

export const UserSettings: Model<UserSettingsDocument> =
  (models.UserSettings as Model<UserSettingsDocument>) ??
  model("UserSettings", UserSettingsSchema);

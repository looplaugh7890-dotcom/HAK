import { Schema, model, models, type Model } from "mongoose";
import type {
  DoodleCategory,
  DoodleDifficulty,
} from "@/lib/doodlerush/types";

/**
 * DoodleRush word bank entry (D29).
 *
 * The packaged word bank lives in `src/lib/doodlerush/words.ts` and is always
 * available offline; this collection is the durable catalogue for seeded words
 * and host-submitted custom words, keyed by their normalized form so
 * duplicates collapse.
 */
export interface DoodleRushWordDocument {
  _id: string;
  /** Display form, e.g. "Hot air balloon". */
  word: string;
  /** Normalized match key (NFKC, lowercase, no diacritics/punctuation/spaces). */
  key: string;
  category: DoodleCategory;
  difficulty: DoodleDifficulty;
  aliases: string[];
  source: "builtin" | "custom";
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DoodleRushWordSchema = new Schema<DoodleRushWordDocument>(
  {
    word: { type: String, required: true, trim: true },
    key: { type: String, required: true, unique: true, index: true },
    category: { type: String, required: true, index: true },
    difficulty: { type: String, required: true, index: true },
    aliases: { type: [String], default: [] },
    source: {
      type: String,
      required: true,
      enum: ["builtin", "custom"],
      default: "builtin",
      index: true,
    },
    enabled: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

DoodleRushWordSchema.index({ category: 1, difficulty: 1, enabled: 1 });

export const DoodleRushWord: Model<DoodleRushWordDocument> =
  (models.DoodleRushWord as Model<DoodleRushWordDocument>) ??
  model<DoodleRushWordDocument>("DoodleRushWord", DoodleRushWordSchema);

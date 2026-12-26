import { Schema, model, models, type Model } from "mongoose";

export interface BoardThemeDocument {
  _id: string;
  userId: string;
  themeName: string;
  /** Light/dark square hex colours plus highlight colours. */
  boardColors: {
    light: string;
    dark: string;
    highlight?: string;
    lastMove?: string;
    check?: string;
    border?: string;
  };
  pieceSet: string;
  /** Object-storage URLs for uploaded piece/board images, if any. */
  assetUrls: Record<string, string>;
  manifest?: Record<string, unknown>;
  isCustom: boolean;
  isDefault: boolean;
  createdAt: Date;
}

const BoardThemeSchema = new Schema<BoardThemeDocument>(
  {
    userId: { type: String, required: true, index: true },
    themeName: { type: String, required: true, trim: true, maxlength: 48 },
    boardColors: {
      type: {
        light: String,
        dark: String,
        highlight: String,
        lastMove: String,
        check: String,
        border: String,
      },
      required: true,
    },
    pieceSet: { type: String, required: true, default: "classic" },
    assetUrls: { type: Schema.Types.Mixed, default: {} },
    manifest: { type: Schema.Types.Mixed },
    isCustom: { type: Boolean, required: true, default: false },
    isDefault: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

BoardThemeSchema.index({ userId: 1, themeName: 1 }, { unique: true });

export const BoardTheme: Model<BoardThemeDocument> =
  (models.BoardTheme as Model<BoardThemeDocument>) ??
  model("BoardTheme", BoardThemeSchema);

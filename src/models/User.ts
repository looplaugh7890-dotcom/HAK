import { Schema, model, models, type Model } from "mongoose";

/**
 * A ChessVerse account.
 *
 * Two write paths share this collection (D12):
 * - our register route (credentials) writes through mongoose, with
 *   `username`, `passwordHash` and `chessverse: true`;
 * - Auth.js's MongoDB adapter writes OAuth users directly through the
 *   native driver, with `name`/`image` and no `username`/`passwordHash`.
 *   Mongoose only validates its own writes, so the required fields above
 *   apply to credentials users only — readers must treat `username` as
 *   optional for OAuth accounts.
 */
export interface UserDocument {
  _id: string;
  username: string;
  email: string;
  passwordHash?: string;
  avatar?: string;
  /** Auth.js adapter field (OAuth users); credentials users may set it too. */
  name?: string;
  /** Auth.js adapter field (OAuth users). */
  image?: string;
  emailVerified?: Date;
  /**
   * Marker written only by ChessVerse code paths (register route and the
   * Auth.js `createUser` event). The dashboard counts this field instead of
   * every document in `users`, because the collection is shared with other
   * projects in a shared Atlas database and must not present their rows as
   * ChessVerse accounts.
   */
  chessverse?: boolean;
  /**
   * Anonymous owner ids (D10) already merged into this account by
   * `POST /api/auth/claim`. One entry per claimed cookie, so the migration
   * is idempotent no matter how often the claim endpoint is called.
   */
  claimedOwnerIds?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<UserDocument>(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 32,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: { type: String, select: false },
    avatar: { type: String },
    name: { type: String },
    image: { type: String },
    emailVerified: { type: Date },
    chessverse: { type: Boolean, default: false },
    claimedOwnerIds: { type: [String], default: [] },
  },
  {
    timestamps: true,
    // Never leak password hashes through toJSON / API responses by default.
    toJSON: {
      transform(_doc, ret) {
        delete (ret as Record<string, unknown>).passwordHash;
        return ret;
      },
    },
  },
);

export const User: Model<UserDocument> =
  (models.User as Model<UserDocument>) ?? model("User", UserSchema);

import { createHash } from "node:crypto";

/**
 * SHA-256 of a normalised PGN document.
 *
 * Used as the per-owner duplicate key: importing the same game twice must not
 * create a second row, and two different games must never collide. The text is
 * hashed verbatim after trimming, so a re-export from our own library (which
 * normalises header order through chess.js) hashes identically to what was
 * uploaded.
 */
export function contentHash(pgn: string): string {
  return createHash("sha256").update(pgn.trim(), "utf8").digest("hex");
}

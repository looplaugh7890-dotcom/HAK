import { z } from "zod";

/**
 * Request validation for the games API.
 *
 * Every input that reaches MongoDB goes through one of these schemas first.
 * Position data is never accepted from the client: the server re-parses the
 * PGN with chess.js and derives FENs itself.
 */

/** ~1 MB of PGN text is far more than any real import file. */
export const MAX_PGN_LENGTH = 1_000_000;

export const importGamesSchema = z.object({
  pgn: z
    .string()
    .min(1, "Paste a PGN or choose a file.")
    .max(MAX_PGN_LENGTH, `PGN text is limited to ${MAX_PGN_LENGTH} characters.`),
});

export const RESULT_VALUES = ["1-0", "0-1", "1/2-1/2", "*"] as const;

const limitSchema = z.coerce.number().int().min(1).max(100).catch(20);
const pageSchema = z.coerce.number().int().min(1).max(500).catch(1);

export const listGamesSchema = z.object({
  q: z.string().trim().max(120).optional(),
  result: z.enum(RESULT_VALUES).optional(),
  limit: limitSchema.optional(),
  page: pageSchema.optional(),
});

export type ListGamesQuery = z.infer<typeof listGamesSchema>;

/** Flatten Zod issues into `{ path, message }` pairs for API responses. */
export function formatIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

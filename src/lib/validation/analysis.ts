import { z } from "zod";

/**
 * Request validation for the analysis API.
 *
 * The client sends **evaluations**, never positions or moves: the server
 * re-derives every move, FEN and classification from the stored PGN. The
 * engine's best move and principal variation are checked for legality
 * against those server-side positions before anything is written.
 */

/** UCI coordinate move: `e2e4`, `e7e8q`. */
const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** A 400-move game would be 800 plies; anything beyond is not a real game. */
export const MAX_PLIES = 800;

/** MultiPV cap matching the engine client — more lines are never requested. */
export const MAX_LINES = 5;

/**
 * One alternative engine line. `cp` follows the same convention as the
 * position's own evaluation: White's perspective, mate mapped to
 * ±(10000−10n). Legality of `move` is checked against the stored position
 * server-side before anything is written.
 */
export const evalLineSchema = z.object({
  move: z.string().regex(UCI_MOVE, "line move must be a UCI move"),
  cp: z.number().int().min(-20_000).max(20_000),
  mate: z.number().int().min(-200).max(200).optional(),
  depth: z.number().int().min(1).max(64),
});

export const evalPointSchema = z.object({
  /** 0-based ply index; position 0 is the start position. */
  ply: z.number().int().min(0).max(MAX_PLIES),
  /** Evaluation in centipawns, **White's perspective**, mate mapped to ±(10000−10n). */
  cp: z.number().int().min(-20_000).max(20_000),
  /** Moves to mate from White's perspective (positive = White mates), when the score is a mate. */
  mate: z.number().int().min(-200).max(200).optional(),
  /** Engine's first choice in this position, UCI notation. Empty only for a terminal position already decided by the rules. */
  bestMove: z.union([z.string().regex(UCI_MOVE, "bestMove must be a UCI move"), z.literal("")]),
  /** Principal variation in UCI notation (display only; truncated if illegal). */
  pv: z.array(z.string().regex(UCI_MOVE)).max(80).default([]),
  /** Depth this individual position was searched to. 0 for rule-decided terminal positions. */
  depth: z.number().int().min(0).max(64),
  nodes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  /**
   * All searched lines, best first, when the run used MultiPV (2+ of them).
   * Optional: single-line runs classify without uniqueness evidence, and
   * brilliant/great are then simply not emitted for that analysis.
   */
  lines: z.array(evalLineSchema).min(2).max(MAX_LINES).optional(),
});

export const saveAnalysisSchema = z.object({
  gameId: z
    .string()
    .regex(/^[0-9a-f]{24}$/i, "gameId must be a Mongo ObjectId"),
  engineName: z.string().trim().min(1).max(80),
  engineVersion: z.string().trim().min(1).max(80),
  /** The depth the run was requested at; every label records it. */
  depth: z.number().int().min(1).max(64),
  settings: z.record(z.string(), z.unknown()).optional(),
  /** One point per position: `sans.length + 1` of them, in order. */
  evals: z.array(evalPointSchema).min(1).max(MAX_PLIES + 1),
});

export type SaveAnalysisInput = z.infer<typeof saveAnalysisSchema>;

export const analysisQuerySchema = z.object({
  gameId: z.string().regex(/^[0-9a-f]{24}$/i),
});

/** Flatten Zod issues into `{ path, message }` pairs for API responses. */
export function formatIssues(
  error: z.ZodError,
): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

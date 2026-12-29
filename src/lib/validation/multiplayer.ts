import { z } from "zod";
import { CHAT_MAX_LENGTH } from "@/lib/multiplayer/protocol";
import { SIDE_PREFERENCES } from "@/lib/multiplayer/sides";
import { TIME_CONTROLS } from "@/lib/multiplayer/timeControls";

/**
 * Validation for the multiplayer REST surface (Phase 5, D12). The socket
 * server reuses `movePayloadSchema` so a move event is validated exactly
 * like a REST body — there is no second, looser path into a game.
 */

/** Room ids are UUIDs minted by the server. */
export const roomIdSchema = z.string().uuid();

/**
 * Raw invitation tokens are 32 random bytes as hex — the SHA-256 of this
 * value is what the database stores.
 */
export const inviteTokenSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/i, "Invalid invitation token.");

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(32, "Display names are limited to 32 characters.");

export const createGameSchema = z.object({
  timeControl: z.enum(TIME_CONTROLS),
  liveEvaluationEnabled: z.boolean(),
  /**
   * Which side the host takes. Omitted by older clients → White, the original
   * behaviour. `random` is resolved to a concrete colour at creation.
   */
  sidePreference: z.enum(SIDE_PREFERENCES).default("white"),
});

export type CreateGameInput = z.infer<typeof createGameSchema>;

export const joinGameSchema = z.object({
  token: inviteTokenSchema,
  displayName: displayNameSchema,
});

export type JoinGameInput = z.infer<typeof joinGameSchema>;

/** A single move attempt, as sent over the socket. */
export const movePayloadSchema = z.object({
  /** Monotonic move counter the client believes is current (stale-reject). */
  seq: z.number().int().min(0),
  from: z.string().regex(/^[a-h][1-8]$/, "Invalid source square."),
  to: z.string().regex(/^[a-h][1-8]$/, "Invalid target square."),
  promotion: z.enum(["q", "r", "b", "n"]).optional(),
});

export type MovePayload = z.infer<typeof movePayloadSchema>;

export const evalConsentSchema = z.object({
  enabled: z.boolean(),
});

export type EvalConsentPayload = z.infer<typeof evalConsentSchema>;

/** `game:takeback-response` — accept or decline the pending request. */
export const takebackResponseSchema = z.object({
  accept: z.boolean(),
});

export type TakebackResponsePayload = z.infer<typeof takebackResponseSchema>;

/**
 * `game:chat` — trimmed plain text, 1..280 characters. The socket server
 * re-validates every message; the browser never bypasses this schema.
 */
export const chatMessageSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write a message first.")
    .max(CHAT_MAX_LENGTH, `Messages are limited to ${CHAT_MAX_LENGTH} characters.`),
});

export type ChatMessageInput = z.infer<typeof chatMessageSchema>;

/** Flatten Zod issues into `{ path, message }` pairs for API responses. */
export function formatIssues(
  error: z.ZodError,
): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

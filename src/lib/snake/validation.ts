import { z } from "zod";
import { chatMessageSchema } from "@/lib/validation/multiplayer";
import { SNAKE_ROOM_CODE_LENGTH } from "./protocol";
import { SNAKE_COLORS } from "./types";

/** Socket payload validation for the Snakes & Ladders namespace (server re-checks all). */

export const snakeNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(20, "Display names are limited to 20 characters.")
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value),
    "That display name contains unsupported characters.",
  );

export const snakeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-HJ-NP-Z2-9]{${SNAKE_ROOM_CODE_LENGTH}}$`),
    `Enter the ${SNAKE_ROOM_CODE_LENGTH}-character room code.`,
  );

export const snakeColorSchema = z.enum(SNAKE_COLORS);

export const snakeCreateSchema = z.object({
  name: snakeNameSchema,
  maxPlayers: z.union([z.literal(2), z.literal(3), z.literal(4)]),
});

export const snakeJoinSchema = z.object({
  code: snakeCodeSchema,
  name: snakeNameSchema,
  token: z.string().min(8).max(80).optional().nullable(),
});

export const snakeAddBotSchema = z.object({
  color: snakeColorSchema.optional(),
});

export const snakeRemoveBotSchema = z.object({
  color: snakeColorSchema,
});

export const snakeChatSchema = chatMessageSchema;

export const snakeVoiceStateSchema = z.object({
  muted: z.boolean(),
});

const candidateSchema = z
  .object({
    candidate: z.string().max(4000).optional(),
    sdpMid: z.string().max(64).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  })
  .nullable();

export const snakeVoiceSignalSchema = z.object({
  to: z.string().min(1).max(128),
  data: z.discriminatedUnion("type", [
    z.object({ type: z.literal("offer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("answer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("candidate"), candidate: candidateSchema }),
  ]),
});

export type SnakeCreateInput = z.infer<typeof snakeCreateSchema>;
export type SnakeJoinInput = z.infer<typeof snakeJoinSchema>;

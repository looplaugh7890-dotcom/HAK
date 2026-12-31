import { z } from "zod";
import { chatMessageSchema } from "@/lib/validation/multiplayer";
import { CHECKERS_ROOM_CODE_LENGTH } from "./protocol";
import { CHECKERS_BOARD_CELLS, CHECKERS_BOT_LEVELS, CHECKERS_COLORS } from "./types";

/** Socket payload validation for the Checkers namespace (server re-checks all). */

export const checkersNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(20, "Display names are limited to 20 characters.")
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value),
    "That display name contains unsupported characters.",
  );

export const checkersCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-HJ-NP-Z2-9]{${CHECKERS_ROOM_CODE_LENGTH}}$`),
    `Enter the ${CHECKERS_ROOM_CODE_LENGTH}-character room code.`,
  );

export const checkersColorSchema = z.enum(CHECKERS_COLORS);

export const checkersBotLevelSchema = z.enum(CHECKERS_BOT_LEVELS);

export const checkersCreateSchema = z.object({
  name: checkersNameSchema,
});

export const checkersJoinSchema = z.object({
  code: checkersCodeSchema,
  name: checkersNameSchema,
  token: z.string().min(8).max(80).optional().nullable(),
});

export const checkersAddBotSchema = z.object({
  color: checkersColorSchema.optional(),
  level: checkersBotLevelSchema.optional(),
});

export const checkersRemoveBotSchema = z.object({
  color: checkersColorSchema,
});

export const checkersMoveSchema = z.object({
  from: z.number().int().min(0).max(CHECKERS_BOARD_CELLS - 1),
  to: z.number().int().min(0).max(CHECKERS_BOARD_CELLS - 1),
});

export const checkersChatSchema = chatMessageSchema;

export const checkersVoiceStateSchema = z.object({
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

export const checkersVoiceSignalSchema = z.object({
  to: z.string().min(1).max(128),
  data: z.discriminatedUnion("type", [
    z.object({ type: z.literal("offer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("answer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("candidate"), candidate: candidateSchema }),
  ]),
});

export type CheckersCreateInput = z.infer<typeof checkersCreateSchema>;
export type CheckersJoinInput = z.infer<typeof checkersJoinSchema>;

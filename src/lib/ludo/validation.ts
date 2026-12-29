import { z } from "zod";
import { chatMessageSchema } from "@/lib/validation/multiplayer";
import { LUDO_ROOM_CODE_LENGTH } from "./protocol";
import { LUDO_COLORS } from "./types";

/** Socket payload validation for the Ludo namespace (server re-checks all). */

export const ludoNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(20, "Display names are limited to 20 characters.")
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value),
    "That display name contains unsupported characters.",
  );

export const ludoCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-HJ-NP-Z2-9]{${LUDO_ROOM_CODE_LENGTH}}$`),
    `Enter the ${LUDO_ROOM_CODE_LENGTH}-character room code.`,
  );

export const ludoColorSchema = z.enum(LUDO_COLORS);

export const ludoCreateSchema = z.object({
  name: ludoNameSchema,
  maxPlayers: z.union([z.literal(2), z.literal(3), z.literal(4)]),
});

export const ludoJoinSchema = z.object({
  code: ludoCodeSchema,
  name: ludoNameSchema,
  token: z.string().min(8).max(80).optional().nullable(),
});

export const ludoAddBotSchema = z.object({
  color: ludoColorSchema.optional(),
});

export const ludoRemoveBotSchema = z.object({
  color: ludoColorSchema,
});

export const ludoMoveSchema = z.object({
  tokenIndex: z.number().int().min(0).max(3),
});

export const ludoChatSchema = chatMessageSchema;

export const ludoVoiceStateSchema = z.object({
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

export const ludoVoiceSignalSchema = z.object({
  to: z.string().min(1).max(128),
  data: z.discriminatedUnion("type", [
    z.object({ type: z.literal("offer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("answer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("candidate"), candidate: candidateSchema }),
  ]),
});

export type LudoCreateInput = z.infer<typeof ludoCreateSchema>;
export type LudoJoinInput = z.infer<typeof ludoJoinSchema>;

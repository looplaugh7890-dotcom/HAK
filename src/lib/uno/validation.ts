import { z } from "zod";
import { chatMessageSchema } from "@/lib/validation/multiplayer";
import { UNO_ROOM_CODE_LENGTH } from "./protocol";
import { UNO_BOT_LEVELS, UNO_COLORS, UNO_MAX_PLAYERS } from "./types";

/** Socket payload validation for the UNO namespace (server re-checks all). */

export const unoNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(20, "Display names are limited to 20 characters.")
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value),
    "That display name contains unsupported characters.",
  );

export const unoCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-HJ-NP-Z2-9]{${UNO_ROOM_CODE_LENGTH}}$`),
    `Enter the ${UNO_ROOM_CODE_LENGTH}-character room code.`,
  );

export const unoBotLevelSchema = z.enum(UNO_BOT_LEVELS);

export const unoColorSchema = z.enum(UNO_COLORS);

export const unoCreateSchema = z.object({
  name: unoNameSchema,
});

export const unoJoinSchema = z.object({
  code: unoCodeSchema,
  name: unoNameSchema,
  token: z.string().min(8).max(80).optional().nullable(),
});

export const unoAddBotSchema = z.object({
  level: unoBotLevelSchema.optional(),
});

export const unoUpdateBotSchema = z.object({
  seat: z.number().int().min(0).max(UNO_MAX_PLAYERS - 1),
  level: unoBotLevelSchema,
});

export const unoRemoveSeatSchema = z.object({
  seat: z.number().int().min(0).max(UNO_MAX_PLAYERS - 1),
});

export const unoActionRequestSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("play"),
    cardId: z.string().min(1).max(64),
    color: unoColorSchema.optional(),
  }),
  z.object({ type: z.literal("draw") }),
  z.object({ type: z.literal("pass") }),
  z.object({ type: z.literal("call-uno") }),
  z.object({ type: z.literal("choose-color"), color: unoColorSchema }),
  z.object({ type: z.literal("resign") }),
]);

export const unoActionSchema = z.object({
  action: unoActionRequestSchema,
});

export const unoChatSchema = chatMessageSchema;

export const unoVoiceStateSchema = z.object({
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

export const unoVoiceSignalSchema = z.object({
  to: z.string().min(1).max(128),
  data: z.discriminatedUnion("type", [
    z.object({ type: z.literal("offer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("answer"), sdp: z.string().min(1).max(30000) }),
    z.object({ type: z.literal("candidate"), candidate: candidateSchema }),
  ]),
});

export type UnoCreateInput = z.infer<typeof unoCreateSchema>;
export type UnoJoinInput = z.infer<typeof unoJoinSchema>;
export type UnoActionInput = z.infer<typeof unoActionSchema>;

import { z } from "zod";
import {
  DOODLE_AVATAR_OPTIONS,
  DOODLE_CATEGORY_OPTIONS,
  DOODLE_DIFFICULTY_OPTIONS,
  DOODLE_DRAW_SECONDS_OPTIONS,
  DOODLE_HINT_OPTIONS,
  DOODLE_MAX_BATCH_POINTS,
  DOODLE_MAX_BRUSH_SIZE,
  DOODLE_MAX_CHAT_LENGTH,
  DOODLE_MAX_GUESS_LENGTH,
  DOODLE_MAX_NAME_LENGTH,
  DOODLE_MAX_ROOM_NAME_LENGTH,
  DOODLE_MIN_BRUSH_SIZE,
  DOODLE_ROOM_ID_LENGTH,
  DOODLE_ROUND_OPTIONS,
  DOODLE_WORD_CHOICE_OPTIONS,
} from "./types";
import { validateCustomWords } from "./words";

/**
 * Socket payload validation for the DoodleRush namespace. The server
 * re-validates every command; these schemas are the single source of truth
 * for shape, limits and normalization.
 */

const controlChars = /[\u0000-\u001f\u007f]/;

export const doodleNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a display name.")
  .max(
    DOODLE_MAX_NAME_LENGTH,
    `Display names are limited to ${DOODLE_MAX_NAME_LENGTH} characters.`,
  )
  .refine((value) => !controlChars.test(value), {
    message: "That display name contains unsupported characters.",
  });

export const doodleRoomNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a room name.")
  .max(
    DOODLE_MAX_ROOM_NAME_LENGTH,
    `Room names are limited to ${DOODLE_MAX_ROOM_NAME_LENGTH} characters.`,
  )
  .refine((value) => !controlChars.test(value), {
    message: "That room name contains unsupported characters.",
  });

export const doodleCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-HJ-NP-Z2-9]{${DOODLE_ROOM_ID_LENGTH}}$`),
    `Enter the ${DOODLE_ROOM_ID_LENGTH}-character room code.`,
  );

export const doodleAvatarSchema = z.enum(DOODLE_AVATAR_OPTIONS);

export const doodleSeatTokenSchema = z.string().min(16).max(128);
export const doodleInviteTokenSchema = z.string().min(16).max(128);

const customWordsSchema = z
  .array(z.string())
  .max(2000)
  .transform((raw, ctx) => {
    const result = validateCustomWords(raw);
    if (result.error) {
      ctx.addIssue({ code: "custom", message: result.error });
      return z.NEVER;
    }
    return result.words;
  });

const settingsFields = {
  rounds: z.union(DOODLE_ROUND_OPTIONS.map((value) => z.literal(value))),
  drawSeconds: z.union(
    DOODLE_DRAW_SECONDS_OPTIONS.map((value) => z.literal(value)),
  ),
  wordChoices: z.union(
    DOODLE_WORD_CHOICE_OPTIONS.map((value) => z.literal(value)),
  ),
  hints: z.union(DOODLE_HINT_OPTIONS.map((value) => z.literal(value))),
  difficulty: z.enum(DOODLE_DIFFICULTY_OPTIONS),
  category: z.enum(DOODLE_CATEGORY_OPTIONS),
  customWords: customWordsSchema,
};

export const doodleSettingsPatchSchema = z.object(settingsFields).partial();

export const doodleCreateSchema = z.object({
  name: doodleNameSchema,
  avatar: doodleAvatarSchema,
  roomName: doodleRoomNameSchema,
  settings: doodleSettingsPatchSchema.optional(),
});

export const doodleJoinSchema = z.object({
  code: doodleCodeSchema,
  name: doodleNameSchema.optional(),
  avatar: doodleAvatarSchema.optional(),
  seatToken: doodleSeatTokenSchema.optional().nullable(),
  inviteToken: doodleInviteTokenSchema.optional().nullable(),
});

export const doodleSettingsUpdateSchema = z.object({
  settings: doodleSettingsPatchSchema,
});

export const doodleReadySchema = z.object({
  ready: z.boolean(),
});

export const doodleKickSchema = z.object({
  playerId: z.string().min(1).max(64),
});

export const doodleWordSelectSchema = z.object({
  word: z.string().trim().min(1, "Pick a word first.").max(80),
});

export const doodleGuessSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Type a guess first.")
    .max(
      DOODLE_MAX_GUESS_LENGTH,
      `Guesses are limited to ${DOODLE_MAX_GUESS_LENGTH} characters.`,
    )
    .refine((value) => !controlChars.test(value), {
      message: "That guess contains unsupported characters.",
    }),
});

export const doodleChatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write a message first.")
    .max(
      DOODLE_MAX_CHAT_LENGTH,
      `Messages are limited to ${DOODLE_MAX_CHAT_LENGTH} characters.`,
    )
    .refine((value) => !controlChars.test(value), {
      message: "That message contains unsupported characters.",
    }),
});

export const doodleColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Pick a valid colour.")
  .transform((value) => value.toLowerCase());

export const doodleCoordinateSchema = z
  .number()
  .finite()
  .min(0)
  .max(1);

export const doodlePointSchema = z.tuple([
  doodleCoordinateSchema,
  doodleCoordinateSchema,
]);

const strokeIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid stroke id.");

export const doodleDrawBeginSchema = z.object({
  strokeId: strokeIdSchema,
  tool: z.enum(["brush", "eraser"]),
  color: doodleColorSchema,
  size: z.number().finite().min(DOODLE_MIN_BRUSH_SIZE).max(DOODLE_MAX_BRUSH_SIZE),
  point: doodlePointSchema,
});

export const doodleDrawPointsSchema = z.object({
  strokeId: strokeIdSchema,
  batchSeq: z.number().int().min(1).max(100_000),
  points: z.array(doodlePointSchema).min(1).max(DOODLE_MAX_BATCH_POINTS),
});

export const doodleDrawEndSchema = z.object({
  strokeId: strokeIdSchema,
  batchSeq: z.number().int().min(1).max(100_000),
});

export const doodleFillSchema = z.object({
  color: doodleColorSchema,
});

export const doodlePreviewSchema = z.object({
  code: doodleCodeSchema,
});

export const doodleReportSchema = z.object({
  messageId: z.string().min(1).max(64),
  reason: z
    .string()
    .trim()
    .max(120, "Reports are limited to 120 characters.")
    .refine((value) => !controlChars.test(value), {
      message: "That report contains unsupported characters.",
    })
    .optional(),
});

export const doodleCloseSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(120)
      .refine((value) => !controlChars.test(value), {
        message: "That reason contains unsupported characters.",
      })
      .optional(),
  })
  .optional();

export type DoodleCreateInput = z.infer<typeof doodleCreateSchema>;
export type DoodleJoinInput = z.infer<typeof doodleJoinSchema>;
export type DoodleSettingsPatch = z.infer<typeof doodleSettingsPatchSchema>;
export type DoodleDrawBeginInput = z.infer<typeof doodleDrawBeginSchema>;
export type DoodleDrawPointsInput = z.infer<typeof doodleDrawPointsSchema>;
export type DoodleDrawEndInput = z.infer<typeof doodleDrawEndSchema>;

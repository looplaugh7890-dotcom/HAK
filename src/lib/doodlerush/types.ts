/**
 * DoodleRush shared types and limits.
 *
 * DoodleRush is multiplayer-only: no bots, no AI opponents and no local /
 * single-player mode. All constants here are safe to import from both the
 * browser bundle and the standalone Socket.IO server.
 */

export const DOODLE_MAX_PLAYERS = 10;
export const DOODLE_MIN_PLAYERS = 2;
export const DOODLE_ROOM_ID_LENGTH = 6;
/** Unambiguous alphabet (no 0/O or 1/I). */
export const DOODLE_ROOM_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Room-code and invitation-token shapes shared by server and browser. */
export const DOODLE_ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
export const DOODLE_INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
export const DOODLE_MAX_NAME_LENGTH = 20;
export const DOODLE_MAX_ROOM_NAME_LENGTH = 36;

export const DOODLE_ROUND_OPTIONS = [1, 2, 3, 4, 5] as const;
export type DoodleRounds = (typeof DOODLE_ROUND_OPTIONS)[number];

export const DOODLE_DRAW_SECONDS_OPTIONS = [30, 45, 60, 80, 100, 120] as const;
export type DoodleDrawSeconds = (typeof DOODLE_DRAW_SECONDS_OPTIONS)[number];

export const DOODLE_WORD_CHOICE_OPTIONS = [2, 3, 4] as const;
export type DoodleWordChoices = (typeof DOODLE_WORD_CHOICE_OPTIONS)[number];

export const DOODLE_HINT_OPTIONS = [0, 1, 2, 3] as const;
export type DoodleHints = (typeof DOODLE_HINT_OPTIONS)[number];

export const DOODLE_DIFFICULTY_OPTIONS = [
  "easy",
  "medium",
  "hard",
  "mixed",
] as const;
export type DoodleDifficulty = (typeof DOODLE_DIFFICULTY_OPTIONS)[number];
export const DOODLE_DIFFICULTY_LABELS: Record<DoodleDifficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  mixed: "Mixed",
};

export const DOODLE_CATEGORY_OPTIONS = [
  "animals",
  "food",
  "objects",
  "technology",
  "sports",
  "entertainment",
  "places",
  "nature",
  "professions",
  "activities",
  "mixed",
] as const;
export type DoodleCategory = (typeof DOODLE_CATEGORY_OPTIONS)[number];
export const DOODLE_CATEGORY_LABELS: Record<DoodleCategory, string> = {
  animals: "Animals",
  food: "Food",
  objects: "Objects",
  technology: "Technology",
  sports: "Sports",
  entertainment: "Movies & entertainment",
  places: "Places",
  nature: "Nature",
  professions: "Professions",
  activities: "Everyday activities",
  mixed: "Mixed categories",
};

export const DOODLE_AVATAR_OPTIONS = [
  "splash",
  "spark",
  "bloom",
  "bolt",
  "crown",
  "ghost",
  "heart",
  "rocket",
  "leaf",
  "sun",
  "moon",
  "star",
] as const;
export type DoodleAvatar = (typeof DOODLE_AVATAR_OPTIONS)[number];
export const DOODLE_AVATAR_LABELS: Record<DoodleAvatar, string> = {
  splash: "Splash",
  spark: "Spark",
  bloom: "Bloom",
  bolt: "Bolt",
  crown: "Crown",
  ghost: "Ghost",
  heart: "Heart",
  rocket: "Rocket",
  leaf: "Leaf",
  sun: "Sun",
  moon: "Moon",
  star: "Star",
};

/** Persisted-only settings (customWords are never broadcast to the room). */
export interface DoodleSettings {
  rounds: DoodleRounds;
  drawSeconds: DoodleDrawSeconds;
  wordChoices: DoodleWordChoices;
  hints: DoodleHints;
  difficulty: DoodleDifficulty;
  category: DoodleCategory;
  customWords: string[];
}

export interface PublicDoodleSettings {
  rounds: DoodleRounds;
  drawSeconds: DoodleDrawSeconds;
  wordChoices: DoodleWordChoices;
  hints: DoodleHints;
  difficulty: DoodleDifficulty;
  category: DoodleCategory;
  customWordCount: number;
}

export const DOODLE_DEFAULT_SETTINGS: DoodleSettings = {
  rounds: 3,
  drawSeconds: 80,
  wordChoices: 3,
  hints: 2,
  difficulty: "mixed",
  category: "mixed",
  customWords: [],
};

/* -------------------------------------------------------------------------
 * Scoring / timing constants
 * ------------------------------------------------------------------------- */

export const DOODLE_MAX_GUESS_POINTS = 1000;
export const DOODLE_MIN_GUESS_POINTS = 50;
export const DOODLE_DRAWER_POINTS_PER_GUESSER = 100;
export const DOODLE_CHAT_HISTORY_LIMIT = 80;
export const DOODLE_MAX_GUESS_LENGTH = 120;
export const DOODLE_MAX_CHAT_LENGTH = 280;
export const DOODLE_WORD_CHOICE_MS = 15_000;
export const DOODLE_TURN_RESULTS_MS = 5_000;
export const DOODLE_GUESS_RATE_LIMIT_MS = 300;
export const DOODLE_CHAT_RATE_LIMIT_MS = 1000;

/* -------------------------------------------------------------------------
 * Drawing protocol
 * ------------------------------------------------------------------------- */

/** Logical canvas resolution: all stroke coordinates are normalized 0..1. */
export const DOODLE_CANVAS_WIDTH = 1200;
export const DOODLE_CANVAS_HEIGHT = 800;
export const DOODLE_MIN_BRUSH_SIZE = 2;
export const DOODLE_MAX_BRUSH_SIZE = 72;
export const DOODLE_MAX_BATCH_POINTS = 64;
export const DOODLE_MAX_STROKE_POINTS = 4000;
export const DOODLE_MAX_OPS_PER_TURN = 1600;

export type DoodleDrawTool = "brush" | "eraser";
/** [x, y] normalized to 0..1 over the logical canvas. */
export type DoodlePoint = [number, number];

export interface DoodleStrokeOp {
  kind: "stroke";
  id: string;
  /** Server-assigned monotonic operation sequence for the match. */
  seq: number;
  playerId: string;
  tool: DoodleDrawTool;
  /** `#rrggbb` lowercase. */
  color: string;
  /** Brush diameter in logical canvas pixels. */
  size: number;
  points: DoodlePoint[];
}

export interface DoodleFillOp {
  kind: "fill";
  id: string;
  seq: number;
  playerId: string;
  color: string;
}

export type DoodleOp = DoodleStrokeOp | DoodleFillOp;

export interface DoodleDrawingSnapshot {
  /** Monotonic revision for the current turn's drawing history. */
  revision: number;
  /** Full committed operations for the current turn, in order. */
  ops: DoodleOp[];
  /** An in-progress stroke that late joiners need for a complete canvas. */
  activeStroke?: DoodleStrokeOp | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Turn number the snapshot belongs to, so stale syncs can be ignored. */
  turnNumber: number;
}

/* -------------------------------------------------------------------------
 * Public room / game state
 * ------------------------------------------------------------------------- */

export const DOODLE_STATUSES = ["lobby", "playing", "finished"] as const;
export type DoodleRoomStatus = (typeof DOODLE_STATUSES)[number];

export type DoodlePhase = "choosing" | "drawing" | "turn-results" | "finished";

export interface DoodlePlayerView {
  id: string;
  name: string;
  avatar: DoodleAvatar;
  isHost: boolean;
  connected: boolean;
  /** True when the player explicitly left a running match; seat is reserved. */
  left: boolean;
  ready: boolean;
  score: number;
  /** Points earned in the current drawing turn (guess points or drawer bonus). */
  turnPoints: number;
  /** Correctly guessed the current word (false for the drawer). */
  guessedCorrectly: boolean;
  isDrawer: boolean;
}

export interface DoodleTurnGuesser {
  playerId: string;
  name: string;
  avatar: DoodleAvatar;
  points: number;
  /** Milliseconds from drawing start to the correct guess. */
  ms: number;
}

export interface DoodleTurnResults {
  word: string | null;
  category: string | null;
  drawerId: string | null;
  drawerName: string;
  drawerPoints: number;
  correct: DoodleTurnGuesser[];
  failed: Array<{ playerId: string; name: string; avatar: DoodleAvatar }>;
  reason:
    | "timeout"
    | "all-guessed"
    | "drawer-left"
    | "drawer-disconnected"
    | "match-ended";
}

export interface DoodleFinalRanking {
  rank: number;
  playerId: string;
  name: string;
  avatar: DoodleAvatar;
  score: number;
  correctGuesses: number;
  drawerPoints: number;
}

export interface DoodleFinalResults {
  winnerId: string | null;
  winnerName: string | null;
  rankings: DoodleFinalRanking[];
  bestDrawer: { playerId: string; name: string; points: number } | null;
  fastestGuess: {
    playerId: string;
    name: string;
    ms: number;
    points: number;
  } | null;
  totalTurnsCompleted: number;
  roundsPlayed: number;
  generatedAt: number;
}

export interface DoodleGameView {
  phase: DoodlePhase;
  /** Current round, 1-based. Round 0 only exists before the first turn starts. */
  round: number;
  totalRounds: number;
  turnNumber: number;
  /** Planned turns (initial roster × rounds); may shrink if players leave. */
  totalTurnsPlanned: number;
  turnsCompleted: number;
  drawerId: string | null;
  drawerName: string;
  drawerAvatar: DoodleAvatar | null;
  /** End of the current phase (choosing / drawing / results transition). */
  phaseEndsAt: number | null;
  /** Server clock when this snapshot was produced. */
  serverNow: number;
  /** Drawing duration for this turn in ms. */
  durationMs: number;
  /** Masked word pattern; null before a word is chosen or after the match. */
  pattern: Array<string | null> | null;
  hintsRevealed: number;
  hintsTotal: number;
  category: string | null;
  results: DoodleTurnResults | null;
  finalResults: DoodleFinalResults | null;
}

export interface DoodleRoomView {
  code: string;
  name: string;
  hostId: string;
  status: DoodleRoomStatus;
  players: DoodlePlayerView[];
  settings: PublicDoodleSettings;
  game: DoodleGameView | null;
  revision: number;
  /** True when the viewer is the host (same as players[you].isHost). */
  youAreHost: boolean;
  /**
   * Word choices for the drawer during `choosing`; null for everyone else
   * (including the drawer in every other phase).
   */
  wordChoices: string[] | null;
  /**
   * Secret word for the drawer while drawing, and for everyone once the turn
   * results are on screen. Never sent to guessers while a turn is live.
   */
  secretWord: string | null;
}

/** Server -> client view of the drawing canvas controls. */
export interface DoodleRoomAckClientState {
  room: DoodleRoomView;
  chat: DoodleChatMessage[];
  drawing: DoodleDrawingSnapshot;
}

export interface DoodlePreview {
  code: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  status: DoodleRoomStatus;
  rounds: number;
  drawSeconds: number;
}

/** Private identity returned on create/join; never broadcast. */
export interface DoodleYou {
  playerId: string;
  name: string;
  avatar: DoodleAvatar;
  isHost: boolean;
  /** Raw seat token — store in sessionStorage to survive a refresh. */
  token: string;
  /** Raw invite token — returned to the host only so the link can be copied. */
  inviteToken: string | null;
}

/* -------------------------------------------------------------------------
 * Chat
 * ------------------------------------------------------------------------- */

export type DoodleChatKind =
  | "chat"
  | "guess"
  | "correct"
  | "system"
  | "join"
  | "leave";

export interface DoodleChatMessage {
  id: string;
  kind: DoodleChatKind;
  at: number;
  playerId?: string | null;
  name?: string | null;
  avatar?: DoodleAvatar | null;
  /**
   * Safe display text. For `correct` notifications this never includes the
   * secret word or the player's raw guess.
   */
  text: string;
  /** Points awarded, for `correct` notifications. */
  points?: number;
}

/* -------------------------------------------------------------------------
 * Persistence record (server -> Mongo callback, optional)
 * ------------------------------------------------------------------------- */

export interface DoodleHistoryRecord {
  gameId: string;
  roomId: string;
  roomName: string;
  playerResults: Array<{
    playerId: string;
    name: string;
    avatar: DoodleAvatar;
    score: number;
    correctGuesses: number;
    drawerPoints: number;
  }>;
  winnerId: string | null;
  winnerName: string | null;
  finalScores: Record<string, number>;
  rounds: number;
  totalTurnsCompleted: number;
  completedAt: Date;
}

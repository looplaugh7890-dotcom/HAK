/**
 * HAK DoodleRush realtime server (D29).
 *
 * A self-contained `/doodlerush` Socket.IO namespace attached to the same
 * HTTP server as the chess, Ludo, Checkers and UNO realtime servers.
 * DoodleRush is **multiplayer-only**: there are no bots, AI opponents or
 * single-player mode anywhere in this file. Every participant is a real
 * human who joined through a private invitation link.
 *
 * Design rules enforced here:
 *
 * - **The server owns the game.** Word choices, the secret word, hint
 *   positions, scoring, timers and turn rotation live only in this process.
 *   Clients send intent; every payload is re-validated with Zod.
 * - **Per-viewer snapshots.** Every recipient receives a tailored
 *   `DoodleRoomView`. Guessers never receive `wordChoices`, and a guesser
 *   never receives the secret word (or more hint letters than have been
 *   revealed) while a turn is live. The word is revealed only in results.
 * - **Stroke-based drawing.** Drawers stream validated, normalized points in
 *   small batches. Operations, undo/redo/clear and in-progress strokes sync;
 *   late joiners and reconnects get a complete canvas snapshot, not a bitmap.
 * - **Invite + seat tokens.** New players need the raw invitation token whose
 *   SHA-256 hash is stored on the room. A separate secret seat token lets a
 *   player reclaim their seat after a reload or disconnect.
 * - **Ephemeral rooms, optional history.** Live state is in memory with an
 *   empty-room TTL. Finished matches are handed to `onMatchFinished` (wired
 *   to MongoDB in `server/socket.ts` when `MONGODB_URI` is configured).
 */

import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { Namespace, Server, Socket } from "socket.io";
import { DoodleDrawing, DoodleDrawingError } from "@/lib/doodlerush/drawing";
import {
  DOODLE_NAMESPACE,
  doodleError,
  type DoodleAck,
  type DoodleChatAck,
  type DoodleClosedPayload,
  type DoodleDrawBeginAck,
  type DoodleDrawEndAck,
  type DoodleDrawPointsAck,
  type DoodleGuessResult,
  type DoodleJoinAck,
  type DoodleKickedPayload,
  type DoodleRoomAck,
} from "@/lib/doodlerush/protocol";
import { guessPoints } from "@/lib/doodlerush/scoring";
import {
  DOODLE_CHAT_HISTORY_LIMIT,
  DOODLE_CHAT_RATE_LIMIT_MS,
  DOODLE_DEFAULT_SETTINGS,
  DOODLE_DRAWER_POINTS_PER_GUESSER,
  DOODLE_GUESS_RATE_LIMIT_MS,
  DOODLE_MAX_PLAYERS,
  DOODLE_MIN_PLAYERS,
  DOODLE_ROOM_ID_ALPHABET,
  DOODLE_ROOM_ID_LENGTH,
  type DoodleAvatar,
  type DoodleChatMessage,
  type DoodleDrawingSnapshot,
  type DoodleFinalRanking,
  type DoodleFinalResults,
  type DoodleGameView,
  type DoodleHistoryRecord,
  type DoodlePhase,
  type DoodlePlayerView,
  type DoodlePreview,
  type DoodleRoomStatus,
  type DoodleRoomView,
  type DoodleSettings,
  type DoodleTurnGuesser,
  type DoodleTurnResults,
  type DoodleYou,
  type PublicDoodleSettings,
} from "@/lib/doodlerush/types";
import {
  doodleChatSchema,
  doodleCloseSchema,
  doodleCreateSchema,
  doodleDrawBeginSchema,
  doodleDrawEndSchema,
  doodleDrawPointsSchema,
  doodleFillSchema,
  doodleGuessSchema,
  doodleJoinSchema,
  doodleKickSchema,
  doodlePreviewSchema,
  doodleReadySchema,
  doodleReportSchema,
  doodleSettingsPatchSchema,
  doodleWordSelectSchema,
  type DoodleSettingsPatch,
} from "@/lib/doodlerush/validation";
import {
  buildHintIndices,
  hintsDue,
  isCorrectGuess,
  maskedPattern,
  normalizeWordKey,
  pickWordChoices,
  revealedPattern,
  shuffle,
  wordCategoryLabel,
  type DoodleWordEntry,
} from "@/lib/doodlerush/words";

// ---------------------------------------------------------------------------
// Configuration & exported shapes (also used by tests)
// ---------------------------------------------------------------------------

const DEFAULT_WORD_CHOICE_MS = 15_000;
const DEFAULT_TURN_RESULTS_MS = 5_000;
const DEFAULT_DRAWER_GRACE_MS = 12_000;
const DEFAULT_HOST_GRACE_MS = 30_000;
const DEFAULT_EMPTY_ROOM_TTL_MS = 3 * 60_000;
const DEFAULT_SWEEP_INTERVAL_MS = 250;
const DEFAULT_MAX_ROOMS = 2_000;
const ROOM_CODE_ATTEMPTS = 64;
const REPORT_RATE_LIMIT_MS = 1_000;

const ROOM_ID_PATTERN = new RegExp(
  `^[A-HJ-NP-Z2-9]{${DOODLE_ROOM_ID_LENGTH}}$`,
);

export interface DoodleRushServerOptions {
  now?: () => number;
  rng?: () => number;
  /** How long the drawer has to pick a word before the server auto-picks. */
  wordChoiceMs?: number;
  /** How long the results card stays before the next turn starts. */
  turnResultsMs?: number;
  /** How long a disconnected drawer blocks the turn before it is skipped. */
  drawerGraceMs?: number;
  /** How long a disconnected host keeps the crown before reassignment. */
  hostGraceMs?: number;
  emptyRoomTtlMs?: number;
  sweepIntervalMs?: number;
  maxRooms?: number;
  codeGenerator?: () => string;
  /** Optional persistence hook for completed matches (Mongo in production). */
  onMatchFinished?: (
    record: DoodleHistoryRecord,
  ) => void | Promise<void>;
}

export interface DoodleRushServerHandle {
  namespace: Namespace;
  rooms: Map<string, DoodleServerRoom>;
  /** Runs one synchronous timer/cleanup pass (used by tests and the interval). */
  tick: () => void;
  close: () => Promise<void>;
}

export interface DoodleServerPlayer {
  id: string;
  name: string;
  avatar: DoodleAvatar;
  /** SHA-256 of the raw seat token; the raw value is only returned to its owner. */
  tokenHash: string;
  joinedAt: number;
  ready: boolean;
  connected: boolean;
  /** Explicitly left a running match/finished results; the seat is reserved. */
  left: boolean;
  /** True when the host removed this player (they can never reclaim the seat). */
  kicked: boolean;
  score: number;
  turnPoints: number;
  guessedCorrectly: boolean;
  correctGuesses: number;
  drawerPoints: number;
  fastestGuessMs: number | null;
  fastestGuessPoints: number;
  sockets: Set<string>;
  disconnectedAt: number | null;
}

export interface DoodleServerGame {
  id: string;
  phase: DoodlePhase;
  /** Current round, 1-based (0 before round 1 is built). */
  round: number;
  totalRounds: number;
  /** Shuffled participant order fixed for the whole match. */
  turnOrder: string[];
  /** This round's rotated schedule (round r starts at offset r-1). */
  roundQueue: string[];
  roundIndex: number;
  roundStartPending: boolean;
  initialPlayerCount: number;
  totalTurnsPlanned: number;
  turnNumber: number;
  turnsCompleted: number;
  drawerId: string | null;
  phaseEndsAt: number | null;
  drawStartedAt: number | null;
  drawDurationMs: number;
  word: DoodleWordEntry | null;
  wordChoices: DoodleWordEntry[];
  hintIndices: number[];
  hintsRevealed: number;
  results: DoodleTurnResults | null;
  finalResults: DoodleFinalResults | null;
  startedAt: number;
  finishedAt: number | null;
  usedWordCounts: Map<string, number>;
  currentTurnGuesses: DoodleTurnGuesser[];
  drawerDisconnectedAt: number | null;
}

export interface DoodleMember {
  socketId: string;
  playerId: string;
  lastChatAt: number;
  lastGuessAt: number;
  lastReportAt: number;
}

export interface DoodleReport {
  id: string;
  reporterId: string;
  messageId: string;
  reason: string | null;
  at: number;
}

export interface DoodleServerRoom {
  code: string;
  name: string;
  hostId: string;
  /** Raw invite token is kept in memory so the host can re-copy the link. */
  inviteToken: string;
  inviteTokenHash: string;
  players: DoodleServerPlayer[];
  status: DoodleRoomStatus;
  settings: DoodleSettings;
  game: DoodleServerGame | null;
  chat: DoodleChatMessage[];
  reports: DoodleReport[];
  members: Map<string, DoodleMember>;
  /** Hashes of kicked players' seat tokens, refused on every future join. */
  bannedTokenHashes: Set<string>;
  drawing: DoodleDrawing;
  emptySince: number | null;
  createdAt: number;
  revision: number;
}

type Respond<T extends object = object> = (response: DoodleAck<T>) => void;

function invalidMessage(error: { issues?: Array<{ message?: string }> }): string {
  return error.issues?.[0]?.message ?? "Invalid request.";
}

function safeAck<T extends object = object>(ack: unknown): Respond<T> {
  return typeof ack === "function" ? (ack as Respond<T>) : () => {};
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function tokensEqualHash(raw: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashToken(raw), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function newSecretToken(): string {
  return randomBytes(24).toString("hex");
}

function randomMessageId(): string {
  return `m-${randomUUID()}`;
}

// ---------------------------------------------------------------------------
// Namespace attachment
// ---------------------------------------------------------------------------

/**
 * Attach the `/doodlerush` namespace to an existing Socket.IO server and
 * return handles used by the socket process and the integration tests.
 */
export function attachDoodleRush(
  io: Server,
  options: DoodleRushServerOptions = {},
): DoodleRushServerHandle {
  const ns: Namespace = io.of(DOODLE_NAMESPACE);
  const rooms = new Map<string, DoodleServerRoom>();
  /** socket id -> room code (a socket belongs to at most one room). */
  const socketRoom = new Map<string, string>();
  /** socket id -> player id. */
  const socketPlayer = new Map<string, string>();

  const now = options.now ?? Date.now;
  const rng = options.rng ?? Math.random;
  const wordChoiceMs = options.wordChoiceMs ?? DEFAULT_WORD_CHOICE_MS;
  const turnResultsMs = options.turnResultsMs ?? DEFAULT_TURN_RESULTS_MS;
  const drawerGraceMs = options.drawerGraceMs ?? DEFAULT_DRAWER_GRACE_MS;
  const hostGraceMs = options.hostGraceMs ?? DEFAULT_HOST_GRACE_MS;
  const emptyRoomTtlMs = options.emptyRoomTtlMs ?? DEFAULT_EMPTY_ROOM_TTL_MS;
  const sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  const maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;

  // -------------------------------------------------------------------------
  // Small helpers
  // -------------------------------------------------------------------------

  function allocateRoomCode(): string | null {
    for (let attempt = 0; attempt < ROOM_CODE_ATTEMPTS; attempt += 1) {
      const code = options.codeGenerator
        ? options.codeGenerator().toUpperCase()
        : Array.from(
            { length: DOODLE_ROOM_ID_LENGTH },
            () => DOODLE_ROOM_ID_ALPHABET[randomInt(DOODLE_ROOM_ID_ALPHABET.length)],
          ).join("");
      if (ROOM_ID_PATTERN.test(code) && !rooms.has(code)) return code;
    }
    return null;
  }

  function findPlayer(
    room: DoodleServerRoom,
    playerId: string | null | undefined,
  ): DoodleServerPlayer | null {
    if (!playerId) return null;
    return room.players.find((player) => player.id === playerId) ?? null;
  }

  function activePlayers(room: DoodleServerRoom): DoodleServerPlayer[] {
    return room.players.filter((player) => !player.left);
  }

  function isActive(room: DoodleServerRoom, playerId: string): boolean {
    const player = findPlayer(room, playerId);
    return Boolean(player && !player.left);
  }

  function publicSettings(settings: DoodleSettings): PublicDoodleSettings {
    return {
      rounds: settings.rounds,
      drawSeconds: settings.drawSeconds,
      wordChoices: settings.wordChoices,
      hints: settings.hints,
      difficulty: settings.difficulty,
      category: settings.category,
      customWordCount: settings.customWords.length,
    };
  }

  function publicDrawing(room: DoodleServerRoom): DoodleDrawingSnapshot {
    const snap = room.drawing.snapshot();
    return {
      revision: snap.revision,
      turnNumber: snap.turnNumber,
      ops: snap.ops,
      activeStroke: snap.activeStroke,
      canUndo: snap.canUndo,
      canRedo: snap.canRedo,
    };
  }

  function playerView(
    player: DoodleServerPlayer,
    room: DoodleServerRoom,
  ): DoodlePlayerView {
    const game = room.game;
    const liveTurn =
      game !== null &&
      (game.phase === "choosing" ||
        game.phase === "drawing" ||
        game.phase === "turn-results");
    return {
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      isHost: room.hostId === player.id,
      connected: player.connected,
      left: player.left,
      ready: player.ready,
      score: player.score,
      turnPoints: player.turnPoints,
      guessedCorrectly: liveTurn ? player.guessedCorrectly : false,
      isDrawer: liveTurn && game.drawerId === player.id,
    };
  }

  function gameView(room: DoodleServerRoom): DoodleGameView | null {
    const game = room.game;
    if (!game) return null;
    const drawer = findPlayer(room, game.drawerId);
    const word = game.word;
    let pattern: Array<string | null> | null = null;
    let category: string | null = null;
    if (word) {
      category = wordCategoryLabel(word.category);
      if (game.phase === "drawing") {
        pattern = maskedPattern(word.word, game.hintIndices, game.hintsRevealed);
      } else if (game.phase === "turn-results") {
        pattern = revealedPattern(word.word);
      }
    }
    return {
      phase: game.phase,
      round: game.round,
      totalRounds: game.totalRounds,
      turnNumber: game.turnNumber,
      totalTurnsPlanned: game.totalTurnsPlanned,
      turnsCompleted: game.turnsCompleted,
      drawerId: game.drawerId,
      drawerName: drawer?.name ?? "—",
      drawerAvatar: drawer?.avatar ?? null,
      phaseEndsAt: game.phase === "finished" ? null : game.phaseEndsAt,
      serverNow: now(),
      durationMs: game.drawDurationMs,
      pattern,
      hintsRevealed: game.hintsRevealed,
      hintsTotal: game.hintIndices.length,
      category,
      results: game.phase === "turn-results" ? game.results : null,
      finalResults: game.phase === "finished" ? game.finalResults : null,
    };
  }

  function roomView(room: DoodleServerRoom, viewerId: string): DoodleRoomView {
    const game = room.game;
    const publicGame = gameView(room);
    let secretWord: string | null = null;
    let wordChoices: string[] | null = null;

    if (game) {
      // During `choosing` no word has been picked yet, so `game.word` is null
      // and the drawer's private choices must be exposed independently.
      if (game.phase === "choosing" && viewerId === game.drawerId) {
        wordChoices = game.wordChoices.map((entry) => entry.word);
      }
      if (game.word) {
        if (game.phase === "drawing" && viewerId === game.drawerId) {
          secretWord = game.word.word;
        } else if (game.phase === "turn-results") {
          secretWord = game.word.word;
        }
      }
    }

    return {
      code: room.code,
      name: room.name,
      hostId: room.hostId,
      status: room.status,
      players: room.players.map((player) => playerView(player, room)),
      settings: publicSettings(room.settings),
      game: publicGame,
      revision: room.revision,
      youAreHost: room.hostId === viewerId,
      wordChoices,
      secretWord,
    };
  }

  function youFor(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    rawSeatToken: string,
  ): DoodleYou {
    return {
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      isHost: room.hostId === player.id,
      token: rawSeatToken,
      inviteToken: room.hostId === player.id ? room.inviteToken : null,
    };
  }

  function roomAckFor(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
  ): DoodleRoomAck {
    return { room: roomView(room, player.id) };
  }

  function joinAckFor(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    rawSeatToken: string,
  ): DoodleJoinAck {
    return {
      room: roomView(room, player.id),
      you: youFor(room, player, rawSeatToken),
      chat: [...room.chat],
      drawing: publicDrawing(room),
    };
  }

  function broadcastRoom(room: DoodleServerRoom): void {
    room.revision += 1;
    const timestamp = now();
    for (const member of room.members.values()) {
      const socket = ns.sockets.get(member.socketId);
      if (!socket) continue;
      // Keep per-view server time consistent across recipients.
      const view = roomView(room, member.playerId);
      if (view.game) view.game.serverNow = timestamp;
      socket.emit("doodle:room", view);
    }
  }

  function broadcastDrawSync(room: DoodleServerRoom): void {
    ns.to(room.code).emit("doodle:draw-sync", {
      drawing: publicDrawing(room),
    });
  }

  function touchEmpty(room: DoodleServerRoom): void {
    room.emptySince = room.members.size === 0 ? now() : null;
  }

  function trimChat(room: DoodleServerRoom): void {
    if (room.chat.length > DOODLE_CHAT_HISTORY_LIMIT) {
      room.chat.splice(0, room.chat.length - DOODLE_CHAT_HISTORY_LIMIT);
    }
  }

  function pushChat(
    room: DoodleServerRoom,
    message: Omit<DoodleChatMessage, "id" | "at"> & {
      id?: string;
      at?: number;
    },
  ): DoodleChatMessage {
    const full: DoodleChatMessage = {
      ...message,
      id: message.id ?? randomMessageId(),
      at: message.at ?? now(),
    };
    room.chat.push(full);
    trimChat(room);
    ns.to(room.code).emit("doodle:chat", full);
    return full;
  }

  function systemChat(
    room: DoodleServerRoom,
    text: string,
  ): DoodleChatMessage {
    return pushChat(room, { kind: "system", text });
  }

  function noticeChat(
    room: DoodleServerRoom,
    kind: "join" | "leave",
    player: { id: string; name: string; avatar: DoodleAvatar },
    text: string,
  ): DoodleChatMessage {
    return pushChat(room, {
      kind,
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      text,
    });
  }

  function deleteRoom(room: DoodleServerRoom): void {
    for (const member of room.members.values()) {
      const socket = ns.sockets.get(member.socketId);
      if (socket) socket.leave(room.code);
      socketRoom.delete(member.socketId);
      socketPlayer.delete(member.socketId);
    }
    room.members.clear();
    rooms.delete(room.code);
  }

  // -------------------------------------------------------------------------
  // Game lifecycle (pure state transitions; callers broadcast)
  // -------------------------------------------------------------------------

  function resetTurnStats(room: DoodleServerRoom): void {
    for (const player of room.players) {
      player.turnPoints = 0;
      player.guessedCorrectly = false;
    }
  }

  /** Round r starts one seat further around the fixed order: A B C D → B C D A. */
  function buildRoundQueue(game: DoodleServerGame, room: DoodleServerRoom, round: number): string[] {
    const order = game.turnOrder;
    if (order.length === 0) return [];
    const offset = (round - 1) % order.length;
    const rotated = [...order.slice(offset), ...order.slice(0, offset)];
    return rotated.filter((id) => isActive(room, id));
  }

  function pickNextDrawer(
    room: DoodleServerRoom,
    game: DoodleServerGame,
  ): { id: string; round: number } | null {
    for (let guard = 0; guard < 1_000; guard += 1) {
      if (game.roundStartPending) {
        if (game.round >= game.totalRounds) return null;
        game.round += 1;
        game.roundQueue = buildRoundQueue(game, room, game.round);
        game.roundIndex = 0;
        game.roundStartPending = false;
        if (game.roundQueue.length === 0) return null;
      }
      while (
        game.roundIndex < game.roundQueue.length &&
        !isActive(room, game.roundQueue[game.roundIndex])
      ) {
        game.roundIndex += 1;
      }
      if (game.roundIndex >= game.roundQueue.length) {
        game.roundStartPending = true;
        continue;
      }
      const id = game.roundQueue[game.roundIndex];
      game.roundIndex += 1;
      return { id, round: game.round };
    }
    return null;
  }

  function assignWordChoices(
    room: DoodleServerRoom,
    game: DoodleServerGame,
  ): void {
    const picked = pickWordChoices(
      room.settings,
      room.settings.wordChoices,
      game.usedWordCounts,
      rng,
    );
    game.wordChoices = picked.choices;
    game.usedWordCounts = picked.usage;
  }

  function startMatch(room: DoodleServerRoom, ts: number): void {
    room.status = "playing";
    // A fresh match starts with a clean chat log: previous-match system
    // messages reveal words that a rematch could draw again, so keep them out
    // of the new match's history and tell clients to clear their transcript.
    room.chat = [];
    ns.to(room.code).emit("doodle:chat-reset");
    for (const player of room.players) {
      player.score = 0;
      player.turnPoints = 0;
      player.guessedCorrectly = false;
      player.correctGuesses = 0;
      player.drawerPoints = 0;
      player.fastestGuessMs = null;
      player.fastestGuessPoints = 0;
      player.ready = false;
    }
    const participants = activePlayers(room);
    const turnOrder = shuffle(
      participants.map((player) => player.id),
      rng,
    );
    room.drawing.resetMatch();
    const game: DoodleServerGame = {
      id: `g-${randomUUID()}`,
      phase: "choosing",
      round: 0,
      totalRounds: room.settings.rounds,
      turnOrder,
      roundQueue: [],
      roundIndex: 0,
      roundStartPending: true,
      initialPlayerCount: turnOrder.length,
      totalTurnsPlanned: turnOrder.length * room.settings.rounds,
      turnNumber: 0,
      turnsCompleted: 0,
      drawerId: null,
      phaseEndsAt: null,
      drawStartedAt: null,
      drawDurationMs: room.settings.drawSeconds * 1000,
      word: null,
      wordChoices: [],
      hintIndices: [],
      hintsRevealed: 0,
      results: null,
      finalResults: null,
      startedAt: ts,
      finishedAt: null,
      usedWordCounts: new Map(),
      currentTurnGuesses: [],
      drawerDisconnectedAt: null,
    };
    room.game = game;
    startNextTurn(room, ts);
  }

  function startNextTurn(room: DoodleServerRoom, ts: number): void {
    const game = room.game;
    if (!game || game.phase === "finished" || room.status !== "playing") return;
    const active = activePlayers(room);
    if (active.length < DOODLE_MIN_PLAYERS) {
      finishMatch(room, ts, active.length === 1);
      return;
    }
    const roundBefore = game.round;
    const pick = pickNextDrawer(room, game);
    if (!pick) {
      finishMatch(room, ts, false);
      return;
    }
    game.drawerId = pick.id;
    game.phase = "choosing";
    game.phaseEndsAt = ts + wordChoiceMs;
    game.drawStartedAt = null;
    game.drawDurationMs = room.settings.drawSeconds * 1000;
    game.word = null;
    game.hintIndices = [];
    game.hintsRevealed = 0;
    game.results = null;
    game.currentTurnGuesses = [];
    game.turnNumber += 1;
    game.phaseEndsAt = ts + wordChoiceMs;
    assignWordChoices(room, game);
    const drawer = findPlayer(room, pick.id);
    game.drawerDisconnectedAt =
      drawer && drawer.connected ? null : ts;
    resetTurnStats(room);
    room.drawing.reset(game.turnNumber);
    const drawerName = drawer?.name ?? "The drawer";
    if (pick.round !== roundBefore) {
      systemChat(
        room,
        `Round ${pick.round} of ${game.totalRounds} — ${drawerName} draws first.`,
      );
    } else {
      systemChat(room, `${drawerName} is choosing a word.`);
    }
  }

  function beginDrawingWithWord(
    room: DoodleServerRoom,
    entry: DoodleWordEntry,
    ts: number,
    auto: boolean,
  ): void {
    const game = room.game;
    if (!game) return;
    const durationMs = room.settings.drawSeconds * 1000;
    game.word = entry;
    game.wordChoices = [];
    game.hintIndices = buildHintIndices(entry.word, room.settings.hints, rng);
    game.hintsRevealed = 0;
    game.phase = "drawing";
    game.drawStartedAt = ts;
    game.drawDurationMs = durationMs;
    game.phaseEndsAt = ts + durationMs;
    game.results = null;
    game.currentTurnGuesses = [];
    const drawer = findPlayer(room, game.drawerId);
    game.drawerDisconnectedAt = drawer && drawer.connected ? null : ts;
    const drawerName = drawer?.name ?? "The drawer";
    systemChat(
      room,
      auto
        ? `Time ran out — a word was auto-picked. ${drawerName} is drawing!`
        : `${drawerName} is drawing — start guessing!`,
    );
  }

  function autoSelectWord(room: DoodleServerRoom, ts: number): void {
    const game = room.game;
    if (!game || game.phase !== "choosing") return;
    if (game.wordChoices.length === 0) {
      finishTurn(room, ts, "timeout");
      return;
    }
    const index = Math.min(
      game.wordChoices.length - 1,
      Math.floor(rng() * game.wordChoices.length),
    );
    beginDrawingWithWord(room, game.wordChoices[Math.max(0, index)], ts, true);
  }

  function allActiveGuessersGuessed(room: DoodleServerRoom): boolean {
    const game = room.game;
    if (!game || game.phase !== "drawing") return false;
    const guessers = activePlayers(room).filter(
      (player) => player.id !== game.drawerId,
    );
    return guessers.length > 0 && guessers.every((player) => player.guessedCorrectly);
  }

  function finishTurn(
    room: DoodleServerRoom,
    ts: number,
    reason: DoodleTurnResults["reason"],
  ): void {
    const game = room.game;
    if (!game) return;
    if (game.phase !== "choosing" && game.phase !== "drawing") return;
    // A pointer may still be down when the timer expires; keep the visible ink.
    room.drawing.finalizeActive();
    const word = game.word;
    const drawer = findPlayer(room, game.drawerId);
    const correct = game.currentTurnGuesses.map((entry) => ({ ...entry }));
    const guessedIds = new Set(correct.map((entry) => entry.playerId));
    const failed = activePlayers(room)
      .filter(
        (player) =>
          player.id !== game.drawerId && !guessedIds.has(player.id),
      )
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
      }));
    const results: DoodleTurnResults = {
      word: word?.word ?? null,
      category: word ? wordCategoryLabel(word.category) : null,
      drawerId: game.drawerId,
      drawerName: drawer?.name ?? "—",
      drawerPoints: drawer ? drawer.turnPoints : 0,
      correct,
      failed,
      reason,
    };
    game.results = results;
    game.phase = "turn-results";
    game.phaseEndsAt = ts + turnResultsMs;
    game.wordChoices = [];
    game.drawerDisconnectedAt = null;
    game.turnsCompleted += 1;
    if (word) {
      systemChat(room, `Round over — the word was "${word.word}".`);
    } else {
      systemChat(room, "Turn skipped — no word was chosen.");
    }
  }

  function buildFinalResults(
    room: DoodleServerRoom,
    ts: number,
    early: boolean,
  ): DoodleFinalResults {
    const game = room.game!;
    const participants = game.turnOrder
      .map((id) => findPlayer(room, id))
      .filter((player): player is DoodleServerPlayer => player !== null);
    const active = activePlayers(room);
    const forcedWinnerId =
      early && active.length === 1 ? active[0].id : null;
    const sorted = [...participants].sort((a, b) => {
      if (forcedWinnerId) {
        if (a.id === forcedWinnerId) return -1;
        if (b.id === forcedWinnerId) return 1;
      }
      return (
        b.score - a.score ||
        b.correctGuesses - a.correctGuesses ||
        b.drawerPoints - a.drawerPoints ||
        a.name.localeCompare(b.name)
      );
    });
    const rankings: DoodleFinalRanking[] = sorted.map((player, index) => ({
      rank: index + 1,
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      score: player.score,
      correctGuesses: player.correctGuesses,
      drawerPoints: player.drawerPoints,
    }));
    const bestDrawerPlayer =
      [...participants]
        .filter((player) => player.drawerPoints > 0)
        .sort(
          (a, b) =>
            b.drawerPoints - a.drawerPoints || a.name.localeCompare(b.name),
        )[0] ?? null;
    const fastestPlayer =
      [...participants]
        .filter((player) => player.fastestGuessMs !== null)
        .sort(
          (a, b) =>
            (a.fastestGuessMs ?? Number.MAX_SAFE_INTEGER) -
              (b.fastestGuessMs ?? Number.MAX_SAFE_INTEGER) ||
            a.name.localeCompare(b.name),
        )[0] ?? null;
    const winner = rankings[0] ?? null;
    return {
      winnerId: winner?.playerId ?? null,
      winnerName: winner?.name ?? null,
      rankings,
      bestDrawer: bestDrawerPlayer
        ? {
            playerId: bestDrawerPlayer.id,
            name: bestDrawerPlayer.name,
            points: bestDrawerPlayer.drawerPoints,
          }
        : null,
      fastestGuess: fastestPlayer
        ? {
            playerId: fastestPlayer.id,
            name: fastestPlayer.name,
            ms: fastestPlayer.fastestGuessMs ?? 0,
            points: fastestPlayer.fastestGuessPoints,
          }
        : null,
      totalTurnsCompleted: game.turnsCompleted,
      roundsPlayed: Math.max(1, Math.min(game.totalRounds, game.round)),
      generatedAt: ts,
    };
  }

  function historyRecord(room: DoodleServerRoom): DoodleHistoryRecord | null {
    const game = room.game;
    const final = game?.finalResults;
    if (!game || !final) return null;
    return {
      gameId: game.id,
      roomId: room.code,
      roomName: room.name,
      playerResults: final.rankings.map((entry) => ({
        playerId: entry.playerId,
        name: entry.name,
        avatar: entry.avatar,
        score: entry.score,
        correctGuesses: entry.correctGuesses,
        drawerPoints: entry.drawerPoints,
      })),
      winnerId: final.winnerId,
      winnerName: final.winnerName,
      finalScores: Object.fromEntries(
        final.rankings.map((entry) => [entry.playerId, entry.score]),
      ),
      rounds: room.settings.rounds,
      totalTurnsCompleted: final.totalTurnsCompleted,
      completedAt: new Date(final.generatedAt),
    };
  }

  function finishMatch(
    room: DoodleServerRoom,
    ts: number,
    early: boolean,
  ): void {
    const game = room.game;
    if (!game || game.phase === "finished") return;
    game.phase = "finished";
    game.phaseEndsAt = null;
    game.finishedAt = ts;
    game.wordChoices = [];
    game.drawerDisconnectedAt = null;
    room.status = "finished";
    const final = buildFinalResults(room, ts, early);
    game.finalResults = final;
    if (final.winnerName && final.winnerId) {
      const winner = final.rankings.find(
        (entry) => entry.playerId === final.winnerId,
      );
      systemChat(
        room,
        `Game over — ${final.winnerName} wins with ${winner?.score ?? 0} points!`,
      );
    } else {
      systemChat(room, "Game over!");
    }
    const callback = options.onMatchFinished;
    const record = historyRecord(room);
    if (callback && record) {
      try {
        const pending = callback(record);
        if (pending && typeof pending.catch === "function") {
          pending.catch((error: unknown) => {
            console.error("[doodlerush] history persistence failed", error);
          });
        }
      } catch (error) {
        console.error("[doodlerush] history persistence failed", error);
      }
    }
  }

  function handlePlayerRemovedFromMatch(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    ts: number,
  ): void {
    const game = room.game;
    if (!game || room.status !== "playing") return;
    if (game.phase !== "choosing" && game.phase !== "drawing") return;
    if (game.drawerId === player.id) {
      finishTurn(room, ts, "drawer-left");
      return;
    }
    if (activePlayers(room).length < DOODLE_MIN_PLAYERS) {
      finishTurn(room, ts, "match-ended");
      return;
    }
    if (game.phase === "drawing" && allActiveGuessersGuessed(room)) {
      finishTurn(room, ts, "all-guessed");
    }
  }

  function reassignHost(
    room: DoodleServerRoom,
    excludeId: string,
    requireConnected: boolean,
  ): boolean {
    const eligible = room.players.filter(
      (player) => !player.left && !player.kicked && player.id !== excludeId,
    );
    const next =
      eligible.find((player) => player.connected) ??
      (requireConnected ? null : (eligible[0] ?? null));
    if (!next) {
      room.hostId = "";
      return false;
    }
    if (room.hostId === next.id) return false;
    room.hostId = next.id;
    if (room.status === "lobby") next.ready = true;
    systemChat(room, `${next.name} is now the host.`);
    return true;
  }

  function ensureHost(room: DoodleServerRoom): void {
    const current = findPlayer(room, room.hostId);
    if (current && !current.left && !current.kicked) return;
    reassignHost(room, "", false);
  }

  function mergeSettings(
    base: DoodleSettings,
    patch: DoodleSettingsPatch,
  ): DoodleSettings {
    return {
      rounds: patch.rounds ?? base.rounds,
      drawSeconds: patch.drawSeconds ?? base.drawSeconds,
      wordChoices: patch.wordChoices ?? base.wordChoices,
      hints: patch.hints ?? base.hints,
      difficulty: patch.difficulty ?? base.difficulty,
      category: patch.category ?? base.category,
      customWords: patch.customWords ?? base.customWords,
    };
  }

  function sweep(): void {
    const ts = now();
    for (const room of [...rooms.values()]) {
      let changed = false;
      let drawChanged = false;

      // Host migration after a long disconnect (explicit leave is immediate).
      if (room.hostId) {
        const host = findPlayer(room, room.hostId);
        if (
          host &&
          !host.left &&
          !host.connected &&
          host.disconnectedAt !== null &&
          ts - host.disconnectedAt >= hostGraceMs
        ) {
          if (reassignHost(room, host.id, true)) changed = true;
        }
      }

      const game = room.game;
      if (game && room.status === "playing") {
        if (game.phase === "choosing") {
          if (
            game.drawerDisconnectedAt !== null &&
            ts - game.drawerDisconnectedAt >= drawerGraceMs
          ) {
            finishTurn(room, ts, "drawer-disconnected");
            changed = true;
            drawChanged = true;
          } else if (game.phaseEndsAt !== null && ts >= game.phaseEndsAt) {
            autoSelectWord(room, ts);
            changed = true;
          }
        } else if (game.phase === "drawing") {
          const elapsed =
            game.drawStartedAt !== null ? ts - game.drawStartedAt : 0;
          const due = Math.min(
            game.hintIndices.length,
            hintsDue(room.settings.hints, elapsed, game.drawDurationMs),
          );
          if (due > game.hintsRevealed) {
            game.hintsRevealed = due;
            changed = true;
          }
          if (
            game.drawerDisconnectedAt !== null &&
            ts - game.drawerDisconnectedAt >= drawerGraceMs
          ) {
            finishTurn(room, ts, "drawer-disconnected");
            changed = true;
            drawChanged = true;
          } else if (game.phaseEndsAt !== null && ts >= game.phaseEndsAt) {
            finishTurn(room, ts, "timeout");
            changed = true;
            drawChanged = true;
          }
        } else if (game.phase === "turn-results") {
          if (game.phaseEndsAt !== null && ts >= game.phaseEndsAt) {
            startNextTurn(room, ts);
            changed = true;
            drawChanged = true;
          }
        }
      }

      if (changed && rooms.has(room.code)) {
        broadcastRoom(room);
        if (drawChanged) broadcastDrawSync(room);
      }
      if (
        rooms.has(room.code) &&
        room.members.size === 0 &&
        room.emptySince !== null &&
        ts - room.emptySince >= emptyRoomTtlMs
      ) {
        deleteRoom(room);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Socket membership
  // -------------------------------------------------------------------------

  function attachMember(
    socket: Socket,
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    ts: number,
  ): void {
    socket.join(room.code);
    socketRoom.set(socket.id, room.code);
    socketPlayer.set(socket.id, player.id);
    player.sockets.add(socket.id);
    player.connected = true;
    player.disconnectedAt = null;
    if (room.game && room.game.drawerId === player.id) {
      room.game.drawerDisconnectedAt = null;
    }
    room.members.set(socket.id, {
      socketId: socket.id,
      playerId: player.id,
      lastChatAt: 0,
      lastGuessAt: 0,
      lastReportAt: 0,
    });
    room.emptySince = null;
    if (!room.hostId) ensureHost(room);
    void ts;
  }

  /**
   * Detach one socket. Returns whether the player went fully offline and the
   * system notification text (if any). Never mutates lobby membership.
   */
  function detachSingleSocket(
    socket: Socket,
    room: DoodleServerRoom,
    notify: boolean,
  ): { player: DoodleServerPlayer | null; wentOffline: boolean } {
    const sid = socket.id;
    const playerId = socketPlayer.get(sid) ?? null;
    socketRoom.delete(sid);
    socketPlayer.delete(sid);
    socket.leave(room.code);
    room.members.delete(sid);
    const player = findPlayer(room, playerId);
    let wentOffline = false;
    if (player) {
      player.sockets.delete(sid);
      if (player.sockets.size === 0 && player.connected) {
        wentOffline = true;
        const ts = now();
        player.connected = false;
        player.disconnectedAt = ts;
        if (player.ready) player.ready = false;
        const game = room.game;
        if (
          game &&
          room.status === "playing" &&
          game.drawerId === player.id &&
          (game.phase === "choosing" || game.phase === "drawing") &&
          game.drawerDisconnectedAt === null
        ) {
          game.drawerDisconnectedAt = ts;
        }
        if (notify && room.members.size > 0) {
          systemChat(room, `${player.name} lost connection.`);
        }
      }
    }
    return { player, wentOffline };
  }

  /** Remove every socket belonging to a player (leave / kick). */
  function evictPlayerSockets(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    event?: "doodle:kicked",
    payload?: DoodleKickedPayload,
  ): void {
    for (const sid of [...player.sockets]) {
      const socket = ns.sockets.get(sid);
      room.members.delete(sid);
      socketRoom.delete(sid);
      socketPlayer.delete(sid);
      if (socket) {
        socket.leave(room.code);
        if (event && payload) socket.emit(event, payload);
      }
    }
    player.sockets.clear();
    player.connected = false;
    player.disconnectedAt = now();
    if (player.ready) player.ready = false;
  }

  /** Leave a room without explicit-leave semantics (used before create/join). */
  function leaveSocketSilently(socket: Socket): void {
    const code = socketRoom.get(socket.id);
    if (!code) {
      socketPlayer.delete(socket.id);
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      socketRoom.delete(socket.id);
      socketPlayer.delete(socket.id);
      return;
    }
    detachSingleSocket(socket, room, false);
    touchEmpty(room);
    if (rooms.has(code)) broadcastRoom(room);
  }

  function handleSocketDisconnect(socket: Socket): void {
    const code = socketRoom.get(socket.id);
    if (!code) {
      socketPlayer.delete(socket.id);
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      socketRoom.delete(socket.id);
      socketPlayer.delete(socket.id);
      return;
    }
    detachSingleSocket(socket, room, true);
    touchEmpty(room);
    if (rooms.has(code)) broadcastRoom(room);
  }

  function handleExplicitLeave(
    room: DoodleServerRoom,
    player: DoodleServerPlayer,
    ts: number,
  ): void {
    const wasHost = room.hostId === player.id;
    if (room.status === "lobby") {
      room.players = room.players.filter((entry) => entry.id !== player.id);
      if (room.players.length === 0) {
        deleteRoom(room);
        return;
      }
      noticeChat(room, "leave", player, `${player.name} left the room.`);
      if (wasHost) reassignHost(room, player.id, false);
      return;
    }
    player.left = true;
    player.connected = false;
    player.ready = false;
    player.disconnectedAt = ts;
    if (room.status === "playing") {
      handlePlayerRemovedFromMatch(room, player, ts);
    }
    noticeChat(room, "leave", player, `${player.name} left the match.`);
    if (wasHost) reassignHost(room, player.id, false);
  }

  function addPlayer(
    room: DoodleServerRoom,
    details: { name: string; avatar: DoodleAvatar; host: boolean },
  ): { player: DoodleServerPlayer; rawToken: string } {
    const rawToken = newSecretToken();
    const player: DoodleServerPlayer = {
      id: `p-${randomUUID()}`,
      name: details.name,
      avatar: details.avatar,
      tokenHash: hashToken(rawToken),
      joinedAt: now(),
      ready: details.host,
      connected: false,
      left: false,
      kicked: false,
      score: 0,
      turnPoints: 0,
      guessedCorrectly: false,
      correctGuesses: 0,
      drawerPoints: 0,
      fastestGuessMs: null,
      fastestGuessPoints: 0,
      sockets: new Set(),
      disconnectedAt: null,
    };
    room.players.push(player);
    return { player, rawToken };
  }

  // -------------------------------------------------------------------------
  // Room preview / create / join / leave
  // -------------------------------------------------------------------------

  function handlePreview(
    payload: unknown,
    respond: Respond<{ preview: DoodlePreview }>,
  ): void {
    const parsed = doodlePreviewSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const room = rooms.get(parsed.data.code);
    if (!room) {
      return respond(
        doodleError(
          "RoomNotFound",
          "No room with that code exists. Check the link or ask the host for a new one.",
        ),
      );
    }
    const host = findPlayer(room, room.hostId);
    const preview: DoodlePreview = {
      code: room.code,
      name: room.name,
      hostName: host?.name ?? "Host",
      playerCount: room.players.filter(
        (player) => !player.left && !player.kicked,
      ).length,
      maxPlayers: DOODLE_MAX_PLAYERS,
      status: room.status,
      rounds: room.settings.rounds,
      drawSeconds: room.settings.drawSeconds,
    };
    respond({ ok: true, preview });
  }

  function handleCreate(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleJoinAck>,
  ): void {
    const parsed = doodleCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    if (rooms.size >= maxRooms) {
      return respond(
        doodleError(
          "ServerBusy",
          "The DoodleRush lobby is full right now. Try again in a minute.",
        ),
      );
    }
    const code = allocateRoomCode();
    if (!code) {
      return respond(
        doodleError("ServerBusy", "Could not allocate a room code. Try again."),
      );
    }
    leaveSocketSilently(socket);

    const ts = now();
    const inviteToken = newSecretToken();
    const settings = mergeSettings(
      DOODLE_DEFAULT_SETTINGS,
      parsed.data.settings ?? {},
    );
    const room: DoodleServerRoom = {
      code,
      name: parsed.data.roomName,
      hostId: "",
      inviteToken,
      inviteTokenHash: hashToken(inviteToken),
      players: [],
      status: "lobby",
      settings,
      game: null,
      chat: [],
      reports: [],
      members: new Map(),
      bannedTokenHashes: new Set(),
      drawing: new DoodleDrawing(),
      emptySince: null,
      createdAt: ts,
      revision: 0,
    };
    const { player, rawToken } = addPlayer(room, {
      name: parsed.data.name,
      avatar: parsed.data.avatar,
      host: true,
    });
    room.hostId = player.id;
    room.players = [player];
    rooms.set(code, room);
    attachMember(socket, room, player, ts);
    systemChat(room, "Room created — share the invite link with friends.");
    broadcastRoom(room);
    respond({ ok: true, ...joinAckFor(room, player, rawToken) });
  }

  function handleJoin(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleJoinAck>,
  ): void {
    const parsed = doodleJoinSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const { code, name, avatar, seatToken, inviteToken } = parsed.data;
    const room = rooms.get(code);
    if (!room) {
      return respond(
        doodleError(
          "RoomNotFound",
          "No room with that code exists. Check the link or ask the host for a new one.",
        ),
      );
    }

    // ---- Reclaim an existing seat (reload / reconnect / reserved seat) ----
    if (seatToken) {
      const seatHash = hashToken(seatToken);
      if (room.bannedTokenHashes.has(seatHash)) {
        return respond(
          doodleError("Kicked", "You were removed from this room by the host."),
        );
      }
      const existing = room.players.find(
        (player) => player.tokenHash === seatHash,
      );
      if (existing) {
        if (existing.kicked) {
          return respond(
            doodleError("Kicked", "You were removed from this room by the host."),
          );
        }
        const wasLeft = existing.left;
        const wasOffline = existing.disconnectedAt !== null;
        const alreadyAttached =
          socketRoom.get(socket.id) === room.code &&
          socketPlayer.get(socket.id) === existing.id;
        // A resync from a socket that is already seated (e.g. the drawer
        // asking for a fresh canvas snapshot) must not detach it first:
        // detaching would briefly mark the player offline and emit a spurious
        // "reconnected" notice.
        if (!alreadyAttached) leaveSocketSilently(socket);
        existing.left = false;
        if (room.status === "lobby") existing.ready = false;
        attachMember(socket, room, existing, now());
        if (wasLeft || (wasOffline && !alreadyAttached)) {
          noticeChat(room, "join", existing, `${existing.name} reconnected.`);
        }
        broadcastRoom(room);
        return respond({ ok: true, ...joinAckFor(room, existing, seatToken) });
      }
      if (!inviteToken) {
        return respond(
          doodleError(
            "SeatExpired",
            "Your seat is no longer available. Open the invitation link again to rejoin.",
          ),
        );
      }
    }

    // ---- Brand-new player: needs a live lobby, an invite token and space ----
    if (room.status !== "lobby") {
      return respond(
        doodleError(
          "GameInProgress",
          room.status === "playing"
            ? "That match is already in progress. Ask the host to return to the lobby after this game."
            : "That game has finished. Ask the host to return to the lobby or start a new room.",
        ),
      );
    }
    if (room.players.length >= DOODLE_MAX_PLAYERS) {
      return respond(
        doodleError(
          "RoomFull",
          `This room is full (${DOODLE_MAX_PLAYERS} players maximum).`,
        ),
      );
    }
    if (!inviteToken) {
      return respond(
        doodleError(
          "InviteRequired",
          "This room is private. Open the full invitation link from the host to join.",
        ),
      );
    }
    if (!tokensEqualHash(inviteToken, room.inviteTokenHash)) {
      return respond(
        doodleError(
          "InvalidInvite",
          "That invitation link is not valid for this room.",
        ),
      );
    }
    if (!name) {
      return respond(doodleError("Invalid", "Enter a display name."));
    }
    if (!avatar) {
      return respond(doodleError("Invalid", "Choose an avatar."));
    }
    const lowered = name.toLowerCase();
    if (room.players.some((player) => player.name.toLowerCase() === lowered)) {
      return respond(
        doodleError(
          "NameTaken",
          "That display name is already taken in this room. Pick another.",
        ),
      );
    }

    leaveSocketSilently(socket);
    const { player, rawToken } = addPlayer(room, {
      name,
      avatar,
      host: false,
    });
    attachMember(socket, room, player, now());
    ensureHost(room);
    noticeChat(room, "join", player, `${player.name} joined the room.`);
    broadcastRoom(room);
    respond({ ok: true, ...joinAckFor(room, player, rawToken) });
  }

  function handleLeave(socket: Socket, respond: Respond): void {
    const code = socketRoom.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    const playerId = socketPlayer.get(socket.id);
    if (!room || !playerId) {
      return respond(
        doodleError("NotInRoom", "You are not in a DoodleRush room."),
      );
    }
    const player = findPlayer(room, playerId);
    if (!player) {
      socketRoom.delete(socket.id);
      socketPlayer.delete(socket.id);
      return respond(doodleError("NotInRoom", "You are not in this room."));
    }
    const ts = now();
    evictPlayerSockets(room, player);
    handleExplicitLeave(room, player, ts);
    respond({ ok: true });
    if (code && rooms.has(code)) {
      touchEmpty(room);
      broadcastRoom(room);
    }
  }

  // -------------------------------------------------------------------------
  // Lobby commands
  // -------------------------------------------------------------------------

  interface MemberContext {
    room: DoodleServerRoom;
    player: DoodleServerPlayer;
    member: DoodleMember;
  }

  function memberContext(socket: Socket): MemberContext | null {
    const code = socketRoom.get(socket.id);
    const room = code ? rooms.get(code) : undefined;
    const playerId = socketPlayer.get(socket.id);
    if (!room || !playerId) return null;
    const player = findPlayer(room, playerId);
    const member = room.members.get(socket.id);
    if (!player || !member) return null;
    return { room, player, member };
  }

  function notInRoom<T extends object>(respond: Respond<T>): void {
    respond(doodleError("NotInRoom", "You are not in a DoodleRush room."));
  }

  function hostOnly<T extends object>(
    context: MemberContext,
    respond: Respond<T>,
  ): boolean {
    if (context.room.hostId === context.player.id) return true;
    respond(doodleError("HostOnly", "Only the room host can do that."));
    return false;
  }

  function handleSettings(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    if (room.status !== "lobby") {
      return respond(
        doodleError(
          "GameInProgress",
          "Settings can only be changed in the lobby, before a match starts.",
        ),
      );
    }
    const parsed = doodleSettingsPatchSchema.safeParse(payload ?? {});
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    room.settings = mergeSettings(room.settings, parsed.data);
    broadcastRoom(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleReady(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    const parsed = doodleReadySchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    if (room.status !== "lobby") {
      return respond(
        doodleError("GameInProgress", "Ready status only applies in the lobby."),
      );
    }
    player.ready = player.id === room.hostId ? true : parsed.data.ready;
    broadcastRoom(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleKick(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    const parsed = doodleKickSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const target = findPlayer(room, parsed.data.playerId);
    if (!target) {
      return respond(doodleError("PlayerNotFound", "That player is no longer here."));
    }
    if (target.id === player.id) {
      return respond(
        doodleError("CannotKickHost", "The host cannot kick themselves. Close the room instead."),
      );
    }
    if (target.kicked) {
      return respond(doodleError("AlreadyRemoved", "That player was already removed."));
    }
    const ts = now();
    room.bannedTokenHashes.add(target.tokenHash);
    target.kicked = true;
    if (room.status === "lobby") {
      room.players = room.players.filter((entry) => entry.id !== target.id);
    } else {
      target.left = true;
      target.ready = false;
      handlePlayerRemovedFromMatch(room, target, ts);
    }
    noticeChat(room, "leave", target, `${target.name} was removed from the room.`);
    evictPlayerSockets(room, target, "doodle:kicked", {
      reason: "You were removed from the room by the host.",
    });
    touchEmpty(room);
    broadcastRoom(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleClose(
    socket: Socket,
    payload: unknown,
    respond: Respond,
  ): void {
    const context = memberContext(socket);
    if (!context) {
      return respond(doodleError("NotInRoom", "You are not in a DoodleRush room."));
    }
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    const parsed = doodleCloseSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const reason = parsed.data?.reason || `${player.name} closed the room.`;
    const payloadOut: DoodleClosedPayload = { reason };
    for (const member of [...room.members.values()]) {
      // The host socket that asked to close gets its acknowledgement and
      // navigates itself home; every other socket is told the room closed.
      if (member.socketId === socket.id) continue;
      const memberSocket = ns.sockets.get(member.socketId);
      memberSocket?.emit("doodle:closed", payloadOut);
    }
    deleteRoom(room);
    respond({ ok: true });
  }

  function handleStart(socket: Socket, respond: Respond<DoodleRoomAck>): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    if (room.status !== "lobby") {
      return respond(
        doodleError("AlreadyStarted", "This room is not in the lobby."),
      );
    }
    const players = activePlayers(room);
    if (players.length < DOODLE_MIN_PLAYERS) {
      return respond(
        doodleError(
          "NotEnoughPlayers",
          `At least ${DOODLE_MIN_PLAYERS} players are needed to start. Share the invite link with a friend.`,
        ),
      );
    }
    if (players.length > DOODLE_MAX_PLAYERS) {
      return respond(
        doodleError("RoomFull", `Rooms hold at most ${DOODLE_MAX_PLAYERS} players.`),
      );
    }
    startMatch(room, now());
    broadcastRoom(room);
    broadcastDrawSync(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  // -------------------------------------------------------------------------
  // Word choice and guessing
  // -------------------------------------------------------------------------

  function handleWordSelect(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    const game = room.game;
    if (room.status !== "playing" || !game) {
      return respond(doodleError("NotPlaying", "There is no live match right now."));
    }
    if (game.phase !== "choosing") {
      return respond(
        doodleError("WrongPhase", "The word has already been chosen for this turn."),
      );
    }
    if (game.drawerId !== player.id) {
      return respond(
        doodleError("NotDrawer", "Only the player drawing this turn can pick the word."),
      );
    }
    const parsed = doodleWordSelectSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const key = normalizeWordKey(parsed.data.word);
    const entry = game.wordChoices.find(
      (choice) =>
        choice.key === key || normalizeWordKey(choice.word) === key,
    );
    if (!entry) {
      return respond(
        doodleError("WordNotOffered", "Pick one of the words offered for this turn."),
      );
    }
    const ts = now();
    if (game.phaseEndsAt !== null && ts >= game.phaseEndsAt) {
      // The client answered just after the deadline; let the sweep finish the
      // transition honestly instead of accepting a stale choice.
      autoSelectWord(room, ts);
    } else {
      beginDrawingWithWord(room, entry, ts, false);
    }
    broadcastRoom(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleGuess(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleGuessResult>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player, member } = context;
    const game = room.game;
    if (room.status !== "playing" || !game || game.phase !== "drawing") {
      return respond(
        doodleError("NotDrawing", "Guessing is only open while someone is drawing."),
      );
    }
    if (game.drawerId === player.id) {
      return respond(
        doodleError("DrawerCannotGuess", "You are drawing this turn — no guessing!"),
      );
    }
    if (player.guessedCorrectly) {
      return respond(
        doodleError(
          "AlreadyGuessed",
          "You already guessed correctly. Hold tight until this turn ends.",
        ),
      );
    }
    const parsed = doodleGuessSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const ts = now();
    if (ts - member.lastGuessAt < DOODLE_GUESS_RATE_LIMIT_MS) {
      return respond(
        doodleError("RateLimited", "Slow down a little — one guess at a time."),
      );
    }
    member.lastGuessAt = ts;
    if (game.phaseEndsAt !== null && ts >= game.phaseEndsAt) {
      finishTurn(room, ts, "timeout");
      broadcastRoom(room);
      broadcastDrawSync(room);
      return respond(doodleError("TimeUp", "Time is up for this turn."));
    }
    const word = game.word;
    if (!word) {
      return respond(doodleError("NotDrawing", "There is no word for this turn."));
    }
    const text = parsed.data.text;
    if (!isCorrectGuess(text, word.word, word.aliases)) {
      pushChat(room, {
        kind: "guess",
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        text,
      });
      return respond({ ok: true, correct: false, points: 0 });
    }

    const durationMs = game.drawDurationMs;
    const startedAt = game.drawStartedAt ?? ts;
    const elapsed = Math.min(durationMs, Math.max(0, ts - startedAt));
    const remaining = Math.max(0, durationMs - elapsed);
    const points = guessPoints(remaining, durationMs);
    player.score += points;
    player.turnPoints += points;
    player.correctGuesses += 1;
    player.guessedCorrectly = true;
    if (player.fastestGuessMs === null || elapsed < player.fastestGuessMs) {
      player.fastestGuessMs = elapsed;
      player.fastestGuessPoints = points;
    }
    game.currentTurnGuesses.push({
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      points,
      ms: elapsed,
    });
    const drawer = findPlayer(room, game.drawerId);
    if (drawer) {
      drawer.score += DOODLE_DRAWER_POINTS_PER_GUESSER;
      drawer.turnPoints += DOODLE_DRAWER_POINTS_PER_GUESSER;
      drawer.drawerPoints += DOODLE_DRAWER_POINTS_PER_GUESSER;
    }
    // Never include the secret word or the raw guess in this notification.
    pushChat(room, {
      kind: "correct",
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      text: `${player.name} guessed the word!`,
      points,
    });
    const ended = allActiveGuessersGuessed(room);
    if (ended) finishTurn(room, ts, "all-guessed");
    broadcastRoom(room);
    if (ended) broadcastDrawSync(room);
    respond({ ok: true, correct: true, points });
  }

  function handleChat(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleChatAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player, member } = context;
    const parsed = doodleChatSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const ts = now();
    if (ts - member.lastChatAt < DOODLE_CHAT_RATE_LIMIT_MS) {
      return respond(
        doodleError("RateLimited", "You are sending messages too quickly."),
      );
    }
    member.lastChatAt = ts;
    const game = room.game;
    const turnLive =
      room.status === "playing" &&
      game !== null &&
      (game.phase === "choosing" || game.phase === "drawing");
    if (
      turnLive &&
      game.drawerId !== player.id &&
      player.guessedCorrectly
    ) {
      return respond(
        doodleError(
          "AlreadyGuessed",
          "You already guessed correctly — chat unlocks when this turn ends.",
        ),
      );
    }
    const text = parsed.data.text;
    if (turnLive && game.drawerId === player.id && game.word) {
      const secret = game.word;
      const normalizedText = normalizeWordKey(text);
      const leaked =
        (secret.key.length > 0 && normalizedText.includes(secret.key)) ||
        secret.aliases.some((alias) => {
          const key = normalizeWordKey(alias);
          return key.length > 0 && normalizedText.includes(key);
        });
      if (leaked) {
        return respond(
          doodleError(
            "SecretLeak",
            "You cannot say the secret word (or an alias) while you are drawing.",
          ),
        );
      }
    }
    const message = pushChat(room, {
      kind: "chat",
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      text,
    });
    respond({ ok: true, message });
  }

  // -------------------------------------------------------------------------
  // Drawing commands (server-authoritative stroke stream)
  // -------------------------------------------------------------------------

  interface DrawingContext extends MemberContext {
    game: DoodleServerGame;
  }

  function drawingContext(
    socket: Socket,
    respond: Respond<{ drawing: DoodleDrawingSnapshot }>,
  ): DrawingContext | null {
    const context = memberContext(socket);
    if (!context) {
      notInRoom(respond);
      return null;
    }
    const game = context.room.game;
    if (context.room.status !== "playing" || !game || game.phase !== "drawing") {
      respond(
        doodleError(
          "NotDrawing",
          "The canvas is only open while a turn is being drawn.",
        ),
      );
      return null;
    }
    if (game.drawerId !== context.player.id) {
      respond(
        doodleError("NotDrawer", "Only this turn's drawer can change the canvas."),
      );
      return null;
    }
    return { ...context, game };
  }

  function handleDrawBegin(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleDrawBeginAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    const game = room.game;
    if (room.status !== "playing" || !game || game.phase !== "drawing") {
      return respond(
        doodleError("NotDrawing", "The canvas is only open while a turn is being drawn."),
      );
    }
    if (game.drawerId !== player.id) {
      return respond(
        doodleError("NotDrawer", "Only this turn's drawer can draw."),
      );
    }
    const parsed = doodleDrawBeginSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    try {
      const result = room.drawing.beginStroke(player.id, parsed.data);
      socket.to(room.code).emit("doodle:draw-begin", {
        strokeId: parsed.data.strokeId,
        playerId: player.id,
        tool: parsed.data.tool,
        color: parsed.data.color,
        size: parsed.data.size,
        point: parsed.data.point,
        seq: result.seq,
      });
      respond({ ok: true, strokeId: parsed.data.strokeId, seq: result.seq });
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
  }

  function handleDrawPoints(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleDrawPointsAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    const game = room.game;
    if (room.status !== "playing" || !game || game.phase !== "drawing") {
      return respond(doodleError("NotDrawing", "The canvas is not open."));
    }
    if (game.drawerId !== player.id) {
      return respond(doodleError("NotDrawer", "Only this turn's drawer can draw."));
    }
    const parsed = doodleDrawPointsSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    try {
      const result = room.drawing.addPoints(
        player.id,
        parsed.data.strokeId,
        parsed.data.batchSeq,
        parsed.data.points,
      );
      socket.to(room.code).emit("doodle:draw-points", {
        strokeId: parsed.data.strokeId,
        playerId: player.id,
        batchSeq: result.batchSeq,
        points: parsed.data.points,
      });
      respond({
        ok: true,
        strokeId: parsed.data.strokeId,
        batchSeq: result.batchSeq,
      });
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
  }

  function handleDrawEnd(
    socket: Socket,
    payload: unknown,
    respond: Respond<DoodleDrawEndAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    const game = room.game;
    if (room.status !== "playing" || !game || game.phase !== "drawing") {
      return respond(doodleError("NotDrawing", "The canvas is not open."));
    }
    if (game.drawerId !== player.id) {
      return respond(doodleError("NotDrawer", "Only this turn's drawer can draw."));
    }
    const parsed = doodleDrawEndSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    try {
      const result = room.drawing.endStroke(
        player.id,
        parsed.data.strokeId,
        parsed.data.batchSeq,
      );
      socket.to(room.code).emit("doodle:draw-end", {
        strokeId: parsed.data.strokeId,
        playerId: player.id,
        revision: result.revision,
      });
      respond({
        ok: true,
        strokeId: parsed.data.strokeId,
        revision: result.revision,
      });
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
  }

  function handleFill(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ drawing: DoodleDrawingSnapshot }>,
  ): void {
    const context = drawingContext(socket, respond);
    if (!context) return;
    const parsed = doodleFillSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    try {
      context.room.drawing.fill(context.player.id, parsed.data.color);
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
    broadcastDrawSync(context.room);
    respond({ ok: true, drawing: publicDrawing(context.room) });
  }

  function handleUndoRedo(
    socket: Socket,
    direction: "undo" | "redo",
    respond: Respond<{ drawing: DoodleDrawingSnapshot }>,
  ): void {
    const context = drawingContext(socket, respond);
    if (!context) return;
    try {
      const changed =
        direction === "undo"
          ? context.room.drawing.undo()
          : context.room.drawing.redo();
      if (!changed) {
        return respond(
          doodleError(
            direction === "undo" ? "NothingToUndo" : "NothingToRedo",
            direction === "undo" ? "Nothing to undo." : "Nothing to redo.",
          ),
        );
      }
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
    broadcastDrawSync(context.room);
    respond({ ok: true, drawing: publicDrawing(context.room) });
  }

  function handleClear(
    socket: Socket,
    respond: Respond<{ drawing: DoodleDrawingSnapshot }>,
  ): void {
    const context = drawingContext(socket, respond);
    if (!context) return;
    try {
      const changed = context.room.drawing.clear();
      if (!changed) {
        return respond(doodleError("NothingToClear", "The canvas is already empty."));
      }
    } catch (error) {
      if (error instanceof DoodleDrawingError) {
        return respond(doodleError(error.code, error.message));
      }
      throw error;
    }
    broadcastDrawSync(context.room);
    respond({ ok: true, drawing: publicDrawing(context.room) });
  }

  // -------------------------------------------------------------------------
  // End-of-match commands and moderation
  // -------------------------------------------------------------------------

  function handleRematch(
    socket: Socket,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    if (room.status !== "finished") {
      return respond(
        doodleError("NotFinished", "A rematch is only available after a match ends."),
      );
    }
    if (activePlayers(room).length < DOODLE_MIN_PLAYERS) {
      return respond(
        doodleError(
          "NotEnoughPlayers",
          `At least ${DOODLE_MIN_PLAYERS} players are needed for a rematch. Return to the lobby and invite someone.`,
        ),
      );
    }
    startMatch(room, now());
    broadcastRoom(room);
    broadcastDrawSync(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleReturnLobby(
    socket: Socket,
    respond: Respond<DoodleRoomAck>,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player } = context;
    if (!hostOnly(context, respond)) return;
    if (room.status !== "finished") {
      return respond(
        doodleError(
          "NotFinished",
          "The room can return to the lobby once the match has finished.",
        ),
      );
    }
    room.players = room.players.filter((entry) => !entry.left && !entry.kicked);
    room.game = null;
    room.status = "lobby";
    room.drawing.resetMatch();
    for (const entry of room.players) {
      entry.score = 0;
      entry.turnPoints = 0;
      entry.guessedCorrectly = false;
      entry.correctGuesses = 0;
      entry.drawerPoints = 0;
      entry.fastestGuessMs = null;
      entry.fastestGuessPoints = 0;
      entry.ready = entry.id === room.hostId;
    }
    ensureHost(room);
    systemChat(room, "Back in the lobby — adjust settings or start a new match.");
    broadcastRoom(room);
    broadcastDrawSync(room);
    respond({ ok: true, ...roomAckFor(room, player) });
  }

  function handleReport(
    socket: Socket,
    payload: unknown,
    respond: Respond,
  ): void {
    const context = memberContext(socket);
    if (!context) return notInRoom(respond);
    const { room, player, member } = context;
    const parsed = doodleReportSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(doodleError("Invalid", invalidMessage(parsed.error)));
    }
    const ts = now();
    if (ts - member.lastReportAt < REPORT_RATE_LIMIT_MS) {
      return respond(
        doodleError("RateLimited", "Please wait a moment before sending another report."),
      );
    }
    const message = room.chat.find((entry) => entry.id === parsed.data.messageId);
    if (!message) {
      return respond(
        doodleError("MessageNotFound", "That message is no longer available to report."),
      );
    }
    member.lastReportAt = ts;
    room.reports.push({
      id: randomMessageId(),
      reporterId: player.id,
      messageId: message.id,
      reason: parsed.data.reason?.trim() ? parsed.data.reason.trim() : null,
      at: ts,
    });
    if (room.reports.length > 200) {
      room.reports.splice(0, room.reports.length - 200);
    }
    // Reporting is recorded for moderation; the room is told a flag exists
    // without exposing who reported whom.
    pushChat(room, {
      kind: "system",
      text: "A chat message was flagged for review. Hosts can remove players who break the rules.",
    });
    respond({ ok: true });
  }

  // -------------------------------------------------------------------------
  // Event registration
  // -------------------------------------------------------------------------

  ns.on("connection", (socket) => {
    socket.on("doodle:preview", (payload, ack) => {
      handlePreview(payload, safeAck<{ preview: DoodlePreview }>(ack));
    });

    socket.on("doodle:create", (payload, ack) => {
      handleCreate(socket, payload, safeAck<DoodleJoinAck>(ack));
    });

    socket.on("doodle:join", (payload, ack) => {
      handleJoin(socket, payload, safeAck<DoodleJoinAck>(ack));
    });

    socket.on("doodle:leave", (ack) => {
      handleLeave(socket, safeAck(ack));
    });

    socket.on("doodle:settings", (payload, ack) => {
      handleSettings(socket, payload, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:ready", (payload, ack) => {
      handleReady(socket, payload, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:kick", (payload, ack) => {
      handleKick(socket, payload, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:close", (payload, ack) => {
      handleClose(socket, payload, safeAck(ack));
    });

    socket.on("doodle:start", (ack) => {
      handleStart(socket, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:word-select", (payload, ack) => {
      handleWordSelect(socket, payload, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:guess", (payload, ack) => {
      handleGuess(socket, payload, safeAck<DoodleGuessResult>(ack));
    });

    socket.on("doodle:chat", (payload, ack) => {
      handleChat(socket, payload, safeAck<DoodleChatAck>(ack));
    });

    socket.on("doodle:draw-begin", (payload, ack) => {
      handleDrawBegin(socket, payload, safeAck<DoodleDrawBeginAck>(ack));
    });

    socket.on("doodle:draw-points", (payload, ack) => {
      handleDrawPoints(socket, payload, safeAck<DoodleDrawPointsAck>(ack));
    });

    socket.on("doodle:draw-end", (payload, ack) => {
      handleDrawEnd(socket, payload, safeAck<DoodleDrawEndAck>(ack));
    });

    socket.on("doodle:fill", (payload, ack) => {
      handleFill(socket, payload, safeAck<{ drawing: DoodleDrawingSnapshot }>(ack));
    });

    socket.on("doodle:undo", (ack) => {
      handleUndoRedo(
        socket,
        "undo",
        safeAck<{ drawing: DoodleDrawingSnapshot }>(ack),
      );
    });

    socket.on("doodle:redo", (ack) => {
      handleUndoRedo(
        socket,
        "redo",
        safeAck<{ drawing: DoodleDrawingSnapshot }>(ack),
      );
    });

    socket.on("doodle:clear", (ack) => {
      handleClear(socket, safeAck<{ drawing: DoodleDrawingSnapshot }>(ack));
    });

    socket.on("doodle:rematch", (ack) => {
      handleRematch(socket, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:return-lobby", (ack) => {
      handleReturnLobby(socket, safeAck<DoodleRoomAck>(ack));
    });

    socket.on("doodle:report", (payload, ack) => {
      handleReport(socket, payload, safeAck(ack));
    });

    socket.on("disconnect", () => {
      handleSocketDisconnect(socket);
    });
  });

  const interval = setInterval(sweep, sweepIntervalMs);
  interval.unref?.();

  return {
    namespace: ns,
    rooms,
    tick: sweep,
    close: async () => {
      clearInterval(interval);
      for (const room of [...rooms.values()]) deleteRoom(room);
    },
  };
}

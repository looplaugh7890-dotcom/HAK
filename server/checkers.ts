/**
 * HAK Checkers realtime server.
 *
 * A self-contained `/checkers` Socket.IO namespace attached to the same HTTP
 * server as the chess realtime server (`server/socket.ts`). Checkers rooms are
 * ephemeral and in-memory — no database, no account required:
 *
 * - **Seats are claimed with a secret token.** The creator takes Red; the next
 *   joiner takes Black while the room is waiting, and receives a random token
 *   stored in `sessionStorage`. Presenting the same token again reclaims that
 *   seat (a refresh or dropped connection). Anyone joining a full or
 *   in-progress room becomes a spectator.
 * - **The server owns the rules.** Clients only ask to move a piece from one
 *   square to another; the pure engine (`src/lib/checkers/engine.ts`) decides
 *   legality, including mandatory captures, chained jumps and promotion. The
 *   server never trusts a client-side board.
 * - **Bots and away players keep the table moving.** A small driver plays bot
 *   seats (and seats whose human has no live socket) after a short delay using
 *   the same engine calls as a human turn.
 * - **Chat is ephemeral** (last 50 messages, rate limited, validated with the
 *   shared chat schema) and **voice is peer-to-peer WebRTC** — this namespace
 *   only relays join/leave/mute state and SDP/ICE signalling between the
 *   sockets of one room.
 *
 * Every mutation is synchronous (in-memory only), so the single-threaded
 * event loop already serialises actions within a room.
 */

import { randomInt, randomUUID } from "node:crypto";
import type { Namespace, Server, Socket } from "socket.io";
import { chooseBotMove } from "@/lib/checkers/bot";
import { applyMove, createCheckersGame, resignGame } from "@/lib/checkers/engine";
import {
  CHECKERS_CHAT_HISTORY_LIMIT,
  CHECKERS_NAMESPACE,
  CHECKERS_ROOM_CODE_ALPHABET,
  CHECKERS_ROOM_CODE_LENGTH,
  checkersError,
  type CheckersAck,
  type CheckersChatMessage,
  type CheckersVoiceParticipant,
  type CheckersVoiceSignalData,
  type CheckersYou,
  type PublicCheckersRoom,
  type PublicCheckersSeat,
} from "@/lib/checkers/protocol";
import {
  CHECKERS_BOT_LEVELS,
  CHECKERS_BOT_NAMES,
  CHECKERS_COLORS,
  CHECKERS_COLOR_LABELS,
  type CheckersBotLevel,
  type CheckersColor,
  type CheckersState,
} from "@/lib/checkers/types";
import {
  checkersAddBotSchema,
  checkersChatSchema,
  checkersCreateSchema,
  checkersJoinSchema,
  checkersMoveSchema,
  checkersRemoveBotSchema,
  checkersVoiceSignalSchema,
  checkersVoiceStateSchema,
} from "@/lib/checkers/validation";
import { CHAT_RATE_LIMIT_MS } from "@/lib/multiplayer/protocol";

// ---------------------------------------------------------------------------
// Configuration & public (test-facing) shapes
// ---------------------------------------------------------------------------

const DEFAULT_BOT_DELAY_MS = 850;
const DEFAULT_AWAY_DELAY_MS = 1_100;
const DEFAULT_EMPTY_ROOM_TTL_MS = 3 * 60_000;
const DEFAULT_SWEEP_INTERVAL_MS = 5_000;
const DEFAULT_MAX_ROOMS = 2_000;
const ROOM_CODE_ATTEMPTS = 64;
/** Fallback strength for bot seats with no explicitly chosen level. */
const DRIVER_BOT_LEVEL: CheckersBotLevel = "medium";
const DEFAULT_BOT_LEVEL: CheckersBotLevel = "medium";

const ROOM_CODE_PATTERN = new RegExp(
  `^[A-HJ-NP-Z2-9]{${CHECKERS_ROOM_CODE_LENGTH}}$`,
);

export interface CheckersServerOptions {
  /** Delay before a bot takes its turn. */
  botDelayMs?: number;
  /** Delay before a disconnected human's seat is auto-played. */
  awayDelayMs?: number;
  /** How long an empty room is kept so a refreshing player can reclaim it. */
  emptyRoomTtlMs?: number;
  sweepIntervalMs?: number;
  maxRooms?: number;
  /** Injectable randomness (bot tie-breaks, room codes). */
  rng?: () => number;
  /** Injectable clock (chat rate limit, empty-room TTL). */
  now?: () => number;
  /** Deterministic room code supplier for tests. */
  codeGenerator?: () => string;
}

export interface CheckersServerHandle {
  namespace: Namespace;
  rooms: Map<string, CheckersRoom>;
  close: () => Promise<void>;
}

export interface CheckersSeatState {
  color: CheckersColor;
  name: string;
  isBot: boolean;
  /** Bot difficulty (null for humans). */
  botLevel: CheckersBotLevel | null;
  /** Secret reclaim token for human seats (empty for bots). */
  token: string;
  /** Live sockets currently holding this seat. */
  sockets: Set<string>;
}

export interface CheckersMember {
  socketId: string;
  color: CheckersColor | null;
  name: string;
  spectator: boolean;
  lastChatAt: number;
}

export interface CheckersRoom {
  code: string;
  seats: Map<CheckersColor, CheckersSeatState>;
  /** Host seat colour; always a human seat (or null when no humans remain). */
  hostColor: CheckersColor | null;
  status: PublicCheckersRoom["status"];
  state: CheckersState | null;
  revision: number;
  messages: CheckersChatMessage[];
  /** Voice participants keyed by socket id. */
  voice: Map<string, CheckersVoiceParticipant>;
  /** Sockets currently in this room (players and spectators). */
  members: Map<string, CheckersMember>;
  emptySince: number | null;
  createdAt: number;
  botTimer: ReturnType<typeof setTimeout> | null;
  /** Incremented whenever the board is replaced or a roster changes. */
  gameSeq: number;
}

type Respond<T extends object = object> = (response: CheckersAck<T>) => void;

function invalidMessage(error: { issues?: Array<{ message?: string }> }): string {
  return error.issues?.[0]?.message ?? "Invalid request.";
}

function safeAck<T extends object>(ack: unknown): Respond<T> {
  return typeof ack === "function" ? (ack as Respond<T>) : () => {};
}

function isTerminal(state: CheckersState | null): boolean {
  return state !== null && (state.winner !== null || state.drawReason !== null);
}

// ---------------------------------------------------------------------------
// Attach
// ---------------------------------------------------------------------------

export function attachCheckers(
  io: Server,
  options: CheckersServerOptions = {},
): CheckersServerHandle {
  const ns = io.of(CHECKERS_NAMESPACE);
  const rooms = new Map<string, CheckersRoom>();
  const socketRoom = new Map<string, string>();

  const botDelayMs = options.botDelayMs ?? DEFAULT_BOT_DELAY_MS;
  const awayDelayMs = options.awayDelayMs ?? DEFAULT_AWAY_DELAY_MS;
  const emptyRoomTtlMs = options.emptyRoomTtlMs ?? DEFAULT_EMPTY_ROOM_TTL_MS;
  const sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  const maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
  const rng = options.rng ?? Math.random;
  const now = options.now ?? Date.now;

  // -------------------------------------------------------------------------
  // Room helpers
  // -------------------------------------------------------------------------

  function generateRoomCode(): string {
    if (options.codeGenerator) return options.codeGenerator().trim().toUpperCase();
    let code = "";
    for (let i = 0; i < CHECKERS_ROOM_CODE_LENGTH; i += 1) {
      code += CHECKERS_ROOM_CODE_ALPHABET[randomInt(CHECKERS_ROOM_CODE_ALPHABET.length)];
    }
    return code;
  }

  function allocateRoomCode(): string | null {
    for (let attempt = 0; attempt < ROOM_CODE_ATTEMPTS; attempt += 1) {
      const code = generateRoomCode();
      if (ROOM_CODE_PATTERN.test(code) && !rooms.has(code)) return code;
    }
    return null;
  }

  function seatConnected(seat: CheckersSeatState): boolean {
    return seat.isBot || seat.sockets.size > 0;
  }

  function publicRoom(room: CheckersRoom): PublicCheckersRoom {
    const seats: PublicCheckersSeat[] = [];
    for (const color of CHECKERS_COLORS) {
      const seat = room.seats.get(color);
      if (!seat) continue;
      seats.push({
        color: seat.color,
        name: seat.name,
        isBot: seat.isBot,
        isHost: room.hostColor === seat.color,
        connected: seatConnected(seat),
        botLevel: seat.botLevel,
      });
    }
    return {
      code: room.code,
      seats,
      status: room.status,
      state: room.state,
      revision: room.revision,
    };
  }

  function commit(room: CheckersRoom): void {
    room.revision += 1;
  }

  function broadcastRoom(room: CheckersRoom): void {
    ns.to(room.code).emit("checkers:room", publicRoom(room));
  }

  function voiceList(room: CheckersRoom): CheckersVoiceParticipant[] {
    return [...room.voice.values()].map((participant) => ({ ...participant }));
  }

  function broadcastVoice(room: CheckersRoom): void {
    ns.to(room.code).emit("checkers:voice", { participants: voiceList(room) });
  }

  function roomOfSocket(socketId: string): CheckersRoom | undefined {
    const code = socketRoom.get(socketId);
    return code ? rooms.get(code) : undefined;
  }

  function seatForMember(room: CheckersRoom, socketId: string): CheckersSeatState | null {
    const member = room.members.get(socketId);
    if (!member || member.spectator || member.color === null) return null;
    const seat = room.seats.get(member.color);
    return seat && !seat.isBot ? seat : null;
  }

  function isHostSocket(room: CheckersRoom, socketId: string): boolean {
    const member = room.members.get(socketId);
    return (
      member !== undefined &&
      member.color !== null &&
      room.hostColor === member.color
    );
  }

  function youFor(room: CheckersRoom, seat: CheckersSeatState): CheckersYou {
    return {
      token: seat.token,
      color: seat.color,
      spectator: false,
      isHost: room.hostColor === seat.color,
      name: seat.name,
    };
  }

  /**
   * Keep the host seat on a human seat. During a live game the host keeps
   * their seat (they might reconnect). Otherwise a host who is away hands the
   * controls to another connected human; if their seat is gone, the next human
   * seat takes over.
   */
  function rebalanceHost(room: CheckersRoom): void {
    const humanSeat = (color: CheckersColor): CheckersSeatState | undefined => {
      const seat = room.seats.get(color);
      return seat && !seat.isBot ? seat : undefined;
    };
    const connectedHuman = (): CheckersColor | undefined =>
      CHECKERS_COLORS.find((color) => {
        const seat = humanSeat(color);
        return seat !== undefined && seat.sockets.size > 0;
      });

    const current = room.hostColor ? humanSeat(room.hostColor) : undefined;
    if (current) {
      if (room.status === "playing" || current.sockets.size > 0) return;
      const replacement = connectedHuman();
      if (replacement && replacement !== current.color) room.hostColor = replacement;
      return;
    }
    const anyHuman = CHECKERS_COLORS.find((color) => humanSeat(color) !== undefined);
    room.hostColor = connectedHuman() ?? anyHuman ?? null;
  }

  function clearBotTimer(room: CheckersRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function deleteRoom(room: CheckersRoom): void {
    clearBotTimer(room);
    rooms.delete(room.code);
  }

  function attachMember(
    socket: Socket,
    room: CheckersRoom,
    details: { color: CheckersColor | null; name: string; spectator: boolean },
  ): CheckersMember {
    const member: CheckersMember = {
      socketId: socket.id,
      color: details.color,
      name: details.name,
      spectator: details.spectator,
      lastChatAt: 0,
    };
    room.members.set(socket.id, member);
    socketRoom.set(socket.id, room.code);
    room.emptySince = null;
    socket.join(room.code);
    return member;
  }

  // -------------------------------------------------------------------------
  // Bot / away-seat driver
  // -------------------------------------------------------------------------

  function scheduleDriver(room: CheckersRoom): void {
    clearBotTimer(room);
    if (room.status !== "playing" || !room.state) return;
    const seat = room.seats.get(room.state.turn);
    if (!seat) return;
    // A connected human is in control of their own turn — never rush them.
    if (!seat.isBot && seat.sockets.size > 0) return;

    const seq = room.gameSeq;
    const delay = seat.isBot ? botDelayMs : awayDelayMs;
    const timer = setTimeout(() => {
      room.botTimer = null;
      if (rooms.get(room.code) !== room) return;
      if (room.gameSeq !== seq) return;
      if (room.status !== "playing" || !room.state) return;
      const actingSeat = room.seats.get(room.state.turn);
      if (!actingSeat || (!actingSeat.isBot && actingSeat.sockets.size > 0)) {
        // The human came back while the timer was pending: hand control back.
        scheduleDriver(room);
        return;
      }
      try {
        const level = actingSeat.botLevel ?? DRIVER_BOT_LEVEL;
        const move = chooseBotMove(room.state, level, rng);
        room.state = applyMove(room.state, move.from, move.to);
        if (isTerminal(room.state)) {
          room.status = "finished";
          rebalanceHost(room);
        }
      } catch (error) {
        console.error("[checkers] automatic turn failed", error);
        return;
      }
      commit(room);
      broadcastRoom(room);
      scheduleDriver(room);
    }, delay);
    timer.unref?.();
    room.botTimer = timer;
  }

  // -------------------------------------------------------------------------
  // Membership
  // -------------------------------------------------------------------------

  function detachMember(socket: Socket, room: CheckersRoom, explicit: boolean): void {
    const member = room.members.get(socket.id);
    const wasInVoice = room.voice.delete(socket.id);

    if (member) {
      room.members.delete(socket.id);
      if (member.color !== null) {
        const seat = room.seats.get(member.color);
        if (seat && !seat.isBot) {
          seat.sockets.delete(socket.id);
          // An explicit leave gives up the seat outside a live game, so the
          // host can re-arrange seating and someone else can take the place.
          if (
            explicit &&
            room.status !== "playing" &&
            seat.sockets.size === 0
          ) {
            room.seats.delete(seat.color);
          }
        }
      }
    }
    socketRoom.delete(socket.id);
    socket.leave(room.code);

    rebalanceHost(room);

    // Host controls are human-only: a room with no human seats is dead.
    const hasHumanSeat = [...room.seats.values()].some((seat) => !seat.isBot);
    if (!hasHumanSeat) {
      deleteRoom(room);
      return;
    }

    if (room.members.size === 0) {
      if (room.emptySince === null) room.emptySince = now();
    } else {
      room.emptySince = null;
    }

    commit(room);
    if (wasInVoice) broadcastVoice(room);
    broadcastRoom(room);
    scheduleDriver(room);
  }

  function leaveCurrent(socket: Socket, explicit: boolean): void {
    const room = roomOfSocket(socket.id);
    if (!room) {
      socketRoom.delete(socket.id);
      return;
    }
    detachMember(socket, room, explicit);
  }

  // -------------------------------------------------------------------------
  // Command handlers
  // -------------------------------------------------------------------------

  function handleCreate(
    socket: Socket,
    payload: unknown,
    respond: Respond<CheckersJoinAckShape>,
  ): void {
    const parsed = checkersCreateSchema.safeParse(payload);
    if (!parsed.success) return respond(checkersError("Invalid", invalidMessage(parsed.error)));
    if (rooms.size >= maxRooms) {
      return respond(
        checkersError(
          "ServerBusy",
          "The Checkers lobby is full right now. Try again in a minute.",
        ),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    const code = allocateRoomCode();
    if (!code) {
      return respond(
        checkersError("ServerBusy", "Could not allocate a room code. Try again."),
      );
    }

    const { name } = parsed.data;
    const room: CheckersRoom = {
      code,
      seats: new Map(),
      hostColor: null,
      status: "waiting",
      state: null,
      revision: 0,
      messages: [],
      voice: new Map(),
      members: new Map(),
      emptySince: null,
      createdAt: now(),
      botTimer: null,
      gameSeq: 0,
    };

    const firstColor = CHECKERS_COLORS[0];
    const seat: CheckersSeatState = {
      color: firstColor,
      name,
      isBot: false,
      botLevel: null,
      token: randomUUID(),
      sockets: new Set([socket.id]),
    };
    room.seats.set(firstColor, seat);
    room.hostColor = firstColor;
    rooms.set(code, room);
    attachMember(socket, room, { color: firstColor, name, spectator: false });
    commit(room);

    respond({
      ok: true,
      room: publicRoom(room),
      you: youFor(room, seat),
      messages: [],
    });
  }

  function handleJoin(
    socket: Socket,
    payload: unknown,
    respond: Respond<CheckersJoinAckShape>,
  ): void {
    const parsed = checkersJoinSchema.safeParse(payload);
    if (!parsed.success) return respond(checkersError("Invalid", invalidMessage(parsed.error)));
    const { code, name, token } = parsed.data;
    const room = rooms.get(code);
    if (!room) {
      return respond(
        checkersError(
          "NotFound",
          "No Checkers room with that code. Check the code and try again.",
        ),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    // Reclaim: a seat token always wins over taking a new seat.
    let seat: CheckersSeatState | undefined;
    if (token) {
      for (const candidate of room.seats.values()) {
        if (!candidate.isBot && candidate.token === token) {
          seat = candidate;
          break;
        }
      }
    }
    if (seat) {
      seat.sockets.add(socket.id);
      rebalanceHost(room);
      attachMember(socket, room, {
        color: seat.color,
        name: seat.name,
        spectator: false,
      });
      // Let the joiner see who is already in voice (the room broadcast does
      // not carry voice state, so late joiners need this snapshot).
      socket.emit("checkers:voice", { participants: voiceList(room) });
      commit(room);
      broadcastRoom(room);
      scheduleDriver(room);
      respond({
        ok: true,
        room: publicRoom(room),
        you: youFor(room, seat),
        messages: [...room.messages],
      });
      return;
    }

    // New human player: only waiting rooms with a free seat accept one.
    if (room.status === "waiting" && room.seats.size < CHECKERS_COLORS.length) {
      const freeColor = CHECKERS_COLORS.find((color) => !room.seats.has(color));
      if (freeColor) {
        const newSeat: CheckersSeatState = {
          color: freeColor,
          name,
          isBot: false,
          botLevel: null,
          token: randomUUID(),
          sockets: new Set([socket.id]),
        };
        room.seats.set(freeColor, newSeat);
        rebalanceHost(room);
        attachMember(socket, room, {
          color: freeColor,
          name,
          spectator: false,
        });
        socket.emit("checkers:voice", { participants: voiceList(room) });
        commit(room);
        broadcastRoom(room);
        scheduleDriver(room);
        respond({
          ok: true,
          room: publicRoom(room),
          you: youFor(room, newSeat),
          messages: [...room.messages],
        });
        return;
      }
    }

    // Everything else joins as a spectator (voice and chat still work).
    attachMember(socket, room, { color: null, name, spectator: true });
    socket.emit("checkers:voice", { participants: voiceList(room) });
    respond({
      ok: true,
      room: publicRoom(room),
      you: {
        token: "",
        color: null,
        spectator: true,
        isHost: false,
        name,
      },
      messages: [...room.messages],
    });
  }

  function handleLeave(socket: Socket, respond: Respond): void {
    leaveCurrent(socket, true);
    respond({ ok: true });
  }

  function hostRoom(
    socket: Socket,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): CheckersRoom | null {
    const room = roomOfSocket(socket.id);
    if (!room) {
      respond(checkersError("NotInRoom", "Join a room first."));
      return null;
    }
    if (!isHostSocket(room, socket.id)) {
      respond(checkersError("NotHost", "Only the host can do that."));
      return null;
    }
    return room;
  }

  /** Changing the roster after a finished game returns to the waiting room. */
  function reopenAfterFinish(room: CheckersRoom): void {
    if (room.status === "finished") {
      room.status = "waiting";
      room.state = null;
      room.gameSeq += 1;
      clearBotTimer(room);
    }
  }

  function handleAddBot(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        checkersError("InProgress", "Bots cannot be changed while a game is in progress."),
      );
    }
    const parsed = checkersAddBotSchema.safeParse(payload ?? {});
    if (!parsed.success) return respond(checkersError("Invalid", invalidMessage(parsed.error)));
    const level = parsed.data.level ?? DEFAULT_BOT_LEVEL;
    if (!CHECKERS_BOT_LEVELS.includes(level)) {
      return respond(checkersError("Invalid", "Unknown bot level."));
    }

    let color: CheckersColor | undefined;
    if (parsed.data.color) {
      color = parsed.data.color;
    } else {
      color = CHECKERS_COLORS.find((candidate) => !room.seats.has(candidate));
      if (!color) {
        return respond(
          checkersError("RoomFull", "Every seat at this table is already taken."),
        );
      }
    }

    const existing = room.seats.get(color);
    if (existing && !existing.isBot) {
      return respond(
        checkersError(
          "SeatTaken",
          `${CHECKERS_COLOR_LABELS[color]} is already taken by a human player.`,
        ),
      );
    }

    reopenAfterFinish(room);
    if (existing) {
      // Re-sending add-bot for a bot seat updates its difficulty.
      existing.botLevel = level;
    } else {
      room.seats.set(color, {
        color,
        name: CHECKERS_BOT_NAMES[color],
        isBot: true,
        botLevel: level,
        token: "",
        sockets: new Set(),
      });
    }
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleRemoveBot(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        checkersError("InProgress", "Bots cannot be removed while a game is in progress."),
      );
    }
    const parsed = checkersRemoveBotSchema.safeParse(payload);
    if (!parsed.success) return respond(checkersError("Invalid", invalidMessage(parsed.error)));
    const seat = room.seats.get(parsed.data.color);
    if (!seat || !seat.isBot) {
      return respond(checkersError("NotFound", "That seat is not a bot."));
    }
    reopenAfterFinish(room);
    room.seats.delete(parsed.data.color);
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function startGame(
    room: CheckersRoom,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const seated = CHECKERS_COLORS.filter((color) => room.seats.has(color));
    if (seated.length < CHECKERS_COLORS.length) {
      return respond(
        checkersError(
          "NotEnoughPlayers",
          "Both seats (Red and Black) must be filled by a human or a bot to start.",
        ),
      );
    }
    clearBotTimer(room);
    room.state = createCheckersGame();
    room.status = "playing";
    room.gameSeq += 1;
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleStart(
    socket: Socket,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "waiting") {
      return respond(checkersError("InProgress", "The game has already started."));
    }
    startGame(room, respond);
  }

  function handleRematch(
    socket: Socket,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "finished") {
      return respond(
        checkersError("NotFinished", "A rematch can only start after a finished game."),
      );
    }
    startGame(room, respond);
  }

  function handleMove(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const parsed = checkersMoveSchema.safeParse(payload);
    if (!parsed.success) return respond(checkersError("Invalid", invalidMessage(parsed.error)));
    const room = roomOfSocket(socket.id);
    if (!room) return respond(checkersError("NotInRoom", "Join a room first."));
    const seat = seatForMember(room, socket.id);
    if (!seat) {
      return respond(checkersError("NotSeated", "Spectators cannot move pieces."));
    }
    if (room.status !== "playing" || !room.state) {
      return respond(checkersError("NotPlaying", "The game has not started."));
    }
    if (room.state.turn !== seat.color) {
      return respond(checkersError("NotYourTurn", "It is not your turn."));
    }
    try {
      room.state = applyMove(room.state, parsed.data.from, parsed.data.to);
    } catch (error) {
      return respond(
        checkersError(
          "Illegal",
          error instanceof Error ? error.message : "That move is not legal.",
        ),
      );
    }
    if (isTerminal(room.state)) {
      room.status = "finished";
      rebalanceHost(room);
    }
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleResign(
    socket: Socket,
    respond: Respond<{ room: PublicCheckersRoom }>,
  ): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(checkersError("NotInRoom", "Join a room first."));
    const seat = seatForMember(room, socket.id);
    if (!seat) {
      return respond(checkersError("NotSeated", "Spectators cannot resign."));
    }
    if (room.status !== "playing" || !room.state || isTerminal(room.state)) {
      return respond(checkersError("NotPlaying", "The game is not in progress."));
    }
    room.state = resignGame(room.state, seat.color);
    room.status = "finished";
    rebalanceHost(room);
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleChat(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ message: CheckersChatMessage }>,
  ): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(checkersError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(checkersError("NotInRoom", "Join a room first."));
    const parsed = checkersChatSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(checkersError("InvalidChat", invalidMessage(parsed.error)));
    }
    const timestamp = now();
    if (timestamp - member.lastChatAt < CHAT_RATE_LIMIT_MS) {
      const error = {
        code: "ChatRateLimited",
        message: "You're sending messages too quickly. Give it a second.",
      };
      socket.emit("checkers:chat-error", error);
      return respond(checkersError(error.code, error.message));
    }
    member.lastChatAt = timestamp;
    const message: CheckersChatMessage = {
      id: randomUUID(),
      from: { color: member.color, name: member.name },
      text: parsed.data.text,
      at: timestamp,
    };
    room.messages.push(message);
    if (room.messages.length > CHECKERS_CHAT_HISTORY_LIMIT) {
      room.messages.splice(0, room.messages.length - CHECKERS_CHAT_HISTORY_LIMIT);
    }
    ns.to(room.code).emit("checkers:chat", message);
    respond({ ok: true, message });
  }

  // -------------------------------------------------------------------------
  // Voice signalling relay (WebRTC mesh, peer-to-peer media)
  // -------------------------------------------------------------------------

  function handleVoiceJoin(
    socket: Socket,
    respond: Respond<{ participants: CheckersVoiceParticipant[] }>,
  ): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(checkersError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(checkersError("NotInRoom", "Join a room first."));
    const existing = room.voice.get(socket.id);
    if (existing) {
      existing.name = member.name;
      existing.color = member.color;
    } else {
      room.voice.set(socket.id, {
        socketId: socket.id,
        name: member.name,
        color: member.color,
        muted: false,
      });
    }
    broadcastVoice(room);
    respond({ ok: true, participants: voiceList(room) });
  }

  function handleVoiceLeave(socket: Socket, respond: Respond): void {
    const room = roomOfSocket(socket.id);
    if (room && room.voice.delete(socket.id)) broadcastVoice(room);
    respond({ ok: true });
  }

  function handleVoiceState(socket: Socket, payload: unknown): void {
    const room = roomOfSocket(socket.id);
    if (!room) return;
    const parsed = checkersVoiceStateSchema.safeParse(payload);
    if (!parsed.success) return;
    const entry = room.voice.get(socket.id);
    if (!entry || entry.muted === parsed.data.muted) return;
    entry.muted = parsed.data.muted;
    broadcastVoice(room);
  }

  function handleVoiceSignal(socket: Socket, payload: unknown): void {
    const room = roomOfSocket(socket.id);
    if (!room || !room.voice.has(socket.id)) return;
    const parsed = checkersVoiceSignalSchema.safeParse(payload);
    if (!parsed.success) return;
    const { to, data } = parsed.data;
    if (to === socket.id) return;
    // Only relay between sockets that are currently in voice in the same room.
    if (!room.voice.has(to)) return;
    ns.to(to).emit("checkers:voice-signal", {
      from: socket.id,
      data: data as CheckersVoiceSignalData,
    });
  }

  // -------------------------------------------------------------------------
  // Socket wiring
  // -------------------------------------------------------------------------

  function safely(handler: () => void): void {
    try {
      handler();
    } catch (error) {
      console.error("[checkers] event failed", error);
    }
  }

  function guard<T extends object>(
    ack: unknown,
    handler: (respond: Respond<T>) => void,
  ): void {
    const respond = safeAck<T>(ack);
    try {
      handler(respond);
    } catch (error) {
      console.error("[checkers] handler failed", error);
      respond(
        checkersError(
          "ServerError",
          "Something went wrong on the server. Please try again.",
        ),
      );
    }
  }

  ns.on("connection", (socket: Socket) => {
    socket.on("checkers:create", (payload: unknown, ack: unknown) => {
      guard<CheckersJoinAckShape>(ack, (respond) =>
        handleCreate(socket, payload, respond),
      );
    });
    socket.on("checkers:join", (payload: unknown, ack: unknown) => {
      guard<CheckersJoinAckShape>(ack, (respond) =>
        handleJoin(socket, payload, respond),
      );
    });
    socket.on("checkers:leave", (ack: unknown) => {
      guard(ack, (respond) => handleLeave(socket, respond));
    });
    socket.on("checkers:add-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleAddBot(socket, payload, respond),
      );
    });
    socket.on("checkers:remove-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleRemoveBot(socket, payload, respond),
      );
    });
    socket.on("checkers:start", (ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleStart(socket, respond),
      );
    });
    socket.on("checkers:rematch", (ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleRematch(socket, respond),
      );
    });
    socket.on("checkers:move", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleMove(socket, payload, respond),
      );
    });
    socket.on("checkers:resign", (ack: unknown) => {
      guard<{ room: PublicCheckersRoom }>(ack, (respond) =>
        handleResign(socket, respond),
      );
    });
    socket.on("checkers:chat", (payload: unknown, ack: unknown) => {
      guard<{ message: CheckersChatMessage }>(ack, (respond) =>
        handleChat(socket, payload, respond),
      );
    });
    socket.on("checkers:voice-join", (ack: unknown) => {
      guard<{ participants: CheckersVoiceParticipant[] }>(ack, (respond) =>
        handleVoiceJoin(socket, respond),
      );
    });
    socket.on("checkers:voice-leave", (ack: unknown) => {
      guard(ack, (respond) => handleVoiceLeave(socket, respond));
    });
    socket.on("checkers:voice-state", (payload: unknown) => {
      safely(() => handleVoiceState(socket, payload));
    });
    socket.on("checkers:voice-signal", (payload: unknown) => {
      safely(() => handleVoiceSignal(socket, payload));
    });
    socket.on("disconnect", () => {
      safely(() => leaveCurrent(socket, false));
    });
  });

  // Empty-room sweep: keeps rooms around briefly so a refreshing player can
  // reclaim their seat, then releases the memory.
  const sweep = setInterval(() => {
    const timestamp = now();
    for (const room of [...rooms.values()]) {
      if (
        room.members.size === 0 &&
        room.emptySince !== null &&
        timestamp - room.emptySince >= emptyRoomTtlMs
      ) {
        deleteRoom(room);
      }
    }
  }, sweepIntervalMs);
  sweep.unref?.();

  return {
    namespace: ns,
    rooms,
    close: async () => {
      clearInterval(sweep);
      for (const room of rooms.values()) clearBotTimer(room);
      rooms.clear();
      socketRoom.clear();
      ns.removeAllListeners();
      ns.disconnectSockets(true);
    },
  };
}

/** Shape shared by `checkers:create` / `checkers:join` acknowledgements. */
interface CheckersJoinAckShape {
  room: PublicCheckersRoom;
  you: CheckersYou;
  messages: CheckersChatMessage[];
}

/**
 * HAK Ludo realtime server (D22).
 *
 * A self-contained `/ludo` Socket.IO namespace attached to the same HTTP
 * server as the chess realtime server (`server/socket.ts`). Ludo rooms are
 * ephemeral and in-memory — no database, no account required:
 *
 * - **Seats are claimed with a secret token.** The creator becomes host on
 *   the first seat; joiners take the next free seat while a room is waiting,
 *   and receive a random token they store in `sessionStorage`. Presenting the
 *   same token again reclaims that seat (a refresh or a dropped connection).
 *   Anyone joining a full or in-progress room becomes a spectator.
 * - **The server owns the dice and the rules.** Clients only ask to roll or
 *   to move a token index; the pure engine (`src/lib/ludo/engine.ts`) decides
 *   legality and the server rolls the die (`randomDie`) so a client can never
 *   choose its own number.
 * - **Bots and away players keep the table moving.** A small driver plays bot
 *   seats (and seats whose human has no live socket) after a short delay
 *   through the same engine calls as a human turn.
 * - **Chat is ephemeral** (last 50 messages, rate limited, validated with the
 *   shared chat schema) and **voice is peer-to-peer WebRTC** — this namespace
 *   only relays join/leave/mute state and SDP/ICE signalling between the
 *   sockets of one room.
 *
 * Every mutation is synchronous (in-memory only), so the single-threaded
 * event loop already serialises actions within a room; no promise queue is
 * needed.
 */

import { randomInt, randomUUID } from "node:crypto";
import type { Namespace, Server, Socket } from "socket.io";
import {
  LUDO_BOT_NAMES,
  LUDO_COLOR_LABELS,
} from "@/lib/ludo/board";
import { chooseBotMove } from "@/lib/ludo/bot";
import {
  applyMove,
  createLudoGame,
  randomDie,
  rollDice,
} from "@/lib/ludo/engine";
import {
  LUDO_CHAT_HISTORY_LIMIT,
  LUDO_NAMESPACE,
  LUDO_ROOM_CODE_ALPHABET,
  LUDO_ROOM_CODE_LENGTH,
  ludoError,
  type LudoAck,
  type LudoChatMessage,
  type LudoVoiceParticipant,
  type LudoVoiceSignalData,
  type LudoYou,
  type PublicLudoRoom,
  type PublicLudoSeat,
} from "@/lib/ludo/protocol";
import {
  LUDO_SEAT_COLORS,
  type LudoColor,
  type LudoSeatCount,
  type LudoState,
  type LudoBotLevel,
} from "@/lib/ludo/types";
import {
  ludoAddBotSchema,
  ludoChatSchema,
  ludoCreateSchema,
  ludoJoinSchema,
  ludoMoveSchema,
  ludoRemoveBotSchema,
  ludoVoiceSignalSchema,
  ludoVoiceStateSchema,
} from "@/lib/ludo/validation";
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
/** Online bot seats and away-seat stand-ins play at this strength. */
const DRIVER_BOT_LEVEL: LudoBotLevel = "medium";

const ROOM_CODE_PATTERN = new RegExp(
  `^[A-HJ-NP-Z2-9]{${LUDO_ROOM_CODE_LENGTH}}$`,
);

export interface LudoServerOptions {
  /** Delay before a bot acts on its turn (roll or move). */
  botDelayMs?: number;
  /** Delay before a disconnected human's seat is auto-played. */
  awayDelayMs?: number;
  /** How long an empty room is kept so a refreshing player can reclaim it. */
  emptyRoomTtlMs?: number;
  sweepIntervalMs?: number;
  maxRooms?: number;
  /** Injectable randomness (dice, bot tie-breaks, room codes). */
  rng?: () => number;
  /** Injectable clock (chat rate limit, empty-room TTL). */
  now?: () => number;
  /** Deterministic room code supplier for tests. */
  codeGenerator?: () => string;
}

export interface LudoServerHandle {
  namespace: Namespace;
  rooms: Map<string, LudoRoom>;
  close: () => Promise<void>;
}

export interface LudoSeatState {
  color: LudoColor;
  name: string;
  isBot: boolean;
  /** Secret reclaim token for human seats (empty for bots). */
  token: string;
  /** Live sockets currently holding this seat. */
  sockets: Set<string>;
}

export interface LudoMember {
  socketId: string;
  color: LudoColor | null;
  name: string;
  spectator: boolean;
  lastChatAt: number;
}

export interface LudoRoom {
  code: string;
  maxPlayers: LudoSeatCount;
  /** Seat colours for this table size, in clockwise order. */
  colors: LudoColor[];
  seats: Map<LudoColor, LudoSeatState>;
  /** Host seat colour; always a human seat (or null when no humans remain). */
  hostColor: LudoColor | null;
  status: PublicLudoRoom["status"];
  state: LudoState | null;
  revision: number;
  messages: LudoChatMessage[];
  /** Voice participants keyed by socket id. */
  voice: Map<string, LudoVoiceParticipant>;
  /** Sockets currently in this room (players and spectators). */
  members: Map<string, LudoMember>;
  emptySince: number | null;
  createdAt: number;
  botTimer: ReturnType<typeof setTimeout> | null;
  /** Incremented whenever the board is replaced or a roster changes. */
  gameSeq: number;
}

type Respond<T extends object = object> = (response: LudoAck<T>) => void;

function invalidMessage(error: { issues?: Array<{ message?: string }> }): string {
  return error.issues?.[0]?.message ?? "Invalid request.";
}

function safeAck<T extends object>(ack: unknown): Respond<T> {
  return typeof ack === "function" ? (ack as Respond<T>) : () => {};
}

// ---------------------------------------------------------------------------
// Attach
// ---------------------------------------------------------------------------

export function attachLudo(
  io: Server,
  options: LudoServerOptions = {},
): LudoServerHandle {
  const ns = io.of(LUDO_NAMESPACE);
  const rooms = new Map<string, LudoRoom>();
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
    for (let i = 0; i < LUDO_ROOM_CODE_LENGTH; i += 1) {
      code += LUDO_ROOM_CODE_ALPHABET[randomInt(LUDO_ROOM_CODE_ALPHABET.length)];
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

  function seatConnected(seat: LudoSeatState): boolean {
    return seat.isBot || seat.sockets.size > 0;
  }

  function publicRoom(room: LudoRoom): PublicLudoRoom {
    const seats: PublicLudoSeat[] = [];
    for (const color of room.colors) {
      const seat = room.seats.get(color);
      if (!seat) continue;
      seats.push({
        color: seat.color,
        name: seat.name,
        isBot: seat.isBot,
        isHost: room.hostColor === seat.color,
        connected: seatConnected(seat),
      });
    }
    return {
      code: room.code,
      maxPlayers: room.maxPlayers,
      colors: [...room.colors],
      seats,
      status: room.status,
      state: room.state,
      revision: room.revision,
    };
  }

  function commit(room: LudoRoom): void {
    room.revision += 1;
  }

  function broadcastRoom(room: LudoRoom): void {
    ns.to(room.code).emit("ludo:room", publicRoom(room));
  }

  function voiceList(room: LudoRoom): LudoVoiceParticipant[] {
    return [...room.voice.values()].map((participant) => ({ ...participant }));
  }

  function broadcastVoice(room: LudoRoom): void {
    ns.to(room.code).emit("ludo:voice", { participants: voiceList(room) });
  }

  function roomOfSocket(socketId: string): LudoRoom | undefined {
    const code = socketRoom.get(socketId);
    return code ? rooms.get(code) : undefined;
  }

  function seatForMember(room: LudoRoom, socketId: string): LudoSeatState | null {
    const member = room.members.get(socketId);
    if (!member || member.spectator || member.color === null) return null;
    const seat = room.seats.get(member.color);
    return seat && !seat.isBot ? seat : null;
  }

  function isHostSocket(room: LudoRoom, socketId: string): boolean {
    const member = room.members.get(socketId);
    return (
      member !== undefined &&
      member.color !== null &&
      room.hostColor === member.color
    );
  }

  function youFor(room: LudoRoom, seat: LudoSeatState): LudoYou {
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
  function rebalanceHost(room: LudoRoom): void {
    const humanSeat = (color: LudoColor): LudoSeatState | undefined => {
      const seat = room.seats.get(color);
      return seat && !seat.isBot ? seat : undefined;
    };
    const connectedHuman = (): LudoColor | undefined =>
      room.colors.find((color) => {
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
    const anyHuman = room.colors.find((color) => humanSeat(color) !== undefined);
    room.hostColor = connectedHuman() ?? anyHuman ?? null;
  }

  function clearBotTimer(room: LudoRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function deleteRoom(room: LudoRoom): void {
    clearBotTimer(room);
    rooms.delete(room.code);
  }

  function attachMember(
    socket: Socket,
    room: LudoRoom,
    details: { color: LudoColor | null; name: string; spectator: boolean },
  ): LudoMember {
    const member: LudoMember = {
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

  function scheduleDriver(room: LudoRoom): void {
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
        if (room.state.phase === "roll") {
          room.state = rollDice(room.state, randomDie(rng));
        } else if (room.state.phase === "move") {
          const tokenIndex = chooseBotMove(room.state, DRIVER_BOT_LEVEL, rng);
          room.state = applyMove(room.state, tokenIndex);
          if (room.state.winner !== null) {
            room.status = "finished";
            rebalanceHost(room);
          }
        }
      } catch (error) {
        console.error("[ludo] automatic turn failed", error);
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

  function detachMember(socket: Socket, room: LudoRoom, explicit: boolean): void {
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

  function handleCreate(socket: Socket, payload: unknown, respond: Respond<LudoJoinAckShape>): void {
    const parsed = ludoCreateSchema.safeParse(payload);
    if (!parsed.success) return respond(ludoError("Invalid", invalidMessage(parsed.error)));
    if (rooms.size >= maxRooms) {
      return respond(
        ludoError("ServerBusy", "The Ludo lobby is full right now. Try again in a minute."),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    const code = allocateRoomCode();
    if (!code) {
      return respond(ludoError("ServerBusy", "Could not allocate a room code. Try again."));
    }

    const { name, maxPlayers } = parsed.data;
    const colors = [...LUDO_SEAT_COLORS[maxPlayers]];
    const room: LudoRoom = {
      code,
      maxPlayers,
      colors,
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

    const firstColor = colors[0];
    const seat: LudoSeatState = {
      color: firstColor,
      name,
      isBot: false,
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

  function handleJoin(socket: Socket, payload: unknown, respond: Respond<LudoJoinAckShape>): void {
    const parsed = ludoJoinSchema.safeParse(payload);
    if (!parsed.success) return respond(ludoError("Invalid", invalidMessage(parsed.error)));
    const { code, name, token } = parsed.data;
    const room = rooms.get(code);
    if (!room) {
      return respond(
        ludoError("NotFound", "No Ludo room with that code. Check the code and try again."),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    // Reclaim: a seat token always wins over taking a new seat.
    let seat: LudoSeatState | undefined;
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
      socket.emit("ludo:voice", { participants: voiceList(room) });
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
    if (room.status === "waiting" && room.seats.size < room.maxPlayers) {
      const freeColor = room.colors.find((color) => !room.seats.has(color));
      if (freeColor) {
        const newSeat: LudoSeatState = {
          color: freeColor,
          name,
          isBot: false,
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
        socket.emit("ludo:voice", { participants: voiceList(room) });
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
    socket.emit("ludo:voice", { participants: voiceList(room) });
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
    respond: Respond<{ room: PublicLudoRoom }>,
  ): LudoRoom | null {
    const room = roomOfSocket(socket.id);
    if (!room) {
      respond(ludoError("NotInRoom", "Join a room first."));
      return null;
    }
    if (!isHostSocket(room, socket.id)) {
      respond(ludoError("NotHost", "Only the host can do that."));
      return null;
    }
    return room;
  }

  /** Changing the roster after a finished game returns to the waiting room. */
  function reopenAfterFinish(room: LudoRoom): void {
    if (room.status === "finished") {
      room.status = "waiting";
      room.state = null;
      room.gameSeq += 1;
      clearBotTimer(room);
    }
  }

  function handleAddBot(socket: Socket, payload: unknown, respond: Respond<{ room: PublicLudoRoom }>): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        ludoError("InProgress", "Bots cannot be added while a game is in progress."),
      );
    }
    const parsed = ludoAddBotSchema.safeParse(payload ?? {});
    if (!parsed.success) return respond(ludoError("Invalid", invalidMessage(parsed.error)));

    let color: LudoColor | undefined;
    if (parsed.data.color) {
      if (!room.colors.includes(parsed.data.color)) {
        return respond(
          ludoError("Invalid", "That colour is not used at this table size."),
        );
      }
      if (room.seats.has(parsed.data.color)) {
        return respond(
          ludoError(
            "SeatTaken",
            `${LUDO_COLOR_LABELS[parsed.data.color]} is already taken.`,
          ),
        );
      }
      color = parsed.data.color;
    } else {
      color = room.colors.find((candidate) => !room.seats.has(candidate));
      if (!color) {
        return respond(
          ludoError("RoomFull", "Every seat at this table is already taken."),
        );
      }
    }

    reopenAfterFinish(room);
    room.seats.set(color, {
      color,
      name: LUDO_BOT_NAMES[color],
      isBot: true,
      token: "",
      sockets: new Set(),
    });
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleRemoveBot(socket: Socket, payload: unknown, respond: Respond<{ room: PublicLudoRoom }>): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        ludoError("InProgress", "Bots cannot be removed while a game is in progress."),
      );
    }
    const parsed = ludoRemoveBotSchema.safeParse(payload);
    if (!parsed.success) return respond(ludoError("Invalid", invalidMessage(parsed.error)));
    const seat = room.seats.get(parsed.data.color);
    if (!seat || !seat.isBot) {
      return respond(ludoError("NotFound", "That seat is not a bot."));
    }
    reopenAfterFinish(room);
    room.seats.delete(parsed.data.color);
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function startGame(room: LudoRoom, respond: Respond<{ room: PublicLudoRoom }>): void {
    const seated = room.colors
      .map((color) => room.seats.get(color))
      .filter((seat): seat is LudoSeatState => seat !== undefined);
    if (seated.length < 2) {
      return respond(
        ludoError(
          "NotEnoughPlayers",
          "At least two players (humans or bots) are needed to start.",
        ),
      );
    }
    clearBotTimer(room);
    room.state = createLudoGame({
      players: seated.map((seat) => ({
        color: seat.color,
        name: seat.name,
        isBot: seat.isBot,
      })),
    });
    room.status = "playing";
    room.gameSeq += 1;
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleStart(socket: Socket, respond: Respond<{ room: PublicLudoRoom }>): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "waiting") {
      return respond(ludoError("InProgress", "The game has already started."));
    }
    startGame(room, respond);
  }

  function handleRematch(socket: Socket, respond: Respond<{ room: PublicLudoRoom }>): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "finished") {
      return respond(
        ludoError("NotFinished", "A rematch can only start after a finished game."),
      );
    }
    startGame(room, respond);
  }

  function handleRoll(socket: Socket, respond: Respond<{ room: PublicLudoRoom }>): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(ludoError("NotInRoom", "Join a room first."));
    const seat = seatForMember(room, socket.id);
    if (!seat) {
      return respond(ludoError("NotSeated", "Spectators cannot roll the die."));
    }
    if (room.status !== "playing" || !room.state) {
      return respond(ludoError("NotPlaying", "The game has not started."));
    }
    if (room.state.phase !== "roll") {
      return respond(ludoError("MustMove", "Move a token before rolling again."));
    }
    if (room.state.turn !== seat.color) {
      return respond(ludoError("NotYourTurn", "It is not your turn."));
    }
    try {
      room.state = rollDice(room.state, randomDie(rng));
    } catch (error) {
      return respond(
        ludoError(
          "Illegal",
          error instanceof Error ? error.message : "That roll is not allowed.",
        ),
      );
    }
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleMove(socket: Socket, payload: unknown, respond: Respond<{ room: PublicLudoRoom }>): void {
    const parsed = ludoMoveSchema.safeParse(payload);
    if (!parsed.success) return respond(ludoError("Invalid", invalidMessage(parsed.error)));
    const room = roomOfSocket(socket.id);
    if (!room) return respond(ludoError("NotInRoom", "Join a room first."));
    const seat = seatForMember(room, socket.id);
    if (!seat) {
      return respond(ludoError("NotSeated", "Spectators cannot move tokens."));
    }
    if (room.status !== "playing" || !room.state) {
      return respond(ludoError("NotPlaying", "The game has not started."));
    }
    if (room.state.phase !== "move") {
      return respond(ludoError("MustRoll", "Roll the die first."));
    }
    if (room.state.turn !== seat.color) {
      return respond(ludoError("NotYourTurn", "It is not your turn."));
    }
    try {
      room.state = applyMove(room.state, parsed.data.tokenIndex);
    } catch (error) {
      return respond(
        ludoError(
          "Illegal",
          error instanceof Error ? error.message : "That move is not legal.",
        ),
      );
    }
    if (room.state.winner !== null) {
      room.status = "finished";
      rebalanceHost(room);
    }
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: publicRoom(room) });
  }

  function handleChat(socket: Socket, payload: unknown, respond: Respond<{ message: LudoChatMessage }>): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(ludoError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(ludoError("NotInRoom", "Join a room first."));
    const parsed = ludoChatSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(ludoError("InvalidChat", invalidMessage(parsed.error)));
    }
    const timestamp = now();
    if (timestamp - member.lastChatAt < CHAT_RATE_LIMIT_MS) {
      const error = {
        code: "ChatRateLimited",
        message: "You're sending messages too quickly. Give it a second.",
      };
      socket.emit("ludo:chat-error", error);
      return respond(ludoError(error.code, error.message));
    }
    member.lastChatAt = timestamp;
    const message: LudoChatMessage = {
      id: randomUUID(),
      from: { color: member.color, name: member.name },
      text: parsed.data.text,
      at: timestamp,
    };
    room.messages.push(message);
    if (room.messages.length > LUDO_CHAT_HISTORY_LIMIT) {
      room.messages.splice(0, room.messages.length - LUDO_CHAT_HISTORY_LIMIT);
    }
    ns.to(room.code).emit("ludo:chat", message);
    respond({ ok: true, message });
  }

  // -------------------------------------------------------------------------
  // Voice signalling relay (WebRTC mesh, peer-to-peer media)
  // -------------------------------------------------------------------------

  function handleVoiceJoin(socket: Socket, respond: Respond<{ participants: LudoVoiceParticipant[] }>): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(ludoError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(ludoError("NotInRoom", "Join a room first."));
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
    const parsed = ludoVoiceStateSchema.safeParse(payload);
    if (!parsed.success) return;
    const entry = room.voice.get(socket.id);
    if (!entry || entry.muted === parsed.data.muted) return;
    entry.muted = parsed.data.muted;
    broadcastVoice(room);
  }

  function handleVoiceSignal(socket: Socket, payload: unknown): void {
    const room = roomOfSocket(socket.id);
    if (!room || !room.voice.has(socket.id)) return;
    const parsed = ludoVoiceSignalSchema.safeParse(payload);
    if (!parsed.success) return;
    const { to, data } = parsed.data;
    if (to === socket.id) return;
    // Only relay between sockets that are currently in voice in the same room.
    if (!room.voice.has(to)) return;
    ns.to(to).emit("ludo:voice-signal", {
      from: socket.id,
      data: data as LudoVoiceSignalData,
    });
  }

  // -------------------------------------------------------------------------
  // Socket wiring
  // -------------------------------------------------------------------------

  function safely(handler: () => void): void {
    try {
      handler();
    } catch (error) {
      console.error("[ludo] event failed", error);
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
      console.error("[ludo] handler failed", error);
      respond(
        ludoError("ServerError", "Something went wrong on the server. Please try again."),
      );
    }
  }

  ns.on("connection", (socket: Socket) => {
    socket.on("ludo:create", (payload: unknown, ack: unknown) => {
      guard<LudoJoinAckShape>(ack, (respond) => handleCreate(socket, payload, respond));
    });
    socket.on("ludo:join", (payload: unknown, ack: unknown) => {
      guard<LudoJoinAckShape>(ack, (respond) => handleJoin(socket, payload, respond));
    });
    socket.on("ludo:leave", (ack: unknown) => {
      guard(ack, (respond) => handleLeave(socket, respond));
    });
    socket.on("ludo:add-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) =>
        handleAddBot(socket, payload, respond),
      );
    });
    socket.on("ludo:remove-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) =>
        handleRemoveBot(socket, payload, respond),
      );
    });
    socket.on("ludo:start", (ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) => handleStart(socket, respond));
    });
    socket.on("ludo:rematch", (ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) =>
        handleRematch(socket, respond),
      );
    });
    socket.on("ludo:roll", (ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) => handleRoll(socket, respond));
    });
    socket.on("ludo:move", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicLudoRoom }>(ack, (respond) =>
        handleMove(socket, payload, respond),
      );
    });
    socket.on("ludo:chat", (payload: unknown, ack: unknown) => {
      guard<{ message: LudoChatMessage }>(ack, (respond) =>
        handleChat(socket, payload, respond),
      );
    });
    socket.on("ludo:voice-join", (ack: unknown) => {
      guard<{ participants: LudoVoiceParticipant[] }>(ack, (respond) =>
        handleVoiceJoin(socket, respond),
      );
    });
    socket.on("ludo:voice-leave", (ack: unknown) => {
      guard(ack, (respond) => handleVoiceLeave(socket, respond));
    });
    socket.on("ludo:voice-state", (payload: unknown) => {
      safely(() => handleVoiceState(socket, payload));
    });
    socket.on("ludo:voice-signal", (payload: unknown) => {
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

/** Shape shared by `ludo:create` / `ludo:join` acknowledgements. */
interface LudoJoinAckShape {
  room: PublicLudoRoom;
  you: LudoYou;
  messages: LudoChatMessage[];
}

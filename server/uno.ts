/**
 * HAK UNO realtime server.
 *
 * A self-contained `/uno` Socket.IO namespace attached to the same HTTP server
 * as the chess, Ludo and Checkers realtime servers. UNO rooms are ephemeral
 * and in-memory — no database, no account required:
 *
 * - **Seats are claimed with a secret token.** The creator takes seat 0; new
 *   joiners take the next seat while the room is waiting (up to 10 seats,
 *   humans and bots). Presenting the same token again reclaims that seat even
 *   after bot removals shift seat indices. Anyone joining a full or in-progress
 *   room becomes a spectator (chat and voice still work).
 * - **The server owns the rules.** Clients only send an action request; the
 *   pure engine (`src/lib/uno/engine.ts`) decides legality, applies card
 *   effects, enforces the UNO call and resolves resignations. The server never
 *   trusts a client-side hand.
 * - **Hands are redacted per recipient.** `publicUnoState` strips every other
 *   player's hand, the draw pile order and the PRNG state before each socket
 *   gets its own `uno:room` snapshot.
 * - **Bots and away players keep the table moving.** A driver plays bot seats
 *   (and seats whose human has no live socket) after a short delay using the
 *   same engine calls as a human turn, including the choose-colour step.
 * - **Chat is ephemeral** (last 50 messages, rate limited, validated with the
 *   shared chat schema) and **voice is peer-to-peer WebRTC** — this namespace
 *   only relays join/leave/mute state and SDP/ICE signalling between sockets
 *   of one room.
 *
 * Every mutation is synchronous (in-memory only), so the single-threaded event
 * loop already serialises actions within a room.
 */

import { randomInt, randomUUID } from "node:crypto";
import type { Namespace, Server, Socket } from "socket.io";
import { chooseBotAction } from "@/lib/uno/bot";
import {
  applyUnoAction,
  createUnoGame,
  isUnoFinished,
  publicUnoState,
  UnoRuleError,
} from "@/lib/uno/engine";
import {
  UNO_CHAT_HISTORY_LIMIT,
  UNO_NAMESPACE,
  UNO_ROOM_CODE_ALPHABET,
  UNO_ROOM_CODE_LENGTH,
  unoError,
  type PublicUnoRoom,
  type PublicUnoSeat,
  type UnoAck,
  type UnoChatMessage,
  type UnoVoiceParticipant,
  type UnoVoiceSignalData,
  type UnoYou,
} from "@/lib/uno/protocol";
import {
  UNO_BOT_NAMES,
  UNO_MAX_PLAYERS,
  UNO_MIN_PLAYERS,
  type UnoAction,
  type UnoActionRequest,
  type UnoBotLevel,
  type UnoState,
} from "@/lib/uno/types";
import {
  unoActionSchema,
  unoAddBotSchema,
  unoChatSchema,
  unoCreateSchema,
  unoJoinSchema,
  unoRemoveSeatSchema,
  unoUpdateBotSchema,
  unoVoiceSignalSchema,
  unoVoiceStateSchema,
} from "@/lib/uno/validation";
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
/** Fallback difficulty for bot seats with no explicitly chosen level. */
const DRIVER_BOT_LEVEL: UnoBotLevel = "medium";
const DEFAULT_BOT_LEVEL: UnoBotLevel = "medium";

const ROOM_CODE_PATTERN = new RegExp(
  `^[A-HJ-NP-Z2-9]{${UNO_ROOM_CODE_LENGTH}}$`,
);

export interface UnoServerOptions {
  /** Delay before a bot takes its turn. */
  botDelayMs?: number;
  /** Delay before a disconnected human's seat is auto-played. */
  awayDelayMs?: number;
  /** How long an empty room is kept so a refreshing player can reclaim it. */
  emptyRoomTtlMs?: number;
  sweepIntervalMs?: number;
  maxRooms?: number;
  /** Injectable randomness (seeds, bot tie-breaks, room codes). */
  rng?: () => number;
  /** Injectable clock (chat rate limit, empty-room TTL). */
  now?: () => number;
  /** Deterministic room code supplier for tests. */
  codeGenerator?: () => string;
}

export interface UnoServerHandle {
  namespace: Namespace;
  rooms: Map<string, UnoRoom>;
  close: () => Promise<void>;
}

export interface UnoSeatState {
  name: string;
  isBot: boolean;
  /** Bot difficulty (null for humans). */
  botLevel: UnoBotLevel | null;
  /** Secret reclaim token for human seats (empty for bots). */
  token: string;
  /** Live sockets currently holding this seat. */
  sockets: Set<string>;
}

export interface UnoMember {
  socketId: string;
  /** Current seat index (kept in sync when seats are removed), or null. */
  seat: number | null;
  name: string;
  spectator: boolean;
  lastChatAt: number;
}

export interface UnoRoom {
  code: string;
  /** Contiguous seats (index = engine seat index), 0..N-1. */
  seats: UnoSeatState[];
  /** Host seat index; always a human seat (or null when no humans remain). */
  hostSeat: number | null;
  status: PublicUnoRoom["status"];
  state: UnoState | null;
  revision: number;
  messages: UnoChatMessage[];
  /** Voice participants keyed by socket id. */
  voice: Map<string, UnoVoiceParticipant>;
  /** Sockets currently in this room (players and spectators). */
  members: Map<string, UnoMember>;
  emptySince: number | null;
  createdAt: number;
  botTimer: ReturnType<typeof setTimeout> | null;
  /** Incremented whenever the game is replaced or a roster changes. */
  gameSeq: number;
}

type Respond<T extends object = object> = (response: UnoAck<T>) => void;

function invalidMessage(error: { issues?: Array<{ message?: string }> }): string {
  return error.issues?.[0]?.message ?? "Invalid request.";
}

function safeAck<T extends object>(ack: unknown): Respond<T> {
  return typeof ack === "function" ? (ack as Respond<T>) : () => {};
}

function toEngineAction(request: UnoActionRequest, player: number): UnoAction {
  switch (request.type) {
    case "play":
      return request.color === undefined
        ? { type: "play", player, cardId: request.cardId }
        : { type: "play", player, cardId: request.cardId, color: request.color };
    case "draw":
      return { type: "draw", player };
    case "pass":
      return { type: "pass", player };
    case "call-uno":
      return { type: "call-uno", player };
    case "choose-color":
      return { type: "choose-color", player, color: request.color };
    case "resign":
      return { type: "resign", player };
  }
}

// ---------------------------------------------------------------------------
// Attach
// ---------------------------------------------------------------------------

export function attachUno(
  io: Server,
  options: UnoServerOptions = {},
): UnoServerHandle {
  const ns = io.of(UNO_NAMESPACE);
  const rooms = new Map<string, UnoRoom>();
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
    for (let i = 0; i < UNO_ROOM_CODE_LENGTH; i += 1) {
      code += UNO_ROOM_CODE_ALPHABET[randomInt(UNO_ROOM_CODE_ALPHABET.length)];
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

  function seatConnected(seat: UnoSeatState): boolean {
    return seat.isBot || seat.sockets.size > 0;
  }

  /** Viewer-redacted room snapshot. `viewerSeat` is null for spectators. */
  function publicRoomFor(
    room: UnoRoom,
    viewerSeat: number | null,
  ): PublicUnoRoom {
    const seats: PublicUnoSeat[] = room.seats.map((seat, index) => ({
      seat: index,
      name: seat.name,
      isBot: seat.isBot,
      isHost: room.hostSeat === index,
      connected: seatConnected(seat),
      botLevel: seat.botLevel,
    }));
    return {
      code: room.code,
      seats,
      status: room.status,
      state: room.state ? publicUnoState(room.state, viewerSeat) : null,
      yourSeat: viewerSeat,
      revision: room.revision,
    };
  }

  function roomForMember(socket: Socket, room: UnoRoom): PublicUnoRoom {
    const member = room.members.get(socket.id);
    return publicRoomFor(room, member ? member.seat : null);
  }

  function commit(room: UnoRoom): void {
    room.revision += 1;
  }

  /** Send every member their own viewer-redacted snapshot. */
  function broadcastRoom(room: UnoRoom): void {
    for (const [socketId, member] of room.members) {
      ns.to(socketId).emit("uno:room", publicRoomFor(room, member.seat));
    }
  }

  function voiceList(room: UnoRoom): UnoVoiceParticipant[] {
    return [...room.voice.values()].map((participant) => ({ ...participant }));
  }

  function broadcastVoice(room: UnoRoom): void {
    ns.to(room.code).emit("uno:voice", { participants: voiceList(room) });
  }

  function roomOfSocket(socketId: string): UnoRoom | undefined {
    const code = socketRoom.get(socketId);
    return code ? rooms.get(code) : undefined;
  }

  function seatForMember(room: UnoRoom, socketId: string): number | null {
    const member = room.members.get(socketId);
    if (!member || member.spectator || member.seat === null) return null;
    const seat = room.seats[member.seat];
    return seat && !seat.isBot ? member.seat : null;
  }

  function isHostSocket(room: UnoRoom, socketId: string): boolean {
    const member = room.members.get(socketId);
    return (
      member !== undefined &&
      member.seat !== null &&
      room.hostSeat === member.seat
    );
  }

  function youFor(room: UnoRoom, seatIndex: number): UnoYou {
    const seat = room.seats[seatIndex];
    return {
      token: seat.token,
      seat: seatIndex,
      spectator: false,
      isHost: room.hostSeat === seatIndex,
      name: seat.name,
    };
  }

  function uniqueBotName(room: UnoRoom): string {
    const taken = new Set(room.seats.map((seat) => seat.name));
    for (const candidate of UNO_BOT_NAMES) {
      if (!taken.has(candidate)) return candidate;
    }
    let suffix = room.seats.length + 1;
    while (taken.has(`Bot ${suffix}`)) suffix += 1;
    return `Bot ${suffix}`;
  }

  /**
   * Keep the host seat on a human seat. During a live game the host keeps
   * their seat (they might reconnect). Otherwise a host who is away hands the
   * controls to another connected human; if their seat is gone, the next human
   * seat takes over.
   */
  function rebalanceHost(room: UnoRoom): void {
    const humanAt = (index: number | null): boolean => {
      if (index === null || index < 0 || index >= room.seats.length) return false;
      return !room.seats[index].isBot;
    };
    const connectedHuman = (): number | null => {
      for (let index = 0; index < room.seats.length; index += 1) {
        const seat = room.seats[index];
        if (!seat.isBot && seat.sockets.size > 0) return index;
      }
      return null;
    };
    const anyHuman = (): number | null => {
      for (let index = 0; index < room.seats.length; index += 1) {
        if (!room.seats[index].isBot) return index;
      }
      return null;
    };

    if (humanAt(room.hostSeat)) {
      const current = room.seats[room.hostSeat as number];
      if (room.status === "playing" || current.sockets.size > 0) return;
      const replacement = connectedHuman();
      if (replacement !== null && replacement !== room.hostSeat) {
        room.hostSeat = replacement;
      }
      return;
    }
    room.hostSeat = connectedHuman() ?? anyHuman();
  }

  function clearBotTimer(room: UnoRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function deleteRoom(room: UnoRoom): void {
    clearBotTimer(room);
    rooms.delete(room.code);
  }

  /**
   * Remove a seat and keep every index consistent: later seats shift down,
   * members' seat references shift with them, and the host index follows its
   * seat (or becomes null to be rebalanced). The caller must ensure no member
   * still points at `index`.
   */
  function removeSeatAt(room: UnoRoom, index: number): void {
    if (index < 0 || index >= room.seats.length) return;
    room.seats.splice(index, 1);
    for (const member of room.members.values()) {
      if (member.seat !== null && member.seat > index) {
        member.seat -= 1;
      }
    }
    if (room.hostSeat === index) {
      room.hostSeat = null;
    } else if (room.hostSeat !== null && room.hostSeat > index) {
      room.hostSeat -= 1;
    }
  }

  function attachMember(
    socket: Socket,
    room: UnoRoom,
    details: { seat: number | null; name: string; spectator: boolean },
  ): UnoMember {
    const member: UnoMember = {
      socketId: socket.id,
      seat: details.seat,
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

  /** The seat the driver would act for: the colour chooser, else the turn. */
  function actingSeatIndex(state: UnoState): number {
    if (state.phase === "choose-color" && state.pendingColor) {
      return state.pendingColor.player;
    }
    return state.turn;
  }

  function scheduleDriver(room: UnoRoom): void {
    clearBotTimer(room);
    if (room.status !== "playing" || !room.state) return;
    if (room.state.phase === "finished" || room.state.winner !== null) return;
    const actor = actingSeatIndex(room.state);
    const seat = room.seats[actor];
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
      if (room.state.phase === "finished" || room.state.winner !== null) return;
      const currentActor = actingSeatIndex(room.state);
      const actingSeat = room.seats[currentActor];
      if (!actingSeat) return;
      if (!actingSeat.isBot && actingSeat.sockets.size > 0) {
        // The human came back while the timer was pending: hand control back.
        scheduleDriver(room);
        return;
      }
      try {
        const level = actingSeat.botLevel ?? DRIVER_BOT_LEVEL;
        const action = chooseBotAction(room.state, level, rng);
        room.state = applyUnoAction(room.state, action);
        if (isUnoFinished(room.state)) {
          room.status = "finished";
          rebalanceHost(room);
        }
      } catch (error) {
        console.error("[uno] automatic turn failed", error);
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

  function detachMember(socket: Socket, room: UnoRoom, explicit: boolean): void {
    const member = room.members.get(socket.id);
    const wasInVoice = room.voice.delete(socket.id);

    if (member) {
      room.members.delete(socket.id);
      if (member.seat !== null) {
        const seat = room.seats[member.seat];
        if (seat && !seat.isBot) {
          seat.sockets.delete(socket.id);
          // An explicit leave gives up the seat while the room is still
          // waiting, so the host can re-arrange seating and someone else can
          // take the place. During a live or finished game the seat stays to
          // keep engine indices stable and let a refresh reclaim it.
          if (
            explicit &&
            room.status === "waiting" &&
            seat.sockets.size === 0
          ) {
            removeSeatAt(room, member.seat);
          }
        }
      }
    }
    socketRoom.delete(socket.id);
    socket.leave(room.code);

    rebalanceHost(room);

    // Host controls are human-only: a room with no human seats is dead.
    const hasHumanSeat = room.seats.some((seat) => !seat.isBot);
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
    respond: Respond<{ room: PublicUnoRoom; you: UnoYou; messages: UnoChatMessage[] }>,
  ): void {
    const parsed = unoCreateSchema.safeParse(payload);
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    if (rooms.size >= maxRooms) {
      return respond(
        unoError(
          "ServerBusy",
          "The UNO lobby is full right now. Try again in a minute.",
        ),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    const code = allocateRoomCode();
    if (!code) {
      return respond(
        unoError("ServerBusy", "Could not allocate a room code. Try again."),
      );
    }

    const { name } = parsed.data;
    const room: UnoRoom = {
      code,
      seats: [],
      hostSeat: null,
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

    const seat: UnoSeatState = {
      name,
      isBot: false,
      botLevel: null,
      token: randomUUID(),
      sockets: new Set([socket.id]),
    };
    room.seats.push(seat);
    room.hostSeat = 0;
    rooms.set(code, room);
    attachMember(socket, room, { seat: 0, name, spectator: false });
    commit(room);

    respond({
      ok: true,
      room: publicRoomFor(room, 0),
      you: youFor(room, 0),
      messages: [],
    });
  }

  function handleJoin(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicUnoRoom; you: UnoYou; messages: UnoChatMessage[] }>,
  ): void {
    const parsed = unoJoinSchema.safeParse(payload);
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    const { code, name, token } = parsed.data;
    const room = rooms.get(code);
    if (!room) {
      return respond(
        unoError(
          "NotFound",
          "No UNO room with that code. Check the code and try again.",
        ),
      );
    }
    if (socketRoom.has(socket.id)) leaveCurrent(socket, false);

    // Reclaim: a seat token always wins over taking a new seat.
    let reclaimed: number | null = null;
    if (token) {
      for (let index = 0; index < room.seats.length; index += 1) {
        const candidate = room.seats[index];
        if (!candidate.isBot && candidate.token === token) {
          reclaimed = index;
          break;
        }
      }
    }
    if (reclaimed !== null) {
      const seat = room.seats[reclaimed];
      seat.sockets.add(socket.id);
      rebalanceHost(room);
      attachMember(socket, room, {
        seat: reclaimed,
        name: seat.name,
        spectator: false,
      });
      // Let the joiner see who is already in voice (the room broadcast does
      // not carry voice state, so late joiners need this snapshot).
      socket.emit("uno:voice", { participants: voiceList(room) });
      commit(room);
      broadcastRoom(room);
      scheduleDriver(room);
      respond({
        ok: true,
        room: publicRoomFor(room, reclaimed),
        you: youFor(room, reclaimed),
        messages: [...room.messages],
      });
      return;
    }

    // New human player: only waiting rooms with a free seat accept one.
    if (room.status === "waiting" && room.seats.length < UNO_MAX_PLAYERS) {
      const newSeat: UnoSeatState = {
        name,
        isBot: false,
        botLevel: null,
        token: randomUUID(),
        sockets: new Set([socket.id]),
      };
      room.seats.push(newSeat);
      const seatIndex = room.seats.length - 1;
      rebalanceHost(room);
      attachMember(socket, room, {
        seat: seatIndex,
        name,
        spectator: false,
      });
      socket.emit("uno:voice", { participants: voiceList(room) });
      commit(room);
      broadcastRoom(room);
      scheduleDriver(room);
      respond({
        ok: true,
        room: publicRoomFor(room, seatIndex),
        you: youFor(room, seatIndex),
        messages: [...room.messages],
      });
      return;
    }

    // Everything else joins as a spectator (voice and chat still work).
    attachMember(socket, room, { seat: null, name, spectator: true });
    socket.emit("uno:voice", { participants: voiceList(room) });
    respond({
      ok: true,
      room: publicRoomFor(room, null),
      you: {
        token: "",
        seat: null,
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
    respond: Respond<{ room: PublicUnoRoom }>,
  ): UnoRoom | null {
    const room = roomOfSocket(socket.id);
    if (!room) {
      respond(unoError("NotInRoom", "Join a room first."));
      return null;
    }
    if (!isHostSocket(room, socket.id)) {
      respond(unoError("NotHost", "Only the host can do that."));
      return null;
    }
    return room;
  }

  /** Changing the roster after a finished game returns to the waiting room. */
  function reopenAfterFinish(room: UnoRoom): void {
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
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        unoError("InProgress", "Bots cannot be changed while a game is in progress."),
      );
    }
    const parsed = unoAddBotSchema.safeParse(payload ?? {});
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    const level = parsed.data.level ?? DEFAULT_BOT_LEVEL;
    if (room.seats.length >= UNO_MAX_PLAYERS) {
      return respond(
        unoError("RoomFull", "Every seat at this table is already taken (10 max)."),
      );
    }
    reopenAfterFinish(room);
    room.seats.push({
      name: uniqueBotName(room),
      isBot: true,
      botLevel: level,
      token: "",
      sockets: new Set(),
    });
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function handleUpdateBot(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        unoError("InProgress", "Bots cannot be changed while a game is in progress."),
      );
    }
    const parsed = unoUpdateBotSchema.safeParse(payload);
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    const seat = room.seats[parsed.data.seat];
    if (!seat || !seat.isBot) {
      return respond(unoError("NotFound", "That seat is not a bot."));
    }
    reopenAfterFinish(room);
    seat.botLevel = parsed.data.level;
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function handleRemoveSeat(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status === "playing") {
      return respond(
        unoError("InProgress", "Seats cannot be changed while a game is in progress."),
      );
    }
    const parsed = unoRemoveSeatSchema.safeParse(payload);
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    const index = parsed.data.seat;
    const seat = room.seats[index];
    if (!seat) {
      return respond(unoError("NotFound", "That seat does not exist."));
    }
    if (index === room.hostSeat) {
      return respond(unoError("HostSeat", "The host seat cannot be removed."));
    }
    if (!seat.isBot && seat.sockets.size > 0) {
      return respond(
        unoError("SeatOccupied", "That seat is still occupied by a connected player."),
      );
    }
    reopenAfterFinish(room);
    removeSeatAt(room, index);
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function startGame(
    room: UnoRoom,
    socket: Socket,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    if (room.seats.length < UNO_MIN_PLAYERS) {
      return respond(
        unoError(
          "NotEnoughPlayers",
          `UNO needs at least ${UNO_MIN_PLAYERS} players. Add a friend or a bot to start.`,
        ),
      );
    }
    clearBotTimer(room);
    const seed = Math.floor(rng() * 0x100000000) >>> 0;
    room.state = createUnoGame({ players: room.seats.length, seed });
    room.status = "playing";
    room.gameSeq += 1;
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function handleStart(
    socket: Socket,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "waiting") {
      return respond(unoError("InProgress", "The game has already started."));
    }
    startGame(room, socket, respond);
  }

  function handleRematch(
    socket: Socket,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "finished") {
      return respond(
        unoError("NotFinished", "A rematch can only start after a finished game."),
      );
    }
    startGame(room, socket, respond);
  }

  function handleReopen(
    socket: Socket,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const room = hostRoom(socket, respond);
    if (!room) return;
    if (room.status !== "finished") {
      return respond(
        unoError("NotFinished", "Only a finished game can be reopened."),
      );
    }
    reopenAfterFinish(room);
    commit(room);
    broadcastRoom(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function handleAction(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ room: PublicUnoRoom }>,
  ): void {
    const parsed = unoActionSchema.safeParse(payload);
    if (!parsed.success) return respond(unoError("Invalid", invalidMessage(parsed.error)));
    const room = roomOfSocket(socket.id);
    if (!room) return respond(unoError("NotInRoom", "Join a room first."));
    const seatIndex = seatForMember(room, socket.id);
    if (seatIndex === null) {
      return respond(unoError("NotSeated", "Spectators cannot play cards."));
    }
    if (room.status !== "playing" || !room.state) {
      return respond(unoError("NotPlaying", "The game has not started."));
    }
    if (room.state.phase === "finished" || room.state.winner !== null) {
      return respond(unoError("Finished", "The game is already over."));
    }
    try {
      room.state = applyUnoAction(
        room.state,
        toEngineAction(parsed.data.action, seatIndex),
      );
    } catch (error) {
      if (error instanceof UnoRuleError) {
        return respond(unoError(error.code, error.message));
      }
      throw error;
    }
    if (isUnoFinished(room.state)) {
      room.status = "finished";
      rebalanceHost(room);
    }
    commit(room);
    broadcastRoom(room);
    scheduleDriver(room);
    respond({ ok: true, room: roomForMember(socket, room) });
  }

  function handleChat(
    socket: Socket,
    payload: unknown,
    respond: Respond<{ message: UnoChatMessage }>,
  ): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(unoError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(unoError("NotInRoom", "Join a room first."));
    const parsed = unoChatSchema.safeParse(payload);
    if (!parsed.success) {
      return respond(unoError("InvalidChat", invalidMessage(parsed.error)));
    }
    const timestamp = now();
    if (timestamp - member.lastChatAt < CHAT_RATE_LIMIT_MS) {
      const error = {
        code: "ChatRateLimited",
        message: "You're sending messages too quickly. Give it a second.",
      };
      socket.emit("uno:chat-error", error);
      return respond(unoError(error.code, error.message));
    }
    member.lastChatAt = timestamp;
    const message: UnoChatMessage = {
      id: randomUUID(),
      from: { seat: member.seat, name: member.name },
      text: parsed.data.text,
      at: timestamp,
    };
    room.messages.push(message);
    if (room.messages.length > UNO_CHAT_HISTORY_LIMIT) {
      room.messages.splice(0, room.messages.length - UNO_CHAT_HISTORY_LIMIT);
    }
    ns.to(room.code).emit("uno:chat", message);
    respond({ ok: true, message });
  }

  // -------------------------------------------------------------------------
  // Voice signalling relay (WebRTC mesh, peer-to-peer media)
  // -------------------------------------------------------------------------

  function handleVoiceJoin(
    socket: Socket,
    respond: Respond<{ participants: UnoVoiceParticipant[] }>,
  ): void {
    const room = roomOfSocket(socket.id);
    if (!room) return respond(unoError("NotInRoom", "Join a room first."));
    const member = room.members.get(socket.id);
    if (!member) return respond(unoError("NotInRoom", "Join a room first."));
    const existing = room.voice.get(socket.id);
    if (existing) {
      existing.name = member.name;
      existing.seat = member.seat;
    } else {
      room.voice.set(socket.id, {
        socketId: socket.id,
        name: member.name,
        seat: member.seat,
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
    const parsed = unoVoiceStateSchema.safeParse(payload);
    if (!parsed.success) return;
    const entry = room.voice.get(socket.id);
    if (!entry || entry.muted === parsed.data.muted) return;
    entry.muted = parsed.data.muted;
    broadcastVoice(room);
  }

  function handleVoiceSignal(socket: Socket, payload: unknown): void {
    const room = roomOfSocket(socket.id);
    if (!room || !room.voice.has(socket.id)) return;
    const parsed = unoVoiceSignalSchema.safeParse(payload);
    if (!parsed.success) return;
    const { to, data } = parsed.data;
    if (to === socket.id) return;
    // Only relay between sockets that are currently in voice in the same room.
    if (!room.voice.has(to)) return;
    ns.to(to).emit("uno:voice-signal", {
      from: socket.id,
      data: data as UnoVoiceSignalData,
    });
  }

  // -------------------------------------------------------------------------
  // Socket wiring
  // -------------------------------------------------------------------------

  function safely(handler: () => void): void {
    try {
      handler();
    } catch (error) {
      console.error("[uno] event failed", error);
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
      console.error("[uno] handler failed", error);
      respond(
        unoError(
          "ServerError",
          "Something went wrong on the server. Please try again.",
        ),
      );
    }
  }

  ns.on("connection", (socket: Socket) => {
    socket.on("uno:create", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom; you: UnoYou; messages: UnoChatMessage[] }>(
        ack,
        (respond) => handleCreate(socket, payload, respond),
      );
    });
    socket.on("uno:join", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom; you: UnoYou; messages: UnoChatMessage[] }>(
        ack,
        (respond) => handleJoin(socket, payload, respond),
      );
    });
    socket.on("uno:leave", (ack: unknown) => {
      guard(ack, (respond) => handleLeave(socket, respond));
    });
    socket.on("uno:add-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleAddBot(socket, payload, respond),
      );
    });
    socket.on("uno:update-bot", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleUpdateBot(socket, payload, respond),
      );
    });
    socket.on("uno:remove-seat", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleRemoveSeat(socket, payload, respond),
      );
    });
    socket.on("uno:start", (ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleStart(socket, respond),
      );
    });
    socket.on("uno:rematch", (ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleRematch(socket, respond),
      );
    });
    socket.on("uno:reopen", (ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleReopen(socket, respond),
      );
    });
    socket.on("uno:action", (payload: unknown, ack: unknown) => {
      guard<{ room: PublicUnoRoom }>(ack, (respond) =>
        handleAction(socket, payload, respond),
      );
    });
    socket.on("uno:chat", (payload: unknown, ack: unknown) => {
      guard<{ message: UnoChatMessage }>(ack, (respond) =>
        handleChat(socket, payload, respond),
      );
    });
    socket.on("uno:voice-join", (ack: unknown) => {
      guard<{ participants: UnoVoiceParticipant[] }>(ack, (respond) =>
        handleVoiceJoin(socket, respond),
      );
    });
    socket.on("uno:voice-leave", (ack: unknown) => {
      guard(ack, (respond) => handleVoiceLeave(socket, respond));
    });
    socket.on("uno:voice-state", (payload: unknown) => {
      safely(() => handleVoiceState(socket, payload));
    });
    socket.on("uno:voice-signal", (payload: unknown) => {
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

/**
 * ChessVerse realtime server (Phase 5, D12).
 *
 * A standalone Node process (`npm run socket`) that owns **every mutation**
 * of a multiplayer game after it has been created over REST — the single
 * writer rule. REST can create and read, never write, so the two can never
 * race for a position.
 *
 * Rules this file enforces:
 *
 * - **Never trust the client position.** A game is always rebuilt by
 *   replaying the stored SANs through chess.js (`loadFromDoc`); a client
 *   move is only a request (`seq`, `from`, `to`, `promotion`), and chess.js
 *   decides legality.
 * - **Handshake authorization** — a signed-in player or guest host proves
 *   identity with a short-lived signed socket ticket issued by the web app
 *   (works across domains, e.g. Hostinger web + Render socket), or with the
 *   Auth.js JWT / anonymous owner cookie when the two share a domain; a guest
 *   proves it with the raw invite token (only its SHA-256 exists server-side).
 *   Everyone else is refused before joining the room.
 * - **Persist before broadcast** — clients only ever see state that is
 *   already durable, so a crash cannot roll a player back.
 * - **Per-room promise queue** — all mutations of one room run serially,
 *   including the timeout sweep, so no two writers can interleave.
 *
 * Imports stay free of `next/headers` / Auth.js request helpers: this
 * process is not a Next.js runtime.
 */

import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server, type Socket } from "socket.io";
import { decode } from "next-auth/jwt";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { MultiplayerGame } from "@/models/MultiplayerGame";
import type { MultiplayerGameDocument } from "@/models/MultiplayerGame";
import {
  guestIdFromToken,
  hashInviteToken,
} from "@/lib/api/multiplayer";
import { verifySocketTicket } from "@/lib/multiplayer/socketTicket";
import {
  colorLabel,
  openSeatColor,
  oppositeColor,
} from "@/lib/multiplayer/sides";
import {
  CHAT_HISTORY_LIMIT,
  CHAT_RATE_LIMIT_MS,
  type ChatErrorPayload,
  type ChatMessage,
  type TakebackCancelReason,
  type TakebackEvent,
} from "@/lib/multiplayer/protocol";
import {
  applyTakeback,
  applyMove,
  finishByResignation,
  finishFromChess,
  finishOnTime,
  loadFromDoc,
  takebackPliesFor,
  tickClock,
  toPublicState,
  type LiveGame,
  type MoveColor,
} from "@/lib/multiplayer/gameState";
import {
  chatMessageSchema,
  displayNameSchema,
  evalConsentSchema,
  movePayloadSchema,
  takebackResponseSchema,
} from "@/lib/validation/multiplayer";
import { attachLudo } from "./ludo";
import { attachCheckers } from "./checkers";
import { attachUno } from "./uno";
import { attachDoodleRush } from "./doodlerush";
import { attachSnake } from "./snake";
import { DoodleRushGameHistory } from "@/models/DoodleRushGameHistory";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Managed hosts (Railway/Render/Fly) inject PORT; local dev uses SOCKET_PORT.
const PORT = Number(process.env.PORT ?? process.env.SOCKET_PORT ?? 3001);
const AUTH_SECRET = process.env.AUTH_SECRET;
/** Browser origin allowed to connect (the public web deployment). */
const ORIGIN = (process.env.AUTH_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  "",
);
/** Empty-room grace period before an unfinished game is evicted from RAM. */
const EVICT_AFTER_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 250;

const SESSION_COOKIE_NAMES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
] as const;

/**
 * Anonymous owner cookie (must match `OWNER_COOKIE` in `src/lib/owner.ts`).
 * A guest who creates a room before signing in is its host by this id, so
 * the socket server has to recognise it as an identity too.
 */
const OWNER_COOKIE = "chessverse_owner";
const OWNER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// In-memory room registry
// ---------------------------------------------------------------------------

interface PendingTakeback {
  requester: MoveColor;
  plies: number;
}

interface Room {
  live: LiveGame;
  /** Sockets currently seated per colour (a colour may have several tabs). */
  seated: Record<MoveColor, Set<string>>;
  /** Total sockets in the room, spectators included. */
  socketCount: number;
  /** Epoch ms when the room became empty; null while someone is present. */
  emptySince: number | null;
  /** At most one pending takeback request per room (runtime only). */
  takeback: PendingTakeback | null;
  /** Ephemeral chat history, last CHAT_HISTORY_LIMIT messages (runtime only). */
  chat: ChatMessage[];
}

const rooms = new Map<string, Room>();

/**
 * Mutation queues keyed by room id, deliberately **independent** of `rooms`:
 * two sockets racing to create the same not-yet-loaded room must still
 * serialise, which a queue hanging off the room object could not guarantee.
 */
const queues = new Map<string, Promise<void>>();

/** Serialise every mutation of one room through a promise chain. */
function enqueue<T>(roomId: string, task: () => Promise<T>): Promise<T> {
  const tail = queues.get(roomId) ?? Promise.resolve();
  const run = tail.then(task, task);
  queues.set(
    roomId,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

// ---------------------------------------------------------------------------
// Persistence + broadcast
// ---------------------------------------------------------------------------

async function persist(live: LiveGame): Promise<void> {
  await MultiplayerGame.updateOne(
    { roomId: live.roomId },
    {
      $set: {
        currentFen: live.chess.fen(),
        pgn: live.chess.pgn(),
        moves: live.moves,
        clockState: live.clock,
        status: live.status,
        moveSequence: live.moveSequence,
        liveEvaluationConsent: live.liveEvaluationConsent,
        ...(live.result !== undefined ? { result: live.result } : {}),
        ...(live.finishedAt !== undefined ? { finishedAt: live.finishedAt } : {}),
      },
    },
  );
}

function broadcast(room: Room, io: Server): void {
  io.to(room.live.roomId).emit("game:state", toPublicState(room.live));
}

/** Send an honest error *including* the authoritative state (client rollback). */
function reject(socket: Socket, room: Room | undefined, message: string, code: string): void {
  socket.emit("game:error", {
    code,
    message,
    state: room ? toPublicState(room.live) : null,
  });
}

/** `game:takeback` goes to everyone in the room (players and spectators). */
function emitTakeback(room: Room, io: Server, event: TakebackEvent): void {
  io.to(room.live.roomId).emit("game:takeback", event);
}

/**
 * Drop a pending takeback request and tell the room why it went away.
 * Returns false when there was nothing pending.
 */
function clearTakeback(
  room: Room,
  io: Server,
  reason: TakebackCancelReason,
): boolean {
  const pending = room.takeback;
  if (!pending) return false;
  room.takeback = null;
  emitTakeback(room, io, {
    status: "cancelled",
    requester: pending.requester,
    plies: pending.plies,
    reason,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Handshake
// ---------------------------------------------------------------------------

interface Handshake {
  roomId: string;
  inviteToken: string | null;
  userId: string | null;
  userName: string | null;
}

function readSessionCookie(header: string | undefined): {
  name: string;
  value: string;
} | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if ((SESSION_COOKIE_NAMES as readonly string[]).includes(name)) {
      return { name, value: part.slice(index + 1).trim() };
    }
  }
  return null;
}

/**
 * Resolve the connecting identity, in order of preference:
 *
 * 1. A signed socket ticket from the web app (cross-domain deployments such
 *    as Hostinger + Render, where the web app's cookies are never sent here).
 * 2. The Auth.js JWT cookie (same-domain deployments).
 * 3. The anonymous owner cookie for a guest who created the room before
 *    signing in (same-domain deployments).
 * 4. The raw invite token, which alone authorizes the guest seat.
 *
 * Returns null when none of them proves anything.
 */
async function identify(
  socket: Socket,
  roomId: string,
): Promise<{ userId: string | null; userName: string | null; inviteToken: string | null } | null> {
  const auth = socket.handshake.auth as Record<string, unknown>;
  const rawToken = typeof auth.inviteToken === "string" ? auth.inviteToken : null;
  const inviteToken =
    rawToken && /^[0-9a-f]{64}$/i.test(rawToken) ? rawToken.toLowerCase() : null;

  let userId: string | null = null;
  let userName: string | null = null;

  const ticket = typeof auth.ticket === "string" ? auth.ticket : null;
  if (ticket && AUTH_SECRET) {
    const proven = await verifySocketTicket({
      token: ticket,
      secret: AUTH_SECRET,
      roomId,
    });
    if (proven) {
      userId = proven.userId;
      userName = proven.userName;
    }
  }

  const cookieHeader = socket.handshake.headers.cookie;
  const cookie = userId ? null : readSessionCookie(cookieHeader);
  if (cookie && AUTH_SECRET) {
    try {
      const payload = await decode({
        token: cookie.value,
        secret: AUTH_SECRET,
        salt: cookie.name,
      });
      if (payload && typeof payload.sub === "string") {
        userId = payload.sub;
        userName =
          typeof payload.name === "string" ? payload.name : null;
      }
    } catch {
      // Expired or foreign cookie: fall through to the anonymous paths.
    }
  }

  // Not signed in (or an expired session): a guest host is still the owner
  // of the room it created through the anonymous owner cookie.
  if (!userId && cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const index = part.indexOf("=");
      if (index < 0) continue;
      if (part.slice(0, index).trim() !== OWNER_COOKIE) continue;
      const ownerId = part.slice(index + 1).trim();
      if (OWNER_ID_PATTERN.test(ownerId)) userId = ownerId;
      break;
    }
  }

  if (!userId && !inviteToken) return null;
  return { userId, userName, inviteToken };
}

/**
 * Seat colour for this identity in this document, or null (spectator).
 *
 * The host may have created the room as White or Black (D23), so identity is
 * matched against the actual player slots first. `hostId` remains a fallback
 * for the creator; the invite link seats its holder as the guest (whichever
 * colour is left once they have joined).
 */
function seatColor(
  doc: MultiplayerGameDocument,
  userId: string | null,
  inviteToken: string | null,
): MoveColor | null {
  if (userId) {
    if (doc.whitePlayer && userId === doc.whitePlayer.id) return "w";
    if (doc.blackPlayer && userId === doc.blackPlayer.id) return "b";
    if (userId === doc.hostId) {
      // Defensive fallback: the host always owns exactly one seat.
      return doc.whitePlayer ? "w" : "b";
    }
    // Otherwise fall through: a holder of the invite token may still be the
    // guest, e.g. a browser that has an owner cookie and opened the link.
  }
  if (!inviteToken) return null;
  const guestId = guestIdFromToken(inviteToken);
  if (doc.whitePlayer && doc.whitePlayer.id === guestId) return "w";
  if (doc.blackPlayer && doc.blackPlayer.id === guestId) return "b";
  return null;
}

// ---------------------------------------------------------------------------
// Event handlers (all run inside the room queue)
//
// Each handler calls `enqueue` itself and is invoked from a socket event,
// never from within a queued task — a handler that ran inside the queue and
// enqueued again would wait on its own tail and deadlock the room.
// ---------------------------------------------------------------------------

function handleMove(socket: Socket, room: Room, io: Server, payload: unknown): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    const parsed = movePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      reject(socket, room, "That move request is malformed.", "InvalidMove");
      return;
    }
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators cannot move.", "NotSeated");
      return;
    }
    if (live.status !== "active") {
      reject(socket, room, "This game is not accepting moves.", "NotActive");
      return;
    }
    if (live.chess.turn() !== color) {
      reject(socket, room, "It is not your turn.", "NotYourTurn");
      return;
    }
    // Stale or duplicated move: the client is behind (or replaying).
    if (parsed.data.seq !== live.moveSequence) {
      reject(
        socket,
        room,
        "Your board is out of sync — the position was refreshed.",
        "StaleSequence",
      );
      return;
    }

    const now = Date.now();
    // Flag the mover if their clock already hit zero before this move.
    if (tickClock(live, now)) {
      const flagged = live.clock.activeColor ?? color;
      finishOnTime(live, flagged, now);
      await persist(live);
      broadcast(room, io);
      clearTakeback(room, io, "timeout");
      return;
    }

    try {
      applyMove(
        live,
        color,
        parsed.data.from,
        parsed.data.to,
        parsed.data.promotion,
        now,
      );
    } catch {
      // chess.js rejected it — no position changed, nothing persisted.
      reject(socket, room, "That move is not legal in this position.", "IllegalMove");
      return;
    }

    const gameOver = live.chess.isGameOver();
    if (gameOver) {
      finishFromChess(live, now);
    }
    await persist(live);
    broadcast(room, io);
    // A move answers any pending takeback by making it moot.
    clearTakeback(room, io, gameOver ? "finished" : "moved");
  });
}

function handleResign(socket: Socket, room: Room, io: Server): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators cannot resign.", "NotSeated");
      return;
    }
    if (live.status !== "active") {
      reject(socket, room, "This game is already over.", "NotActive");
      return;
    }
    finishByResignation(live, color, Date.now());
    await persist(live);
    broadcast(room, io);
    clearTakeback(room, io, "finished");
  });
}

function handleEvalConsent(socket: Socket, room: Room, io: Server, payload: unknown): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators have no evaluation to share.", "NotSeated");
      return;
    }
    const parsed = evalConsentSchema.safeParse(payload);
    if (!parsed.success) {
      reject(socket, room, "That preference is malformed.", "InvalidPayload");
      return;
    }
    live.liveEvaluationConsent[color] = parsed.data.enabled;
    await persist(live);
    broadcast(room, io);
  });
}

function handleTakebackRequest(
  socket: Socket,
  room: Room,
  io: Server,
): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators cannot request a takeback.", "NotSeated");
      return;
    }
    if (live.status !== "active") {
      reject(
        socket,
        room,
        "Takebacks are only available while the game is live.",
        "NotActive",
      );
      return;
    }
    if (room.takeback) {
      reject(
        socket,
        room,
        "A takeback request is already waiting for an answer.",
        "TakebackPending",
      );
      return;
    }
    const plies = takebackPliesFor(live, color);
    if (plies === null) {
      reject(
        socket,
        room,
        "There are not enough moves to take back yet.",
        "NoTakeback",
      );
      return;
    }
    room.takeback = { requester: color, plies };
    emitTakeback(room, io, { status: "requested", requester: color, plies });
  });
}

function handleTakebackResponse(
  socket: Socket,
  room: Room,
  io: Server,
  payload: unknown,
): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    const parsed = takebackResponseSchema.safeParse(payload);
    if (!parsed.success) {
      reject(socket, room, "That takeback answer is malformed.", "InvalidTakeback");
      return;
    }
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators cannot answer takeback requests.", "NotSeated");
      return;
    }
    if (live.status !== "active") {
      reject(socket, room, "This game is already over.", "NotActive");
      return;
    }
    const pending = room.takeback;
    if (!pending) {
      reject(socket, room, "There is no takeback request to answer.", "NoTakebackPending");
      return;
    }
    if (pending.requester === color) {
      reject(
        socket,
        room,
        "Wait for your opponent to answer your own request.",
        "OwnTakebackRequest",
      );
      return;
    }

    if (!parsed.data.accept) {
      room.takeback = null;
      emitTakeback(room, io, {
        status: "declined",
        requester: pending.requester,
        plies: pending.plies,
      });
      return;
    }

    const now = Date.now();
    // The clock keeps running while the request is pending. Settle it first:
    // if anyone's flag fell, the game is over and no takeback can happen.
    if (tickClock(live, now)) {
      const flagged = live.clock.activeColor ?? color;
      finishOnTime(live, flagged, now);
      room.takeback = null;
      await persist(live);
      broadcast(room, io);
      emitTakeback(room, io, {
        status: "cancelled",
        requester: pending.requester,
        plies: pending.plies,
        reason: "timeout",
      });
      reject(socket, room, "The clock ran out before the takeback was accepted.", "Flagged");
      return;
    }

    const plies = applyTakeback(live, pending.requester, now);
    room.takeback = null;
    if (plies === null) {
      reject(socket, room, "That takeback is no longer possible.", "NoTakeback");
      return;
    }
    await persist(live);
    broadcast(room, io);
    emitTakeback(room, io, {
      status: "accepted",
      requester: pending.requester,
      plies,
    });
  });
}

function handleTakebackCancel(
  socket: Socket,
  room: Room,
  io: Server,
): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const color = socket.data.color as MoveColor | null;
    if (!color) {
      reject(socket, room, "Spectators cannot cancel takeback requests.", "NotSeated");
      return;
    }
    const pending = room.takeback;
    if (!pending) {
      reject(socket, room, "There is no takeback request to cancel.", "NoTakebackPending");
      return;
    }
    if (pending.requester !== color) {
      reject(
        socket,
        room,
        "Only the player who requested the takeback can cancel it.",
        "NotYourTakeback",
      );
      return;
    }
    room.takeback = null;
    emitTakeback(room, io, {
      status: "cancelled",
      requester: pending.requester,
      plies: pending.plies,
      reason: "cancelled",
    });
  });
}

function chatError(socket: Socket, payload: ChatErrorPayload): void {
  socket.emit("game:chat-error", payload);
}

function handleChat(
  socket: Socket,
  room: Room,
  io: Server,
  payload: unknown,
): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const parsed = chatMessageSchema.safeParse(payload);
    if (!parsed.success) {
      chatError(socket, {
        code: "InvalidChat",
        message: parsed.error.issues[0]?.message ?? "That message is not valid.",
      });
      return;
    }

    const now = Date.now();
    const lastAt =
      typeof socket.data.lastChatAt === "number" ? socket.data.lastChatAt : 0;
    if (now - lastAt < CHAT_RATE_LIMIT_MS) {
      chatError(socket, {
        code: "ChatRateLimited",
        message: "You are sending messages too quickly — slow down a moment.",
      });
      return;
    }
    socket.data.lastChatAt = now;

    const live = room.live;
    const color = (socket.data.color as MoveColor | null) ?? null;
    const handshake = socket.data.handshake as Handshake | undefined;
    const seatedName =
      color === "w"
        ? (live.whiteName ?? "Guest")
        : color === "b"
          ? (live.blackName ?? "Guest")
          : null;
    const name = (seatedName ?? handshake?.userName?.trim() ?? "") || "Guest";

    const message: ChatMessage = {
      id: randomUUID(),
      from: { color, name: name.slice(0, 32) },
      text: parsed.data.text,
      at: now,
    };
    room.chat.push(message);
    if (room.chat.length > CHAT_HISTORY_LIMIT) {
      room.chat.splice(0, room.chat.length - CHAT_HISTORY_LIMIT);
    }
    io.to(live.roomId).emit("game:chat", message);
  });
}

function handleJoin(
  socket: Socket,
  room: Room,
  io: Server,
  handshake: Handshake,
  displayName: string | null,
): Promise<void> {
  return enqueue(room.live.roomId, async () => {
    const live = room.live;
    if (live.status !== "waiting") {
      reject(socket, room, "This game has already started.", "NotWaiting");
      return;
    }
    const openColor = openSeatColor(
      live.whiteName !== null,
      live.blackName !== null,
    );
    if (!openColor) {
      reject(socket, room, "Both seats are already taken.", "SeatTaken");
      return;
    }

    const guestId =
      handshake.userId ??
      (handshake.inviteToken ? guestIdFromToken(handshake.inviteToken) : null);
    if (!guestId) {
      reject(socket, room, "Join through the invite link first.", "NoIdentity");
      return;
    }
    if (guestId === live.hostId) {
      reject(
        socket,
        room,
        `You are already seated as ${colorLabel(oppositeColor(openColor))}.`,
        "AlreadySeated",
      );
      return;
    }

    let name: string;
    if (displayName !== null) {
      const parsedName = displayNameSchema.safeParse(displayName);
      if (!parsedName.success) {
        reject(socket, room, "That display name is not acceptable.", "InvalidName");
        return;
      }
      name = parsedName.data;
    } else {
      name = (handshake.userName ?? "Guest").slice(0, 32);
    }
    if (openColor === "w") live.whiteName = name;
    else live.blackName = name;
    live.status = "active";
    // The clock starts with White the moment the game becomes live — even
    // when White is the joining guest — so whoever plays White moves first.
    // Unlimited games keep activeColor null and never tick.
    if (live.clock.activeColor === null && live.clock.startedAt === null) {
      if (live.clock.whiteMs > 0 || live.clock.blackMs > 0) {
        live.clock.activeColor = "w";
        live.clock.startedAt = Date.now();
      }
    }

    await MultiplayerGame.updateOne(
      { roomId: live.roomId },
      {
        $set: {
          ...(openColor === "w"
            ? { whitePlayer: { id: guestId, name } }
            : { blackPlayer: { id: guestId, name } }),
          guestName: name,
          status: live.status,
          clockState: live.clock,
        },
      },
    );

    // Seat this socket in the open colour right away (it may be the only one).
    if (!socket.data.color) {
      socket.data.color = openColor;
      room.seated[openColor].add(socket.id);
      live.connected[openColor] = true;
      /*
       * The client's identity came from setup, when this socket was still
       * a spectator — without a fresh `game:you` it would keep rendering
       * "Watching" and a read-only board after taking the seat.
       */
      socket.emit("game:you", {
        roomId: live.roomId,
        color: openColor,
        displayName: name,
        spectator: false,
      });
    }

    broadcast(room, io);
  });
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  if (!isDatabaseConfigured()) {
    console.error(
      "[socket] MONGODB_URI is not set — the realtime server cannot start. Set it in the environment (or .env.local locally).",
    );
    process.exit(1);
  }
  if (!AUTH_SECRET) {
    console.error(
      "[socket] AUTH_SECRET is not set — socket tickets and sessions cannot be verified. Set it in the environment (or .env.local locally).",
    );
    process.exit(1);
  }

  await connectDB();

  // A tiny health endpoint for hosts (Render) that probe HTTP on the service
  // port; Socket.IO intercepts `/socket.io/` before this handler.
  const httpServer = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/healthz")) {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ ok: true, service: "hak-socket" }));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Not found" }));
  });
  const io = new Server(httpServer, {
    cors: { origin: ORIGIN, credentials: true },
  });

  // Ludo lives on its own `/ludo` namespace (D22): ephemeral in-memory rooms
  // with no database or account dependency, sharing this process and CORS
  // configuration with the chess realtime namespace.
  attachLudo(io);
  // Checkers follows the same pattern on its own `/checkers` namespace:
  // ephemeral rooms, server-validated moves and optional WebRTC voice.
  attachCheckers(io);
  // UNO runs on `/uno`: 2-10 seats (humans and bots), per-viewer redacted
  // hands, server-authoritative rules, ephemeral chat and WebRTC voice relay.
  attachUno(io);
  // Snakes & Ladders runs on `/snake`: 2-4 seats (humans and bots), a single
  // roll command, server-owned dice, ephemeral chat and WebRTC voice relay.
  attachSnake(io);
  // DoodleRush runs on `/doodlerush` (D29): private invite rooms for 2-10
  // real players, server-authoritative guessing/scoring/timers and stroke
  // sync. Finished matches are mirrored to Mongo when a database is set.
  attachDoodleRush(io, {
    onMatchFinished: async (record) => {
      if (!isDatabaseConfigured()) return;
      try {
        await connectDB();
        await DoodleRushGameHistory.updateOne(
          { gameId: record.gameId },
          { $setOnInsert: record },
          { upsert: true },
        );
      } catch (error) {
        console.error("[doodlerush] Could not persist match history", error);
      }
    },
  });

  io.on("connection", (socket) => {
    const auth = socket.handshake.auth as Record<string, unknown>;
    const roomId = typeof auth.roomId === "string" ? auth.roomId : "";
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        roomId,
      )
    ) {
      socket.emit("game:error", {
        code: "InvalidRoom",
        message: "Invalid room id.",
        state: null,
      });
      socket.disconnect(true);
      return;
    }

    /*
     * Every client -> server listener is registered synchronously, before any
     * `await`, and setup is enqueued in that same tick — so setup is always
     * the first task of the room. `socket.data.joined` is set only at the
     * very end of a successful setup (and nothing async follows it), so
     * checking it here is exactly "setup finished": events that arrive
     * earlier are ignored rather than half-processed, which is why the
     * client must act on `game:you` — the ready signal — and not before.
     *
     * Handlers below enqueue themselves; `dispatch` must not, or a task
     * would re-enter the queue it is already running in and deadlock the
     * room.
     */
    const dispatch = (task: (room: Room) => Promise<void>): void => {
      if (!socket.data.joined) return;
      const current = rooms.get(roomId);
      if (!current) return;
      void task(current).catch((error) =>
        console.error("[socket] event handler failed", error),
      );
    };

    /**
     * Same guard, but executed *inside* the room queue — for work that must
     * serialise with moves (a socket can die while setup is still pending,
     * and only running afterwards lets the task see `joined` truthfully:
     * decrementing a count this socket never incremented would evict a room
     * other players are sitting in).
     */
    const queued = (task: (room: Room) => Promise<void>): void => {
      void enqueue(roomId, async () => {
        if (!socket.data.joined) return;
        const current = rooms.get(roomId);
        if (!current) return;
        await task(current);
      }).catch((error) => console.error("[socket] queued task failed", error));
    };

    socket.on("disconnect", () => {
      queued(async (current) => {
        const color = socket.data.color as MoveColor | null;
        if (color) {
          current.seated[color].delete(socket.id);
          current.live.connected[color] = current.seated[color].size > 0;
        }
        current.socketCount = Math.max(0, current.socketCount - 1);
        if (current.socketCount === 0) {
          current.emptySince = Date.now();
          // Persist the exact clock the next reader will resume from.
          await persist(current.live);
        }
        broadcast(current, io);
        // A seated side going fully offline leaves a pending takeback
        // unanswerable; withdraw it instead of letting it linger.
        if (color && current.seated[color].size === 0) {
          clearTakeback(current, io, "disconnected");
        }
      });
    });

    socket.on("game:join", (payload: unknown) => {
      const displayName =
        payload && typeof payload === "object" && "displayName" in payload
          ? String((payload as { displayName: unknown }).displayName)
          : null;
      dispatch((current) =>
        handleJoin(
          socket,
          current,
          io,
          socket.data.handshake as Handshake,
          displayName,
        ),
      );
    });

    socket.on("game:move", (payload: unknown) => {
      dispatch((current) => handleMove(socket, current, io, payload));
    });

    socket.on("game:resign", () => {
      dispatch((current) => handleResign(socket, current, io));
    });

    socket.on("game:eval-consent", (payload: unknown) => {
      dispatch((current) => handleEvalConsent(socket, current, io, payload));
    });

    socket.on("game:takeback-request", () => {
      dispatch((current) => handleTakebackRequest(socket, current, io));
    });

    socket.on("game:takeback-response", (payload: unknown) => {
      dispatch((current) => handleTakebackResponse(socket, current, io, payload));
    });

    socket.on("game:takeback-cancel", () => {
      dispatch((current) => handleTakebackCancel(socket, current, io));
    });

    socket.on("game:chat", (payload: unknown) => {
      dispatch((current) => handleChat(socket, current, io, payload));
    });

    socket.on("game:sync", () => {
      queued(async (current) => {
        socket.emit("game:state", toPublicState(current.live));
      });
    });

    void enqueue(roomId, async () => {
      let identity: Awaited<ReturnType<typeof identify>>;
      try {
        identity = await identify(socket, roomId);
      } catch (error) {
        console.error("[socket] identity check failed", error);
        identity = null;
      }
      if (!identity) {
        socket.emit("game:error", {
          code: "Unauthorized",
          message: "Sign in, or open this room through its invite link.",
          state: null,
        });
        socket.disconnect(true);
        return;
      }

      const handshake: Handshake = { roomId, ...identity };
      socket.data.handshake = handshake;

      const doc = await MultiplayerGame.findOne({ roomId }).lean();
      if (!doc) {
        socket.emit("game:error", {
          code: "NotFound",
          message: "This game does not exist.",
          state: null,
        });
        socket.disconnect(true);
        return;
      }
      const asDoc = doc as unknown as MultiplayerGameDocument;

      const authorized =
        (handshake.userId !== null &&
          (handshake.userId === asDoc.hostId ||
            (asDoc.whitePlayer !== null &&
              handshake.userId === asDoc.whitePlayer.id) ||
            (asDoc.blackPlayer !== null &&
              handshake.userId === asDoc.blackPlayer.id))) ||
        (handshake.inviteToken !== null &&
          hashInviteToken(handshake.inviteToken) ===
            asDoc.invitationTokenHash);
      if (!authorized) {
        socket.emit("game:error", {
          code: "Unauthorized",
          message: "You do not have access to this game.",
          state: null,
        });
        socket.disconnect(true);
        return;
      }

      let existing = rooms.get(roomId);
      if (!existing) {
        existing = {
          live: loadFromDoc(asDoc),
          seated: { w: new Set(), b: new Set() },
          socketCount: 0,
          emptySince: null,
          takeback: null,
          chat: [],
        };
        rooms.set(roomId, existing);
      }

      const color = seatColor(asDoc, handshake.userId, handshake.inviteToken);
      socket.data.color = color;
      socket.data.joined = true;
      socket.join(roomId);

      existing.socketCount += 1;
      existing.emptySince = null;
      if (color) {
        existing.seated[color].add(socket.id);
        existing.live.connected[color] = true;
      }

      /*
       * First client-bound events. Sent from the end of setup, by which
       * point every listener above is registered — so a client reacting to
       * `game:you` (e.g. joining or moving) always reaches a server that is
       * listening. These two events are therefore the client's "ready" signal.
       */
      socket.emit("game:you", {
        roomId,
        color,
        displayName:
          color === "w"
            ? existing.live.whiteName
            : color === "b"
              ? existing.live.blackName
              : null,
        spectator: color === null,
      });
      socket.emit("game:state", toPublicState(existing.live));
      // Chat is memory-only: a new socket replays what this room has seen
      // since it loaded, and nothing survives an eviction or restart.
      socket.emit("game:chat-history", existing.chat);
      if (existing.takeback) {
        socket.emit("game:takeback", {
          status: "requested",
          requester: existing.takeback.requester,
          plies: existing.takeback.plies,
        } satisfies TakebackEvent);
      }
      /*
       * A seated socket coming online must reach the other side too:
       * disconnects are broadcast (so the opponent sees the drop), so
       * reconnects must be as well — otherwise a guest's reload would
       * leave the host staring at "disconnected" until the next move.
       * `socket.to()` skips the sender, which already has this state.
       */
      if (color !== null) {
        socket.to(roomId).emit("game:state", toPublicState(existing.live));
      }
    }).catch((error) => {
      console.error("[socket] connection setup failed", error);
      socket.emit("game:error", {
        code: "ServerError",
        message: "The game could not be loaded.",
        state: null,
      });
      socket.disconnect(true);
    });
  });

  /**
   * Timeout sweep: flag sides whose clock hit zero, and evict rooms nobody
   * is watching. Runs through the same per-room queue as moves, so a flag
   * can never interleave with a move claiming the same millisecond.
   */
  setInterval(() => {
    const now = Date.now();
    for (const [roomId, room] of rooms) {
      const live = room.live;
      const needsTick =
        live.status === "active" && live.clock.activeColor !== null;
      const needsEvict =
        room.socketCount === 0 &&
        (live.status !== "active" ||
          (room.emptySince !== null && now - room.emptySince > EVICT_AFTER_MS));
      if (!needsTick && !needsEvict) continue;

      void enqueue(roomId, async () => {
        const current = rooms.get(roomId);
        if (!current) return;
        const currentLive = current.live;
        const active = currentLive.clock.activeColor;

        if (
          currentLive.status === "active" &&
          active !== null &&
          tickClock(currentLive, now)
        ) {
          finishOnTime(currentLive, active, now);
          await persist(currentLive);
          broadcast(current, io);
          clearTakeback(current, io, "timeout");
        }

        if (current.socketCount === 0) {
          const expired =
            currentLive.status !== "active" ||
            (current.emptySince !== null && now - current.emptySince > EVICT_AFTER_MS);
          if (expired) {
            await persist(currentLive);
            rooms.delete(roomId);
            queues.delete(roomId);
          }
        }
      }).catch((error) => console.error("[socket] sweep failed", error));
    }
  }, SWEEP_INTERVAL_MS);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(
      `[socket] HAK realtime server listening on :${PORT} (origin ${ORIGIN})`,
    );
  });
}

main().catch((error) => {
  console.error("[socket] fatal startup error", error);
  process.exit(1);
});

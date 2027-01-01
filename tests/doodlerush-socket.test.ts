/**
 * DoodleRush realtime protocol integration tests (D29).
 *
 * Boots a real Socket.IO server with the `/doodlerush` namespace on an
 * ephemeral port and drives it through real `socket.io-client` sockets — no
 * transport mocks. The clock is injectable and advanced explicitly, with
 * `tick()` standing in for the sweep interval.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as HttpServer } from "node:http";
import { Server, type Server as IoServer } from "socket.io";
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import {
  attachDoodleRush,
  type DoodleRushServerHandle,
  type DoodleRushServerOptions,
} from "../server/doodlerush";
import type {
  DoodleAck,
  DoodleChatAck,
  DoodleDrawBeginAck,
  DoodleDrawBeginBroadcast,
  DoodleDrawEndAck,
  DoodleDrawEndBroadcast,
  DoodleDrawPointsAck,
  DoodleDrawPointsBroadcast,
  DoodleDrawSyncBroadcast,
  DoodleGuessResult,
  DoodleJoinAck,
  DoodleRoomAck,
} from "@/lib/doodlerush/protocol";
import {
  DOODLE_MAX_PLAYERS,
  type DoodleChatMessage as DoodleChatMessageView,
  type DoodleDrawingSnapshot as DoodleDrawingSnapshotView,
  type DoodlePreview,
  type DoodleRoomView,
} from "@/lib/doodlerush/types";
import { guessPoints } from "@/lib/doodlerush/scoring";

const WORD_CHOICE_MS = 5_000;
const TURN_RESULTS_MS = 4_000;
const DRAWER_GRACE_MS = 12_000;
const HOST_GRACE_MS = 30_000;
const EMPTY_TTL_MS = 180_000;
const BASE_TIME = 1_700_000_000_000;

type JoinAck = DoodleAck<DoodleJoinAck>;
type RoomAck = DoodleAck<DoodleRoomAck>;
type GuessAck = DoodleAck<DoodleGuessResult>;
type ChatAck = DoodleAck<DoodleChatAck>;
type SnapshotAck = DoodleAck<{ drawing: DoodleDrawingSnapshotView }>;
type PreviewAck = DoodleAck<{ preview: DoodlePreview }>;

interface TestContext {
  httpServer: HttpServer;
  io: IoServer;
  doodle: DoodleRushServerHandle;
  url: string;
  clock: { now: number };
  clients: TestClient[];
  history: Array<Record<string, unknown>>;
  advance: (ms: number) => void;
  tick: () => void;
  connect: () => Promise<TestClient>;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class TestClient {
  readonly socket: ClientSocket;
  latestRoom: DoodleRoomView | null = null;
  readonly roomHistory: DoodleRoomView[] = [];
  readonly chats: DoodleChatMessageView[] = [];
  chatResets = 0;
  readonly drawBegins: DoodleDrawBeginBroadcast[] = [];
  readonly drawPoints: DoodleDrawPointsBroadcast[] = [];
  readonly drawEnds: DoodleDrawEndBroadcast[] = [];
  readonly drawSyncs: DoodleDrawingSnapshotView[] = [];
  kickedReason: string | null = null;
  closedReason: string | null = null;
  readonly errors: Array<{ code: string; message: string }> = [];

  constructor(socket: ClientSocket) {
    this.socket = socket;
    socket.on("doodle:room", (room: DoodleRoomView) => this.applyRoom(room));
    socket.on("doodle:chat", (message: { id: string; kind: DoodleChatMessageView["kind"]; at: number; text: string }) => {
      this.chats.push(message as DoodleChatMessageView);
    });
    socket.on("doodle:chat-reset", () => {
      this.chatResets += 1;
      this.chats.length = 0;
    });
    socket.on("doodle:draw-begin", (payload: DoodleDrawBeginBroadcast) => {
      this.drawBegins.push(payload);
    });
    socket.on("doodle:draw-points", (payload: DoodleDrawPointsBroadcast) => {
      this.drawPoints.push(payload);
    });
    socket.on("doodle:draw-end", (payload: DoodleDrawEndBroadcast) => {
      this.drawEnds.push(payload);
    });
    socket.on("doodle:draw-sync", (payload: DoodleDrawSyncBroadcast) => {
      this.drawSyncs.push(payload.drawing);
    });
    socket.on("doodle:kicked", (payload: { reason: string }) => {
      this.kickedReason = payload.reason;
    });
    socket.on("doodle:closed", (payload: { reason: string }) => {
      this.closedReason = payload.reason;
    });
    socket.on("doodle:error", (payload: { code: string; message: string }) => {
      this.errors.push(payload);
    });
  }

  applyRoom(room: DoodleRoomView): void {
    this.roomHistory.push(room);
    if (!this.latestRoom || room.revision >= this.latestRoom.revision) {
      this.latestRoom = room;
    }
  }

  after(room: DoodleRoomView): void {
    if (!this.latestRoom || room.revision >= this.latestRoom.revision) {
      this.latestRoom = room;
    }
  }

  get playerId(): string {
    return this.currentYou?.playerId ?? "";
  }

  currentYou: DoodleJoinAck["you"] | null = null;
}

function expectOk<T extends object>(ack: DoodleAck<T>): T {
  if (!ack.ok) {
    assert.fail(`Expected an ok acknowledgement, got ${ack.code}: ${ack.error}`);
  }
  return ack;
}

function expectErr<T extends object>(ack: DoodleAck<T>): { code: string; error: string } {
  if (ack.ok) assert.fail("Expected an error acknowledgement");
  return ack;
}

function call<T>(socket: ClientSocket, event: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${event} acknowledgement`)),
      3000,
    );
    const raw = socket as unknown as {
      emit: (event: string, ...rest: unknown[]) => void;
    };
    raw.emit(event, ...args, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

async function until<T>(
  fn: () => T | null | undefined | false,
  label: string,
  timeoutMs = 2500,
): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await delay(5);
  }
}

async function withDoodle(
  options: DoodleRushServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const clock = { now: BASE_TIME };
  const clients: TestClient[] = [];
  const history: Array<Record<string, unknown>> = [];
  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const doodle = attachDoodleRush(io, {
    now: () => clock.now,
    rng: () => 0.42,
    wordChoiceMs: WORD_CHOICE_MS,
    turnResultsMs: TURN_RESULTS_MS,
    drawerGraceMs: DRAWER_GRACE_MS,
    hostGraceMs: HOST_GRACE_MS,
    emptyRoomTtlMs: EMPTY_TTL_MS,
    // Large enough that tests advance time explicitly via tick().
    sweepIntervalMs: 600_000,
    onMatchFinished: (record) => {
      history.push(record as unknown as Record<string, unknown>);
    },
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const connect = async (): Promise<TestClient> => {
    const socket = ioc(`${base}/doodlerush`, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      timeout: 4000,
    });
    const client = new TestClient(socket);
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Socket connect timed out")), 4000);
      socket.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once("connect_error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    return client;
  };

  const ctx: TestContext = {
    httpServer,
    io,
    doodle,
    url: base,
    clock,
    clients,
    history,
    advance: (ms) => {
      clock.now += ms;
    },
    tick: () => doodle.tick(),
    connect,
  };

  try {
    await run(ctx);
  } finally {
    for (const client of clients) {
      client.socket.removeAllListeners();
      client.socket.disconnect();
    }
    await doodle.close();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  }
}

/* -------------------------------------------------------------------------
 * Flow helpers
 * ------------------------------------------------------------------------- */

async function createRoom(
  ctx: TestContext,
  host: TestClient,
  settings: Record<string, unknown> = {},
  name = "Host",
): Promise<DoodleJoinAck> {
  const ack = expectOk(
    await call<JoinAck>(host.socket, "doodle:create", {
      name,
      avatar: "splash",
      roomName: "Test Room",
      settings: {
        rounds: 1,
        drawSeconds: 60,
        wordChoices: 2,
        hints: 0,
        difficulty: "easy",
        category: "animals",
        ...settings,
      },
    }),
  );
  host.currentYou = ack.you;
  host.applyRoom(ack.room);
  return ack;
}

async function joinRoom(
  client: TestClient,
  code: string,
  inviteToken: string | null,
  name: string,
  avatar = "rocket",
): Promise<DoodleJoinAck> {
  const ack = expectOk(
    await call<JoinAck>(client.socket, "doodle:join", {
      code,
      name,
      avatar,
      inviteToken,
    }),
  );
  client.currentYou = ack.you;
  client.applyRoom(ack.room);
  return ack;
}

async function startMatch(
  host: TestClient,
  clients: TestClient[],
): Promise<void> {
  const ack = expectOk(await call<RoomAck>(host.socket, "doodle:start"));
  host.applyRoom(ack.room);
  await until(
    () =>
      clients.every(
        (client) => client.latestRoom?.status === "playing" && client.latestRoom.game?.phase === "choosing",
      ),
    "all clients in the choosing phase",
  );
}

function clientForPlayer(clients: TestClient[], playerId: string): TestClient {
  const found = clients.find((client) => client.playerId === playerId);
  assert.ok(found, `no client for player ${playerId}`);
  return found;
}

/** Drive the current match forward with auto-picks and timeouts until finished. */
async function driveToFinish(ctx: TestContext, code: string): Promise<void> {
  const room = ctx.doodle.rooms.get(code);
  assert.ok(room, "room must exist");
  for (let guard = 0; guard < 80 && room.status === "playing"; guard += 1) {
    const game = room.game;
    assert.ok(game, "playing room must have a game");
    if (game.phase === "choosing") {
      ctx.advance(WORD_CHOICE_MS);
    } else if (game.phase === "drawing") {
      ctx.advance(game.drawDurationMs);
    } else if (game.phase === "turn-results") {
      ctx.advance(TURN_RESULTS_MS);
    } else {
      break;
    }
    ctx.tick();
    await delay(2);
  }
  assert.equal(room.status, "finished", "match should reach the finished state");
}

/** Advance a fresh turn from choosing to drawing through the auto-pick timeout. */
function autoPickAndDraw(ctx: TestContext): void {
  ctx.advance(WORD_CHOICE_MS);
  ctx.tick();
}

/* -------------------------------------------------------------------------
 * 1. Rooms, invitations, seats and the 10-player cap
 * ------------------------------------------------------------------------- */

describe("DoodleRush rooms, invites and seats", () => {
  test("create, preview, private invite, seat reclaim, cap and validation", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host, {
        rounds: 2,
        drawSeconds: 45,
        wordChoices: 2,
        hints: 1,
        customWords: ["  Sunny Day ", "sunny-day", "Rocket Ship"],
      });
      const code = created.room.code;
      assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
      assert.equal(created.room.status, "lobby");
      assert.equal(created.room.players.length, 1);
      assert.equal(created.you.isHost, true);
      assert.equal(created.you.playerId, created.room.hostId);
      assert.ok(created.you.token.length >= 32);
      assert.ok(created.you.inviteToken);
      assert.equal(created.room.settings.rounds, 2);
      assert.equal(created.room.settings.drawSeconds, 45);
      assert.equal(created.room.settings.wordChoices, 2);
      assert.equal(created.room.settings.hints, 1);
      assert.equal(created.room.settings.customWordCount, 2);
      assert.equal(
        "customWords" in (created.room.settings as unknown as Record<string, unknown>),
        false,
      );
      // The room view never contains the raw invite token; only the host's
      // private `you` payload carries it.
      assert.equal(JSON.stringify(created.room).includes(created.you.inviteToken ?? ""), false);
      assert.equal(JSON.stringify(created.chat).includes(created.you.inviteToken ?? ""), false);

      const outsider = await ctx.connect();
      const preview = expectOk(
        await call<PreviewAck>(outsider.socket, "doodle:preview", { code }),
      );
      assert.deepEqual(preview.preview, {
        code,
        name: "Test Room",
        hostName: "Host",
        playerCount: 1,
        maxPlayers: DOODLE_MAX_PLAYERS,
        status: "lobby",
        rounds: 2,
        drawSeconds: 45,
      });
      const missing = expectErr(
        await call<PreviewAck>(outsider.socket, "doodle:preview", { code: "ZZZZZZ" }),
      );
      assert.equal(missing.code, "RoomNotFound");
      const badCode = expectErr(
        await call<PreviewAck>(outsider.socket, "doodle:preview", { code: "ABC" }),
      );
      assert.equal(badCode.code, "Invalid");

      // New seats require the full invitation link token.
      const noInvite = expectErr(
        await call<JoinAck>(outsider.socket, "doodle:join", {
          code,
          name: "Guest",
          avatar: "rocket",
        }),
      );
      assert.equal(noInvite.code, "InviteRequired");
      const wrongInvite = expectErr(
        await call<JoinAck>(outsider.socket, "doodle:join", {
          code,
          name: "Guest",
          avatar: "rocket",
          inviteToken: "f".repeat(48),
        }),
      );
      assert.equal(wrongInvite.code, "InvalidInvite");

      const guest = outsider;
      const joined = await joinRoom(guest, code, created.you.inviteToken, "Guest");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.you.inviteToken, null);
      assert.notEqual(joined.you.token, created.you.token);
      assert.notEqual(joined.you.playerId, created.you.playerId);
      assert.equal(joined.room.players.length, 2);
      assert.equal(joined.room.youAreHost, false);
      await until(() => host.latestRoom?.players.length === 2, "host sees 2 players");

      // Duplicate names are rejected case-insensitively.
      const third = await ctx.connect();
      const duplicate = expectErr(
        await call<JoinAck>(third.socket, "doodle:join", {
          code,
          name: "guest",
          avatar: "bolt",
          inviteToken: created.you.inviteToken,
        }),
      );
      assert.equal(duplicate.code, "NameTaken");

      // Reclaim after a disconnect: same player id, seat token unchanged, and
      // one reconnect notice.
      guest.chats.length = 0;
      host.chats.length = 0;
      guest.socket.disconnect();
      await until(
        () =>
          ctx.doodle.rooms.get(code)?.players.find((p) => p.id === joined.you.playerId)?.connected === false,
        "guest shows offline",
      );
      const reconnected = await ctx.connect();
      const reclaimAck = expectOk(
        await call<JoinAck>(reconnected.socket, "doodle:join", {
          code,
          seatToken: joined.you.token,
        }),
      );
      reconnected.currentYou = reclaimAck.you;
      reconnected.applyRoom(reclaimAck.room);
      assert.equal(reclaimAck.you.playerId, joined.you.playerId);
      assert.equal(reclaimAck.you.token, joined.you.token);
      assert.equal(reclaimAck.you.isHost, false);
      assert.equal(reclaimAck.room.players.length, 2);
      await until(
        () => host.chats.some((message) => message.text === "Guest reconnected."),
        "reconnect notice",
      );

      // A resync from an already-attached socket does not emit a spurious
      // reconnect notice.
      host.chats.length = 0;
      const resync = expectOk(
        await call<JoinAck>(reconnected.socket, "doodle:join", {
          code,
          seatToken: joined.you.token,
        }),
      );
      assert.equal(resync.you.playerId, joined.you.playerId);
      await delay(40);
      assert.equal(
        host.chats.some((message) => message.text.includes("reconnected")),
        false,
      );

      const expired = expectErr(
        await call<JoinAck>(third.socket, "doodle:join", {
          code,
          seatToken: "e".repeat(48),
        }),
      );
      assert.equal(expired.code, "SeatExpired");

      // Fill the room to 10 players (host + 9) and reject the 11th.
      const seatClients: TestClient[] = [host, reconnected];
      for (let index = 3; index <= DOODLE_MAX_PLAYERS; index += 1) {
        const client = await ctx.connect();
        const ack = await joinRoom(client, code, created.you.inviteToken, `Player${index}`);
        assert.equal(ack.room.players.length, index);
        seatClients.push(client);
      }
      assert.equal(host.latestRoom?.players.length, DOODLE_MAX_PLAYERS);
      const eleventh = await ctx.connect();
      const full = expectErr(
        await call<JoinAck>(eleventh.socket, "doodle:join", {
          code,
          name: "Player11",
          avatar: "splash",
          inviteToken: created.you.inviteToken,
        }),
      );
      assert.equal(full.code, "RoomFull");
      assert.equal(ctx.doodle.rooms.get(code)?.players.length, DOODLE_MAX_PLAYERS);

      // Non-hosts cannot change settings, kick or start.
      const nonHostSettings = expectErr(
        await call<RoomAck>(reconnected.socket, "doodle:settings", { rounds: 3 }),
      );
      assert.equal(nonHostSettings.code, "HostOnly");
      const nonHostKick = expectErr(
        await call<RoomAck>(reconnected.socket, "doodle:kick", {
          playerId: created.you.playerId,
        }),
      );
      assert.equal(nonHostKick.code, "HostOnly");
      const nonHostStart = expectErr(await call<RoomAck>(reconnected.socket, "doodle:start"));
      assert.equal(nonHostStart.code, "HostOnly");

      // Settings are validated on the server.
      for (const bad of [
        { rounds: 6 },
        { drawSeconds: 31 },
        { wordChoices: 1 },
        { hints: 4 },
        { difficulty: "brutal" },
        { category: "space" },
        { customWords: ["a"] },
      ]) {
        const rejected = expectErr(
          await call<RoomAck>(host.socket, "doodle:settings", bad),
        );
        assert.equal(rejected.code, "Invalid", `expected Invalid for ${JSON.stringify(bad)}`);
      }
      const patched = expectOk(
        await call<RoomAck>(host.socket, "doodle:settings", {
          rounds: 5,
          drawSeconds: 120,
          wordChoices: 4,
          hints: 3,
          difficulty: "hard",
          category: "food",
          customWords: ["  Midnight Snack ", "midnight-snack"],
        }),
      );
      assert.equal(patched.room.settings.rounds, 5);
      assert.equal(patched.room.settings.drawSeconds, 120);
      assert.equal(patched.room.settings.wordChoices, 4);
      assert.equal(patched.room.settings.hints, 3);
      assert.equal(patched.room.settings.difficulty, "hard");
      assert.equal(patched.room.settings.category, "food");
      assert.equal(patched.room.settings.customWordCount, 1);
      await until(
        () => reconnected.latestRoom?.settings.rounds === 5,
        "settings broadcast to guests",
      );
    });
  });
});

/* -------------------------------------------------------------------------
 * 2. Lobby admin, kick/close/leave, host migration, empty-room TTL
 * ------------------------------------------------------------------------- */

describe("DoodleRush lobby administration", () => {
  test("solo host cannot start; ready toggles; kick bans the seat token", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host);
      const code = created.room.code;

      const soloStart = expectErr(await call<RoomAck>(host.socket, "doodle:start"));
      assert.equal(soloStart.code, "NotEnoughPlayers");
      assert.equal(ctx.doodle.rooms.get(code)?.status, "lobby");

      const guest = await ctx.connect();
      await joinRoom(guest, code, created.you.inviteToken, "Guest");

      // The host is always ready.
      const hostReady = expectOk(
        await call<RoomAck>(host.socket, "doodle:ready", { ready: false }),
      );
      assert.equal(hostReady.room.players.find((p) => p.id === created.you.playerId)?.ready, true);
      const guestReady = expectOk(
        await call<RoomAck>(guest.socket, "doodle:ready", { ready: true }),
      );
      assert.equal(guestReady.room.players.find((p) => p.id === guest.playerId)?.ready, true);
      const guestUnready = expectOk(
        await call<RoomAck>(guest.socket, "doodle:ready", { ready: false }),
      );
      assert.equal(guestUnready.room.players.find((p) => p.id === guest.playerId)?.ready, false);

      // Kicking yourself or a missing player fails cleanly.
      const selfKick = expectErr(
        await call<RoomAck>(host.socket, "doodle:kick", { playerId: created.you.playerId }),
      );
      assert.equal(selfKick.code, "CannotKickHost");
      const missingKick = expectErr(
        await call<RoomAck>(host.socket, "doodle:kick", { playerId: "p-nope" }),
      );
      assert.equal(missingKick.code, "PlayerNotFound");

      const kicked = expectOk(
        await call<RoomAck>(host.socket, "doodle:kick", { playerId: guest.playerId }),
      );
      assert.equal(kicked.room.players.length, 1);
      await until(() => guest.kickedReason !== null, "kicked event");
      assert.match(guest.kickedReason ?? "", /removed/);
      assert.equal(ctx.doodle.rooms.get(code)?.players.length, 1);

      // The kicked seat token is banned; the player can never reclaim it.
      const retry = await ctx.connect();
      const banned = expectErr(
        await call<JoinAck>(retry.socket, "doodle:join", {
          code,
          seatToken: guest.currentYou?.token,
        }),
      );
      assert.equal(banned.code, "Kicked");
      const alreadyGone = expectErr(
        await call<RoomAck>(host.socket, "doodle:kick", { playerId: guest.playerId }),
      );
      assert.equal(alreadyGone.code, "PlayerNotFound");
    });
  });

  test("leaving the lobby migrates the host and deletes an empty room", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host);
      const code = created.room.code;
      const guest = await ctx.connect();
      await joinRoom(guest, code, created.you.inviteToken, "Guest");

      expectOk(await call<DoodleAck>(host.socket, "doodle:leave"));
      await until(
        () => guest.latestRoom?.youAreHost === true && guest.latestRoom.players.length === 1,
        "host migration after leave",
      );
      assert.equal(guest.latestRoom?.hostId, guest.playerId);
      assert.equal(ctx.doodle.rooms.get(code)?.hostId, guest.playerId);

      expectOk(await call<DoodleAck>(guest.socket, "doodle:leave"));
      assert.equal(ctx.doodle.rooms.has(code), false);

      const probe = await ctx.connect();
      const gone = expectErr(
        await call<PreviewAck>(probe.socket, "doodle:preview", { code }),
      );
      assert.equal(gone.code, "RoomNotFound");

      // Leaving when not in a room is a clear error.
      const nowhere = expectErr(await call<DoodleAck>(host.socket, "doodle:leave"));
      assert.equal(nowhere.code, "NotInRoom");
    });
  });

  test("closing notifies every member and removes the room", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host);
      const code = created.room.code;
      const guest = await ctx.connect();
      await joinRoom(guest, code, created.you.inviteToken, "Guest");

      const nonHost = expectErr(
        await call<DoodleAck>(guest.socket, "doodle:close", { reason: "nope" }),
      );
      assert.equal(nonHost.code, "HostOnly");

      expectOk(
        await call<DoodleAck>(host.socket, "doodle:close", { reason: "Dinner time" }),
      );
      await until(() => guest.closedReason !== null, "closed event");
      assert.equal(guest.closedReason, "Dinner time");
      // The host socket that requested the close keeps its acknowledgement
      // path (so it can navigate away itself) instead of being disconnected
      // by a `doodle:closed` broadcast before the ack arrives.
      await delay(40);
      assert.equal(host.closedReason, null);
      assert.equal(ctx.doodle.rooms.has(code), false);
      const stale = expectErr(await call<RoomAck>(host.socket, "doodle:ready", { ready: true }));
      assert.equal(stale.code, "NotInRoom");
    });
  });

  test("disconnected host migrates after the grace period and can reclaim as a guest", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host);
      const code = created.room.code;
      const guest = await ctx.connect();
      const guestAck = await joinRoom(guest, code, created.you.inviteToken, "Guest");

      host.socket.disconnect();
      await until(
        () => ctx.doodle.rooms.get(code)?.players.find((p) => p.id === created.you.playerId)?.connected === false,
        "host offline",
      );
      ctx.advance(HOST_GRACE_MS - 1);
      ctx.tick();
      assert.equal(ctx.doodle.rooms.get(code)?.hostId, created.you.playerId);

      ctx.advance(1);
      ctx.tick();
      await until(
        () => guest.latestRoom?.hostId === guestAck.you.playerId && guest.latestRoom.youAreHost,
        "guest promoted to host",
      );
      assert.equal(ctx.doodle.rooms.get(code)?.hostId, guestAck.you.playerId);
      await until(
        () => guest.chats.some((message) => message.text === "Guest is now the host."),
        "host migration notice",
      );

      // The old host returns with the seat token but no longer holds the crown.
      const returning = await ctx.connect();
      const reclaimed = expectOk(
        await call<JoinAck>(returning.socket, "doodle:join", {
          code,
          seatToken: created.you.token,
        }),
      );
      returning.currentYou = reclaimed.you;
      assert.equal(reclaimed.you.playerId, created.you.playerId);
      assert.equal(reclaimed.you.isHost, false);
      assert.equal(reclaimed.room.youAreHost, false);
      assert.equal(reclaimed.room.hostId, guestAck.you.playerId);
      await until(
        () => returning.chats.some((message) => message.text === "Host reconnected."),
        "reconnect notice",
      );
    });
  });

  test("an empty room is deleted after the TTL", async () => {
    await withDoodle({}, async (ctx) => {
      const host = await ctx.connect();
      const created = await createRoom(ctx, host);
      const code = created.room.code;
      const guest = await ctx.connect();
      await joinRoom(guest, code, created.you.inviteToken, "Guest");

      host.socket.disconnect();
      guest.socket.disconnect();
      await until(
        () => ctx.doodle.rooms.get(code)?.members.size === 0,
        "room empty",
      );
      ctx.advance(EMPTY_TTL_MS - 1);
      ctx.tick();
      assert.equal(ctx.doodle.rooms.has(code), true);
      ctx.advance(1);
      ctx.tick();
      assert.equal(ctx.doodle.rooms.has(code), false);
    });
  });
});

/* -------------------------------------------------------------------------
 * 3. Full two-player match: secrecy, drawing, hints, scoring, progression
 * ------------------------------------------------------------------------- */

interface MatchSetup {
  host: TestClient;
  guest: TestClient;
  code: string;
  inviteToken: string;
  hostId: string;
  guestId: string;
}

async function twoPlayerLobby(
  ctx: TestContext,
  settings: Record<string, unknown> = {},
): Promise<MatchSetup> {
  const host = await ctx.connect();
  const created = await createRoom(ctx, host, settings);
  const guest = await ctx.connect();
  const joined = await joinRoom(guest, created.room.code, created.you.inviteToken, "Guest");
  return {
    host,
    guest,
    code: created.room.code,
    inviteToken: created.you.inviteToken ?? "",
    hostId: created.you.playerId,
    guestId: joined.you.playerId,
  };
}

describe("DoodleRush match flow", () => {
  test("two-player match: secrecy, stroke sync, hints, guesses, scores, results and history", async () => {
    await withDoodle({}, async (ctx) => {
      const { host, guest, code, hostId, guestId } = await twoPlayerLobby(ctx, {
        rounds: 1,
        drawSeconds: 60,
        wordChoices: 2,
        hints: 1,
        category: "animals",
        difficulty: "easy",
      });
      await startMatch(host, [host, guest]);

      const room = ctx.doodle.rooms.get(code);
      assert.ok(room?.game);
      assert.equal(room.game.phase, "choosing");
      assert.equal(room.game.turnNumber, 1);
      const drawerId = room.game.drawerId;
      assert.ok(drawerId === hostId || drawerId === guestId);
      const drawer = clientForPlayer([host, guest], drawerId);
      const guesser = drawer === host ? guest : host;
      const guesserId = guesser === host ? hostId : guestId;
      const drawerName = drawer === host ? "Host" : "Guest";
      const guesserName = guesser === host ? "Host" : "Guest";

      // --- Choosing: only the drawer sees the two private words ---
      await until(
        () => (drawer.latestRoom?.wordChoices?.length === 2 ? true : null),
        "drawer receives word choices",
      );
      assert.equal(drawer.latestRoom?.secretWord, null);
      assert.equal(guesser.latestRoom?.wordChoices, null);
      assert.equal(guesser.latestRoom?.secretWord, null);
      assert.equal(drawer.latestRoom?.game?.phase, "choosing");

      const notDrawer = expectErr(
        await call<RoomAck>(guesser.socket, "doodle:word-select", { word: "cat" }),
      );
      assert.equal(notDrawer.code, "NotDrawer");

      const choices = drawer.latestRoom?.wordChoices ?? [];
      assert.equal(new Set(choices).size, 2);
      const offered = choices[0];
      assert.ok(offered);
      const notOffered = expectErr(
        await call<RoomAck>(drawer.socket, "doodle:word-select", { word: "definitely-not-offered" }),
      );
      assert.equal(notOffered.code, "WordNotOffered");
      // Selecting before the phase expires succeeds even with extra casing.
      const selected = expectOk(
        await call<RoomAck>(drawer.socket, "doodle:word-select", {
          word: `  ${offered.toUpperCase()}  `,
        }),
      );
      drawer.applyRoom(selected.room);
      await until(
        () =>
          drawer.latestRoom?.game?.phase === "drawing" &&
          guesser.latestRoom?.game?.phase === "drawing",
        "both clients in drawing phase",
      );

      // --- Secrecy: guesser gets the mask, never the word or choices ---
      assert.equal(drawer.latestRoom?.secretWord, offered);
      assert.equal(guesser.latestRoom?.secretWord, null);
      assert.equal(guesser.latestRoom?.wordChoices, null);
      assert.equal(guesser.latestRoom?.game?.category, "Animals");
      assert.equal(drawer.latestRoom?.game?.category, "Animals");
      const expectedMask = Array.from(offered).map((char) =>
        /\p{L}/u.test(char) ? null : char,
      );
      assert.deepEqual(guesser.latestRoom?.game?.pattern, expectedMask);
      assert.equal(guesser.latestRoom?.game?.hintsRevealed, 0);
      assert.equal(guesser.latestRoom?.game?.hintsTotal, 1);
      const guesserLiveSnapshots = guesser.roomHistory.filter(
        (view) => view.game?.turnNumber === 1 && view.game.phase === "choosing",
      );
      assert.ok(guesserLiveSnapshots.length > 0);
      for (const view of guesserLiveSnapshots) {
        assert.equal(view.wordChoices, null);
        assert.equal(view.secretWord, null);
      }

      // --- Drawing protocol ---
      const badColor = expectErr(
        await call<DoodleAck>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-aaaa-1",
          tool: "brush",
          color: "red",
          size: 10,
          point: [0.1, 0.1],
        }),
      );
      assert.equal(badColor.code, "Invalid");
      const badPoint = expectErr(
        await call<DoodleAck>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-aaaa-1",
          tool: "brush",
          color: "#ff0000",
          size: 10,
          point: [1.4, 0.1],
        }),
      );
      assert.equal(badPoint.code, "Invalid");
      const guestDraw = expectErr(
        await call<DoodleAck>(guesser.socket, "doodle:draw-begin", {
          strokeId: "stroke-aaaa-1",
          tool: "brush",
          color: "#ff0000",
          size: 10,
          point: [0.1, 0.1],
        }),
      );
      assert.equal(guestDraw.code, "NotDrawer");

      const begin = expectOk(
        await call<DoodleAck<DoodleDrawBeginAck>>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-aaaa-1",
          tool: "brush",
          color: "#FF0000",
          size: 10,
          point: [0.1, 0.1],
        }),
      );
      const beginAck = begin as unknown as DoodleDrawBeginAck;
      assert.equal(beginAck.strokeId, "stroke-aaaa-1");
      assert.ok(beginAck.seq >= 1);
      await until(
        () => guesser.drawBegins.find((entry) => entry.strokeId === "stroke-aaaa-1"),
        "draw-begin broadcast",
      );
      const beginEvent = guesser.drawBegins.find((entry) => entry.strokeId === "stroke-aaaa-1");
      assert.equal(beginEvent?.playerId, drawerId);
      assert.equal(beginEvent?.color, "#ff0000");
      assert.equal(beginEvent?.size, 10);
      assert.deepEqual(beginEvent?.point, [0.1, 0.1]);
      assert.equal(beginEvent?.seq, beginAck.seq);

      const pointsOk = expectOk(
        await call<DoodleAck<DoodleDrawPointsAck>>(drawer.socket, "doodle:draw-points", {
          strokeId: "stroke-aaaa-1",
          batchSeq: 1,
          points: [
            [0.2, 0.2],
            [0.3, 0.3],
          ],
        }),
      );
      assert.equal((pointsOk as unknown as DoodleDrawPointsAck).batchSeq, 1);
      await until(
        () => guesser.drawPoints.find((entry) => entry.strokeId === "stroke-aaaa-1"),
        "draw-points broadcast",
      );
      const pointsEvent = guesser.drawPoints.find((entry) => entry.strokeId === "stroke-aaaa-1");
      assert.deepEqual(pointsEvent?.points, [
        [0.2, 0.2],
        [0.3, 0.3],
      ]);
      assert.equal(pointsEvent?.playerId, drawerId);

      const outOfSeq = expectErr(
        await call<DoodleAck>(drawer.socket, "doodle:draw-points", {
          strokeId: "stroke-aaaa-1",
          batchSeq: 3,
          points: [[0.4, 0.4]],
        }),
      );
      assert.equal(outOfSeq.code, "OutOfSequence");
      expectErr(
        await call<DoodleAck>(drawer.socket, "doodle:draw-points", {
          strokeId: "stroke-aaaa-1",
          batchSeq: 2,
          points: Array.from({ length: 65 }, () => [0.5, 0.5]),
        }),
      );
      const endAck = expectOk(
        await call<DoodleAck<DoodleDrawEndAck>>(drawer.socket, "doodle:draw-end", {
          strokeId: "stroke-aaaa-1",
          batchSeq: 2,
        }),
      );
      assert.ok((endAck as unknown as DoodleDrawEndAck).revision > 0);
      await until(
        () => guesser.drawEnds.find((entry) => entry.strokeId === "stroke-aaaa-1"),
        "draw-end broadcast",
      );

      // Fill + undo/redo/clear all broadcast a fresh snapshot to everyone.
      const filled = expectOk(
        await call<SnapshotAck>(drawer.socket, "doodle:fill", { color: "#00FF00" }),
      );
      assert.deepEqual(
        filled.drawing.ops.map((op) => op.kind),
        ["stroke", "fill"],
      );
      await until(
        () => guesser.drawSyncs.at(-1)?.ops.length === 2,
        "fill sync broadcast",
      );
      const undo = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:undo"));
      assert.deepEqual(undo.drawing.ops.map((op) => op.kind), ["stroke"]);
      assert.equal(undo.drawing.canRedo, true);
      const redo = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:redo"));
      assert.equal(redo.drawing.ops.length, 2);
      const cleared = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:clear"));
      assert.equal(cleared.drawing.ops.length, 0);
      assert.equal(cleared.drawing.canUndo, true);
      const restored = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:undo"));
      assert.equal(restored.drawing.ops.length, 2);
      const recleared = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:redo"));
      assert.equal(recleared.drawing.ops.length, 0);
      const nothingToRedo = expectErr(await call<SnapshotAck>(drawer.socket, "doodle:redo"));
      assert.equal(nothingToRedo.code, "NothingToRedo");
      const nothingToUndoAfterClear = expectOk(await call<SnapshotAck>(drawer.socket, "doodle:undo"));
      assert.equal(nothingToUndoAfterClear.drawing.ops.length, 2);
      await call<SnapshotAck>(drawer.socket, "doodle:clear");
      expectErr(await call<SnapshotAck>(drawer.socket, "doodle:clear"));

      // A live eraser stroke for the resync test.
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-bbbb-2",
          tool: "eraser",
          color: "#000000",
          size: 18,
          point: [0.5, 0.5],
        }),
      );
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-points", {
          strokeId: "stroke-bbbb-2",
          batchSeq: 1,
          points: [[0.6, 0.6]],
        }),
      );
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-end", {
          strokeId: "stroke-bbbb-2",
          batchSeq: 2,
        }),
      );

      // --- Resync: an attached socket reclaiming its seat gets a full snapshot
      //     and does not trigger a reconnect notice ---
      host.chats.length = 0;
      const resynced = expectOk(
        await call<JoinAck>(guesser.socket, "doodle:join", {
          code,
          seatToken: guesser.currentYou?.token,
        }),
      );
      assert.equal(resynced.you.playerId, guesserId);
      assert.equal(resynced.drawing.turnNumber, 1);
      assert.equal(resynced.drawing.ops.length, 1);
      const resyncOp = resynced.drawing.ops[0];
      assert.equal(resyncOp.kind, "stroke");
      if (resyncOp.kind === "stroke") {
        assert.equal(resyncOp.id, "stroke-bbbb-2");
        assert.equal(resyncOp.tool, "eraser");
        assert.equal(resyncOp.size, 18);
        assert.equal(resyncOp.points.length, 2);
      }
      assert.equal(resynced.drawing.activeStroke, null);
      assert.ok(resynced.chat.some((message) => message.kind === "system"));
      guesser.currentYou = resynced.you;
      guesser.applyRoom(resynced.room);
      await delay(40);
      assert.equal(
        host.chats.some((message) => message.text.includes("reconnected")),
        false,
      );

      // An in-progress stroke is part of the snapshot too.
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-cccc-3",
          tool: "brush",
          color: "#0000ff",
          size: 6,
          point: [0.2, 0.7],
        }),
      );
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-points", {
          strokeId: "stroke-cccc-3",
          batchSeq: 1,
          points: [[0.25, 0.75]],
        }),
      );
      const liveResync = expectOk(
        await call<JoinAck>(guesser.socket, "doodle:join", {
          code,
          seatToken: guesser.currentYou?.token,
        }),
      );
      assert.equal(liveResync.drawing.ops.length, 1);
      assert.equal(liveResync.drawing.activeStroke?.id, "stroke-cccc-3");
      assert.equal(liveResync.drawing.activeStroke?.points.length, 2);
      expectOk(
        await call<DoodleAck>(drawer.socket, "doodle:draw-end", {
          strokeId: "stroke-cccc-3",
          batchSeq: 2,
        }),
      );

      // --- A single hint reveals its first letter at 50% of the drawing time ---
      ctx.advance(30_000);
      ctx.tick();
      await until(
        () => (guesser.latestRoom?.game?.hintsRevealed === 1 ? true : null),
        "hint revealed",
      );
      const pattern = guesser.latestRoom?.game?.pattern ?? [];
      assert.equal(pattern.length, Array.from(offered).length);
      let revealedLetters = 0;
      pattern.forEach((char, index) => {
        const source = Array.from(offered)[index];
        if (/\p{L}/u.test(source)) {
          if (char === null) return;
          assert.equal(char, source);
          revealedLetters += 1;
        } else {
          assert.equal(char, source);
        }
      });
      assert.equal(revealedLetters, 1);
      assert.equal(guesser.latestRoom?.secretWord, null);

      // --- Guessing: wrong guesses go to chat, correct guesses score ---
      const wrong = expectOk(
        await call<GuessAck>(guesser.socket, "doodle:guess", { text: "zzz" }),
      );
      assert.deepEqual(
        { correct: wrong.correct, points: wrong.points },
        { correct: false, points: 0 },
      );
      await until(
        () =>
          guesser.chats.find(
            (message) => message.kind === "guess" && message.text === "zzz",
          ),
        "wrong guess chat",
      );
      const wrongChat = guesser.chats.find(
        (message) => message.kind === "guess" && message.text === "zzz",
      );
      assert.equal(wrongChat?.playerId, guesserId);
      assert.equal(wrongChat?.name, guesserName);

      const limited = expectErr(
        await call<GuessAck>(guesser.socket, "doodle:guess", { text: "aaa" }),
      );
      assert.equal(limited.code, "RateLimited");
      ctx.advance(200);
      const stillLimited = expectErr(
        await call<GuessAck>(guesser.socket, "doodle:guess", { text: "aaa" }),
      );
      assert.equal(stillLimited.code, "RateLimited");
      ctx.advance(100);
      const expectedPoints = guessPoints(60_000 - 30_300, 60_000);
      assert.equal(expectedPoints, 495);
      const correct = expectOk(
        await call<GuessAck>(guesser.socket, "doodle:guess", {
          text: `  ${offered.toUpperCase()}!!  `,
        }),
      );
      assert.equal(correct.correct, true);
      assert.equal(correct.points, expectedPoints);
      await until(
        () =>
          drawer.latestRoom?.game?.phase === "turn-results" &&
          guesser.latestRoom?.game?.phase === "turn-results",
        "turn results after all guessers answered",
      );

      // Only two players, so the turn ends immediately with both seeing the word.
      const results = drawer.latestRoom?.game?.results;
      assert.ok(results);
      assert.equal(results.word, offered);
      assert.equal(results.reason, "all-guessed");
      assert.equal(results.drawerId, drawerId);
      assert.equal(results.drawerName, drawerName);
      assert.equal(results.drawerPoints, 100);
      assert.equal(results.correct.length, 1);
      assert.equal(results.correct[0].playerId, guesserId);
      assert.equal(results.correct[0].points, expectedPoints);
      assert.equal(results.correct[0].ms, 30_300);
      assert.equal(results.failed.length, 0);
      assert.equal(drawer.latestRoom?.secretWord, offered);
      assert.equal(guesser.latestRoom?.secretWord, offered);
      assert.deepEqual(
        guesser.latestRoom?.game?.pattern,
        Array.from(offered),
      );

      const drawerView = drawer.latestRoom?.players.find((p) => p.id === drawerId);
      const guesserView = guesser.latestRoom?.players.find((p) => p.id === guesserId);
      assert.equal(guesserView?.score, expectedPoints);
      assert.equal(guesserView?.turnPoints, expectedPoints);
      assert.equal(guesserView?.guessedCorrectly, true);
      assert.equal(drawerView?.score, 100);
      assert.equal(drawerView?.turnPoints, 100);
      assert.equal(drawerView?.guessedCorrectly, false);

      // The correct notification never contains the secret word or raw guess.
      const correctChat = await until(
        () =>
          guesser.chats.find((message) => message.kind === "correct") ?? null,
        "correct chat notice",
      );
      assert.equal(correctChat.points, expectedPoints);
      assert.equal(correctChat.name, guesserName);
      assert.equal(correctChat.text, `${guesserName} guessed the word!`);
      assert.equal(correctChat.text.toLowerCase().includes(offered.toLowerCase()), false);

      // Guessing and drawing are closed during results, but chat works.
      const guessClosed = expectErr(
        await call<GuessAck>(guesser.socket, "doodle:guess", { text: "zzz" }),
      );
      assert.equal(guessClosed.code, "NotDrawing");
      const drawClosed = expectErr(
        await call<DoodleAck>(drawer.socket, "doodle:draw-begin", {
          strokeId: "stroke-dddd-4",
          tool: "brush",
          color: "#000000",
          size: 4,
          point: [0.1, 0.1],
        }),
      );
      assert.equal(drawClosed.code, "NotDrawing");
      const resultsChat = expectOk(
        await call<ChatAck>(guesser.socket, "doodle:chat", { text: "gg" }),
      );
      assert.equal(resultsChat.message.kind, "chat");

      // No snapshot the guesser received while drawing ever carried the word.
      const guesserDrawingRooms = guesser.roomHistory.filter(
        (view) => view.game?.turnNumber === 1 && view.game.phase === "drawing",
      );
      assert.ok(guesserDrawingRooms.length >= 3);
      for (const view of guesserDrawingRooms) {
        assert.equal(view.secretWord, null);
        assert.equal(view.wordChoices, null);
      }

      // --- Turn 2: the other player draws; auto-pick + timeout ---
      ctx.advance(TURN_RESULTS_MS);
      ctx.tick();
      await until(
        () =>
          host.latestRoom?.game?.phase === "choosing" &&
          guest.latestRoom?.game?.phase === "choosing" &&
          host.latestRoom.game.turnNumber === 2,
        "turn 2 choosing",
      );
      const secondDrawerId = ctx.doodle.rooms.get(code)?.game?.drawerId;
      assert.equal(secondDrawerId, guesserId);
      const secondDrawer = guesser;
      const secondGuesser = drawer;
      await until(
        () => (secondDrawer.latestRoom?.wordChoices?.length === 2 ? true : null),
        "second drawer choices",
      );
      assert.equal(secondGuesser.latestRoom?.wordChoices, null);
      const secondWord = secondDrawer.latestRoom?.wordChoices?.[0];
      assert.ok(secondWord);

      ctx.advance(WORD_CHOICE_MS);
      ctx.tick();
      await until(
        () =>
          secondDrawer.latestRoom?.game?.phase === "drawing" &&
          secondDrawer.latestRoom.secretWord !== null &&
          secondGuesser.latestRoom?.game?.phase === "drawing",
        "auto-picked turn 2 drawing",
      );
      assert.equal(secondGuesser.latestRoom?.secretWord, null);
      assert.equal(secondGuesser.latestRoom?.game?.hintsRevealed, 0);

      const timeoutAt = ctx.clock.now;
      ctx.advance(60_000);
      ctx.tick();
      await until(
        () => secondGuesser.latestRoom?.game?.phase === "turn-results",
        "turn 2 timeout results",
      );
      assert.equal(secondGuesser.latestRoom?.game?.results?.reason, "timeout");
      assert.equal(secondGuesser.latestRoom?.game?.results?.word, secondWord);
      assert.equal(secondGuesser.latestRoom?.game?.results?.drawerPoints, 0);
      assert.equal(secondGuesser.latestRoom?.game?.results?.correct.length, 0);
      assert.equal(secondGuesser.latestRoom?.game?.results?.failed.length, 1);
      assert.ok(ctx.clock.now - timeoutAt === 60_000);

      ctx.advance(TURN_RESULTS_MS);
      ctx.tick();
      await until(
        () =>
          host.latestRoom?.game?.phase === "finished" &&
          guest.latestRoom?.game?.phase === "finished",
        "match finished",
      );
      const final = host.latestRoom?.game?.finalResults;
      assert.ok(final);
      // Scores: the turn-1 guesser scored 495 and the drawer scored 100.
      // Turn 2 added nothing, so the turn-1 guesser wins.
      const expectedGuestId = guesserId;
      const expectedHostId = drawerId;
      assert.equal(final.winnerId, expectedGuestId);
      assert.equal(final.winnerName, guesserName);
      assert.equal(final.rankings.length, 2);
      assert.equal(final.rankings[0].playerId, expectedGuestId);
      assert.equal(final.rankings[0].score, expectedPoints);
      assert.equal(final.rankings[0].correctGuesses, 1);
      assert.equal(final.rankings[0].drawerPoints, 0);
      assert.equal(final.rankings[0].rank, 1);
      assert.equal(final.rankings[1].playerId, expectedHostId);
      assert.equal(final.rankings[1].score, 100);
      assert.equal(final.rankings[1].correctGuesses, 0);
      assert.equal(final.rankings[1].drawerPoints, 100);
      assert.equal(final.rankings[1].rank, 2);
      assert.deepEqual(final.bestDrawer, {
        playerId: expectedHostId,
        name: drawerName,
        points: 100,
      });
      assert.deepEqual(final.fastestGuess, {
        playerId: expectedGuestId,
        name: guesserName,
        ms: 30_300,
        points: expectedPoints,
      });
      assert.equal(final.totalTurnsCompleted, 2);
      assert.equal(final.roundsPlayed, 1);
      assert.equal(host.latestRoom?.status, "finished");
      assert.equal(host.latestRoom?.secretWord, null);
      assert.equal(host.latestRoom?.game?.pattern, null);
      await until(
        () =>
          host.chats.find(
            (message) => message.kind === "system" && message.text.includes("Game over"),
          ),
        "game over chat",
      );

      assert.equal(ctx.history.length, 1);
      const record = ctx.history[0];
      assert.equal(record.roomId, code);
      assert.equal(record.roomName, "Test Room");
      assert.equal(record.winnerId, expectedGuestId);
      assert.equal(record.rounds, 1);
      assert.equal(record.totalTurnsCompleted, 2);
      assert.ok(record.completedAt instanceof Date);
      const recordPlayers = record.playerResults as Array<{
        playerId: string;
        score: number;
        correctGuesses: number;
        drawerPoints: number;
      }>;
      assert.equal(recordPlayers.length, 2);
      assert.equal(
        recordPlayers.find((player) => player.playerId === expectedGuestId)?.score,
        expectedPoints,
      );
      assert.equal(
        (record.finalScores as Record<string, number>)[expectedHostId],
        100,
      );
    });
  });
});

/* -------------------------------------------------------------------------
 * 4. Rematch, return to lobby, restored settings
 * ------------------------------------------------------------------------- */

describe("DoodleRush rematch and lobby return", () => {
  test("rematch resets scores and starts a fresh match; return-lobby unlocks settings", async () => {
    await withDoodle({}, async (ctx) => {
      const { host, guest, code, hostId, guestId } = await twoPlayerLobby(ctx, {
        rounds: 1,
        drawSeconds: 30,
        wordChoices: 2,
        hints: 0,
        category: "animals",
        difficulty: "easy",
      });
      await startMatch(host, [host, guest]);

      // Turn 1: auto-pick a word, read it from the authoritative server state
      // and let the guest guess it so the scoreboard is non-zero.
      autoPickAndDraw(ctx);
      await until(
        () => (guest.latestRoom?.game?.phase === "drawing" ? true : null),
        "drawing phase",
      );
      const room = ctx.doodle.rooms.get(code);
      assert.ok(room?.game);
      const word = room.game.word?.word;
      assert.ok(word);
      const drawerId = room.game.drawerId;
      const guesser = clientForPlayer([host, guest], drawerId === hostId ? guestId : hostId);
      ctx.advance(500);
      const guessAck = expectOk(
        await call<GuessAck>(guesser.socket, "doodle:guess", { text: word }),
      );
      assert.equal(guessAck.correct, true);
      assert.ok(guessAck.points > 0);
      await driveToFinish(ctx, code);
      await until(
        () => host.latestRoom?.status === "finished",
        "host sees finished room",
      );
      const firstMatch = host.latestRoom?.game?.finalResults;
      assert.ok(firstMatch);
      assert.ok(
        firstMatch.rankings.some((entry) => entry.score > 0),
        "at least one player should have scored",
      );
      const firstGameId = ctx.doodle.rooms.get(code)?.game?.id;
      assert.ok(firstGameId);

      // Rematch is host-only and requires two active players.
      const guestRematch = expectErr(await call<RoomAck>(guest.socket, "doodle:rematch"));
      assert.equal(guestRematch.code, "HostOnly");
      // The finished match's chat log revealed its words; a rematch must
      // start from a clean transcript so they cannot leak into new turns.
      assert.ok(
        host.chats.some((message) => message.text.includes(word)),
        "finished match chat should contain the revealed word before rematch",
      );
      const hostResetsBefore = host.chatResets;
      const guestResetsBefore = guest.chatResets;
      const rematch = expectOk(await call<RoomAck>(host.socket, "doodle:rematch"));
      host.applyRoom(rematch.room);
      assert.equal(rematch.room.status, "playing");
      assert.equal(rematch.room.game?.phase, "choosing");
      assert.equal(rematch.room.game?.round, 1);
      assert.ok(rematch.room.players.every((player) => player.score === 0));
      assert.ok(rematch.room.players.every((player) => player.turnPoints === 0));
      assert.ok(rematch.room.players.every((player) => !player.guessedCorrectly));
      assert.notEqual(ctx.doodle.rooms.get(code)?.game?.id, firstGameId);
      await until(
        () => guest.latestRoom?.status === "playing" && guest.latestRoom.game?.phase === "choosing",
        "guest sees rematch",
      );
      await until(
        () =>
          host.chatResets > hostResetsBefore &&
          guest.chatResets > guestResetsBefore,
        "both clients receive chat reset on rematch",
      );
      const rematchRoom = ctx.doodle.rooms.get(code);
      assert.ok(rematchRoom);
      assert.equal(
        rematchRoom.chat.some((message) => message.text.includes(word)),
        false,
        "rematch chat history must not carry over the previous match's revealed word",
      );
      assert.equal(
        host.chats.some((message) => message.text.includes(word)),
        false,
        "host transcript should be cleared for the rematch",
      );

      // Finish the rematch, then return to the lobby.
      await driveToFinish(ctx, code);
      await until(
        () => host.latestRoom?.status === "finished",
        "rematch finished",
      );
      const guestLobby = expectErr(await call<RoomAck>(guest.socket, "doodle:return-lobby"));
      assert.equal(guestLobby.code, "HostOnly");
      const lobby = expectOk(await call<RoomAck>(host.socket, "doodle:return-lobby"));
      host.applyRoom(lobby.room);
      assert.equal(lobby.room.status, "lobby");
      assert.equal(lobby.room.game, null);
      assert.ok(lobby.room.players.every((player) => player.score === 0));
      assert.equal(lobby.room.players.find((player) => player.id === hostId)?.ready, true);
      assert.equal(lobby.room.players.find((player) => player.id === guestId)?.ready, false);
      await until(
        () => guest.latestRoom?.status === "lobby" && guest.latestRoom.game === null,
        "guest back in lobby",
      );

      // Settings unlock again in the lobby, and a new match can start.
      const patched = expectOk(
        await call<RoomAck>(host.socket, "doodle:settings", { rounds: 2, hints: 1 }),
      );
      assert.equal(patched.room.settings.rounds, 2);
      assert.equal(patched.room.settings.hints, 1);
      const restarted = expectOk(await call<RoomAck>(host.socket, "doodle:start"));
      host.applyRoom(restarted.room);
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.game?.phase, "choosing");
      assert.equal(restarted.room.game?.totalRounds, 2);
    });
  });
});

/* -------------------------------------------------------------------------
 * 5. Three-player games: guessed-player lockout, chat filter, reports,
 *    early turn end and the final leaderboard
 * ------------------------------------------------------------------------- */

interface ThreePlayerSetup {
  host: TestClient;
  guests: TestClient[];
  clients: TestClient[];
  code: string;
  inviteToken: string;
  hostId: string;
  guestIds: string[];
}

async function threePlayerLobby(
  ctx: TestContext,
  settings: Record<string, unknown> = {},
): Promise<ThreePlayerSetup> {
  const host = await ctx.connect();
  const created = await createRoom(ctx, host, settings);
  const guests: TestClient[] = [];
  const guestIds: string[] = [];
  const names = ["Mina", "Ravi"];
  for (let index = 0; index < names.length; index += 1) {
    const guest = await ctx.connect();
    const joined = await joinRoom(
      guest,
      created.room.code,
      created.you.inviteToken,
      names[index],
      index === 0 ? "rocket" : "bolt",
    );
    guests.push(guest);
    guestIds.push(joined.you.playerId);
  }
  return {
    host,
    guests,
    clients: [host, ...guests],
    code: created.room.code,
    inviteToken: created.you.inviteToken ?? "",
    hostId: created.you.playerId,
    guestIds,
  };
}

describe("DoodleRush three-player rules", () => {
  test("guessed players are locked out, the drawer cannot leak the word, chat is rate-limited and reports are recorded", async () => {
    await withDoodle({}, async (ctx) => {
      const { clients, code } = await threePlayerLobby(ctx, {
        rounds: 1,
        drawSeconds: 60,
        wordChoices: 2,
        hints: 0,
        category: "animals",
        difficulty: "easy",
      });
      await startMatch(clients[0], clients);

      const room = ctx.doodle.rooms.get(code);
      assert.ok(room?.game);
      const drawerId = room.game.drawerId;
      assert.ok(drawerId);
      const drawer = clientForPlayer(clients, drawerId);
      const guessers = clients.filter((client) => client.playerId !== drawerId);
      const g1 = guessers[0];
      const g2 = guessers[1];
      assert.ok(g1 && g2, "two guessers must be present");
      const drawerName = drawer.latestRoom?.players.find((p) => p.id === drawerId)?.name ?? "";

      autoPickAndDraw(ctx);
      await until(
        () => clients.every((client) => client.latestRoom?.game?.phase === "drawing"),
        "all three clients in the drawing phase",
      );
      const game = room.game;
      assert.equal(game.phase, "drawing");
      const secret = game.word;
      assert.ok(secret);
      const word = secret.word;

      // The drawer can never guess while drawing.
      const drawerGuess = expectErr(
        await call<GuessAck>(drawer.socket, "doodle:guess", { text: word }),
      );
      assert.equal(drawerGuess.code, "DrawerCannotGuess");

      // Drawer chat cannot contain the secret word or its aliases, even when
      // spacing/case/punctuation is disguised or it is embedded in a sentence.
      const disguised = word
        .toUpperCase()
        .split("")
        .join("  ");
      const leak = expectErr(
        await call<ChatAck>(drawer.socket, "doodle:chat", {
          text: `the answer is ${disguised}!`,
        }),
      );
      assert.equal(leak.code, "SecretLeak");
      const alias = secret.aliases[0];
      if (alias) {
        ctx.advance(1_000);
        const aliasLeak = expectErr(
          await call<ChatAck>(drawer.socket, "doodle:chat", {
            text: `maybe ${alias}?`,
          }),
        );
        assert.equal(aliasLeak.code, "SecretLeak");
      }
      ctx.advance(1_000);
      const drawerChat = expectOk(
        await call<ChatAck>(drawer.socket, "doodle:chat", {
          text: "Watch closely!",
        }),
      );
      assert.equal(drawerChat.message.kind, "chat");
      assert.equal(drawerChat.message.name, drawerName);
      assert.equal(drawerChat.message.text, "Watch closely!");
      await until(
        () => g1.chats.some((message) => message.text === "Watch closely!"),
        "drawer chat broadcast",
      );
      assert.equal(
        g1.chats.some((message) => message.text.toLowerCase().includes(word.toLowerCase())),
        false,
        "no rejected drawer message should ever be broadcast",
      );

      // Wrong guess goes to chat for everyone.
      const g1Name = g1.latestRoom?.players.find((p) => p.id === g1.playerId)?.name ?? "";
      const g2Name = g2.latestRoom?.players.find((p) => p.id === g2.playerId)?.name ?? "";
      const wrong = expectOk(
        await call<GuessAck>(g1.socket, "doodle:guess", { text: "zzzz" }),
      );
      assert.deepEqual({ correct: wrong.correct, points: wrong.points }, { correct: false, points: 0 });
      const wrongMessage = await until(
        () => g2.chats.find((message) => message.kind === "guess" && message.text === "zzzz") ?? null,
        "wrong guess broadcast",
      );
      assert.equal(wrongMessage.playerId, g1.playerId);
      assert.equal(wrongMessage.name, g1Name);
      const g1GuessRate = expectErr(
        await call<GuessAck>(g1.socket, "doodle:guess", { text: "zzzy" }),
      );
      assert.equal(g1GuessRate.code, "RateLimited");

      // First correct guess: score is awarded, the turn stays live, and the
      // guessed player is shut out of both guessing and chat until it ends.
      ctx.advance(1_000);
      const startAt = game.drawStartedAt ?? 0;
      const elapsed1 = ctx.clock.now - startAt;
      const expected1 = guessPoints(60_000 - elapsed1, 60_000);
      assert.ok(expected1 > 50 && expected1 < 1000);
      const correct1 = expectOk(
        await call<GuessAck>(g1.socket, "doodle:guess", {
          text: `${word.toUpperCase()}!!`,
        }),
      );
      assert.deepEqual(
        { correct: correct1.correct, points: correct1.points },
        { correct: true, points: expected1 },
      );
      const roomMid = ctx.doodle.rooms.get(code);
      assert.ok(roomMid?.game);
      assert.equal(roomMid.game.phase, "drawing", "turn stays live while another guesser remains");
      assert.equal(
        roomMid.players.find((p) => p.id === g1.playerId)?.score,
        expected1,
      );
      assert.equal(
        roomMid.players.find((p) => p.id === drawerId)?.score,
        100,
      );
      assert.equal(
        roomMid.players.find((p) => p.id === g1.playerId)?.guessedCorrectly,
        true,
      );
      const lockGuess = expectErr(
        await call<GuessAck>(g1.socket, "doodle:guess", { text: "anything" }),
      );
      assert.equal(lockGuess.code, "AlreadyGuessed");
      const lockChat = expectErr(
        await call<ChatAck>(g1.socket, "doodle:chat", { text: "I know it!" }),
      );
      assert.equal(lockChat.code, "AlreadyGuessed");
      assert.equal(
        g2.chats.some((message) => message.text === "I know it!"),
        false,
      );

      // Chat rate limit for the remaining guesser (1000 ms).
      const g2Chat1 = expectOk(
        await call<ChatAck>(g2.socket, "doodle:chat", { text: "hello there" }),
      );
      assert.equal(g2Chat1.message.kind, "chat");
      const g2ChatLimited = expectErr(
        await call<ChatAck>(g2.socket, "doodle:chat", { text: "too fast" }),
      );
      assert.equal(g2ChatLimited.code, "RateLimited");
      ctx.advance(999);
      const g2ChatStillLimited = expectErr(
        await call<ChatAck>(g2.socket, "doodle:chat", { text: "still too fast" }),
      );
      assert.equal(g2ChatStillLimited.code, "RateLimited");
      ctx.advance(1);
      const g2Chat2 = expectOk(
        await call<ChatAck>(g2.socket, "doodle:chat", { text: "hello again" }),
      );
      assert.equal(g2Chat2.message.kind, "chat");
      const chatTexts = g2.chats.map((message) => message.text);
      assert.ok(chatTexts.includes("hello there"));
      assert.ok(chatTexts.includes("hello again"));
      assert.equal(chatTexts.includes("too fast"), false);
      assert.equal(chatTexts.includes("still too fast"), false);

      // Reporting records moderation data, broadcasts only an anonymous
      // notice, and is rate-limited and validated.
      expectOk(
        await call<DoodleAck>(g2.socket, "doodle:report", {
          messageId: wrongMessage.id,
          reason: "  spam  ",
        }),
      );
      const roomReport = ctx.doodle.rooms.get(code);
      assert.equal(roomReport?.reports.length, 1);
      assert.equal(roomReport?.reports[0].reporterId, g2.playerId);
      assert.equal(roomReport?.reports[0].messageId, wrongMessage.id);
      assert.equal(roomReport?.reports[0].reason, "spam");
      await until(
        () =>
          clients.every((client) =>
            client.chats.some(
              (message) =>
                message.kind === "system" &&
                message.text.includes("flagged for review"),
            ),
          ),
        "report notice broadcast",
      );
      const reportNotice = g1.chats.find((message) => message.text.includes("flagged for review"));
      assert.equal(
        reportNotice?.text,
        "A chat message was flagged for review. Hosts can remove players who break the rules.",
      );
      assert.equal(reportNotice?.playerId ?? null, null);
      assert.notEqual(g2Name, "");
      assert.notEqual(g1Name, "");
      const reportLimited = expectErr(
        await call<DoodleAck>(g2.socket, "doodle:report", {
          messageId: wrongMessage.id,
        }),
      );
      assert.equal(reportLimited.code, "RateLimited");
      ctx.advance(1_000);
      const reportMissing = expectErr(
        await call<DoodleAck>(g2.socket, "doodle:report", {
          messageId: "m-does-not-exist",
        }),
      );
      assert.equal(reportMissing.code, "MessageNotFound");
      const reportInvalid = expectErr(
        await call<DoodleAck>(g2.socket, "doodle:report", {
          messageId: wrongMessage.id,
          reason: "x".repeat(121),
        }),
      );
      assert.equal(reportInvalid.code, "Invalid");
      assert.equal(ctx.doodle.rooms.get(code)?.reports.length, 1);

      // Second correct guess ends the turn early for all eligible guessers.
      const elapsed2 = ctx.clock.now - startAt;
      const expected2 = guessPoints(60_000 - elapsed2, 60_000);
      assert.equal(elapsed2, elapsed1 + 2_000);
      assert.ok(expected2 < expected1);
      const correct2 = expectOk(
        await call<GuessAck>(g2.socket, "doodle:guess", { text: `  ${word}  ` }),
      );
      assert.deepEqual(
        { correct: correct2.correct, points: correct2.points },
        { correct: true, points: expected2 },
      );
      await until(
        () => clients.every((client) => client.latestRoom?.game?.phase === "turn-results"),
        "all clients see early turn end",
      );
      const results = clients[0].latestRoom?.game?.results;
      assert.ok(results);
      assert.equal(results.reason, "all-guessed");
      assert.equal(results.word, word);
      assert.equal(results.drawerId, drawerId);
      assert.equal(results.drawerPoints, 200);
      assert.equal(results.correct.length, 2);
      assert.deepEqual(
        results.correct.map((entry) => ({
          playerId: entry.playerId,
          points: entry.points,
          ms: entry.ms,
        })),
        [
          { playerId: g1.playerId, points: expected1, ms: elapsed1 },
          { playerId: g2.playerId, points: expected2, ms: elapsed2 },
        ],
      );
      assert.equal(results.failed.length, 0);
      for (const client of clients) {
        assert.equal(client.latestRoom?.secretWord, word);
        assert.equal(client.latestRoom?.wordChoices, null);
      }
      const roomResults = ctx.doodle.rooms.get(code);
      assert.equal(roomResults?.players.find((p) => p.id === drawerId)?.score, 200);
      assert.equal(roomResults?.players.find((p) => p.id === drawerId)?.drawerPoints, 200);
      assert.equal(roomResults?.players.find((p) => p.id === g1.playerId)?.score, expected1);
      assert.equal(roomResults?.players.find((p) => p.id === g2.playerId)?.score, expected2);
      assert.equal(roomResults?.game?.phase, "turn-results");

      // Lockout lifts once the turn results are showing (chat unlocked again).
      const g1ChatUnlocked = expectOk(
        await call<ChatAck>(g1.socket, "doodle:chat", { text: "good game" }),
      );
      assert.equal(g1ChatUnlocked.message.kind, "chat");
      const g1GuessDuringResults = expectErr(
        await call<GuessAck>(g1.socket, "doodle:guess", { text: word }),
      );
      assert.equal(g1GuessDuringResults.code, "NotDrawing");

      // Drive the rest of the match to completion.
      await driveToFinish(ctx, code);
      await until(
        () => clients.every((client) => client.latestRoom?.status === "finished"),
        "all clients see the final leaderboard",
      );
      const final = clients[0].latestRoom?.game?.finalResults;
      assert.ok(final);
      assert.equal(final.totalTurnsCompleted, 3);
      assert.equal(final.roundsPlayed, 1);
      assert.equal(final.rankings.length, 3);
      assert.equal(final.winnerId, g1.playerId);
      assert.equal(final.winnerName, g1Name);
      assert.deepEqual(
        final.rankings.map((entry) => ({
          rank: entry.rank,
          playerId: entry.playerId,
          score: entry.score,
          correctGuesses: entry.correctGuesses,
          drawerPoints: entry.drawerPoints,
        })),
        [
          {
            rank: 1,
            playerId: g1.playerId,
            score: expected1,
            correctGuesses: 1,
            drawerPoints: 0,
          },
          {
            rank: 2,
            playerId: g2.playerId,
            score: expected2,
            correctGuesses: 1,
            drawerPoints: 0,
          },
          {
            rank: 3,
            playerId: drawerId,
            score: 200,
            correctGuesses: 0,
            drawerPoints: 200,
          },
        ],
      );
      assert.deepEqual(final.fastestGuess, {
        playerId: g1.playerId,
        name: g1Name,
        ms: elapsed1,
        points: expected1,
      });
      assert.deepEqual(final.bestDrawer, {
        playerId: drawerId,
        name: drawerName,
        points: 200,
      });
      assert.equal(ctx.history.length, 1);
      assert.equal((ctx.history[0].playerResults as unknown[]).length, 3);
      assert.equal(ctx.history[0].winnerId, g1.playerId);
    });
  });
});

/* -------------------------------------------------------------------------
 * 6. Round rotation across multiple rounds
 * ------------------------------------------------------------------------- */

describe("DoodleRush round rotation", () => {
  test("three players draw once per round in rotated order: A B C then B C A", async () => {
    await withDoodle({}, async (ctx) => {
      const { host, clients, code } = await threePlayerLobby(ctx, {
        rounds: 2,
        drawSeconds: 30,
        wordChoices: 2,
        hints: 0,
        category: "animals",
        difficulty: "easy",
      });
      await startMatch(host, clients);

      const gameOf = () => {
        const room = ctx.doodle.rooms.get(code);
        if (!room?.game) throw new Error("expected a live game");
        return room.game;
      };
      const order = [...gameOf().turnOrder];
      assert.equal(order.length, 3);
      assert.equal(new Set(order).size, 3);
      assert.equal(gameOf().totalRounds, 2);
      assert.equal(gameOf().totalTurnsPlanned, 6);

      const drawers: string[] = [];
      for (let turn = 1; turn <= 6; turn += 1) {
        await until(
          () => {
            const game = ctx.doodle.rooms.get(code)?.game;
            return game && game.turnNumber === turn && game.phase === "choosing"
              ? true
              : null;
          },
          `turn ${turn} choosing`,
        );
        const game = gameOf();
        assert.equal(game.round, turn <= 3 ? 1 : 2);
        assert.ok(game.drawerId);
        drawers.push(game.drawerId);
        if (turn === 1) {
          assert.equal(game.results, null);
          assert.equal(game.turnsCompleted, 0);
        }

        ctx.advance(WORD_CHOICE_MS);
        ctx.tick();
        await until(
          () => (ctx.doodle.rooms.get(code)?.game?.phase === "drawing" ? true : null),
          `turn ${turn} drawing`,
        );
        assert.equal(gameOf().turnNumber, turn);
        assert.ok(gameOf().word);

        ctx.advance(30_000);
        ctx.tick();
        await until(
          () => (ctx.doodle.rooms.get(code)?.game?.phase === "turn-results" ? true : null),
          `turn ${turn} results`,
        );
        assert.equal(gameOf().results?.reason, "timeout");
        assert.equal(gameOf().turnsCompleted, turn);

        ctx.advance(TURN_RESULTS_MS);
        ctx.tick();
      }

      assert.equal(ctx.doodle.rooms.get(code)?.status, "finished");
      await until(
        () => host.latestRoom?.status === "finished",
        "host sees finished match",
      );
      assert.equal(gameOf().round, 2);
      assert.deepEqual(drawers.slice(0, 3), order);
      assert.deepEqual(drawers.slice(3), [order[1], order[2], order[0]]);
      const final = host.latestRoom?.game?.finalResults;
      assert.ok(final);
      assert.equal(final.totalTurnsCompleted, 6);
      assert.equal(final.roundsPlayed, 2);
      assert.equal(final.rankings.length, 3);
      assert.equal(ctx.history.length, 1);
      assert.equal(ctx.history[0].totalTurnsCompleted, 6);
    });
  });
});

/* -------------------------------------------------------------------------
 * 7. Drawer disconnect grace and recovery
 * ------------------------------------------------------------------------- */

describe("DoodleRush drawer disconnect handling", () => {
  test("a reconnect clears the drawer grace timer; a second disconnect skips the turn", async () => {
    await withDoodle({}, async (ctx) => {
      const { host, guest, code, hostId, guestId } = await twoPlayerLobby(ctx, {
        rounds: 1,
        drawSeconds: 60,
        wordChoices: 2,
        hints: 0,
        category: "animals",
        difficulty: "easy",
      });
      const clients = [host, guest];
      await startMatch(host, clients);
      autoPickAndDraw(ctx);
      await until(
        () => {
          const game = ctx.doodle.rooms.get(code)?.game;
          return game?.phase === "drawing" && game.word ? true : null;
        },
        "drawing started",
      );
      const room = ctx.doodle.rooms.get(code);
      assert.ok(room?.game);
      const drawerId = room.game.drawerId;
      assert.ok(drawerId);
      const word = room.game.word?.word ?? null;
      const drawer = clientForPlayer(clients, drawerId);
      const guesser = clientForPlayer(clients, drawerId === hostId ? guestId : hostId);
      const seatToken = drawer.currentYou?.token;
      assert.ok(seatToken);

      // First disconnect: reconnect inside the grace window clears the timer.
      drawer.socket.disconnect();
      await until(
        () => {
          const current = ctx.doodle.rooms.get(code);
          const player = current?.players.find((entry) => entry.id === drawerId);
          return player && !player.connected && current?.game?.drawerDisconnectedAt !== null
            ? true
            : null;
        },
        "drawer marked disconnected",
      );
      const reconnected = await ctx.connect();
      const restored = expectOk(
        await call<JoinAck>(reconnected.socket, "doodle:join", {
          code,
          seatToken,
        }),
      );
      reconnected.currentYou = restored.you;
      reconnected.applyRoom(restored.room);
      assert.equal(restored.you.playerId, drawerId);
      assert.equal(restored.room.players.find((p) => p.id === drawerId)?.connected, true);
      await until(
        () => (ctx.doodle.rooms.get(code)?.game?.drawerDisconnectedAt === null ? true : null),
        "reconnect clears drawer grace",
      );
      ctx.advance(DRAWER_GRACE_MS);
      ctx.tick();
      assert.equal(ctx.doodle.rooms.get(code)?.game?.phase, "drawing");
      assert.equal(ctx.doodle.rooms.get(code)?.game?.turnsCompleted, 0);

      // Second disconnect: the grace window expires and the turn is skipped.
      reconnected.socket.disconnect();
      await until(
        () => {
          const current = ctx.doodle.rooms.get(code);
          const player = current?.players.find((entry) => entry.id === drawerId);
          return player && !player.connected && current?.game?.drawerDisconnectedAt !== null
            ? true
            : null;
        },
        "drawer marked disconnected again",
      );
      ctx.advance(DRAWER_GRACE_MS - 1);
      ctx.tick();
      assert.equal(ctx.doodle.rooms.get(code)?.game?.phase, "drawing");
      ctx.advance(1);
      ctx.tick();
      const results = await until(
        () => {
          const game = ctx.doodle.rooms.get(code)?.game;
          return game?.phase === "turn-results" ? game.results : null;
        },
        "turn skipped after drawer grace",
      );
      assert.ok(results);
      assert.equal(results.reason, "drawer-disconnected");
      assert.equal(results.word, word);
      assert.equal(results.drawerId, drawerId);
      assert.equal(results.drawerPoints, 0);
      assert.equal(results.correct.length, 0);
      assert.equal(results.failed.length, 1);
      assert.equal(results.failed[0].playerId, guesser.playerId);
      assert.equal(ctx.doodle.rooms.get(code)?.game?.drawerDisconnectedAt, null);
      await until(
        () =>
          guesser.latestRoom?.game?.phase === "turn-results" &&
          guesser.latestRoom.game.results?.reason === "drawer-disconnected",
        "guesser sees the skipped turn",
      );

      // The rest of the match still resolves cleanly and records history.
      await driveToFinish(ctx, code);
      await until(
        () => host.latestRoom?.status === "finished",
        "host sees finished match",
      );
      const final = host.latestRoom?.game?.finalResults;
      assert.ok(final);
      assert.equal(final.totalTurnsCompleted, 2);
      assert.equal(final.roundsPlayed, 1);
      assert.equal(final.rankings.length, 2);
      assert.equal(ctx.history.length, 1);
      assert.equal(ctx.history[0].totalTurnsCompleted, 2);
    });
  });
});

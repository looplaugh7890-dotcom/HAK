/**
 * UNO realtime protocol integration tests (rooms, seats, actions, redaction,
 * bot/away turn driver, rematch/reopen).
 *
 * Boots a real Socket.IO server with the `/uno` namespace on an ephemeral
 * port and drives it through real `socket.io-client` sockets — no transport
 * mocks. Bot/away delays and randomness are injectable.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as HttpServer } from "node:http";
import { Server, type Server as IoServer } from "socket.io";
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import {
  attachUno,
  type UnoServerHandle,
  type UnoServerOptions,
} from "../server/uno";
import type {
  PublicUnoRoom,
  UnoAck,
  UnoAckError,
  UnoChatMessage,
  UnoJoinAck,
  UnoVoiceJoinAck,
  UnoVoiceListPayload,
  UnoVoiceSignalPayload,
} from "@/lib/uno/protocol";
import {
  applyUnoAction,
  createUnoGame,
  getPlayableCardIds,
  publicUnoState,
} from "@/lib/uno/engine";
import {
  UNO_DEFAULT_SEED,
  type UnoBotLevel,
  type UnoCard,
  type UnoCardColor,
  type UnoRank,
  type UnoState,
} from "@/lib/uno/types";

type JoinAck = UnoAck<UnoJoinAck>;
type RoomAck = UnoAck<{ room: PublicUnoRoom }>;
type ChatAck = UnoAck<{ message: UnoChatMessage }>;
type VoiceJoinAck = UnoAck<UnoVoiceJoinAck>;
type LeaveAck = UnoAck<object>;

const DEFAULT_RNG = 0.4;
const DEFAULT_SEED = Math.floor(DEFAULT_RNG * 0x100000000) >>> 0;
/** Long enough that no bot/away timer fires during non-driver tests. */
const QUIET_TIMERS = { botDelayMs: 60_000, awayDelayMs: 60_000 } as const;

interface TestContext {
  httpServer: HttpServer;
  io: IoServer;
  uno: UnoServerHandle;
  url: string;
  connect: () => Promise<ClientSocket>;
}

function socketId(socket: ClientSocket): string {
  assert.ok(socket.id, "connected socket must have an id");
  return socket.id;
}

function expectOk<T extends object>(ack: UnoAck<T>): T {
  if (!ack.ok) assert.fail(`Expected an ok acknowledgement, got ${ack.code}: ${ack.error}`);
  return ack;
}

function expectErr<T extends object>(ack: UnoAck<T>): UnoAckError {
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

function nextRoom(
  socket: ClientSocket,
  predicate: (room: PublicUnoRoom) => boolean,
  timeoutMs = 2000,
): Promise<PublicUnoRoom> {
  return new Promise<PublicUnoRoom>((resolve, reject) => {
    const onRoom = (room: PublicUnoRoom): void => {
      if (!predicate(room)) return;
      cleanup();
      resolve(room);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a matching uno:room broadcast"));
    }, timeoutMs);
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off("uno:room", onRoom);
    };
    socket.on("uno:room", onRoom);
  });
}

function nextEvent<T>(
  socket: ClientSocket,
  event: string,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onEvent = (payload: T): void => {
      if (!predicate(payload)) return;
      cleanup();
      resolve(payload);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off(event, onEvent);
    };
    socket.on(event, onEvent);
  });
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
  label = "condition",
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function withUno(
  options: UnoServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const uno = attachUno(io, {
    sweepIntervalMs: 10,
    emptyRoomTtlMs: 60_000,
    rng: () => DEFAULT_RNG,
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/uno`;
  const sockets: ClientSocket[] = [];

  const connect = async (): Promise<ClientSocket> => {
    const socket = ioc(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      timeout: 4000,
    });
    sockets.push(socket);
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
    return socket;
  };

  try {
    await run({ httpServer, io, uno, url, connect });
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    await uno.close();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  }
}

function codeFrom(ack: JoinAck): {
  code: string;
  token: string;
  seat: number | null;
  room: PublicUnoRoom;
  messages: UnoChatMessage[];
} {
  const ok = expectOk(ack);
  return {
    code: ok.room.code,
    token: ok.you.token,
    seat: ok.you.seat,
    room: ok.room,
    messages: ok.messages,
  };
}

function card(id: string, color: UnoCardColor, rank: UnoRank): UnoCard {
  return { id, color, rank };
}

const red = (rank: UnoRank, id = `red-${rank}`) => card(id, "red", rank);
const blue = (rank: UnoRank, id = `blue-${rank}`) => card(id, "blue", rank);
const green = (rank: UnoRank, id = `green-${rank}`) => card(id, "green", rank);
const yellow = (rank: UnoRank, id = `yellow-${rank}`) => card(id, "yellow", rank);

function makeState(overrides: Partial<UnoState> & { hands: UnoCard[][] }): UnoState {
  const players = overrides.hands.length;
  return {
    players,
    drawPile: [],
    discard: [red("7", "top-red-7")],
    activeColor: "red",
    turn: 0,
    direction: 1,
    phase: "play",
    pendingColor: null,
    drawnCardId: null,
    unoCalled: false,
    active: Array.from({ length: players }, () => true),
    winner: null,
    winReason: null,
    lastAction: null,
    actionSeq: 0,
    rngState: UNO_DEFAULT_SEED,
    ...overrides,
  };
}

function findSeed(players: number, rank: UnoRank): number {
  for (let seed = 0; seed < 4000; seed += 1) {
    if (createUnoGame({ players, seed }).discard[0].rank === rank) return seed;
  }
  throw new Error(`no opening ${rank} seed found`);
}

/* -------------------------------------------------------------------------
 * Rooms, seats and host controls
 * ----------------------------------------------------------------------- */

describe("UNO socket: rooms and seats", () => {
  test("create returns a 5-char code, red host seat and private token; validation is enforced", async () => {
    await withUno(QUIET_TIMERS, async ({ connect }) => {
      const host = await connect();

      expectErr(await call<JoinAck>(host, "uno:create", { name: "" }));
      expectErr(await call<JoinAck>(host, "uno:create", { name: "   " }));
      expectErr(await call<JoinAck>(host, "uno:create", { name: "x".repeat(21) }));
      expectErr(await call<JoinAck>(host, "uno:create", { name: "A\u0001B" }));

      const created = codeFrom(await call<JoinAck>(host, "uno:create", { name: "  Ada  " }));
      assert.match(created.code, /^[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(created.room.status, "waiting");
      assert.equal(created.room.state, null);
      assert.equal(created.room.yourSeat, 0);
      assert.deepEqual(created.room.seats, [
        {
          seat: 0,
          name: "Ada",
          isBot: false,
          isHost: true,
          connected: true,
          botLevel: null,
        },
      ]);
      const ok = expectOk(await call<JoinAck>(host, "uno:create", { name: "Ada2" }));
      void ok;
    });
  });

  test("create sets up the host identity and refuses game commands before start", async () => {
    await withUno(QUIET_TIMERS, async ({ connect }) => {
      const host = await connect();
      const created = expectOk(await call<JoinAck>(host, "uno:create", { name: "  Ada  " }));
      assert.match(created.room.code, /^[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(created.room.status, "waiting");
      assert.equal(created.room.state, null);
      assert.equal(created.room.yourSeat, 0);
      assert.equal(created.room.revision, 1);
      assert.deepEqual(created.room.seats, [
        {
          seat: 0,
          name: "Ada",
          isBot: false,
          isHost: true,
          connected: true,
          botLevel: null,
        },
      ]);
      assert.equal(created.you.token.length >= 8, true);
      assert.equal(created.you.seat, 0);
      assert.equal(created.you.spectator, false);
      assert.equal(created.you.isHost, true);
      assert.equal(created.you.name, "Ada");
      assert.deepEqual(created.messages, []);

      const notPlaying = expectErr(
        await call<RoomAck>(host, "uno:action", { action: { type: "draw" } }),
      );
      assert.equal(notPlaying.code, "NotPlaying");
      const notEnough = expectErr(await call<RoomAck>(host, "uno:start"));
      assert.equal(notEnough.code, "NotEnoughPlayers");
      const rematchWaiting = expectErr(await call<RoomAck>(host, "uno:rematch"));
      assert.equal(rematchWaiting.code, "NotFinished");
      const reopenWaiting = expectErr(await call<RoomAck>(host, "uno:reopen"));
      assert.equal(reopenWaiting.code, "NotFinished");
    });
  });

  test("join is case-insensitive, reclaims with a token, caps at 10 seats and makes extras spectators", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const extra = await connect();
      const { code, token: hostToken } = codeFrom(
        await call<JoinAck>(host, "uno:create", { name: "Host" }),
      );

      expectErr(await call<JoinAck>(guest, "uno:join", { code: "ZZZZZ", name: "Guest" }));
      expectErr(await call<JoinAck>(guest, "uno:join", { code: "AB", name: "Guest" }));
      expectErr(await call<JoinAck>(guest, "uno:join", { code, name: "  " }));

      const guestRoomUpdate = nextRoom(host, (room) => room.seats.length === 2);
      const joined = expectOk(
        await call<JoinAck>(guest, "uno:join", {
          code: ` ${code.toLowerCase()} `,
          name: "Guest",
        }),
      );
      assert.equal(joined.you.seat, 1);
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.you.spectator, false);
      assert.notEqual(joined.you.token, hostToken);
      const twoSeats = await guestRoomUpdate;
      assert.deepEqual(
        twoSeats.seats.map((seat) => [seat.seat, seat.name, seat.isBot, seat.isHost]),
        [
          [0, "Host", false, true],
          [1, "Guest", false, false],
        ],
      );

      // Fill the remaining 8 seats with bots (10 total, the UNO maximum).
      const botNames: string[] = [];
      for (let i = 0; i < 8; i += 1) {
        const added = expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
        const bot = added.room.seats[added.room.seats.length - 1];
        assert.equal(bot.isBot, true);
        assert.equal(bot.botLevel, "medium");
        botNames.push(bot.name);
      }
      assert.deepEqual(botNames, [
        "Ruby Bot",
        "Amber Bot",
        "Jade Bot",
        "Cobalt Bot",
        "Sunny Bot",
        "Olive Bot",
        "Coral Bot",
        "Violet Bot",
      ]);
      const full = expectErr(await call<RoomAck>(host, "uno:add-bot", { level: "hard" }));
      assert.equal(full.code, "RoomFull");
      assert.equal(uno.rooms.get(code)?.seats.length, 10);

      // The 11th human joins as a spectator: no seat, no token, no actions.
      const spectated = expectOk(await call<JoinAck>(extra, "uno:join", { code, name: "Watcher" }));
      assert.equal(spectated.you.spectator, true);
      assert.equal(spectated.you.seat, null);
      assert.equal(spectated.you.token, "");
      assert.equal(spectated.you.isHost, false);
      assert.equal(spectated.room.yourSeat, null);
      assert.equal(spectated.room.seats.length, 10);
      const spectAction = expectErr(
        await call<RoomAck>(extra, "uno:action", { action: { type: "draw" } }),
      );
      assert.equal(spectAction.code, "NotSeated");
      for (const [event, payload] of [
        ["uno:add-bot", {}],
        ["uno:update-bot", { seat: 2, level: "easy" }],
        ["uno:remove-seat", { seat: 2 }],
        ["uno:start", undefined],
        ["uno:rematch", undefined],
        ["uno:reopen", undefined],
      ] as const) {
        const refused =
          payload === undefined
            ? expectErr(await call<RoomAck>(extra, event))
            : expectErr(await call<RoomAck>(extra, event, payload));
        assert.equal(refused.code, "NotHost");
      }

      // A fresh socket presenting the guest's token reclaims the seat even
      // with a full table and a different name in the payload.
      const reclaimer = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(reclaimer, "uno:join", {
          code,
          name: "Someone Else",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.seat, 1);
      assert.equal(reclaimed.you.name, "Guest");
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.you.token, joined.you.token);
      assert.equal(reclaimed.room.seats.length, 10);
      assert.equal(reclaimed.room.seats[1].name, "Guest");

      // A wrong token is ignored: with the table full it falls back to spectator.
      const stranger = await connect();
      const strangerAck = expectOk(
        await call<JoinAck>(stranger, "uno:join", {
          code,
          name: "Stranger",
          token: "not-a-real-token-value",
        }),
      );
      assert.equal(strangerAck.you.spectator, true);
      assert.equal(strangerAck.you.seat, null);
    });
  });

  test("removing a bot reindexes later seats, members and token reclaims", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<RoomAck>(host, "uno:add-bot", { level: "hard" }));
      const joined = expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      assert.equal(joined.you.seat, 2);

      // Only the host can remove seats, and never their own or an occupied human seat.
      assert.equal(
        expectErr(await call<RoomAck>(guest, "uno:remove-seat", { seat: 1 })).code,
        "NotHost",
      );
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:remove-seat", { seat: 0 })).code,
        "HostSeat",
      );
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:remove-seat", { seat: 2 })).code,
        "SeatOccupied",
      );
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:remove-seat", { seat: 9 })).code,
        "NotFound",
      );
      expectErr(await call<RoomAck>(host, "uno:remove-seat", { seat: -1 }));

      // Remove the bot at seat 1: the guest shifts from seat 2 to seat 1.
      const guestSaw = nextRoom(guest, (room) => room.seats.length === 2);
      const removed = expectOk(await call<RoomAck>(host, "uno:remove-seat", { seat: 1 }));
      assert.deepEqual(
        removed.room.seats.map((seat) => [seat.seat, seat.name, seat.isBot, seat.isHost]),
        [
          [0, "Host", false, true],
          [1, "Guest", false, false],
        ],
      );
      const shifted = await guestSaw;
      assert.equal(shifted.yourSeat, 1);
      assert.equal(shifted.seats[1].name, "Guest");
      const room = uno.rooms.get(code);
      assert.ok(room);
      assert.equal(room.members.get(socketId(guest))?.seat, 1);
      assert.equal(room.hostSeat, 0);

      // A plain disconnect keeps the (shifted) seat reserved for reclaim.
      const guestGone = nextRoom(host, (r) => r.seats[1]?.connected === false);
      guest.disconnect();
      const afterDrop = await guestGone;
      assert.equal(afterDrop.seats.length, 2);
      assert.equal(afterDrop.seats[1].isBot, false);
      assert.equal(uno.rooms.get(code)?.seats[1].sockets.size, 0);

      const back = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(back, "uno:join", {
          code,
          name: "Guest",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.seat, 1);
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.you.name, "Guest");
      assert.equal(reclaimed.room.seats[1].connected, true);

      // An explicit leave while waiting frees the seat; the last human leaving
      // deletes the room (no human seats remain to host it).
      const afterLeaveSaw = nextRoom(host, (r) => r.seats.length === 1);
      expectOk(await call<LeaveAck>(back, "uno:leave"));
      assert.equal((await afterLeaveSaw).seats.length, 1);
      assert.equal(uno.rooms.get(code)?.members.size, 1);
      expectOk(await call<LeaveAck>(host, "uno:leave"));
      assert.equal(uno.rooms.has(code), false);
    });
  });

  test("explicit host leave frees the seat, transfers host and a bot-only room is deleted", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:add-bot", { level: "easy" }));

      const sawTransfer = nextRoom(guest, (room) => room.seats.length === 2);
      expectOk(await call<LeaveAck>(host, "uno:leave"));
      const afterLeave = await sawTransfer;
      assert.deepEqual(
        afterLeave.seats.map((seat) => [seat.seat, seat.name, seat.isBot, seat.isHost]),
        [
          [0, "Guest", false, true],
          [1, "Ruby Bot", true, false],
        ],
      );
      assert.equal(afterLeave.yourSeat, 0);
      assert.equal(uno.rooms.get(code)?.hostSeat, 0);
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:start")).code,
        "NotInRoom",
        "the departed host is no longer in a room",
      );

      // A newcomer takes the next seat after the bot.
      const newcomer = await connect();
      const joinedNew = expectOk(await call<JoinAck>(newcomer, "uno:join", { code, name: "New" }));
      assert.equal(joinedNew.you.seat, 2);
      assert.equal(joinedNew.you.isHost, false);
      assert.equal(joinedNew.room.seats[2].isHost, false);

      // The new host leaves: the bot stays at seat 0 and the newcomer becomes host.
      const sawSecond = nextRoom(newcomer, (room) => room.seats.length === 2);
      expectOk(await call<LeaveAck>(guest, "uno:leave"));
      const second = await sawSecond;
      assert.equal(second.yourSeat, 1);
      assert.deepEqual(
        second.seats.map((seat) => [seat.seat, seat.name, seat.isBot, seat.isHost]),
        [
          [0, "Ruby Bot", true, false],
          [1, "New", false, true],
        ],
      );
      assert.equal(uno.rooms.get(code)?.hostSeat, 1);
      const room = uno.rooms.get(code);
      assert.ok(room);
      assert.equal(room.members.get(socketId(newcomer))?.seat, 1);

      // Leaving as the last human deletes the room even though a bot remains.
      expectOk(await call<LeaveAck>(newcomer, "uno:leave"));
      assert.equal(uno.rooms.has(code), false);
    });
  });

  test("empty rooms survive briefly for reclaim, then the sweep evicts them; maxRooms is enforced", async () => {
    await withUno(
      { emptyRoomTtlMs: 500, sweepIntervalMs: 10, ...QUIET_TIMERS },
      async ({ connect, uno }) => {
        const host = await connect();
        const { code, token } = codeFrom(
          await call<JoinAck>(host, "uno:create", { name: "Host" }),
        );
        host.disconnect();
        await waitFor(
          () => uno.rooms.get(code)?.members.size === 0,
          2000,
          "empty room members",
        );
        assert.equal(uno.rooms.has(code), true);

        const again = await connect();
        const reclaimed = expectOk(
          await call<JoinAck>(again, "uno:join", { code, name: "Host", token }),
        );
        assert.equal(reclaimed.you.seat, 0);
        assert.equal(reclaimed.you.isHost, true);
        assert.equal(reclaimed.you.spectator, false);
        assert.equal(uno.rooms.has(code), true);

        // Creating a new room moves the socket out of the old one.
        const second = codeFrom(await call<JoinAck>(again, "uno:create", { name: "Host" }));
        assert.notEqual(second.code, code);
        assert.equal(uno.rooms.get(code)?.members.size, 0);

        again.disconnect();
        await waitFor(
          () => !uno.rooms.has(second.code),
          2000,
          "empty room eviction",
        );
      },
    );

    await withUno({ maxRooms: 1, ...QUIET_TIMERS }, async ({ connect, uno }) => {
      const host = await connect();
      const other = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      const busy = expectErr(await call<JoinAck>(other, "uno:create", { name: "Other" }));
      assert.equal(busy.code, "ServerBusy");
      const busyAgain = expectErr(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      assert.equal(busyAgain.code, "ServerBusy");
      assert.equal(uno.rooms.size, 1);
      expectOk(await call<LeaveAck>(host, "uno:leave"));
      assert.equal(uno.rooms.has(code), false);
      const fresh = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      assert.match(fresh.code, /^[A-HJ-NP-Z2-9]{5}$/);
    });
  });

  test("host controls: bots can be added, retuned and removed; start locks the roster", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const watcher = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));

      // Non-host players cannot run the room.
      for (const [event, payload] of [
        ["uno:add-bot", {}],
        ["uno:update-bot", { seat: 2, level: "easy" }],
        ["uno:remove-seat", { seat: 2 }],
        ["uno:start", undefined],
        ["uno:rematch", undefined],
        ["uno:reopen", undefined],
      ] as const) {
        const refused =
          payload === undefined
            ? expectErr(await call<RoomAck>(guest, event))
            : expectErr(await call<RoomAck>(guest, event, payload));
        assert.equal(refused.code, "NotHost", `${event} must be host-only`);
      }

      // A competent host fills a bot seat with the default level (medium).
      const botOne = expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
      const seatTwo = botOne.room.seats[2];
      assert.deepEqual(seatTwo, {
        seat: 2,
        name: "Ruby Bot",
        isBot: true,
        isHost: false,
        connected: true,
        botLevel: "medium",
      });
      expectErr(await call<RoomAck>(host, "uno:add-bot", { level: "insane" }));
      const botTwo = expectOk(await call<RoomAck>(host, "uno:add-bot", { level: "hard" }));
      assert.equal(botTwo.room.seats[3].name, "Amber Bot");
      assert.equal(botTwo.room.seats[3].botLevel, "hard");

      const retuned = expectOk(
        await call<RoomAck>(host, "uno:update-bot", { seat: 2, level: "easy" }),
      );
      assert.equal(retuned.room.seats[2].botLevel, "easy");
      assert.equal(retuned.room.seats[2].name, "Ruby Bot");
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:update-bot", { seat: 1, level: "hard" })).code,
        "NotFound",
        "human seats are not bots",
      );
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:update-bot", { seat: 9, level: "hard" })).code,
        "NotFound",
      );
      expectErr(await call<RoomAck>(host, "uno:update-bot", { seat: 2, level: "insane" }));
      expectErr(await call<RoomAck>(host, "uno:update-bot", { seat: 10, level: "easy" }));

      // A spectator cannot join in either.
      expectOk(await call<JoinAck>(watcher, "uno:join", { code, name: "Watcher" }));
      // The watcher is seat 4 (room still has free seats), so create another
      // room? No — start with 5 players and watch the spectator cap elsewhere.
      const started = expectOk(await call<RoomAck>(host, "uno:start"));
      assert.equal(started.room.status, "playing");
      assert.equal(started.room.state?.players, 5);
      const expected = createUnoGame({ players: 5, seed: DEFAULT_SEED });
      assert.deepEqual(started.room.state, publicUnoState(expected, 0));
      assert.deepEqual(uno.rooms.get(code)?.state, expected);

      // Late human joiners become spectators while the game runs.
      const late = await connect();
      const lateAck = expectOk(await call<JoinAck>(late, "uno:join", { code, name: "Late" }));
      assert.equal(lateAck.you.spectator, true);
      assert.equal(lateAck.you.seat, null);
      assert.equal(lateAck.room.state?.yourIndex, null);
      assert.deepEqual(lateAck.room.state?.yourHand, []);

      // Roster and game commands are locked during play.
      for (const [event, payload, expectedCode] of [
        ["uno:start", undefined, "InProgress"],
        ["uno:add-bot", {}, "InProgress"],
        ["uno:update-bot", { seat: 2, level: "hard" }, "InProgress"],
        ["uno:remove-seat", { seat: 2 }, "InProgress"],
        ["uno:rematch", undefined, "NotFinished"],
        ["uno:reopen", undefined, "NotFinished"],
      ] as const) {
        const refused =
          payload === undefined
            ? expectErr(await call<RoomAck>(host, event))
            : expectErr(await call<RoomAck>(host, event, payload));
        assert.equal(refused.code, expectedCode, `${event} is refused while playing`);
      }
      assert.equal(uno.rooms.get(code)?.status, "playing");
    });
  });

  test("a full 10-seat table starts and every viewer gets a redacted snapshot", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const third = await connect();
      const spectator = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<JoinAck>(third, "uno:join", { code, name: "Third" }));
      for (let i = 0; i < 7; i += 1) {
        expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
      }
      assert.equal(uno.rooms.get(code)?.seats.length, 10);
      const spectJoin = expectOk(
        await call<JoinAck>(spectator, "uno:join", { code, name: "Watcher" }),
      );
      assert.equal(spectJoin.you.spectator, true);
      assert.equal(spectJoin.you.seat, null);

      const guestPlaying = nextRoom(guest, (r) => r.status === "playing");
      const thirdPlaying = nextRoom(third, (r) => r.status === "playing");
      const spectPlaying = nextRoom(spectator, (r) => r.status === "playing");
      const started = expectOk(await call<RoomAck>(host, "uno:start"));
      const state = uno.rooms.get(code)?.state;
      assert.ok(state);
      assert.equal(state.players, 10);
      assert.equal(started.room.seats.length, 10);
      assert.equal(started.room.yourSeat, 0);
      assert.deepEqual(started.room.state, publicUnoState(state, 0));
      assert.deepEqual((await guestPlaying).state, publicUnoState(state, 1));
      assert.deepEqual((await thirdPlaying).state, publicUnoState(state, 2));
      const spectRoom = await spectPlaying;
      assert.equal(spectRoom.yourSeat, null);
      assert.equal(spectRoom.state?.yourIndex, null);
      assert.deepEqual(spectRoom.state?.yourHand, []);
      assert.equal(spectRoom.state?.drawnCardId, null);

      // Nobody's snapshot leaks hidden fields or another player's hand.
      const hostState = started.room.state;
      assert.ok(hostState);
      assert.equal("hands" in hostState, false);
      assert.equal("drawPile" in hostState, false);
      assert.equal("rngState" in hostState, false);
      assert.equal(hostState.yourIndex, 0);
      assert.deepEqual(hostState.yourHand, state.hands[0]);
      assert.equal(hostState.yourHand.length, 7);
      void guest;
      void third;
      void spectator;
    });
  });
});

/* -------------------------------------------------------------------------
 * Actions, redaction over the wire, driver and rematch
 * ----------------------------------------------------------------------- */

describe("UNO socket: actions, driver and rematch", () => {
  test("server owns the rules: spectators, out-of-turn, malformed and illegal actions are refused", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const spectator = await connect();
      const stranger = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);

      const spect = expectOk(await call<JoinAck>(spectator, "uno:join", { code, name: "Watcher" }));
      assert.equal(spect.you.spectator, true);
      assert.equal((await call<RoomAck>(spectator, "uno:action", { action: { type: "draw" } })).ok, false);
      const specErr = expectErr(
        await call<RoomAck>(spectator, "uno:action", { action: { type: "draw" } }),
      );
      assert.equal(specErr.code, "NotSeated");
      const notInRoom = expectErr(
        await call<RoomAck>(stranger, "uno:action", { action: { type: "draw" } }),
      );
      assert.equal(notInRoom.code, "NotInRoom");

      // The seeded opening is deterministic: red 6, player 0 to move.
      room.state = makeState({
        hands: [
          [card("h-wild", "wild", "wild"), red("5", "h-red-5"), blue("3", "h-blue-3")],
          [green("1", "g-green-1"), blue("2", "g-blue-2")],
        ],
        discard: [red("7", "top-red-7")],
        activeColor: "red",
        turn: 0,
        drawPile: [blue("9", "d-blue-9"), yellow("7", "d-yellow-7")],
      });

      for (const bad of [
        {},
        { action: { type: "play", cardId: "" } },
        { action: { type: "choose-color", color: "purple" } },
        { action: { type: "bogus" } },
      ]) {
        const invalid = expectErr(await call<RoomAck>(host, "uno:action", bad));
        assert.equal(invalid.code, "Invalid");
      }

      // Out of turn and illegal plays are rejected with engine error codes.
      assert.equal(
        expectErr(await call<RoomAck>(guest, "uno:action", { action: { type: "draw" } })).code,
        "NotYourTurn",
      );
      assert.equal(
        expectErr(
          await call<RoomAck>(guest, "uno:action", {
            action: { type: "play", cardId: "g-green-1" },
          }),
        ).code,
        "NotYourTurn",
      );
      const illegal = expectErr(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-blue-3" },
        }),
      );
      assert.equal(illegal.code, "IllegalPlay");

      // Playing a Wild without a colour starts the two-step choice.
      const wildPlayed = expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-wild" },
        }),
      );
      assert.equal(wildPlayed.room.state?.phase, "choose-color");
      assert.equal(wildPlayed.room.state?.activeColor, null);
      assert.deepEqual(wildPlayed.room.state?.pendingColor, {
        player: 0,
        cardType: "wild",
        fromPlay: true,
      });
      assert.equal(wildPlayed.room.state?.turn, 0);
      assert.deepEqual(wildPlayed.room.state?.yourHand.map((c) => c.id), [
        "h-red-5",
        "h-blue-3",
      ]);
      assert.deepEqual(wildPlayed.room.state?.handCounts, [2, 2]);
      assert.equal(wildPlayed.room.state?.actionSeq, 1);

      assert.equal(
        expectErr(
          await call<RoomAck>(host, "uno:action", {
            action: { type: "play", cardId: "h-red-5" },
          }),
        ).code,
        "ChooseColor",
      );
      assert.equal(
        expectErr(
          await call<RoomAck>(guest, "uno:action", {
            action: { type: "choose-color", color: "blue" },
          }),
        ).code,
        "NotChoosingColor",
      );

      const chosen = expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "choose-color", color: "blue" },
        }),
      );
      assert.equal(chosen.room.state?.phase, "play");
      assert.equal(chosen.room.state?.activeColor, "blue");
      assert.equal(chosen.room.state?.turn, 1);
      assert.equal(chosen.room.state?.actionSeq, 2);
      assert.deepEqual(chosen.room.state?.lastAction, {
        type: "choose-color",
        player: 0,
        color: "blue",
        cardType: "wild",
        initial: false,
        target: null,
        drew: 0,
      });

      // Seat 1 has blue 2 (legal) and green 1 (illegal on blue).
      assert.equal(
        expectErr(
          await call<RoomAck>(guest, "uno:action", {
            action: { type: "play", cardId: "g-green-1" },
          }),
        ).code,
        "IllegalPlay",
      );
      const guestPlay = expectOk(
        await call<RoomAck>(guest, "uno:action", {
          action: { type: "play", cardId: "g-blue-2" },
        }),
      );
      assert.equal(guestPlay.room.state?.turn, 0);
      assert.equal(guestPlay.room.state?.yourIndex, 1);
      // The guest drops to one card without calling UNO, so the automatic
      // penalty immediately draws two cards from the pile.
      assert.deepEqual(
        guestPlay.room.state?.yourHand.map((c) => c.id),
        ["g-green-1", "d-yellow-7", "d-blue-9"],
      );
      assert.deepEqual(guestPlay.room.state?.handCounts, [2, 3]);
      assert.equal(guestPlay.room.state?.lastAction?.type, "play");
      assert.equal(
        guestPlay.room.state?.lastAction?.type === "play"
          ? guestPlay.room.state.lastAction.penalty
          : -1,
        2,
      );
      assert.equal(guestPlay.room.state?.actionSeq, 3);
      assert.equal(publicUnoState(room.state, 1).yourHand.length, 3);
    });
  });

  test("drawing a playable card is private to the drawer and only that card may be played or passed", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);
      room.state = makeState({
        hands: [[red("5", "h-red-5")], [green("1", "g-green-1")]],
        discard: [blue("3", "top-blue-3")],
        activeColor: "blue",
        turn: 1,
        drawPile: [blue("9", "drawn-blue-9")],
      });

      const hostSawDrawn = nextRoom(host, (r) => r.state?.phase === "drawn");
      const drawn = expectOk(
        await call<RoomAck>(guest, "uno:action", { action: { type: "draw" } }),
      );
      assert.equal(drawn.room.state?.phase, "drawn");
      assert.equal(drawn.room.state?.turn, 1);
      assert.equal(drawn.room.state?.drawnCardId, "drawn-blue-9");
      assert.equal(drawn.room.state?.actionSeq, 1);
      assert.deepEqual(drawn.room.state?.yourHand.map((c) => c.id), [
        "g-green-1",
        "drawn-blue-9",
      ]);
      assert.deepEqual(drawn.room.state?.handCounts, [1, 2]);
      const hostView = await hostSawDrawn;
      assert.equal(hostView.state?.drawnCardId, null, "only the drawer sees the drawn id");
      assert.deepEqual(hostView.state?.yourHand.map((c) => c.id), ["h-red-5"]);
      assert.equal(JSON.stringify(hostView.state).includes("drawn-blue-9"), false);

      assert.equal(
        expectErr(await call<RoomAck>(guest, "uno:action", { action: { type: "draw" } })).code,
        "MustPlayDrawn",
      );
      const passed = expectOk(
        await call<RoomAck>(guest, "uno:action", { action: { type: "pass" } }),
      );
      assert.equal(passed.room.state?.phase, "play");
      assert.equal(passed.room.state?.turn, 0);
      assert.equal(passed.room.state?.drawnCardId, null);
      assert.equal(passed.room.state?.yourIndex, 1, "acks carry the caller's own view");
      assert.equal(passed.room.state?.actionSeq, 2);
      assert.equal(
        expectErr(await call<RoomAck>(guest, "uno:action", { action: { type: "pass" } })).code,
        "NotYourTurn",
      );
    });
  });

  test("UNO calls work over the wire and missed calls take the two-card penalty", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);
      const fresh = () =>
        makeState({
          hands: [
            [red("5", "h-red-5"), blue("7")],
            [green("1"), yellow("2")],
          ],
          discard: [red("3", "top-red-3")],
          activeColor: "red",
          turn: 0,
          drawPile: [yellow("1"), yellow("2")],
        });

      // Without calling UNO the drop to one card draws two penalty cards.
      room.state = fresh();
      const penalised = expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-red-5" },
        }),
      );
      assert.deepEqual(penalised.room.state?.handCounts, [3, 2]);
      assert.equal(penalised.room.state?.lastAction?.type, "play");
      assert.equal(
        penalised.room.state?.lastAction?.type === "play"
          ? penalised.room.state.lastAction.penalty
          : -1,
        2,
      );

      // Calling UNO first protects the second-to-last card.
      room.state = fresh();
      const called = expectOk(
        await call<RoomAck>(host, "uno:action", { action: { type: "call-uno" } }),
      );
      assert.equal(called.room.state?.actionSeq, 1);
      assert.equal(called.room.state?.lastAction?.type, "call-uno");
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:action", { action: { type: "call-uno" } })).code,
        "AlreadyCalled",
      );
      const played = expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-red-5" },
        }),
      );
      assert.deepEqual(played.room.state?.handCounts, [1, 2]);
      assert.equal(played.room.state?.actionSeq, 2);
      assert.equal(played.room.state?.lastAction?.type, "play");
      assert.equal(
        played.room.state?.lastAction?.type === "play"
          ? played.room.state.lastAction.calledUno
          : null,
        true,
      );
      assert.equal(
        played.room.state?.lastAction?.type === "play"
          ? played.room.state.lastAction.penalty
          : -1,
        0,
      );
    });
  });

  test("winning finishes the room; host rematch, reopen and roster edits behave correctly", async () => {
    await withUno(QUIET_TIMERS, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);
      const lastCard = () =>
        makeState({
          hands: [[red("5", "last-red-5")], [green("1")]],
          discard: [red("3", "top-red-3")],
          activeColor: "red",
          turn: 0,
          drawPile: [blue("9")],
        });

      room.state = lastCard();
      const guestSawFinish = nextRoom(guest, (r) => r.status === "finished");
      const won = expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "last-red-5" },
        }),
      );
      assert.equal(won.room.status, "finished");
      assert.equal(won.room.state?.phase, "finished");
      assert.equal(won.room.state?.winner, 0);
      assert.equal(won.room.state?.winReason, "empty-hand");
      assert.equal(uno.rooms.get(code)?.status, "finished");
      assert.equal((await guestSawFinish).state?.winner, 0);

      // No actions after the win; only the host can rematch or reopen.
      assert.equal(
        expectErr(await call<RoomAck>(host, "uno:action", { action: { type: "draw" } })).code,
        "NotPlaying",
      );
      assert.equal(
        expectErr(await call<RoomAck>(guest, "uno:rematch")).code,
        "NotHost",
      );
      assert.equal(expectErr(await call<RoomAck>(guest, "uno:reopen")).code, "NotHost");

      const rematched = expectOk(await call<RoomAck>(host, "uno:rematch"));
      assert.equal(rematched.room.status, "playing");
      assert.equal(rematched.room.state?.actionSeq, 0);
      assert.equal(rematched.room.state?.winner, null);
      assert.equal(rematched.room.seats.length, 2);
      assert.deepEqual(
        uno.rooms.get(code)?.state,
        createUnoGame({ players: 2, seed: DEFAULT_SEED }),
      );

      // Finish again, then reopen to the waiting room.
      room.state = lastCard();
      expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "last-red-5" },
        }),
      );
      const reopened = expectOk(await call<RoomAck>(host, "uno:reopen"));
      assert.equal(reopened.room.status, "waiting");
      assert.equal(reopened.room.state, null);
      assert.equal(uno.rooms.get(code)?.state, null);
      assert.equal((await call<RoomAck>(host, "uno:reopen")).ok, false);
      assert.equal((await call<RoomAck>(host, "uno:rematch")).ok, false);

      // Finish once more: adding a bot reopens the lobby and the room restarts
      // with three seats.
      expectOk(await call<RoomAck>(host, "uno:start"));
      room.state = lastCard();
      expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "last-red-5" },
        }),
      );
      const added = expectOk(await call<RoomAck>(host, "uno:add-bot", { level: "easy" }));
      assert.equal(added.room.status, "waiting");
      assert.equal(added.room.state, null);
      assert.equal(added.room.seats.length, 3);
      assert.equal(added.room.seats[2].isBot, true);
      assert.equal(added.room.seats[2].botLevel, "easy");
      const restarted = expectOk(await call<RoomAck>(host, "uno:start"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.state?.players, 3);
      assert.deepEqual(
        uno.rooms.get(code)?.state,
        createUnoGame({ players: 3, seed: DEFAULT_SEED }),
      );
    });
  });

  test("bot seats auto-play, including drawing a playable card and playing it", async () => {
    await withUno({ botDelayMs: 6, awayDelayMs: 6 }, async ({ connect, uno }) => {
      const host = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      expectOk(await call<RoomAck>(host, "uno:add-bot", { level: "medium" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);
      room.state = makeState({
        hands: [
          [red("5", "h-red-5"), blue("7", "h-blue-7"), yellow("2", "h-yellow-2")],
          [green("1", "b-green-1"), green("2", "b-green-2")],
        ],
        discard: [red("7", "top-red-7")],
        activeColor: "red",
        turn: 0,
        drawPile: [blue("1", "d-blue-1"), red("9", "d-red-9")],
      });

      // Host plays a red card; the bot has no red card, draws the top red 9
      // (playable) and plays it, returning the turn to the host.
      const botReply = nextRoom(
        host,
        (r) =>
          r.state?.actionSeq === 3 &&
          r.state.turn === 0 &&
          r.state.phase === "play" &&
          r.state.lastAction?.type === "play" &&
          r.state.lastAction.player === 1,
        4000,
      );
      expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-red-5" },
        }),
      );
      const afterBot = await botReply;
      assert.equal(afterBot.status, "playing");
      assert.deepEqual(afterBot.state?.handCounts, [2, 2]);
      assert.equal(afterBot.state?.discardCount, 3);
      assert.equal(afterBot.state?.topCard?.id, "d-red-9");
      assert.equal(afterBot.seats[1].isBot, true);
      assert.equal(afterBot.seats[1].botLevel, "medium");
      const engine = uno.rooms.get(code)?.state;
      assert.ok(engine);
      assert.deepEqual(engine.hands[1].map((c) => c.id), ["b-green-1", "b-green-2"]);
      assert.deepEqual(engine.hands[0].map((c) => c.id), ["h-blue-7", "h-yellow-2"]);
    });
  });

  test("a disconnected human's seat is auto-played, and reconnecting takes live control", async () => {
    await withUno({ botDelayMs: 60_000, awayDelayMs: 6 }, async ({ connect, uno }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      const joined = expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "uno:start"));
      const room = uno.rooms.get(code);
      assert.ok(room);
      room.state = makeState({
        hands: [
          [red("5", "h-red-5"), blue("7", "h-blue-7"), yellow("2", "h-yellow-2")],
          [green("1", "g-green-1"), green("2", "g-green-2")],
        ],
        discard: [red("7", "top-red-7")],
        activeColor: "red",
        turn: 0,
        drawPile: [blue("3", "d-blue-3"), red("9", "d-red-9")],
      });

      const hostSawDrop = nextRoom(host, (r) => r.seats[1]?.connected === false);
      expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h-red-5" },
        }),
      );
      guest.disconnect();
      const dropped = await hostSawDrop;
      assert.equal(dropped.seats.length, 2);
      assert.equal(dropped.seats[1].isBot, false);
      assert.equal(dropped.seats[1].connected, false);

      // The away seat draws red 9 and plays it, handing the turn back.
      await waitFor(
        () => {
          const state = uno.rooms.get(code)?.state;
          return (
            state?.turn === 0 &&
            state.phase === "play" &&
            state.actionSeq === 3 &&
            state.lastAction?.type === "play" &&
            state.lastAction.player === 1
          );
        },
        4000,
        "away seat auto-play",
      );
      const awayState = uno.rooms.get(code)?.state;
      assert.ok(awayState);
      assert.deepEqual(awayState.hands[1].map((c) => c.id), ["g-green-1", "g-green-2"]);
      assert.equal(awayState.discard.at(-1)?.id, "d-red-9");

      // Presenting the token on a new socket reclaims the seat with a live hand.
      const back = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(back, "uno:join", {
          code,
          name: "Guest",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.seat, 1);
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.room.seats[1].connected, true);
      assert.equal(reclaimed.room.state?.yourIndex, 1);
      assert.deepEqual(reclaimed.room.state?.yourHand.map((c) => c.id), [
        "g-green-1",
        "g-green-2",
      ]);

      // Once back, it is Red's turn; host moves, then the reconnected guest
      // holds the turn and is not auto-played while deciding.
      room.state = makeState({
        hands: [
          [red("5", "h2-red-5"), blue("7", "h2-blue-7"), yellow("2", "h2-yellow-2")],
          [red("9", "g-red-9"), green("1", "g-green-1")],
        ],
        discard: [red("3", "top-red-3")],
        activeColor: "red",
        turn: 0,
        drawPile: [yellow("5", "d-yellow-5")],
      });
      expectOk(
        await call<RoomAck>(host, "uno:action", {
          action: { type: "play", cardId: "h2-red-5" },
        }),
      );
      await delay(45);
      const held = uno.rooms.get(code)?.state;
      assert.ok(held);
      assert.equal(held.turn, 1, "the away driver never plays for a connected human");
      assert.equal(held.actionSeq, 1);
      const guestPlay = expectOk(
        await call<RoomAck>(back, "uno:action", {
          action: { type: "play", cardId: "g-red-9" },
        }),
      );
      assert.equal(guestPlay.room.state?.turn, 0);
      assert.equal(guestPlay.room.state?.actionSeq, 2);
      assert.equal(guestPlay.room.state?.lastAction?.type, "play");
      assert.equal(
        guestPlay.room.state?.lastAction?.type === "play"
          ? guestPlay.room.state.lastAction.player
          : -1,
        1,
      );

      // Explicit leave during play keeps the seat reserved (engine indices stay
      // stable) but detaches the member; a refresh can still reclaim it.
      const sawExplicit = nextRoom(
        host,
        (r) => r.seats.length === 2 && r.seats[1]?.connected === false,
      );
      expectOk(await call<LeaveAck>(back, "uno:leave"));
      const afterExplicit = await sawExplicit;
      assert.equal(afterExplicit.seats.length, 2);
      assert.equal(afterExplicit.seats[1].isBot, false);
      const live = uno.rooms.get(code);
      assert.ok(live);
      assert.equal(live.members.has(socketId(back)), false);
      assert.equal(live.seats[1].sockets.size, 0);
      assert.equal(live.status, "playing");
    });
  });

  test("an opening Wild is resolved by the away driver for a disconnected host, then reclaim hands control back", async () => {
    const wildSeed = findSeed(2, "wild");
    const rng = () => (wildSeed + 0.5) / 0x100000000;
    await withUno(
      { botDelayMs: 60_000, awayDelayMs: 6, rng },
      async ({ connect, uno }) => {
        const host = await connect();
        const created = codeFrom(await call<JoinAck>(host, "uno:create", { name: "Host" }));
        const { code, token } = created;
        expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
        const started = expectOk(await call<RoomAck>(host, "uno:start"));
        assert.equal(started.room.state?.phase, "choose-color");
        assert.deepEqual(started.room.state?.pendingColor, {
          player: 0,
          cardType: "wild",
          fromPlay: false,
        });
        assert.deepEqual(
          uno.rooms.get(code)?.state,
          createUnoGame({ players: 2, seed: wildSeed }),
        );

        host.disconnect();
        await waitFor(
          () => {
            const state = uno.rooms.get(code)?.state;
            return state?.phase === "play" && state.activeColor !== null;
          },
          4000,
          "away driver colour choice",
        );
        const chosen = uno.rooms.get(code)?.state;
        assert.ok(chosen);
        const chosenColor = chosen.activeColor;
        assert.ok(chosenColor === "red" || chosenColor === "yellow" || chosenColor === "green" || chosenColor === "blue");
        assert.equal(chosen.pendingColor, null);
        assert.equal(chosen.turn, 0, "the initial Wild keeps the first turn with seat 0");

        // Reclaim the seat; from then on the seat is controlled by the human.
        const back = await connect();
        const reclaimed = expectOk(
          await call<JoinAck>(back, "uno:join", { code, name: "Host", token }),
        );
        assert.equal(reclaimed.you.seat, 0);
        assert.equal(reclaimed.you.isHost, true);
        assert.equal(reclaimed.you.spectator, false);

        const room = uno.rooms.get(code);
        assert.ok(room);
        room.state = makeState({
          hands: [
            [red("5", "h-red-5"), blue("7", "h-blue-7"), yellow("2", "h-yellow-2")],
            [green("1", "b-green-1"), green("2", "b-green-2")],
          ],
          discard: [red("7", "top-red-7")],
          activeColor: "red",
          turn: 0,
          drawPile: [blue("1", "d-blue-1"), red("9", "d-red-9")],
        });
        await delay(40);
        assert.equal(room.state.actionSeq, 0, "no away driver acts for a reclaimed seat");
        const played = expectOk(
          await call<RoomAck>(back, "uno:action", {
            action: { type: "play", cardId: "h-red-5" },
          }),
        );
        assert.equal(played.room.state?.actionSeq, 1);
        assert.equal(played.room.state?.turn, 1);
        assert.equal(played.room.state?.lastAction?.type, "play");
        assert.equal(played.room.state?.lastAction?.type === "play" ? played.room.state.lastAction.player : -1, 0);
      },
    );
  });
});

/* Keep helper imports referenced for the chat/voice companion file. */
export type {
  ChatAck,
  VoiceJoinAck,
  LeaveAck,
};
export type { UnoVoiceListPayload, UnoVoiceSignalPayload, UnoBotLevel };
export { getPlayableCardIds, applyUnoAction, expectOk, expectErr, nextEvent };

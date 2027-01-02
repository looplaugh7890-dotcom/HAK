/**
 * Snakes & Ladders realtime protocol integration tests (D30).
 *
 * Boots a real Socket.IO server with the `/snake` namespace on an ephemeral
 * port and drives it through real `socket.io-client` sockets. Dice are
 * deterministic through the injected `rng`, bot/away delays are tiny, and the
 * clock is injectable for chat rate limiting and room expiry.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as HttpServer } from "node:http";
import {
  Server,
  type Namespace,
  type Server as IoServer,
} from "socket.io";
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import {
  attachSnake,
  type SnakeServerHandle,
  type SnakeServerOptions,
} from "../server/snake";
import type {
  SnakeAck,
  SnakeAckError,
  SnakeChatMessage,
  SnakeJoinAck,
  SnakeVoiceJoinAck,
  SnakeVoiceListPayload,
  SnakeVoiceSignalPayload,
  PublicSnakeRoom,
} from "@/lib/snake/protocol";

type JoinAck = SnakeAck<SnakeJoinAck>;
type RoomAck = SnakeAck<{ room: PublicSnakeRoom }>;
type ChatAck = SnakeAck<{ message: SnakeChatMessage }>;
type VoiceJoinAck = SnakeAck<SnakeVoiceJoinAck>;
type LeaveAck = SnakeAck<object>;

interface TestContext {
  httpServer: HttpServer;
  io: IoServer;
  snake: SnakeServerHandle;
  namespace: Namespace;
  url: string;
  connect: () => Promise<ClientSocket>;
}

function expectOk<T extends object>(ack: SnakeAck<T>): T {
  if (!ack.ok) assert.fail(`Expected an ok acknowledgement, got ${ack.code}: ${ack.error}`);
  return ack;
}

function expectErr<T extends object>(ack: SnakeAck<T>): SnakeAckError {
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
  predicate: (room: PublicSnakeRoom) => boolean,
  timeoutMs = 2000,
): Promise<PublicSnakeRoom> {
  return new Promise<PublicSnakeRoom>((resolve, reject) => {
    const onRoom = (room: PublicSnakeRoom): void => {
      if (!predicate(room)) return;
      cleanup();
      resolve(room);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a matching snake:room broadcast"));
    }, timeoutMs);
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off("snake:room", onRoom);
    };
    socket.on("snake:room", onRoom);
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

async function withSnake(
  options: SnakeServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const snake = attachSnake(io, {
    botDelayMs: 5,
    awayDelayMs: 5,
    sweepIntervalMs: 10,
    emptyRoomTtlMs: 60_000,
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/snake`;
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
    await run({ httpServer, io, snake, namespace: snake.namespace, url, connect });
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    await snake.close();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  }
}

/** Deterministic die sequence: each call consumes the next value (cycles). */
function dice(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    // A roll of `value` (1..6) corresponds to rng in [(value-1)/6, value/6).
    return (value - 1) / 6 + 0.01;
  };
}

function codeFrom(ack: JoinAck): { code: string; token: string; room: PublicSnakeRoom } {
  const ok = expectOk(ack);
  return { code: ok.room.code, token: ok.you.token, room: ok.room };
}

describe("Snake socket: rooms and seats", () => {
  test("create returns a 5-char code, host seat and private token; validation is enforced", async () => {
    await withSnake({}, async ({ connect }) => {
      const host = await connect();

      expectErr(await call<JoinAck>(host, "snake:create", { name: "", maxPlayers: 2 }));
      expectErr(await call<JoinAck>(host, "snake:create", { name: "A", maxPlayers: 5 }));
      expectErr(await call<JoinAck>(host, "snake:create", { name: "x".repeat(21), maxPlayers: 2 }));

      const created = expectOk(
        await call<JoinAck>(host, "snake:create", { name: "  Ada  ", maxPlayers: 3 }),
      );
      assert.match(created.room.code, /^[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(created.room.status, "waiting");
      assert.equal(created.room.state, null);
      assert.equal(created.room.maxPlayers, 3);
      assert.deepEqual(created.room.colors, ["red", "green", "blue"]);
      assert.equal(created.room.seats.length, 1);
      assert.deepEqual(created.room.seats[0], {
        color: "red",
        name: "Ada",
        isBot: false,
        isHost: true,
        connected: true,
      });
      assert.equal(created.you.color, "red");
      assert.equal(created.you.spectator, false);
      assert.equal(created.you.isHost, true);
      assert.equal(created.you.name, "Ada");
      assert.ok(created.you.token.length >= 8);
      assert.deepEqual(created.messages, []);
      const notPlaying = expectErr(await call<RoomAck>(host, "snake:roll"));
      assert.equal(notPlaying.code, "NotPlaying");
    });
  });

  test("join is case-insensitive, reclaims with a token, and extra joiners become spectators", async () => {
    await withSnake({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const extra = await connect();
      const { code, token: hostToken } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );

      expectErr(await call<JoinAck>(guest, "snake:join", { code: "ZZZZZ", name: "Guest" }));
      expectErr(await call<JoinAck>(guest, "snake:join", { code: "AB", name: "Guest" }));

      const guestRoomUpdate = nextRoom(host, (room) => room.seats.length === 2);
      const joined = expectOk(
        await call<JoinAck>(guest, "snake:join", { code: ` ${code.toLowerCase()} `, name: "Guest" }),
      );
      assert.equal(joined.you.color, "blue");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.you.spectator, false);
      assert.notEqual(joined.you.token, hostToken);
      assert.equal((await guestRoomUpdate).seats[1].connected, true);

      const spectated = expectOk(
        await call<JoinAck>(extra, "snake:join", { code, name: "Watcher" }),
      );
      assert.equal(spectated.you.spectator, true);
      assert.equal(spectated.you.color, null);
      assert.equal(spectated.you.token, "");
      assert.equal(spectated.room.seats.length, 2);
      expectErr(await call<RoomAck>(extra, "snake:roll"));
      expectErr(await call<RoomAck>(extra, "snake:start"));
      expectErr(await call<RoomAck>(extra, "snake:add-bot", {}));

      const reclaimer = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(reclaimer, "snake:join", {
          code,
          name: "Someone Else",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.color, "blue");
      assert.equal(reclaimed.you.name, "Guest");
      assert.equal(reclaimed.you.token, joined.you.token);
      assert.equal(reclaimed.room.seats.length, 2);
      assert.equal(reclaimed.room.seats[1].name, "Guest");

      const stranger = await connect();
      const strangerAck = expectOk(
        await call<JoinAck>(stranger, "snake:join", {
          code,
          name: "Stranger",
          token: "not-a-real-token-value",
        }),
      );
      assert.equal(strangerAck.you.spectator, true);
      assert.equal(strangerAck.you.color, null);
    });
  });

  test("host controls: only the host adds/removes bots and starts; bots fill free seats", async () => {
    await withSnake({}, async ({ connect, snake }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 3 }),
      );
      const tooFew = expectErr(await call<RoomAck>(host, "snake:start"));
      assert.equal(tooFew.code, "NotEnoughPlayers");

      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));

      assert.equal(expectErr(await call<RoomAck>(guest, "snake:add-bot", {})).code, "NotHost");
      assert.equal(expectErr(await call<RoomAck>(guest, "snake:start")).code, "NotHost");

      assert.equal(expectErr(await call<RoomAck>(host, "snake:add-bot", { color: "yellow" })).code, "Invalid");
      assert.equal(expectErr(await call<RoomAck>(host, "snake:add-bot", { color: "red" })).code, "SeatTaken");

      const update = nextRoom(guest, (room) => room.seats.length === 3);
      const added = expectOk(await call<RoomAck>(host, "snake:add-bot", {}));
      assert.deepEqual(
        added.room.seats.map((seat) => [seat.color, seat.isBot, seat.name]),
        [
          ["red", false, "Host"],
          ["green", false, "Guest"],
          ["blue", true, "Viper Bot"],
        ],
      );
      assert.equal((await update).seats[2].isHost, false);
      assert.equal(expectErr(await call<RoomAck>(host, "snake:add-bot", {})).code, "RoomFull");

      const removed = expectOk(await call<RoomAck>(host, "snake:remove-bot", { color: "blue" }));
      assert.equal(removed.room.seats.length, 2);
      assert.equal(expectErr(await call<RoomAck>(host, "snake:remove-bot", { color: "blue" })).code, "NotFound");
      assert.equal(expectErr(await call<RoomAck>(host, "snake:remove-bot", { color: "red" })).code, "NotFound");

      expectOk(await call<RoomAck>(host, "snake:add-bot", { color: "blue" }));
      const started = expectOk(await call<RoomAck>(host, "snake:start"));
      assert.equal(started.room.status, "playing");
      assert.ok(started.room.state);
      assert.deepEqual(
        started.room.state.players.map((player) => player.color),
        ["red", "green", "blue"],
      );
      assert.equal(started.room.state.turn, "red");
      assert.equal(started.room.state.phase, "roll");
      assert.equal(snake.rooms.get(code)?.state?.players.length, 3);

      assert.equal(expectErr(await call<RoomAck>(host, "snake:start")).code, "InProgress");
      assert.equal(expectErr(await call<RoomAck>(host, "snake:add-bot", {})).code, "InProgress");
      assert.equal(
        expectErr(await call<RoomAck>(host, "snake:remove-bot", { color: "blue" })).code,
        "InProgress",
      );

      const late = await connect();
      const lateAck = expectOk(await call<JoinAck>(late, "snake:join", { code, name: "Late" }));
      assert.equal(lateAck.you.spectator, true);
    });
  });

  test("explicit host leave frees seats, transfers host, and deletes an empty room", async () => {
    await withSnake({}, async ({ connect, snake }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 3 }),
      );
      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));

      const transferred = nextRoom(guest, (room) => room.seats.length === 1);
      expectOk(await call<LeaveAck>(host, "snake:leave"));
      const afterLeave = await transferred;
      assert.equal(afterLeave.seats.length, 1);
      assert.equal(afterLeave.seats[0].color, "green");
      assert.equal(afterLeave.seats[0].isHost, true);
      expectErr(await call<RoomAck>(host, "snake:start"));

      const newcomer = await connect();
      const joined = expectOk(await call<JoinAck>(newcomer, "snake:join", { code, name: "New" }));
      assert.equal(joined.you.color, "red");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.room.seats.find((seat) => seat.color === "green")?.isHost, true);

      expectOk(await call<LeaveAck>(guest, "snake:leave"));
      assert.ok(snake.rooms.has(code));
      expectOk(await call<LeaveAck>(newcomer, "snake:leave"));
      assert.equal(snake.rooms.has(code), false);
    });
  });

  test("empty rooms survive briefly for reclaim, then the sweep evicts them", async () => {
    await withSnake(
      { emptyRoomTtlMs: 80, sweepIntervalMs: 10 },
      async ({ connect, snake }) => {
        const host = await connect();
        const { code, token } = codeFrom(
          await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
        );
        host.disconnect();
        const again = await connect();
        const reclaimed = expectOk(
          await call<JoinAck>(again, "snake:join", { code, name: "Host", token }),
        );
        assert.equal(reclaimed.you.color, "red");
        assert.equal(reclaimed.you.isHost, true);
        assert.equal(snake.rooms.has(code), true);

        again.disconnect();
        await waitFor(() => !snake.rooms.has(code), 2000, "empty room eviction");
      },
    );
  });
});

describe("Snake socket: rolling and the auto-roll driver", () => {
  test("server rolls, rejects out-of-turn/spectator rolls and applies extra turns", async () => {
    await withSnake({ rng: dice([3, 6, 1]) }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));
      const spectator = await connect();
      expectOk(await call<JoinAck>(spectator, "snake:join", { code, name: "Watcher" }));
      expectOk(await call<RoomAck>(host, "snake:start"));

      expectErr(await call<RoomAck>(guest, "snake:roll"));
      assert.equal(expectErr(await call<RoomAck>(spectator, "snake:roll")).code, "NotSeated");

      // Host rolls 3: Red moves to 3 and the turn passes to Blue.
      const hostRoll = expectOk(await call<RoomAck>(host, "snake:roll"));
      assert.equal(hostRoll.room.state?.positions.red, 3);
      assert.equal(hostRoll.room.state?.turn, "blue");
      assert.equal(hostRoll.room.state?.dice, 3);
      assert.equal(hostRoll.room.state?.rolls, 1);
      const outOfTurn = expectErr(await call<RoomAck>(host, "snake:roll"));
      assert.equal(outOfTurn.code, "NotYourTurn");

      // Guest (Blue) rolls 6: moves to 6 and rolls again.
      const guestSix = expectOk(await call<RoomAck>(guest, "snake:roll"));
      assert.equal(guestSix.room.state?.positions.blue, 6);
      assert.equal(guestSix.room.state?.turn, "blue");
      assert.equal(guestSix.room.state?.sixStreak, 1);
      assert.equal(guestSix.room.state?.lastAction?.extraTurn, true);

      // Guest rolls 1: moves to 7 and hands the turn back to Red.
      const guestOne = expectOk(await call<RoomAck>(guest, "snake:roll"));
      assert.equal(guestOne.room.state?.positions.blue, 7);
      assert.equal(guestOne.room.state?.turn, "red");
      assert.equal(guestOne.room.state?.sixStreak, 0);
      assert.equal(guestOne.room.state?.rolls, 3);
    });
  });

  test("bot seats auto-roll until the turn returns to a connected human", async () => {
    await withSnake({ rng: () => 0.01 }, async ({ connect, snake }) => {
      const host = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<RoomAck>(host, "snake:add-bot", {}));
      expectOk(await call<RoomAck>(host, "snake:start"));

      const botFinished = nextRoom(
        host,
        (room) =>
          room.state?.lastAction?.color === "blue" &&
          room.state.rolls === 2 &&
          room.state.turn === "red",
      );
      const hostRoll = expectOk(await call<RoomAck>(host, "snake:roll"));
      // A 1 from Start hits the first ladder (1 -> 38).
      assert.equal(hostRoll.room.state?.positions.red, 38);
      const room = await botFinished;
      assert.equal(room.state?.positions.blue, 38);
      assert.equal(room.state?.turn, "red");
      assert.equal(snake.rooms.get(code)?.state?.turn, "red");
    });
  });

  test("a disconnected human's seat is auto-rolled, and reconnecting takes it back", async () => {
    await withSnake({ rng: () => 0.01 }, async ({ connect, snake }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );
      const joined = expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "snake:start"));

      const awayPlayed = nextRoom(
        host,
        (room) =>
          room.state?.lastAction?.color === "blue" &&
          room.state.rolls === 2 &&
          room.state.turn === "red",
      );
      expectOk(await call<RoomAck>(host, "snake:roll"));
      guest.disconnect();
      const room = await awayPlayed;
      assert.equal(room.status, "playing");
      // A 1 from Start hits the first ladder (1 -> 38).
      assert.equal(room.state?.positions.blue, 38);
      const blueSeat = room.seats.find((seat) => seat.color === "blue");
      assert.ok(blueSeat);
      assert.equal(blueSeat.connected, false);
      assert.equal(blueSeat.isBot, false);

      const back = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(back, "snake:join", { code, name: "Guest", token: joined.you.token }),
      );
      assert.equal(reclaimed.you.color, "blue");
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.room.seats.find((seat) => seat.color === "blue")?.connected, true);
      assert.equal(snake.rooms.get(code)?.status, "playing");
    });
  });

  test("winning finishes the room, host-only rematch resets the board, roster edits reopen it", async () => {
    await withSnake({ rng: () => 0.01 }, async ({ connect, snake }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 3 }),
      );
      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "snake:add-bot", { color: "blue" }));
      expectOk(await call<RoomAck>(host, "snake:start"));

      const room = snake.rooms.get(code);
      assert.ok(room?.state);
      room.state = {
        ...room.state,
        positions: { ...room.state.positions, red: 99 },
      };

      const finishedBroadcast = nextRoom(guest, (r) => r.status === "finished");
      const won = expectOk(await call<RoomAck>(host, "snake:roll"));
      assert.equal(won.room.status, "finished");
      assert.equal(won.room.state?.winner, "red");
      assert.equal(won.room.state?.phase, "finished");
      assert.equal(won.room.state?.positions.red, 100);
      assert.equal(won.room.state?.lastAction?.won, true);
      assert.equal((await finishedBroadcast).state?.winner, "red");

      assert.equal(expectErr(await call<RoomAck>(host, "snake:roll")).code, "NotPlaying");
      assert.equal(expectErr(await call<RoomAck>(guest, "snake:rematch")).code, "NotHost");
      const restarted = expectOk(await call<RoomAck>(host, "snake:rematch"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.maxPlayers, 3);
      assert.equal(restarted.room.state?.winner, null);
      assert.equal(restarted.room.state?.rolls, 0);
      assert.equal(restarted.room.state?.positions.red, 0);
      assert.equal(restarted.room.state?.turn, "red");

      // Finish once more, then edit the roster: the room returns to waiting.
      const live = snake.rooms.get(code);
      assert.ok(live?.state);
      live.state = {
        ...live.state,
        positions: { ...live.state.positions, red: 99 },
      };
      expectOk(await call<RoomAck>(host, "snake:roll"));
      const reopened = expectOk(
        await call<RoomAck>(host, "snake:remove-bot", { color: "blue" }),
      );
      assert.equal(reopened.room.status, "waiting");
      assert.equal(reopened.room.state, null);
      assert.equal(reopened.room.seats.length, 2);

      expectOk(await call<RoomAck>(host, "snake:add-bot", {}));
      const again = expectOk(await call<RoomAck>(host, "snake:start"));
      assert.equal(again.room.status, "playing");
      assert.equal(again.room.state?.winner, null);
      assert.equal(again.room.state?.positions.red, 0);
    });
  });
});

describe("Snake socket: chat and voice relay", () => {
  test("chat broadcasts to the room, validates and rate limits, keeps 50 messages", async () => {
    let clock = 1_000_000;
    await withSnake({ now: () => clock }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const chip = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));
      const spectator = expectOk(await call<JoinAck>(chip, "snake:join", { code, name: "Watcher" }));

      const empty = expectErr(await call<ChatAck>(host, "snake:chat", { text: "   " }));
      assert.equal(empty.code, "InvalidChat");
      const long = expectErr(await call<ChatAck>(host, "snake:chat", { text: "x".repeat(281) }));
      assert.equal(long.code, "InvalidChat");

      const guestHeard = nextEvent<SnakeChatMessage>(guest, "snake:chat");
      const first = expectOk(await call<ChatAck>(host, "snake:chat", { text: "  good luck!  " }));
      assert.equal(first.message.text, "good luck!");
      assert.deepEqual(first.message.from, { color: "red", name: "Host" });
      assert.equal((await guestHeard).id, first.message.id);

      const rateError = nextEvent<{ code: string }>(host, "snake:chat-error");
      const limited = expectErr(await call<ChatAck>(host, "snake:chat", { text: "too fast" }));
      assert.equal(limited.code, "ChatRateLimited");
      assert.equal((await rateError).code, "ChatRateLimited");

      const spectHeard = nextEvent<SnakeChatMessage>(guest, "snake:chat");
      clock += 600;
      const fromWatcher = expectOk(
        await call<ChatAck>(chip, "snake:chat", { text: "watching!" }),
      );
      assert.deepEqual(fromWatcher.message.from, { color: null, name: "Watcher" });
      assert.equal((await spectHeard).from.color, null);

      for (let i = 0; i < 51; i += 1) {
        clock += 600;
        expectOk(await call<ChatAck>(host, "snake:chat", { text: `msg ${i}` }));
      }
      const late = await connect();
      const lateJoin = expectOk(await call<JoinAck>(late, "snake:join", { code, name: "Late" }));
      assert.equal(lateJoin.messages.length, 50);
      assert.equal(lateJoin.messages[0].text, "msg 1");
      assert.equal(lateJoin.messages[49].text, "msg 50");
      assert.equal(spectator.you.spectator, true);

      const stranger = await connect();
      const notInRoom = expectErr(await call<ChatAck>(stranger, "snake:chat", { text: "hi" }));
      assert.equal(notInRoom.code, "NotInRoom");
    });
  });

  test("voice join/mute/signal/leave is relayed only between participants of one room", async () => {
    await withSnake({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const outsider = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "snake:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<JoinAck>(guest, "snake:join", { code, name: "Guest" }));
      expectOk(await call<JoinAck>(outsider, "snake:create", { name: "Other", maxPlayers: 2 }));
      expectOk(await call<VoiceJoinAck>(outsider, "snake:voice-join"));

      const hostJoin = expectOk(await call<VoiceJoinAck>(host, "snake:voice-join"));
      assert.deepEqual(hostJoin.participants, [
        { socketId: host.id, name: "Host", color: "red", muted: false },
      ]);
      const listUpdate = nextEvent<SnakeVoiceListPayload>(
        host,
        "snake:voice",
        (payload) => payload.participants.length === 2,
      );
      const guestJoin = expectOk(await call<VoiceJoinAck>(guest, "snake:voice-join"));
      assert.equal(guestJoin.participants.length, 2);
      const list = (await listUpdate).participants;
      assert.deepEqual(
        list.map((p) => [p.socketId, p.name, p.color, p.muted]),
        [
          [host.id, "Host", "red", false],
          [guest.id, "Guest", "blue", false],
        ],
      );

      const late = await connect();
      const lateSnapshot = nextEvent<SnakeVoiceListPayload>(
        late,
        "snake:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<JoinAck>(late, "snake:join", { code, name: "Late" }));
      assert.deepEqual(
        (await lateSnapshot).participants.map((p) => p.socketId),
        [host.id, guest.id],
      );
      const lateVoice = expectOk(await call<VoiceJoinAck>(late, "snake:voice-join"));
      assert.equal(lateVoice.participants.length, 3);
      expectOk(await call<LeaveAck>(late, "snake:voice-leave"));
      late.disconnect();

      const mutedUpdate = nextEvent<SnakeVoiceListPayload>(
        guest,
        "snake:voice",
        (payload) => payload.participants.some((p) => p.socketId === host.id && p.muted),
      );
      host.emit("snake:voice-state", { muted: true });
      const mutedList = (await mutedUpdate).participants;
      assert.equal(mutedList.find((p) => p.socketId === host.id)?.muted, true);
      assert.equal(mutedList.find((p) => p.socketId === guest.id)?.muted, false);
      host.emit("snake:voice-state", { muted: "yes" });

      const offer = nextEvent<SnakeVoiceSignalPayload>(guest, "snake:voice-signal");
      host.emit("snake:voice-signal", {
        to: guest.id,
        data: { type: "offer", sdp: "v=0\r\n" },
      });
      const received = await offer;
      assert.equal(received.from, host.id);
      assert.deepEqual(received.data, { type: "offer", sdp: "v=0\r\n" });

      const candidate = nextEvent<SnakeVoiceSignalPayload>(host, "snake:voice-signal");
      guest.emit("snake:voice-signal", {
        to: host.id,
        data: {
          type: "candidate",
          candidate: {
            candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host",
            sdpMid: "0",
            sdpMLineIndex: 0,
          },
        },
      });
      const gotCandidate = await candidate;
      assert.equal(gotCandidate.from, guest.id);
      assert.equal(gotCandidate.data.type, "candidate");

      const leaked = nextEvent(outsider, "snake:voice-signal", () => true, 120);
      host.emit("snake:voice-signal", { to: guest.id, data: { type: "offer", sdp: "" } });
      host.emit("snake:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      host.emit("snake:voice-signal", { to: outsider.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(leaked, /Timed out/);

      const crossRoom = nextEvent(host, "snake:voice-signal", () => true, 120);
      outsider.emit("snake:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(crossRoom, /Timed out/);

      const afterLeave = nextEvent<SnakeVoiceListPayload>(
        host,
        "snake:voice",
        (payload) => payload.participants.length === 1,
      );
      expectOk(await call<LeaveAck>(guest, "snake:voice-leave"));
      assert.deepEqual(
        (await afterLeave).participants.map((p) => p.socketId),
        [host.id],
      );

      const rejoin = nextEvent<SnakeVoiceListPayload>(
        guest,
        "snake:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<VoiceJoinAck>(guest, "snake:voice-join"));
      await rejoin;
      const afterDisconnect = nextEvent<SnakeVoiceListPayload>(
        host,
        "snake:voice",
        (payload) => payload.participants.length === 1,
      );
      guest.disconnect();
      assert.deepEqual(
        (await afterDisconnect).participants.map((p) => p.socketId),
        [host.id],
      );
    });
  });
});

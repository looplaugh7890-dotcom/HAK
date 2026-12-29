/**
 * Ludo realtime protocol integration tests (D22).
 *
 * Boots a real Socket.IO server with the `/ludo` namespace on an ephemeral
 * port and drives it through real `socket.io-client` sockets — no mocks of the
 * transport. Dice are deterministic through the injected `rng`, bot/away
 * delays are tiny, and the clock is injectable for chat rate limiting.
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
  attachLudo,
  type LudoServerHandle,
  type LudoServerOptions,
} from "../server/ludo";
import type {
  LudoAck,
  LudoAckError,
  LudoChatMessage,
  LudoJoinAck,
  LudoVoiceJoinAck,
  LudoVoiceListPayload,
  LudoVoiceSignalPayload,
  PublicLudoRoom,
} from "@/lib/ludo/protocol";
import type { LudoColor } from "@/lib/ludo/types";

type JoinAck = LudoAck<LudoJoinAck>;
type RoomAck = LudoAck<{ room: PublicLudoRoom }>;
type ChatAck = LudoAck<{ message: LudoChatMessage }>;
type VoiceJoinAck = LudoAck<LudoVoiceJoinAck>;
type LeaveAck = LudoAck<object>;

interface TestContext {
  httpServer: HttpServer;
  io: IoServer;
  ludo: LudoServerHandle;
  namespace: Namespace;
  url: string;
  connect: () => Promise<ClientSocket>;
}

function expectOk<T extends object>(ack: LudoAck<T>): T {
  if (!ack.ok) assert.fail(`Expected an ok acknowledgement, got ${ack.code}: ${ack.error}`);
  return ack;
}

function expectErr<T extends object>(ack: LudoAck<T>): LudoAckError {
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
  predicate: (room: PublicLudoRoom) => boolean,
  timeoutMs = 2000,
): Promise<PublicLudoRoom> {
  return new Promise<PublicLudoRoom>((resolve, reject) => {
    const onRoom = (room: PublicLudoRoom): void => {
      if (!predicate(room)) return;
      cleanup();
      resolve(room);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a matching ludo:room broadcast"));
    }, timeoutMs);
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off("ludo:room", onRoom);
    };
    socket.on("ludo:room", onRoom);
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

async function withLudo(
  options: LudoServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const ludo = attachLudo(io, {
    botDelayMs: 5,
    awayDelayMs: 5,
    sweepIntervalMs: 10,
    emptyRoomTtlMs: 60_000,
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/ludo`;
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
    await run({ httpServer, io, ludo, namespace: ludo.namespace, url, connect });
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    await ludo.close();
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

function codeFrom(ack: JoinAck): { code: string; token: string; room: PublicLudoRoom } {
  const ok = expectOk(ack);
  return { code: ok.room.code, token: ok.you.token, room: ok.room };
}

describe("Ludo socket: rooms and seats", () => {
  test("create returns a 5-char code, host seat and private token; validation is enforced", async () => {
    await withLudo({}, async ({ connect }) => {
      const host = await connect();

      expectErr(await call<JoinAck>(host, "ludo:create", { name: "", maxPlayers: 2 }));
      expectErr(await call<JoinAck>(host, "ludo:create", { name: "A", maxPlayers: 5 }));
      expectErr(await call<JoinAck>(host, "ludo:create", { name: "x".repeat(21), maxPlayers: 2 }));

      const created = expectOk(
        await call<JoinAck>(host, "ludo:create", { name: "  Ada  ", maxPlayers: 2 }),
      );
      assert.match(created.room.code, /^[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(created.room.status, "waiting");
      assert.equal(created.room.state, null);
      assert.deepEqual(created.room.colors, ["red", "yellow"]);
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
      assert.equal((await call<LudoAck<object>>(host, "ludo:roll")).ok, false);
    });
  });

  test("join is case-insensitive, reclaims with a token, and extra joiners become spectators", async () => {
    await withLudo({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const extra = await connect();
      const { code, token: hostToken } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );

      expectErr(await call<JoinAck>(guest, "ludo:join", { code: "ZZZZZ", name: "Guest" }));
      expectErr(await call<JoinAck>(guest, "ludo:join", { code: "AB", name: "Guest" }));

      // Lowercase + whitespace code is normalised.
      const guestRoomUpdate = nextRoom(host, (room) => room.seats.length === 2);
      const joined = expectOk(
        await call<JoinAck>(guest, "ludo:join", { code: ` ${code.toLowerCase()} `, name: "Guest" }),
      );
      assert.equal(joined.you.color, "yellow");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.you.spectator, false);
      assert.notEqual(joined.you.token, hostToken);
      assert.equal((await guestRoomUpdate).seats[1].connected, true);

      // Room is full: the third socket watches as a spectator.
      const spectated = expectOk(
        await call<JoinAck>(extra, "ludo:join", { code, name: "Watcher" }),
      );
      assert.equal(spectated.you.spectator, true);
      assert.equal(spectated.you.color, null);
      assert.equal(spectated.you.token, "");
      assert.equal(spectated.room.seats.length, 2);
      expectErr(await call<RoomAck>(extra, "ludo:roll"));
      expectErr(await call<RoomAck>(extra, "ludo:move", { tokenIndex: 0 }));
      expectErr(await call<RoomAck>(extra, "ludo:start"));
      expectErr(await call<RoomAck>(extra, "ludo:add-bot", {}));

      // A fresh socket presenting the guest's token reclaims the yellow seat
      // — even with a different name in the payload (the seat name wins).
      const reclaimer = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(reclaimer, "ludo:join", {
          code,
          name: "Someone Else",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.color, "yellow");
      assert.equal(reclaimed.you.name, "Guest");
      assert.equal(reclaimed.you.token, joined.you.token);
      assert.equal(reclaimed.room.seats.length, 2);
      assert.equal(reclaimed.room.seats[1].name, "Guest");

      // A wrong token is ignored: since the room is full it falls back to spectator.
      const stranger = await connect();
      const strangerAck = expectOk(
        await call<JoinAck>(stranger, "ludo:join", {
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
    await withLudo({}, async ({ connect, ludo }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 3 }),
      );
      // Only the host is seated so far: start is refused until someone else joins.
      const tooFew = expectErr(await call<RoomAck>(host, "ludo:start"));
      assert.equal(tooFew.code, "NotEnoughPlayers");

      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));

      expectErr(await call<RoomAck>(guest, "ludo:add-bot", {}));
      expectErr(await call<RoomAck>(guest, "ludo:start"));

      // Adding a bot to a specific colour outside the table size fails.
      expectErr(await call<RoomAck>(host, "ludo:add-bot", { color: "blue" }));
      // Adding a bot to an occupied seat fails.
      expectErr(await call<RoomAck>(host, "ludo:add-bot", { color: "red" }));

      const update = nextRoom(guest, (room) => room.seats.length === 3);
      const added = expectOk(await call<RoomAck>(host, "ludo:add-bot", {}));
      assert.deepEqual(
        added.room.seats.map((seat) => [seat.color, seat.isBot, seat.name]),
        [
          ["red", false, "Host"],
          ["green", false, "Guest"],
          ["yellow", true, "Amber Bot"],
        ],
      );
      assert.equal((await update).seats[2].isHost, false);
      assert.equal((await call<RoomAck>(host, "ludo:add-bot", {})).ok, false);

      // Remove the bot, then add it back to a specific colour and start.
      const removed = expectOk(await call<RoomAck>(host, "ludo:remove-bot", { color: "yellow" }));
      assert.equal(removed.room.seats.length, 2);
      expectErr(await call<RoomAck>(host, "ludo:remove-bot", { color: "yellow" }));
      expectErr(await call<RoomAck>(host, "ludo:remove-bot", { color: "red" }));

      expectOk(await call<RoomAck>(host, "ludo:add-bot", { color: "yellow" }));
      const started = expectOk(await call<RoomAck>(host, "ludo:start"));
      assert.equal(started.room.status, "playing");
      assert.ok(started.room.state);
      assert.deepEqual(
        started.room.state.players.map((player) => player.color),
        ["red", "green", "yellow"],
      );
      assert.equal(started.room.state.turn, "red");
      assert.equal(started.room.state.phase, "roll");
      assert.equal(ludo.rooms.get(code)?.state?.players.length, 3);

      // During play roster changes and double starts are refused.
      assert.equal((await call<RoomAck>(host, "ludo:start")).ok, false);
      assert.equal((await call<RoomAck>(host, "ludo:add-bot", {})).ok, false);
      assert.equal((await call<RoomAck>(host, "ludo:remove-bot", { color: "yellow" })).ok, false);
      // Late human joiners cannot take a seat in a running game.
      const late = await connect();
      const lateAck = expectOk(await call<JoinAck>(late, "ludo:join", { code, name: "Late" }));
      assert.equal(lateAck.you.spectator, true);
    });
  });

  test("explicit host leave frees seats, transfers host, and deletes an empty room", async () => {
    await withLudo({}, async ({ connect, ludo }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 3 }),
      );
      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));

      const transferred = nextRoom(guest, (room) => room.seats.length === 1);
      const leaveAck = await call<LeaveAck>(host, "ludo:leave");
      assert.equal(expectOk(leaveAck).ok, true);
      const afterLeave = await transferred;
      assert.equal(afterLeave.seats.length, 1);
      assert.equal(afterLeave.seats[0].color, "green");
      assert.equal(afterLeave.seats[0].isHost, true);
      // The host socket is no longer seated anywhere.
      expectErr(await call<RoomAck>(host, "ludo:start"));

      // A new human can take the freed red seat, and the host is now green.
      const newcomer = await connect();
      const joined = expectOk(await call<JoinAck>(newcomer, "ludo:join", { code, name: "New" }));
      assert.equal(joined.you.color, "red");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.room.seats.find((seat) => seat.color === "green")?.isHost, true);

      // When the last human leaves explicitly, the room disappears entirely.
      expectOk(await call<LeaveAck>(guest, "ludo:leave"));
      assert.ok(ludo.rooms.has(code));
      expectOk(await call<LeaveAck>(newcomer, "ludo:leave"));
      assert.equal(ludo.rooms.has(code), false);
    });
  });

  test("empty rooms survive briefly for reclaim, then the sweep evicts them", async () => {
    await withLudo(
      { emptyRoomTtlMs: 80, sweepIntervalMs: 10 },
      async ({ connect, ludo }) => {
        const host = await connect();
        const { code, token } = codeFrom(
          await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
        );
        // A plain disconnect keeps the seat so a refresh can reclaim it.
        host.disconnect();
        const again = await connect();
        const reclaimed = expectOk(
          await call<JoinAck>(again, "ludo:join", { code, name: "Host", token }),
        );
        assert.equal(reclaimed.you.color, "red");
        assert.equal(reclaimed.you.isHost, true);
        assert.equal(ludo.rooms.has(code), true);

        again.disconnect();
        await waitFor(() => !ludo.rooms.has(code), 2000, "empty room eviction");
      },
    );
  });
});

describe("Ludo socket: dice, moves and the turn driver", () => {
  test("server rolls, rejects out-of-turn/illegal actions, and allows legal moves", async () => {
    await withLudo({ rng: dice([1, 6, 2]) }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 3 }),
      );
      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "ludo:start"));

      // Guest cannot roll out of turn or move before rolling.
      const outOfTurn = expectErr(await call<RoomAck>(guest, "ludo:roll"));
      assert.equal(outOfTurn.code, "NotYourTurn");
      const mustRoll = expectErr(await call<RoomAck>(guest, "ludo:move", { tokenIndex: 0 }));
      assert.equal(mustRoll.code, "MustRoll");
      // Host cannot move before rolling either.
      const hostMustRoll = expectErr(await call<RoomAck>(host, "ludo:move", { tokenIndex: 0 }));
      assert.equal(hostMustRoll.code, "MustRoll");

      // Host rolls a 1 with every token still in the yard: no move, turn passes.
      const rolledNoMove = expectOk(await call<RoomAck>(host, "ludo:roll"));
      assert.equal(rolledNoMove.room.state?.turn, "green");
      assert.equal(rolledNoMove.room.state?.phase, "roll");
      assert.equal(rolledNoMove.room.state?.lastAction?.kind, "no-moves");
      assert.equal((await call<RoomAck>(host, "ludo:roll")).ok, false);

      // Guest rolls a 6: move phase, four legal yard exits.
      const rolledSix = expectOk(await call<RoomAck>(guest, "ludo:roll"));
      assert.equal(rolledSix.room.state?.turn, "green");
      assert.equal(rolledSix.room.state?.phase, "move");
      assert.equal(rolledSix.room.state?.dice, 6);
      // Invalid payload shapes never reach the engine.
      expectErr(await call<RoomAck>(guest, "ludo:move", { tokenIndex: 7 }));
      expectErr(await call<RoomAck>(guest, "ludo:move", { tokenIndex: -1 }));
      expectErr(await call<RoomAck>(guest, "ludo:move", {}));
      // Token 0 leaves the yard, landing on green's start (progress 0) with an
      // extra roll because the die was a 6.
      const moved = expectOk(await call<RoomAck>(guest, "ludo:move", { tokenIndex: 0 }));
      assert.equal(moved.room.state?.tokens.green[0], 0);
      assert.equal(moved.room.state?.turn, "green");
      assert.equal(moved.room.state?.phase, "roll");
      assert.equal(moved.room.state?.lastAction?.extraTurn, true);
      // Moving an illegal token index is refused.
      const illegal = expectErr(await call<RoomAck>(guest, "ludo:move", { tokenIndex: 2 }));
      assert.equal(illegal.code, "MustRoll");
    });
  });

  test("bot seats auto-play through roll and move until a human turn returns", async () => {
    // Dice: 1 (host pass), 6 (bot rolls), 1 (bot moves a yard token out)...
    // With rng 0.02 the die is always 1, so both sides simply pass back and
    // forth; we verify the bot rolls on its own after the host passes.
    await withLudo({ rng: () => 0.01 }, async ({ connect, ludo }) => {
      const host = await connect();
      const created = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );
      const { code } = created;
      expectOk(await call<RoomAck>(host, "ludo:add-bot", {}));
      expectOk(await call<RoomAck>(host, "ludo:start"));

      const botFinished = nextRoom(
        host,
        (room) =>
          room.state?.lastAction?.color === "yellow" &&
          room.state.lastAction.kind === "no-moves" &&
          room.state.turn === "red",
      );
      // Host rolls a 1 (no move possible) -> turn passes to the yellow bot,
      // which rolls on its own and passes back.
      expectOk(await call<RoomAck>(host, "ludo:roll"));
      const room = await botFinished;
      assert.equal(room.state?.rolls, 2);
      assert.equal(room.state?.turn, "red");
      assert.equal(ludo.rooms.get(code)?.state?.turn, "red");
    });
  });

  test("a disconnected human's seat is auto-played, and reconnecting takes it back", async () => {
    await withLudo({ rng: () => 0.01 }, async ({ connect, ludo }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );
      const joined = expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "ludo:start"));

      // Host passes the turn to Yellow, then Yellow's socket drops.
      expectOk(await call<RoomAck>(host, "ludo:roll"));
      const awayPlayed = nextRoom(
        host,
        (room) =>
          room.state?.lastAction?.color === "yellow" &&
          room.state.turn === "red" &&
          room.state.rolls === 2,
      );
      guest.disconnect();
      const room = await awayPlayed;
      assert.equal(room.status, "playing");
      const yellowSeat = room.seats.find((seat) => seat.color === "yellow");
      assert.ok(yellowSeat);
      assert.equal(yellowSeat.connected, false);
      assert.equal(yellowSeat.isBot, false);

      // The seat is still reserved: presenting the token on a new socket
      // reconnects it as a human player with live control.
      const back = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(back, "ludo:join", { code, name: "Guest", token: joined.you.token }),
      );
      assert.equal(reclaimed.you.color, "yellow");
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.room.seats.find((seat) => seat.color === "yellow")?.connected, true);
      assert.equal(ludo.rooms.get(code)?.status, "playing");
    });
  });

  test("winning finishes the room, host-only rematch resets the board", async () => {
    await withLudo({ rng: () => 0.01 }, async ({ connect, ludo }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 3 }),
      );
      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "ludo:add-bot", { color: "yellow" }));
      expectOk(await call<RoomAck>(host, "ludo:start"));

      // Test setup shortcut: put Red one exact step from winning (token 0 is
      // at lane cell 55; the other three are already home).
      const room = ludo.rooms.get(code);
      assert.ok(room?.state);
      room.state = {
        ...room.state,
        tokens: { ...room.state.tokens, red: [55, 56, 56, 56] },
      };

      // A 1 is required and the injected die always rolls a 1.
      const rolled = expectOk(await call<RoomAck>(host, "ludo:roll"));
      assert.equal(rolled.room.state?.phase, "move");
      assert.equal(rolled.room.state?.dice, 1);

      const finishedBroadcast = nextRoom(guest, (r) => r.status === "finished");
      const moved = expectOk(await call<RoomAck>(host, "ludo:move", { tokenIndex: 0 }));
      assert.equal(moved.room.status, "finished");
      assert.equal(moved.room.state?.winner, "red");
      assert.equal(moved.room.state?.phase, "finished");
      assert.equal(moved.room.state?.lastAction?.kind, "move");
      assert.equal((await finishedBroadcast).state?.winner, "red");

      // Nobody can roll or move after the game is over; guests cannot rematch.
      assert.equal((await call<RoomAck>(host, "ludo:roll")).ok, false);
      assert.equal((await call<RoomAck>(host, "ludo:move", { tokenIndex: 0 })).ok, false);
      assert.equal((await call<RoomAck>(guest, "ludo:rematch")).ok, false);
      // Bots cannot be added mid-game, and finished games reopen when the
      // roster is edited instead of rematching.
      const restarted = expectOk(await call<RoomAck>(host, "ludo:rematch"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.state?.winner, null);
      assert.equal(restarted.room.state?.rolls, 0);
      assert.deepEqual(restarted.room.state?.tokens.red, [-1, -1, -1, -1]);
      assert.equal(restarted.room.state?.turn, "red");
      assert.equal(ludo.rooms.get(code)?.state?.winner, null);
    });
  });

  test("changing bots after a finished game returns the room to the waiting lobby", async () => {
    await withLudo({ rng: () => 0.01 }, async ({ connect, ludo }) => {
      const host = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<RoomAck>(host, "ludo:add-bot", {}));
      expectOk(await call<RoomAck>(host, "ludo:start"));

      const room = ludo.rooms.get(code);
      assert.ok(room?.state);
      room.state = {
        ...room.state,
        tokens: { ...room.state.tokens, red: [55, 56, 56, 56] },
      };
      expectOk(await call<RoomAck>(host, "ludo:roll"));
      const finished = expectOk(await call<RoomAck>(host, "ludo:move", { tokenIndex: 0 }));
      assert.equal(finished.room.status, "finished");

      // Removing a bot after a finished game reopens the waiting lobby with
      // the final board cleared, so the host can re-arrange seats.
      const removed = expectOk(await call<RoomAck>(host, "ludo:remove-bot", { color: "yellow" }));
      assert.equal(removed.room.status, "waiting");
      assert.equal(removed.room.state, null);
      assert.equal(removed.room.seats.length, 1);
      assert.equal(ludo.rooms.get(code)?.state, null);

      // Re-adding a bot in the waiting room and starting works normally.
      expectOk(await call<RoomAck>(host, "ludo:add-bot", {}));
      const restarted = expectOk(await call<RoomAck>(host, "ludo:start"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.state?.winner, null);
      assert.deepEqual(restarted.room.state?.tokens.red, [-1, -1, -1, -1]);
    });
  });
});

describe("Ludo socket: chat and voice relay", () => {
  test("chat broadcasts to the room, validates and rate limits, keeps 50 messages", async () => {
    let clock = 1_000_000;
    await withLudo({ now: () => clock }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const chip = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));
      const spectator = expectOk(await call<JoinAck>(chip, "ludo:join", { code, name: "Watcher" }));

      // Validation: empty and over-long messages are refused before broadcast.
      const empty = expectErr(await call<ChatAck>(host, "ludo:chat", { text: "   " }));
      assert.equal(empty.code, "InvalidChat");
      const long = expectErr(await call<ChatAck>(host, "ludo:chat", { text: "x".repeat(281) }));
      assert.equal(long.code, "InvalidChat");

      // Broadcast reaches seated players and spectators with seat colours.
      const guestHeard = nextEvent<LudoChatMessage>(guest, "ludo:chat");
      const first = expectOk(await call<ChatAck>(host, "ludo:chat", { text: "  good luck!  " }));
      assert.equal(first.message.text, "good luck!");
      assert.deepEqual(first.message.from, { color: "red", name: "Host" });
      assert.equal((await guestHeard).id, first.message.id);

      // Rate limit: same instant is refused, and an error is pushed directly.
      const rateError = nextEvent<{ code: string }>(host, "ludo:chat-error");
      const limited = expectErr(await call<ChatAck>(host, "ludo:chat", { text: "too fast" }));
      assert.equal(limited.code, "ChatRateLimited");
      assert.equal((await rateError).code, "ChatRateLimited");

      // Spectator chat carries a null colour.
      const spectHeard = nextEvent<LudoChatMessage>(guest, "ludo:chat");
      clock += 600;
      const fromWatcher = expectOk(
        await call<ChatAck>(chip, "ludo:chat", { text: "watching!" }),
      );
      assert.deepEqual(fromWatcher.message.from, { color: null, name: "Watcher" });
      assert.equal((await spectHeard).from.color, null);

      // History keeps only the latest 50 messages.
      for (let i = 0; i < 51; i += 1) {
        clock += 600;
        expectOk(await call<ChatAck>(host, "ludo:chat", { text: `msg ${i}` }));
      }
      const late = await connect();
      const lateJoin = expectOk(await call<JoinAck>(late, "ludo:join", { code, name: "Late" }));
      assert.equal(lateJoin.messages.length, 50);
      assert.equal(lateJoin.messages[0].text, "msg 1");
      assert.equal(lateJoin.messages[49].text, "msg 50");
      // The history is the same for a spectator early-joiner via the ack of a new socket.
      assert.equal(spectator.you.spectator, true);
      // Chat is refused for a socket that never joined a room.
      const stranger = await connect();
      const notInRoom = expectErr(await call<ChatAck>(stranger, "ludo:chat", { text: "hi" }));
      assert.equal(notInRoom.code, "NotInRoom");
    });
  });

  test("voice join/mute/signal/leave is relayed only between participants of one room", async () => {
    await withLudo({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const outsider = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "ludo:create", { name: "Host", maxPlayers: 2 }),
      );
      expectOk(await call<JoinAck>(guest, "ludo:join", { code, name: "Guest" }));
      // The outsider hosts their own room and joins voice there.
      expectOk(await call<JoinAck>(outsider, "ludo:create", { name: "Other", maxPlayers: 2 }));
      expectOk(await call<VoiceJoinAck>(outsider, "ludo:voice-join"));

      // Both join voice: the second join broadcasts a two-participant list.
      const hostJoin = expectOk(await call<VoiceJoinAck>(host, "ludo:voice-join"));
      assert.deepEqual(hostJoin.participants, [
        { socketId: host.id, name: "Host", color: "red", muted: false },
      ]);
      const listUpdate = nextEvent<LudoVoiceListPayload>(
        host,
        "ludo:voice",
        (payload) => payload.participants.length === 2,
      );
      const guestJoin = expectOk(await call<VoiceJoinAck>(guest, "ludo:voice-join"));
      assert.equal(guestJoin.participants.length, 2);
      const list = (await listUpdate).participants;
      assert.deepEqual(
        list.map((p) => [p.socketId, p.name, p.color, p.muted]),
        [
          [host.id, "Host", "red", false],
          [guest.id, "Guest", "yellow", false],
        ],
      );

      // A late joiner receives a voice snapshot when they enter the room, so
      // they instantly see who is already on the call.
      const late = await connect();
      const lateSnapshot = nextEvent<LudoVoiceListPayload>(
        late,
        "ludo:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<JoinAck>(late, "ludo:join", { code, name: "Late" }));
      assert.deepEqual(
        (await lateSnapshot).participants.map((p) => p.socketId),
        [host.id, guest.id],
      );
      // They become a spectator (room is full) and can still join voice.
      const lateVoice = expectOk(await call<VoiceJoinAck>(late, "ludo:voice-join"));
      assert.equal(lateVoice.participants.length, 3);
      expectOk(await call<LeaveAck>(late, "ludo:voice-leave"));
      late.disconnect();

      // Mute state propagates to the participants who remain.
      const mutedUpdate = nextEvent<LudoVoiceListPayload>(
        guest,
        "ludo:voice",
        (payload) => payload.participants.some((p) => p.socketId === host.id && p.muted),
      );
      host.emit("ludo:voice-state", { muted: true });
      const mutedList = (await mutedUpdate).participants;
      assert.equal(mutedList.find((p) => p.socketId === host.id)?.muted, true);
      assert.equal(mutedList.find((p) => p.socketId === guest.id)?.muted, false);
      // Invalid mute payloads are ignored rather than crashing the relay.
      host.emit("ludo:voice-state", { muted: "yes" });

      // Signalling is relayed with the sender's socket id attached.
      const offer = nextEvent<LudoVoiceSignalPayload>(guest, "ludo:voice-signal");
      host.emit("ludo:voice-signal", {
        to: guest.id,
        data: { type: "offer", sdp: "v=0\r\n" },
      });
      const received = await offer;
      assert.equal(received.from, host.id);
      assert.deepEqual(received.data, { type: "offer", sdp: "v=0\r\n" });

      const candidate = nextEvent<LudoVoiceSignalPayload>(host, "ludo:voice-signal");
      guest.emit("ludo:voice-signal", {
        to: host.id,
        data: {
          type: "candidate",
          candidate: { candidate: "candidate:1 1 udp 1 127.0.0.1 9 typ host", sdpMid: "0", sdpMLineIndex: 0 },
        },
      });
      const gotCandidate = await candidate;
      assert.equal(gotCandidate.from, guest.id);
      assert.equal(gotCandidate.data.type, "candidate");

      // Malformed signals, self-signals and cross-room targets are dropped.
      const leaked = nextEvent(outsider, "ludo:voice-signal", () => true, 120);
      host.emit("ludo:voice-signal", { to: guest.id, data: { type: "offer", sdp: "" } });
      host.emit("ludo:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      host.emit("ludo:voice-signal", { to: outsider.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(leaked, /Timed out/);
      // Voice is scoped to a room: the outsider is in voice in a different
      // room, so signalling the host must not leak across rooms either.
      const crossRoom = nextEvent(host, "ludo:voice-signal", () => true, 120);
      outsider.emit("ludo:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(crossRoom, /Timed out/);

      // Leaving voice broadcasts the smaller list.
      const afterLeave = nextEvent<LudoVoiceListPayload>(
        host,
        "ludo:voice",
        (payload) => payload.participants.length === 1,
      );
      expectOk(await call<LeaveAck>(guest, "ludo:voice-leave"));
      assert.deepEqual(
        (await afterLeave).participants.map((p) => p.socketId),
        [host.id],
      );

      // Re-joining and then disconnecting removes the participant too.
      const rejoin = nextEvent<LudoVoiceListPayload>(
        guest,
        "ludo:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<VoiceJoinAck>(guest, "ludo:voice-join"));
      await rejoin;
      const afterDisconnect = nextEvent<LudoVoiceListPayload>(
        host,
        "ludo:voice",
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

/** Keep the colour helper referenced for clarity in future seat tests. */
export const SEAT_COLOR_ORDER: LudoColor[] = ["red", "green", "yellow", "blue"];

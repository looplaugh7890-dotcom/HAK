/**
 * Checkers realtime protocol integration tests.
 *
 * Boots a real Socket.IO server with the `/checkers` namespace on an ephemeral
 * port and drives it through real `socket.io-client` sockets — no mocks of the
 * transport. Bot/away delays are tiny, randomness is injected and the clock is
 * injectable for chat rate limiting.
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
  attachCheckers,
  type CheckersServerHandle,
  type CheckersServerOptions,
} from "../server/checkers";
import type {
  CheckersAck,
  CheckersAckError,
  CheckersChatMessage,
  CheckersJoinAck,
  CheckersVoiceJoinAck,
  CheckersVoiceListPayload,
  CheckersVoiceSignalPayload,
  PublicCheckersRoom,
} from "@/lib/checkers/protocol";
import {
  createCheckersGame,
  getLegalMoves,
  parseBoard,
  rowColToSquare,
} from "@/lib/checkers/engine";

type JoinAck = CheckersAck<CheckersJoinAck>;
type RoomAck = CheckersAck<{ room: PublicCheckersRoom }>;
type ChatAck = CheckersAck<{ message: CheckersChatMessage }>;
type VoiceJoinAck = CheckersAck<CheckersVoiceJoinAck>;
type LeaveAck = CheckersAck<object>;

interface TestContext {
  httpServer: HttpServer;
  io: IoServer;
  checkers: CheckersServerHandle;
  namespace: Namespace;
  url: string;
  connect: () => Promise<ClientSocket>;
}

function expectOk<T extends object>(ack: CheckersAck<T>): T {
  if (!ack.ok) assert.fail(`Expected an ok acknowledgement, got ${ack.code}: ${ack.error}`);
  return ack;
}

function expectErr<T extends object>(ack: CheckersAck<T>): CheckersAckError {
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
  predicate: (room: PublicCheckersRoom) => boolean,
  timeoutMs = 2000,
): Promise<PublicCheckersRoom> {
  return new Promise<PublicCheckersRoom>((resolve, reject) => {
    const onRoom = (room: PublicCheckersRoom): void => {
      if (!predicate(room)) return;
      cleanup();
      resolve(room);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a matching checkers:room broadcast"));
    }, timeoutMs);
    const cleanup = (): void => {
      clearTimeout(timer);
      socket.off("checkers:room", onRoom);
    };
    socket.on("checkers:room", onRoom);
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

async function withCheckers(
  options: CheckersServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const checkers = attachCheckers(io, {
    botDelayMs: 5,
    awayDelayMs: 5,
    sweepIntervalMs: 10,
    emptyRoomTtlMs: 60_000,
    rng: () => 0.4,
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const address = httpServer.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/checkers`;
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
    await run({ httpServer, io, checkers, namespace: checkers.namespace, url, connect });
  } finally {
    for (const socket of sockets) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    await checkers.close();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  }
}

function codeFrom(ack: JoinAck): { code: string; token: string; room: PublicCheckersRoom } {
  const ok = expectOk(ack);
  return { code: ok.room.code, token: ok.you.token, room: ok.room };
}

const sq = (row: number, col: number) => rowColToSquare(row, col);

/** Standard board rows from readable strings. */
function boardRows(rows: string[]): ReturnType<typeof parseBoard> {
  return parseBoard(rows);
}

describe("Checkers socket: rooms and seats", () => {
  test("create returns a 5-char code, red host seat and private token; validation is enforced", async () => {
    await withCheckers({}, async ({ connect }) => {
      const host = await connect();

      expectErr(await call<JoinAck>(host, "checkers:create", { name: "" }));
      expectErr(await call<JoinAck>(host, "checkers:create", { name: "   " }));
      expectErr(await call<JoinAck>(host, "checkers:create", { name: "x".repeat(21) }));
      expectErr(await call<JoinAck>(host, "checkers:create", { name: "A\u0001B" }));

      const created = expectOk(
        await call<JoinAck>(host, "checkers:create", { name: "  Ada  " }),
      );
      assert.match(created.room.code, /^[A-HJ-NP-Z2-9]{5}$/);
      assert.equal(created.room.status, "waiting");
      assert.equal(created.room.state, null);
      assert.deepEqual(created.room.seats, [
        {
          color: "red",
          name: "Ada",
          isBot: false,
          isHost: true,
          connected: true,
          botLevel: null,
        },
      ]);
      assert.equal(created.you.color, "red");
      assert.equal(created.you.spectator, false);
      assert.equal(created.you.isHost, true);
      assert.equal(created.you.name, "Ada");
      assert.ok(created.you.token.length >= 8);
      assert.deepEqual(created.messages, []);
      // No game has started yet, so game commands are refused.
      assert.equal((await call<RoomAck>(host, "checkers:move", { from: 40, to: 33 })).ok, false);
      assert.equal((await call<RoomAck>(host, "checkers:resign")).ok, false);
    });
  });

  test("join is case-insensitive, reclaims with a token, and extra joiners become spectators", async () => {
    await withCheckers({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const extra = await connect();
      const { code, token: hostToken } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );

      expectErr(await call<JoinAck>(guest, "checkers:join", { code: "ZZZZZ", name: "Guest" }));
      expectErr(await call<JoinAck>(guest, "checkers:join", { code: "AB", name: "Guest" }));

      // Lowercase + whitespace code is normalised.
      const guestRoomUpdate = nextRoom(host, (room) => room.seats.length === 2);
      const joined = expectOk(
        await call<JoinAck>(guest, "checkers:join", { code: ` ${code.toLowerCase()} `, name: "Guest" }),
      );
      assert.equal(joined.you.color, "black");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.you.spectator, false);
      assert.notEqual(joined.you.token, hostToken);
      assert.deepEqual(
        (await guestRoomUpdate).seats.map((seat) => seat.color),
        ["red", "black"],
      );

      // Room is full: the third socket watches as a spectator.
      const spectated = expectOk(
        await call<JoinAck>(extra, "checkers:join", { code, name: "Watcher" }),
      );
      assert.equal(spectated.you.spectator, true);
      assert.equal(spectated.you.color, null);
      assert.equal(spectated.you.token, "");
      assert.equal(spectated.room.seats.length, 2);
      const spectatorMove = expectErr(
        await call<RoomAck>(extra, "checkers:move", { from: 40, to: 33 }),
      );
      assert.equal(spectatorMove.code, "NotSeated");
      assert.equal((await call<RoomAck>(extra, "checkers:resign")).ok, false);
      assert.equal((await call<RoomAck>(extra, "checkers:start")).ok, false);
      assert.equal((await call<RoomAck>(extra, "checkers:add-bot", {})).ok, false);

      // A fresh socket presenting the guest's token reclaims the black seat
      // — even with a different name in the payload (the seat name wins).
      const reclaimer = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(reclaimer, "checkers:join", {
          code,
          name: "Someone Else",
          token: joined.you.token,
        }),
      );
      assert.equal(reclaimed.you.color, "black");
      assert.equal(reclaimed.you.name, "Guest");
      assert.equal(reclaimed.you.token, joined.you.token);
      assert.equal(reclaimed.room.seats.length, 2);
      assert.equal(reclaimed.room.seats[1].name, "Guest");

      // A wrong token is ignored: since the room is full it falls back to spectator.
      const stranger = await connect();
      const strangerAck = expectOk(
        await call<JoinAck>(stranger, "checkers:join", {
          code,
          name: "Stranger",
          token: "not-a-real-token-value",
        }),
      );
      assert.equal(strangerAck.you.spectator, true);
      assert.equal(strangerAck.you.color, null);
    });
  });

  test("host controls: start needs both seats, only the host edits bots, bot levels can be set", async () => {
    await withCheckers({}, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      // Only Red is seated: start is refused until Black is filled.
      const tooFew = expectErr(await call<RoomAck>(host, "checkers:start"));
      assert.equal(tooFew.code, "NotEnoughPlayers");
      assert.equal(checkers.rooms.get(code)?.status, "waiting");

      // The host can fill Black with a bot at a chosen level.
      const added = expectOk(
        await call<RoomAck>(host, "checkers:add-bot", { color: "black", level: "hard" }),
      );
      assert.deepEqual(
        added.room.seats.map((seat) => [seat.color, seat.isBot, seat.name, seat.botLevel]),
        [
          ["red", false, "Host", null],
          ["black", true, "Onyx Bot", "hard"],
        ],
      );
      // Re-sending add-bot for the bot seat updates its difficulty.
      const updated = expectOk(
        await call<RoomAck>(host, "checkers:add-bot", { color: "black", level: "easy" }),
      );
      assert.equal(updated.room.seats[1].botLevel, "easy");
      assert.equal(updated.room.seats[1].name, "Onyx Bot");
      // Invalid bot level and human-occupied seat are refused.
      expectErr(await call<RoomAck>(host, "checkers:add-bot", { color: "black", level: "insane" }));
      expectErr(await call<RoomAck>(host, "checkers:add-bot", { color: "red" }));

      // Remove the bot; the freed seat can be taken by a human.
      const removed = expectOk(
        await call<RoomAck>(host, "checkers:remove-bot", { color: "black" }),
      );
      assert.equal(removed.room.seats.length, 1);
      expectErr(await call<RoomAck>(host, "checkers:remove-bot", { color: "black" }));
      expectErr(await call<RoomAck>(host, "checkers:remove-bot", { color: "red" }));

      const joined = expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      assert.equal(joined.you.color, "black");
      // Guests cannot control the room once seated either.
      expectErr(await call<RoomAck>(guest, "checkers:add-bot", {}));
      expectErr(await call<RoomAck>(guest, "checkers:remove-bot", { color: "black" }));
      expectErr(await call<RoomAck>(guest, "checkers:start"));
      // A human seat cannot be replaced with a bot.
      expectErr(await call<RoomAck>(host, "checkers:add-bot", { color: "black" }));
      // A full table cannot take another bot.
      expectErr(await call<RoomAck>(host, "checkers:add-bot", {}));

      const started = expectOk(await call<RoomAck>(host, "checkers:start"));
      assert.equal(started.room.status, "playing");
      assert.ok(started.room.state);
      assert.equal(started.room.state.turn, "red");
      assert.equal(started.room.state.moves, 0);
      assert.equal(checkers.rooms.get(code)?.state?.turn, "red");

      // During play roster changes and double starts are refused.
      expectErr(await call<RoomAck>(host, "checkers:start"));
      expectErr(await call<RoomAck>(host, "checkers:add-bot", {}));
      expectErr(await call<RoomAck>(host, "checkers:remove-bot", { color: "black" }));
      // Late human joiners cannot take a seat in a running game.
      const late = await connect();
      const lateAck = expectOk(await call<JoinAck>(late, "checkers:join", { code, name: "Late" }));
      assert.equal(lateAck.you.spectator, true);
    });
  });

  test("explicit host leave frees seats, transfers host, and deletes an empty room", async () => {
    await withCheckers({}, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));

      const transferred = nextRoom(guest, (room) => room.seats.length === 1);
      const leaveAck = await call<LeaveAck>(host, "checkers:leave");
      assert.equal(expectOk(leaveAck).ok, true);
      const afterLeave = await transferred;
      assert.equal(afterLeave.seats.length, 1);
      assert.equal(afterLeave.seats[0].color, "black");
      assert.equal(afterLeave.seats[0].isHost, true);
      // The host socket is no longer seated anywhere.
      expectErr(await call<RoomAck>(host, "checkers:start"));

      // A new human can take the freed red seat, and the host is now black.
      const newcomer = await connect();
      const joined = expectOk(await call<JoinAck>(newcomer, "checkers:join", { code, name: "New" }));
      assert.equal(joined.you.color, "red");
      assert.equal(joined.you.isHost, false);
      assert.equal(joined.room.seats.find((seat) => seat.color === "black")?.isHost, true);

      // When the last human leaves explicitly, the room disappears entirely.
      expectOk(await call<LeaveAck>(guest, "checkers:leave"));
      assert.ok(checkers.rooms.has(code));
      expectOk(await call<LeaveAck>(newcomer, "checkers:leave"));
      assert.equal(checkers.rooms.has(code), false);
    });
  });

  test("empty rooms survive briefly for reclaim, then the sweep evicts them", async () => {
    await withCheckers(
      { emptyRoomTtlMs: 80, sweepIntervalMs: 10 },
      async ({ connect, checkers }) => {
        const host = await connect();
        const { code, token } = codeFrom(
          await call<JoinAck>(host, "checkers:create", { name: "Host" }),
        );
        // A plain disconnect keeps the seat so a refresh can reclaim it.
        host.disconnect();
        const again = await connect();
        const reclaimed = expectOk(
          await call<JoinAck>(again, "checkers:join", { code, name: "Host", token }),
        );
        assert.equal(reclaimed.you.color, "red");
        assert.equal(reclaimed.you.isHost, true);
        assert.equal(checkers.rooms.has(code), true);

        again.disconnect();
        await waitFor(() => !checkers.rooms.has(code), 2000, "empty room eviction");
      },
    );
  });
});

describe("Checkers socket: moves, chains and the turn driver", () => {
  test("server validates turns and move legality, and rejects malformed payloads", async () => {
    await withCheckers({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));

      // Not started yet: moves are refused.
      const notPlaying = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(5, 0), to: sq(4, 1) }),
      );
      assert.equal(notPlaying.code, "NotPlaying");
      expectOk(await call<RoomAck>(host, "checkers:start"));

      // Malformed payloads never reach the engine.
      expectErr(await call<RoomAck>(host, "checkers:move", { from: 64, to: 33 }));
      expectErr(await call<RoomAck>(host, "checkers:move", { from: -1, to: 33 }));
      expectErr(await call<RoomAck>(host, "checkers:move", {}));
      expectErr(await call<RoomAck>(host, "checkers:move", { from: "40", to: "33" }));

      // Black cannot move on Red's turn.
      const outOfTurn = expectErr(
        await call<RoomAck>(guest, "checkers:move", { from: sq(2, 1), to: sq(3, 2) }),
      );
      assert.equal(outOfTurn.code, "NotYourTurn");

      // Red plays a legal opening move a3-b4.
      const moved = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(5, 0), to: sq(4, 1) }),
      );
      assert.equal(moved.room.state?.turn, "black");
      assert.equal(moved.room.state?.moves, 1);
      assert.equal(moved.room.state?.lastMove?.color, "red");
      assert.equal(moved.room.state?.lastMove?.to, sq(4, 1));
      assert.equal(moved.room.state?.board[sq(4, 1)]?.color, "red");
      assert.equal(moved.room.state?.board[sq(5, 0)], null);

      // Red cannot move twice, and black cannot repeat red's square move.
      assert.equal(
        (await call<RoomAck>(host, "checkers:move", { from: sq(6, 1), to: sq(5, 2) })).ok,
        false,
      );
      const illegal = expectErr(
        await call<RoomAck>(guest, "checkers:move", { from: sq(4, 1), to: sq(3, 2) }),
      );
      assert.equal(illegal.code, "Illegal");
      // Black moves c7-d6 (row 2 col 1 -> row 3 col 2) and the turn returns to Red.
      const replied = expectOk(
        await call<RoomAck>(guest, "checkers:move", { from: sq(2, 1), to: sq(3, 2) }),
      );
      assert.equal(replied.room.state?.turn, "red");
      assert.equal(replied.room.state?.moves, 2);
      assert.equal(replied.room.state?.lastMove?.color, "black");
      // A second move by black is refused.
      assert.equal(
        (await call<RoomAck>(guest, "checkers:move", { from: sq(2, 3), to: sq(3, 4) })).ok,
        false,
      );
      // A quiet move on the wrong square (not a legal destination) is Illegal.
      const badQuiet = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(5, 2), to: sq(3, 4) }),
      );
      assert.equal(badQuiet.code, "Illegal");
    });
  });

  test("mandatory multi-jump chains stay with the same player until finished", async () => {
    await withCheckers({}, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      // Shortcut: a forced 4-jump chain for Red starting at g3 (6,1).
      const room = checkers.rooms.get(code);
      assert.ok(room);
      room.state = createCheckersGame({
        turn: "red",
        board: boardRows([
          ".......b", // row 0
          "........",
          "........",
          "....b.b.", // row 3: (3,4) and (3,6)
          "........",
          "..b...b.", // row 5: (5,2) and (5,6)
          ".r......", // row 6: (6,1)
          "........",
        ]),
      });

      // Quiet moves are not accepted while a capture is available.
      const quietRefused = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(6, 1), to: sq(5, 0) }),
      );
      assert.equal(quietRefused.code, "Illegal");

      const first = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(6, 1), to: sq(4, 3) }),
      );
      assert.equal(first.room.state?.turn, "red", "chain keeps the same player to move");
      assert.equal(first.room.state?.moves, 0, "an unfinished chain is not a completed turn");
      assert.equal(first.room.state?.chain?.square, sq(4, 3));
      assert.equal(first.room.state?.captures.red, 1);

      // Black cannot interrupt the chain.
      const interrupt = expectErr(
        await call<RoomAck>(guest, "checkers:move", { from: sq(0, 7), to: sq(1, 6) }),
      );
      assert.equal(interrupt.code, "NotYourTurn");
      // Red cannot abandon the chain for a different capture or quiet move.
      const abandon = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(4, 3), to: sq(3, 2) }),
      );
      assert.equal(abandon.code, "Illegal");

      for (const [from, to, captured] of [
        [sq(4, 3), sq(2, 5), 2],
        [sq(2, 5), sq(4, 7), 3],
      ] as const) {
        const step = expectOk(
          await call<RoomAck>(host, "checkers:move", { from, to }),
        );
        assert.equal(step.room.state?.turn, "red");
        assert.equal(step.room.state?.moves, 0);
        assert.equal(step.room.state?.captures.red, captured);
        assert.equal(step.room.state?.chain?.square, to);
      }

      const finalMove = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(4, 7), to: sq(6, 5) }),
      );
      const state = finalMove.room.state;
      assert.equal(state?.turn, "black");
      assert.equal(state?.chain, null);
      assert.equal(state?.moves, 1);
      assert.equal(state?.captures.red, 4);
      assert.deepEqual(state?.lastMove?.path, [
        sq(4, 3),
        sq(2, 5),
        sq(4, 7),
        sq(6, 5),
      ]);
      // Black is now on the clock.
      const redAgain = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(6, 5), to: sq(5, 4) }),
      );
      assert.equal(redAgain.code, "NotYourTurn");
      const blackMove = expectOk(
        await call<RoomAck>(guest, "checkers:move", { from: sq(0, 7), to: sq(1, 6) }),
      );
      assert.equal(blackMove.room.state?.turn, "red");
      assert.equal(blackMove.room.state?.moves, 2);
    });
  });

  test("promotion ends the turn server-side and never opens a chain", async () => {
    await withCheckers({}, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      const room = checkers.rooms.get(code);
      assert.ok(room);
      room.state = createCheckersGame({
        turn: "red",
        board: boardRows([
          "........",
          "....b.b.", // (1,4) and (1,6)
          "...r....", // (2,3)
          "........",
          "........",
          "........",
          "........",
          "........",
        ]),
      });

      const moved = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(2, 3), to: sq(0, 5) }),
      );
      const state = moved.room.state;
      assert.deepEqual(state?.board[sq(0, 5)], { color: "red", king: true });
      assert.equal(state?.board[sq(1, 4)], null);
      assert.equal(state?.board[sq(1, 6)]?.color, "black");
      assert.equal(state?.chain, null);
      assert.equal(state?.turn, "black");
      assert.equal(state?.moves, 1);
      assert.equal(state?.lastMove?.kinged, true);

      // Red cannot continue with the new king's jump; Black owns the turn.
      const extraJump = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(0, 5), to: sq(2, 7) }),
      );
      assert.equal(extraJump.code, "NotYourTurn");
      const blackMove = expectOk(
        await call<RoomAck>(guest, "checkers:move", { from: sq(1, 6), to: sq(2, 5) }),
      );
      assert.equal(blackMove.room.state?.turn, "red");
    });
  });

  test("bot seats auto-play through the engine until the human's turn returns", async () => {
    await withCheckers({ rng: () => 0.2 }, async ({ connect, checkers }) => {
      const host = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<RoomAck>(host, "checkers:add-bot", { level: "easy" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      // The host moves a3-b4; the black bot should answer on its own.
      const botReplied = nextRoom(
        host,
        (room) =>
          room.state?.moves === 2 &&
          room.state.turn === "red" &&
          room.state.lastMove?.color === "black",
      );
      expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(5, 0), to: sq(4, 1) }),
      );
      const room = await botReplied;
      assert.equal(room.status, "playing");
      assert.equal(room.seats[1].isBot, true);
      assert.equal(room.seats[1].botLevel, "easy");
      assert.equal(room.state?.moves, 2);
      assert.equal(room.state?.lastMove?.color, "black");
      assert.ok((room.state?.lastMove?.path.length ?? 0) >= 1);
      assert.equal(checkers.rooms.get(code)?.state?.moves, 2);
    });
  });

  test("a disconnected human's seat is auto-played, and reconnecting takes it back", async () => {
    await withCheckers({ rng: () => 0.2 }, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      const joined = expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      // Host moves; Black (Guest) is on the clock and then drops out.
      const awayPlayed = nextRoom(
        host,
        (room) =>
          room.state?.moves === 2 &&
          room.state.turn === "red" &&
          room.state.lastMove?.color === "black",
      );
      expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(5, 0), to: sq(4, 1) }),
      );
      guest.disconnect();
      const room = await awayPlayed;
      assert.equal(room.status, "playing");
      const blackSeat = room.seats.find((seat) => seat.color === "black");
      assert.ok(blackSeat);
      assert.equal(blackSeat.connected, false);
      assert.equal(blackSeat.isBot, false);
      assert.equal(room.state?.lastMove?.color, "black");

      // The seat is still reserved: presenting the token on a new socket
      // reconnects it as a human player with live control.
      const back = await connect();
      const reclaimed = expectOk(
        await call<JoinAck>(back, "checkers:join", { code, name: "Guest", token: joined.you.token }),
      );
      assert.equal(reclaimed.you.color, "black");
      assert.equal(reclaimed.you.spectator, false);
      assert.equal(reclaimed.room.seats.find((seat) => seat.color === "black")?.connected, true);
      assert.equal(checkers.rooms.get(code)?.status, "playing");

      // It is Red's turn after the away seat's automatic reply. The host
      // plays any legal red move, then the reconnected guest controls Black.
      const live = checkers.rooms.get(code);
      assert.ok(live?.state);
      assert.equal(live.state.turn, "red");
      const redMove = getLegalMoves(live.state)[0];
      expectOk(
        await call<RoomAck>(host, "checkers:move", { from: redMove.from, to: redMove.to }),
      );
      await waitFor(
        () => checkers.rooms.get(code)?.state?.turn === "black",
        2000,
        "black's turn",
      );
      const blackState = checkers.rooms.get(code)?.state;
      assert.ok(blackState);
      const blackMove = getLegalMoves(blackState)[0];
      const replied = expectOk(
        await call<RoomAck>(back, "checkers:move", { from: blackMove.from, to: blackMove.to }),
      );
      assert.equal(replied.room.state?.lastMove?.color, "black");
      assert.equal(replied.room.state?.lastMove?.to, blackMove.to);
      assert.equal(
        replied.room.state?.captures.black,
        blackState.captures.black + (blackMove.isCapture ? 1 : 0),
      );
      assert.equal(checkers.rooms.get(code)?.state?.lastMove?.to, blackMove.to);
    });
  });

  test("winning finishes the room; host-only rematch resets the board; resignation works", async () => {
    await withCheckers({ rng: () => 0.1 }, async ({ connect, checkers }) => {
      const host = await connect();
      const guest = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      // Shortcut: Red jumps Black's last piece and wins immediately.
      const room = checkers.rooms.get(code);
      assert.ok(room);
      room.state = createCheckersGame({
        turn: "red",
        board: boardRows([
          "........",
          "........",
          "........",
          "..b.....", // (3,2)
          "...r....", // (4,3)
          "........",
          "........",
          "........",
        ]),
      });

      const finishedBroadcast = nextRoom(guest, (r) => r.status === "finished");
      const moved = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(4, 3), to: sq(2, 1) }),
      );
      assert.equal(moved.room.status, "finished");
      assert.equal(moved.room.state?.winner, "red");
      assert.equal(moved.room.state?.winReason, "no-pieces");
      assert.equal(moved.room.state?.turn, "black");
      assert.equal((await finishedBroadcast).state?.winner, "red");

      // Nobody can move or resign after the game is over; guests cannot rematch.
      const afterOver = expectErr(
        await call<RoomAck>(host, "checkers:move", { from: sq(2, 1), to: sq(1, 0) }),
      );
      assert.equal(afterOver.code, "NotPlaying");
      expectErr(await call<RoomAck>(guest, "checkers:resign"));
      const guestRematch = expectErr(await call<RoomAck>(guest, "checkers:rematch"));
      assert.equal(guestRematch.code, "NotHost");

      const restarted = expectOk(await call<RoomAck>(host, "checkers:rematch"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.state?.winner, null);
      assert.equal(restarted.room.state?.moves, 0);
      assert.equal(restarted.room.state?.turn, "red");
      assert.equal(restarted.room.state?.board.filter(Boolean).length, 24);
      assert.equal(checkers.rooms.get(code)?.state?.winner, null);

      // Resigning hands the game to the opponent and ends the room.
      const spectator = await connect();
      expectOk(await call<JoinAck>(spectator, "checkers:join", { code, name: "Watcher" }));
      const spectResign = expectErr(await call<RoomAck>(spectator, "checkers:resign"));
      assert.equal(spectResign.code, "NotSeated");
      const resigned = expectOk(await call<RoomAck>(guest, "checkers:resign"));
      assert.equal(resigned.room.status, "finished");
      assert.equal(resigned.room.state?.winner, "red");
      assert.equal(resigned.room.state?.winReason, "resign");
      assert.equal(resigned.room.state?.turn, "red");
      const resignAgain = expectErr(await call<RoomAck>(guest, "checkers:resign"));
      assert.equal(resignAgain.code, "NotPlaying");
    });
  });

  test("changing bots after a finished game returns the room to the waiting lobby", async () => {
    await withCheckers({ rng: () => 0.1 }, async ({ connect, checkers }) => {
      const host = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<RoomAck>(host, "checkers:add-bot", { level: "easy" }));
      expectOk(await call<RoomAck>(host, "checkers:start"));

      const room = checkers.rooms.get(code);
      assert.ok(room);
      room.state = createCheckersGame({
        turn: "red",
        board: boardRows([
          "........",
          "........",
          "........",
          "..b.....",
          "...r....",
          "........",
          "........",
          "........",
        ]),
      });
      const finished = expectOk(
        await call<RoomAck>(host, "checkers:move", { from: sq(4, 3), to: sq(2, 1) }),
      );
      assert.equal(finished.room.status, "finished");

      // Removing a bot after a finished game reopens the waiting lobby with
      // the final board cleared, so the host can re-arrange seats.
      const removed = expectOk(
        await call<RoomAck>(host, "checkers:remove-bot", { color: "black" }),
      );
      assert.equal(removed.room.status, "waiting");
      assert.equal(removed.room.state, null);
      assert.equal(removed.room.seats.length, 1);
      assert.equal(checkers.rooms.get(code)?.state, null);

      // Re-adding a bot with a new level and starting works normally.
      const readded = expectOk(
        await call<RoomAck>(host, "checkers:add-bot", { level: "hard" }),
      );
      assert.equal(readded.room.seats[1].botLevel, "hard");
      const restarted = expectOk(await call<RoomAck>(host, "checkers:start"));
      assert.equal(restarted.room.status, "playing");
      assert.equal(restarted.room.state?.winner, null);
      assert.equal(restarted.room.state?.board.filter(Boolean).length, 24);
    });
  });
});

describe("Checkers socket: chat and voice relay", () => {
  test("chat broadcasts to the room, validates and rate limits, keeps 50 messages", async () => {
    let clock = 1_000_000;
    await withCheckers({ now: () => clock }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const chip = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      const spectator = expectOk(await call<JoinAck>(chip, "checkers:join", { code, name: "Watcher" }));

      // Validation: empty and over-long messages are refused before broadcast.
      const empty = expectErr(await call<ChatAck>(host, "checkers:chat", { text: "   " }));
      assert.equal(empty.code, "InvalidChat");
      const long = expectErr(await call<ChatAck>(host, "checkers:chat", { text: "x".repeat(281) }));
      assert.equal(long.code, "InvalidChat");

      // Broadcast reaches seated players and spectators with seat colours.
      const guestHeard = nextEvent<CheckersChatMessage>(guest, "checkers:chat");
      const first = expectOk(await call<ChatAck>(host, "checkers:chat", { text: "  good luck!  " }));
      assert.equal(first.message.text, "good luck!");
      assert.deepEqual(first.message.from, { color: "red", name: "Host" });
      assert.equal((await guestHeard).id, first.message.id);

      // Rate limit: same instant is refused, and an error is pushed directly.
      const rateError = nextEvent<{ code: string }>(host, "checkers:chat-error");
      const limited = expectErr(await call<ChatAck>(host, "checkers:chat", { text: "too fast" }));
      assert.equal(limited.code, "ChatRateLimited");
      assert.equal((await rateError).code, "ChatRateLimited");

      // Spectator chat carries a null colour.
      const spectHeard = nextEvent<CheckersChatMessage>(guest, "checkers:chat");
      clock += 600;
      const fromWatcher = expectOk(
        await call<ChatAck>(chip, "checkers:chat", { text: "watching!" }),
      );
      assert.deepEqual(fromWatcher.message.from, { color: null, name: "Watcher" });
      assert.equal((await spectHeard).from.color, null);

      // History keeps only the latest 50 messages.
      for (let i = 0; i < 51; i += 1) {
        clock += 600;
        expectOk(await call<ChatAck>(host, "checkers:chat", { text: `msg ${i}` }));
      }
      const late = await connect();
      const lateJoin = expectOk(await call<JoinAck>(late, "checkers:join", { code, name: "Late" }));
      assert.equal(lateJoin.messages.length, 50);
      assert.equal(lateJoin.messages[0].text, "msg 1");
      assert.equal(lateJoin.messages[49].text, "msg 50");
      assert.equal(spectator.you.spectator, true);
      // Chat is refused for a socket that never joined a room.
      const stranger = await connect();
      const notInRoom = expectErr(await call<ChatAck>(stranger, "checkers:chat", { text: "hi" }));
      assert.equal(notInRoom.code, "NotInRoom");
    });
  });

  test("voice join/mute/signal/leave is relayed only between participants of one room", async () => {
    await withCheckers({}, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const outsider = await connect();
      const { code } = codeFrom(
        await call<JoinAck>(host, "checkers:create", { name: "Host" }),
      );
      expectOk(await call<JoinAck>(guest, "checkers:join", { code, name: "Guest" }));
      // The outsider hosts their own room and joins voice there.
      expectOk(await call<JoinAck>(outsider, "checkers:create", { name: "Other" }));
      expectOk(await call<VoiceJoinAck>(outsider, "checkers:voice-join"));

      // Both join voice: the second join broadcasts a two-participant list.
      const hostJoin = expectOk(await call<VoiceJoinAck>(host, "checkers:voice-join"));
      assert.deepEqual(hostJoin.participants, [
        { socketId: host.id, name: "Host", color: "red", muted: false },
      ]);
      const listUpdate = nextEvent<CheckersVoiceListPayload>(
        host,
        "checkers:voice",
        (payload) => payload.participants.length === 2,
      );
      const guestJoin = expectOk(await call<VoiceJoinAck>(guest, "checkers:voice-join"));
      assert.equal(guestJoin.participants.length, 2);
      const list = (await listUpdate).participants;
      assert.deepEqual(
        list.map((p) => [p.socketId, p.name, p.color, p.muted]),
        [
          [host.id, "Host", "red", false],
          [guest.id, "Guest", "black", false],
        ],
      );

      // A late joiner receives a voice snapshot when they enter the room, so
      // they instantly see who is already on the call.
      const late = await connect();
      const lateSnapshot = nextEvent<CheckersVoiceListPayload>(
        late,
        "checkers:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<JoinAck>(late, "checkers:join", { code, name: "Late" }));
      assert.deepEqual(
        (await lateSnapshot).participants.map((p) => p.socketId),
        [host.id, guest.id],
      );
      // They become a spectator (room is full) and can still join voice.
      const lateVoice = expectOk(await call<VoiceJoinAck>(late, "checkers:voice-join"));
      assert.equal(lateVoice.participants.length, 3);
      expectOk(await call<LeaveAck>(late, "checkers:voice-leave"));
      late.disconnect();

      // Mute state propagates to the participants who remain.
      const mutedUpdate = nextEvent<CheckersVoiceListPayload>(
        guest,
        "checkers:voice",
        (payload) => payload.participants.some((p) => p.socketId === host.id && p.muted),
      );
      host.emit("checkers:voice-state", { muted: true });
      const mutedList = (await mutedUpdate).participants;
      assert.equal(mutedList.find((p) => p.socketId === host.id)?.muted, true);
      assert.equal(mutedList.find((p) => p.socketId === guest.id)?.muted, false);
      // Invalid mute payloads are ignored rather than crashing the relay.
      host.emit("checkers:voice-state", { muted: "yes" });

      // Signalling is relayed with the sender's socket id attached.
      const offer = nextEvent<CheckersVoiceSignalPayload>(guest, "checkers:voice-signal");
      host.emit("checkers:voice-signal", {
        to: guest.id,
        data: { type: "offer", sdp: "v=0\r\n" },
      });
      const received = await offer;
      assert.equal(received.from, host.id);
      assert.deepEqual(received.data, { type: "offer", sdp: "v=0\r\n" });

      const candidate = nextEvent<CheckersVoiceSignalPayload>(host, "checkers:voice-signal");
      guest.emit("checkers:voice-signal", {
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
      const leaked = nextEvent(outsider, "checkers:voice-signal", () => true, 120);
      host.emit("checkers:voice-signal", { to: guest.id, data: { type: "offer", sdp: "" } });
      host.emit("checkers:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      host.emit("checkers:voice-signal", { to: outsider.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(leaked, /Timed out/);
      // Voice is scoped to a room: the outsider is in voice in a different
      // room, so signalling the host must not leak across rooms either.
      const crossRoom = nextEvent(host, "checkers:voice-signal", () => true, 120);
      outsider.emit("checkers:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(crossRoom, /Timed out/);

      // Leaving voice broadcasts the smaller list.
      const afterLeave = nextEvent<CheckersVoiceListPayload>(
        host,
        "checkers:voice",
        (payload) => payload.participants.length === 1,
      );
      expectOk(await call<LeaveAck>(guest, "checkers:voice-leave"));
      assert.deepEqual(
        (await afterLeave).participants.map((p) => p.socketId),
        [host.id],
      );

      // Re-joining and then disconnecting removes the participant too.
      const rejoin = nextEvent<CheckersVoiceListPayload>(
        guest,
        "checkers:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<VoiceJoinAck>(guest, "checkers:voice-join"));
      await rejoin;
      const afterDisconnect = nextEvent<CheckersVoiceListPayload>(
        host,
        "checkers:voice",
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

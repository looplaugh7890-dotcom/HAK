/**
 * UNO realtime protocol integration tests for chat and voice relay.
 *
 * Boots a real Socket.IO server with the `/uno` namespace on an ephemeral
 * port and drives it through real `socket.io-client` sockets — no transport
 * mocks. The clock is injectable for chat rate limiting.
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

type JoinAck = UnoAck<UnoJoinAck>;
type RoomAck = UnoAck<{ room: PublicUnoRoom }>;
type ChatAck = UnoAck<{ message: UnoChatMessage }>;
type VoiceJoinAck = UnoAck<UnoVoiceJoinAck>;
type LeaveAck = UnoAck<object>;

const QUIET_TIMERS = { botDelayMs: 60_000, awayDelayMs: 60_000 } as const;

interface TestContext {
  uno: UnoServerHandle;
  url: string;
  connect: () => Promise<ClientSocket>;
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

async function withUno(
  options: UnoServerOptions,
  run: (ctx: TestContext) => Promise<void>,
): Promise<void> {
  const httpServer: HttpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const io: IoServer = new Server(httpServer, { cors: { origin: "*" } });
  const uno = attachUno(io, {
    sweepIntervalMs: 10,
    emptyRoomTtlMs: 60_000,
    rng: () => 0.4,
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
    await run({ uno, url, connect });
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

describe("UNO socket: chat and voice relay", () => {
  test("chat broadcasts to the room, validates and rate limits, keeps 50 messages", async () => {
    let clock = 1_000_000;
    await withUno({ ...QUIET_TIMERS, now: () => clock }, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const chip = await connect();
      const created = expectOk(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      const code = created.room.code;
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));

      // Fill the other eight seats with bots so the next joiner is a spectator.
      for (let i = 0; i < 8; i += 1) {
        expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
      }
      const spectator = expectOk(await call<JoinAck>(chip, "uno:join", { code, name: "Watcher" }));
      assert.equal(spectator.you.spectator, true);
      assert.equal(spectator.you.seat, null);

      // Validation: empty and over-long messages are refused before broadcast.
      const empty = expectErr(await call<ChatAck>(host, "uno:chat", { text: "   " }));
      assert.equal(empty.code, "InvalidChat");
      const long = expectErr(await call<ChatAck>(host, "uno:chat", { text: "x".repeat(281) }));
      assert.equal(long.code, "InvalidChat");

      // Broadcast reaches seated players and spectators with seat numbers.
      const guestHeard = nextEvent<UnoChatMessage>(guest, "uno:chat");
      const first = expectOk(await call<ChatAck>(host, "uno:chat", { text: "  good luck!  " }));
      assert.equal(first.message.text, "good luck!");
      assert.deepEqual(first.message.from, { seat: 0, name: "Host" });
      assert.equal((await guestHeard).id, first.message.id);

      // Rate limit: same instant is refused, and an error is pushed directly.
      const rateError = nextEvent<{ code: string; message: string }>(host, "uno:chat-error");
      const limited = expectErr(await call<ChatAck>(host, "uno:chat", { text: "too fast" }));
      assert.equal(limited.code, "ChatRateLimited");
      assert.equal((await rateError).code, "ChatRateLimited");

      // Spectator chat carries a null seat.
      const spectHeard = nextEvent<UnoChatMessage>(guest, "uno:chat");
      clock += 600;
      const fromWatcher = expectOk(
        await call<ChatAck>(chip, "uno:chat", { text: "watching!" }),
      );
      assert.deepEqual(fromWatcher.message.from, { seat: null, name: "Watcher" });
      assert.equal((await spectHeard).from.seat, null);

      // History keeps only the latest 50 messages.
      for (let i = 0; i < 51; i += 1) {
        clock += 600;
        expectOk(await call<ChatAck>(host, "uno:chat", { text: `msg ${i}` }));
      }
      const late = await connect();
      const lateJoin = expectOk(await call<JoinAck>(late, "uno:join", { code, name: "Late" }));
      assert.equal(lateJoin.messages.length, 50);
      assert.equal(lateJoin.messages[0].text, "msg 1");
      assert.equal(lateJoin.messages[49].text, "msg 50");

      // Chat is refused for a socket that never joined a room.
      const stranger = await connect();
      const notInRoom = expectErr(await call<ChatAck>(stranger, "uno:chat", { text: "hi" }));
      assert.equal(notInRoom.code, "NotInRoom");
    });
  });

  test("voice join/mute/signal/leave is relayed only between participants of one room", async () => {
    await withUno(QUIET_TIMERS, async ({ connect }) => {
      const host = await connect();
      const guest = await connect();
      const outsider = await connect();
      const created = expectOk(await call<JoinAck>(host, "uno:create", { name: "Host" }));
      const code = created.room.code;
      expectOk(await call<JoinAck>(guest, "uno:join", { code, name: "Guest" }));
      // The outsider hosts their own room and joins voice there.
      expectOk(await call<JoinAck>(outsider, "uno:create", { name: "Other" }));
      expectOk(await call<VoiceJoinAck>(outsider, "uno:voice-join"));

      // Both join voice: the second join broadcasts a two-participant list.
      const hostJoin = expectOk(await call<VoiceJoinAck>(host, "uno:voice-join"));
      assert.deepEqual(hostJoin.participants, [
        { socketId: host.id, name: "Host", seat: 0, muted: false },
      ]);
      const listUpdate = nextEvent<UnoVoiceListPayload>(
        host,
        "uno:voice",
        (payload) => payload.participants.length === 2,
      );
      const guestJoin = expectOk(await call<VoiceJoinAck>(guest, "uno:voice-join"));
      assert.equal(guestJoin.participants.length, 2);
      const list = (await listUpdate).participants;
      assert.deepEqual(
        list.map((p) => [p.socketId, p.name, p.seat, p.muted]),
        [
          [host.id, "Host", 0, false],
          [guest.id, "Guest", 1, false],
        ],
      );

      // Fill the table so a late joiner becomes a spectator; they receive the
      // current voice snapshot on join and can still take part in voice.
      for (let i = 0; i < 8; i += 1) {
        expectOk(await call<RoomAck>(host, "uno:add-bot", {}));
      }
      const late = await connect();
      const lateSnapshot = nextEvent<UnoVoiceListPayload>(
        late,
        "uno:voice",
        (payload) => payload.participants.length === 2,
      );
      const lateJoin = expectOk(await call<JoinAck>(late, "uno:join", { code, name: "Late" }));
      assert.equal(lateJoin.you.spectator, true);
      assert.equal(lateJoin.you.seat, null);
      assert.deepEqual(
        (await lateSnapshot).participants.map((p) => p.socketId),
        [host.id, guest.id],
      );
      const lateVoice = expectOk(await call<VoiceJoinAck>(late, "uno:voice-join"));
      assert.equal(lateVoice.participants.length, 3);
      assert.equal(
        lateVoice.participants.find((p) => p.socketId === late.id)?.seat,
        null,
      );
      expectOk(await call<LeaveAck>(late, "uno:voice-leave"));
      late.disconnect();

      // Mute state propagates to the participants who remain.
      const mutedUpdate = nextEvent<UnoVoiceListPayload>(
        guest,
        "uno:voice",
        (payload) => payload.participants.some((p) => p.socketId === host.id && p.muted),
      );
      host.emit("uno:voice-state", { muted: true });
      const mutedList = (await mutedUpdate).participants;
      assert.equal(mutedList.find((p) => p.socketId === host.id)?.muted, true);
      assert.equal(mutedList.find((p) => p.socketId === guest.id)?.muted, false);
      // Invalid mute payloads are ignored rather than crashing the relay.
      host.emit("uno:voice-state", { muted: "yes" });
      host.emit("uno:voice-state", {});

      // Signalling is relayed with the sender's socket id attached.
      const offer = nextEvent<UnoVoiceSignalPayload>(guest, "uno:voice-signal");
      host.emit("uno:voice-signal", {
        to: guest.id,
        data: { type: "offer", sdp: "v=0\r\n" },
      });
      const received = await offer;
      assert.equal(received.from, host.id);
      assert.deepEqual(received.data, { type: "offer", sdp: "v=0\r\n" });

      const candidate = nextEvent<UnoVoiceSignalPayload>(host, "uno:voice-signal");
      guest.emit("uno:voice-signal", {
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

      // Malformed signals, self-signals and cross-room targets are dropped.
      const leaked = nextEvent(outsider, "uno:voice-signal", () => true, 120);
      host.emit("uno:voice-signal", { to: guest.id, data: { type: "offer", sdp: "" } });
      host.emit("uno:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      host.emit("uno:voice-signal", { to: outsider.id, data: { type: "offer", sdp: "v=0" } });
      // A socket that has not joined voice in the room cannot signal either.
      const stranger = await connect();
      host.emit("uno:voice-signal", { to: stranger.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(leaked, /Timed out/);
      // Voice is scoped to a room: the outsider is in voice in a different
      // room, so signalling the host must not leak across rooms either.
      const crossRoom = nextEvent(host, "uno:voice-signal", () => true, 120);
      outsider.emit("uno:voice-signal", { to: host.id, data: { type: "offer", sdp: "v=0" } });
      await assert.rejects(crossRoom, /Timed out/);

      // Leaving voice broadcasts the smaller list.
      const afterLeave = nextEvent<UnoVoiceListPayload>(
        host,
        "uno:voice",
        (payload) => payload.participants.length === 1,
      );
      expectOk(await call<LeaveAck>(guest, "uno:voice-leave"));
      assert.deepEqual(
        (await afterLeave).participants.map((p) => p.socketId),
        [host.id],
      );

      // Re-joining and then disconnecting removes the participant too.
      const rejoin = nextEvent<UnoVoiceListPayload>(
        guest,
        "uno:voice",
        (payload) => payload.participants.length === 2,
      );
      expectOk(await call<VoiceJoinAck>(guest, "uno:voice-join"));
      await rejoin;
      const afterDisconnect = nextEvent<UnoVoiceListPayload>(
        host,
        "uno:voice",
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

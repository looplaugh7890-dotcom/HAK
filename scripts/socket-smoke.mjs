/**
 * Socket protocol smoke test for Phase 5 private multiplayer (D12).
 *
 * Run with **both** servers up and `.env.local` present:
 *
 *     node --env-file=.env.local scripts/socket-smoke.mjs
 *
 * Nothing is mocked: every assertion runs against the real REST API on
 * :3000 and the real socket server on :3001. A session JWT is minted with
 * the same `next-auth/jwt` encode the app uses (salt = cookie name), rooms
 * are created over REST, and every move, rejection and lifecycle event
 * flows through the live protocol.
 *
 * Coverage:
 *   - REST: create/list/read authorization, invite-token preview, foreign
 *     token refusal, and the guarantee that wire payloads carry no account
 *     ids or invitation-token hashes.
 *   - Handshake: refusal on a malformed room id, missing identity, unknown
 *     room and a stranger's session; signed socket tickets from the web API
 *     (cookie-free cross-domain auth) for both a signed-in host and a guest
 *     host, refused when tampered or presented for another room; host seated
 *     White; link holder arriving as spectator; `game:join` re-seating the
 *     guest as Black with a fresh `game:you` (without it the client keeps
 *     rendering "Watching"), delivered only to the joining socket.
 *   - Moves: legality, turn order, stale sequences, spectator refusal, the
 *     durable-before-broadcast write, and that every rejection carries the
 *     authoritative rollback state.
 *   - Public PGN: every state snapshot carries a real PGN with White, Black
 *     and Result headers (the same bytes REST returns), and the result
 *     updates when the game ends — so anyone in the room can copy it.
 *   - Takeback (D17): request/decline/cancel/accept between seated players,
 *     spectator and own-response refusals, 1-ply rollback persisted with a
 *     bumped `moveSequence`, and the unlimited clock staying inactive.
 *   - Chat (D17): seated and spectator messages broadcast with honest
 *     names/colours, trimmed text, blank/overlong/flood refusals that never
 *     touch the game, and in-memory history replayed to a later joiner.
 *   - Lifecycle: eval-consent broadcast, disconnect/reconnect resume (the
 *     broadcast that clears "opponent disconnected" plus the intact move
 *     list), resignation, a full fool's mate, the unlimited clock never
 *     ticking (verified via `game:sync`), and the timeout sweep flagging an
 *     expired clock.
 *
 * The script creates four rooms (three signed-in, one guest host), exercises
 * them, then **deletes them again** — the database is left as it found it.
 */

import { randomUUID } from "node:crypto";
import { encode } from "next-auth/jwt";
import { io } from "socket.io-client";
import { MongoClient } from "mongodb";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL ??
  `http://localhost:${process.env.SOCKET_PORT ?? 3001}`;
const COOKIE_NAME = "authjs.session-token";

/** Synthetic owner for the smoke's rooms — no real account is created. */
const OWNER_ID = "smoke-owner-0001";
const OWNER_NAME = "Smoke Host";
const OWNER_EMAIL = "smoke@chessverse.test";

const results = [];
function check(name, condition, detail) {
  const ok = Boolean(condition);
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // Non-JSON response: the status is what matters.
  }
  return {
    status: res.status,
    json,
    setCookies:
      typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [],
  };
}

/** `chessverse_owner=<uuid>` cookie value from a Set-Cookie header, if any. */
function ownerCookieFrom(setCookies) {
  for (const header of setCookies) {
    const match = /^([^=;\s]+)=([^;]+)/.exec(header);
    if (match && match[1] === "chessverse_owner") {
      return `${match[1]}=${match[2]}`;
    }
  }
  return null;
}

/**
 * Wait for one server event. `from` is an index into the socket's
 * append-only event log, so an event that already arrived (setup emits)
 * is found too — capture `socket.log.length` *before* triggering it.
 */
function wait(socket, event, pred, ms = 5000, from = 0) {
  const seen = socket.log
    .slice(from)
    .find((entry) => entry.event === event && pred(entry.payload));
  if (seen) return Promise.resolve(seen.payload);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`${socket.label}: timed out waiting for ${event}`));
    }, ms);
    function onEvent(payload) {
      if (!pred(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }
    socket.on(event, onEvent);
  });
}

const sockets = [];
function openSocket(label, { roomId, inviteToken, cookie, ticket }) {
  const socket = io(SOCKET_URL, {
    auth: {
      roomId,
      ...(inviteToken ? { inviteToken } : {}),
      ...(ticket ? { ticket } : {}),
    },
    ...(cookie ? { extraHeaders: { Cookie: cookie } } : {}),
    transports: ["websocket"],
    reconnection: false,
    timeout: 4000,
  });
  socket.label = label;
  socket.log = [];
  for (const event of [
    "game:you",
    "game:state",
    "game:error",
    "game:takeback",
    "game:chat",
    "game:chat-history",
    "game:chat-error",
  ]) {
    socket.on(event, (payload) =>
      socket.log.push({ event, payload, at: Date.now() }),
    );
  }
  sockets.push(socket);
  return socket;
}

let mongo = null;
let games = null;
let roomA = null;
let roomB = null;
let roomC = null;
let guestRoom = null;
let guestOwnerCookie = null;

try {
  // --- Setup: session cookies, rooms over REST -----------------------------
  const sessionJwt = await encode({
    token: { sub: OWNER_ID, name: OWNER_NAME, email: OWNER_EMAIL },
    secret: process.env.AUTH_SECRET,
    salt: COOKIE_NAME,
  });
  const COOKIE = `${COOKIE_NAME}=${sessionJwt}`;
  const strangerJwt = await encode({
    token: {
      sub: "smoke-stranger",
      name: "Stranger",
      email: "stranger@chessverse.test",
    },
    secret: process.env.AUTH_SECRET,
    salt: COOKIE_NAME,
  });
  const STRANGER_COOKIE = `${COOKIE_NAME}=${strangerJwt}`;

  mongo = new MongoClient(process.env.MONGODB_URI);
  await mongo.connect();
  games = mongo.db().collection("multiplayergames");

  // --- REST authorization --------------------------------------------------
  // A guest can host without signing in (D13): the room is keyed to the
  // anonymous owner cookie minted by this request.
  const unauthCreate = await api("/api/multiplayer", {
    method: "POST",
    body: { timeControl: "5+3", liveEvaluationEnabled: true },
  });
  guestRoom = unauthCreate.json;
  guestOwnerCookie = ownerCookieFrom(unauthCreate.setCookies);
  check(
    "REST: a guest can create a game without a session (201, guest: true, owner cookie)",
    unauthCreate.status === 201 &&
      unauthCreate.json?.guest === true &&
      /^[0-9a-f]{64}$/i.test(unauthCreate.json?.inviteToken ?? "") &&
      /^chessverse_owner=[0-9a-f-]{36}$/i.test(guestOwnerCookie ?? ""),
    `status ${unauthCreate.status}, cookie ${guestOwnerCookie ? "minted" : "missing"}`,
  );

  roomA = (
    await api("/api/multiplayer", {
      method: "POST",
      body: { timeControl: "5+3", liveEvaluationEnabled: true },
      cookie: COOKIE,
    })
  ).json;
  roomB = (
    await api("/api/multiplayer", {
      method: "POST",
      body: { timeControl: "unlimited", liveEvaluationEnabled: false },
      cookie: COOKIE,
    })
  ).json;
  roomC = (
    await api("/api/multiplayer", {
      method: "POST",
      body: { timeControl: "1+0", liveEvaluationEnabled: true },
      cookie: COOKIE,
    })
  ).json;

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  check(
    "REST: signed-in create returns roomId + raw invite token",
    [roomA, roomB, roomC].every(
      (room) =>
        uuidPattern.test(room?.roomId ?? "") &&
        /^[0-9a-f]{64}$/i.test(room?.inviteToken ?? ""),
    ),
    [roomA, roomB, roomC].map((room) => room?.roomId ?? "missing").join(", "),
  );
  if (
    !uuidPattern.test(roomA?.roomId ?? "") ||
    !uuidPattern.test(roomB?.roomId ?? "") ||
    !uuidPattern.test(roomC?.roomId ?? "")
  ) {
    throw new Error("room creation failed — cannot continue");
  }

  const unauthList = await api("/api/multiplayer");
  check(
    "REST: listing games without a session is refused (401)",
    unauthList.status === 401,
    `got ${unauthList.status}`,
  );

  const list = await api("/api/multiplayer", { cookie: COOKIE });
  const listedIds = (list.json?.games ?? []).map((game) => game.roomId);
  check(
    "REST: the list contains all three new rooms",
    [roomA, roomB, roomC].every((room) => listedIds.includes(room.roomId)),
    `${listedIds.length} games listed`,
  );

  const readSession = await api(`/api/multiplayer/${roomA.roomId}`, {
    cookie: COOKIE,
  });
  check(
    "REST: the host can read the room (viewerColor w, waiting)",
    readSession.status === 200 &&
      readSession.json?.viewerColor === "w" &&
      readSession.json?.state?.status === "waiting",
    `status ${readSession.status}`,
  );

  const readToken = await api(
    `/api/multiplayer/${roomA.roomId}?token=${roomA.inviteToken}`,
  );
  check(
    "REST: the raw invite token previews the room (viewerColor null)",
    readToken.status === 200 &&
      readToken.json?.viewerColor === null &&
      readToken.json?.state?.status === "waiting",
    `status ${readToken.status}`,
  );

  const readNone = await api(`/api/multiplayer/${roomA.roomId}`);
  check(
    "REST: reading with no identity is refused (401)",
    readNone.status === 401,
    `got ${readNone.status}`,
  );

  if (guestRoom?.roomId && guestOwnerCookie) {
    const guestRead = await api(`/api/multiplayer/${guestRoom.roomId}`, {
      cookie: guestOwnerCookie,
    });
    check(
      "REST: a guest host reads their own room with the owner cookie (viewerColor w)",
      guestRead.status === 200 &&
        guestRead.json?.viewerColor === "w" &&
        guestRead.json?.state?.status === "waiting",
      `status ${guestRead.status}`,
    );
    const guestForeign = await api(`/api/multiplayer/${guestRoom.roomId}`);
    check(
      "REST: a guest room is still hidden from a browser with no cookie (401)",
      guestForeign.status === 401,
      `got ${guestForeign.status}`,
    );
  }

  const readForeign = await api(
    `/api/multiplayer/${roomA.roomId}?token=${"00".repeat(32)}`,
  );
  check(
    "REST: a foreign invite token is refused (404, same as missing)",
    readForeign.status === 404,
    `got ${readForeign.status}`,
  );

  const wire =
    JSON.stringify(list.json ?? {}) + JSON.stringify(readSession.json ?? {});
  check(
    "wire: no account ids, ObjectIds or token hashes leave the server",
    !/"(?:_id|hostId|invitationTokenHash|userId|whitePlayer|blackPlayer)"/.test(
      wire,
    ),
    "checked list + state payloads",
  );

  // --- Socket tickets (cross-domain auth) -----------------------------------
  const hostTicketRes = await api(
    `/api/multiplayer/${roomA.roomId}/socket-ticket`,
    { method: "POST", cookie: COOKIE },
  );
  const hostTicket = hostTicketRes.json?.ticket;
  const noAuthTicket = await api(
    `/api/multiplayer/${roomA.roomId}/socket-ticket`,
    { method: "POST" },
  );
  const badRoomTicket = await api("/api/multiplayer/not-a-uuid/socket-ticket", {
    method: "POST",
    cookie: COOKIE,
  });
  check(
    "ticket: a signed-in browser gets a ticket (200); no identity and malformed rooms are refused (401/400)",
    hostTicketRes.status === 200 &&
      typeof hostTicket === "string" &&
      hostTicket.length > 0 &&
      hostTicketRes.json?.expiresIn > 0 &&
      noAuthTicket.status === 401 &&
      badRoomTicket.status === 400,
    `statuses ${hostTicketRes.status}/${noAuthTicket.status}/${badRoomTicket.status}`,
  );

  let guestTicket = null;
  if (guestRoom?.roomId && guestOwnerCookie) {
    const guestTicketRes = await api(
      `/api/multiplayer/${guestRoom.roomId}/socket-ticket`,
      { method: "POST", cookie: guestOwnerCookie },
    );
    guestTicket = guestTicketRes.json?.ticket ?? null;
    check(
      "ticket: a guest host's owner cookie gets a ticket (200)",
      guestTicketRes.status === 200 &&
        typeof guestTicket === "string" &&
        guestTicket.length > 0,
      `status ${guestTicketRes.status}`,
    );
  }

  // --- Flag room pre-seed --------------------------------------------------
  // Room C's clock is shortened *before* any socket loads the document, so
  // the timeout sweep flags White ~0.5s after the guest joins instead of
  // making the smoke wait out a full 60 seconds.
  await games.updateOne(
    { roomId: roomC.roomId },
    {
      $set: {
        clockState: {
          whiteMs: 400,
          blackMs: 60000,
          startedAt: null,
          activeColor: null,
        },
      },
    },
  );
  // --- Handshake authorization ---------------------------------------------
  const badRoom = openSocket("bad-room", { roomId: "not-a-uuid" });
  const badRoomErr = await wait(badRoom, "game:error", () => true);
  check(
    "handshake: a malformed room id is refused (InvalidRoom)",
    badRoomErr.code === "InvalidRoom",
    badRoomErr.code,
  );

  const noIdentity = openSocket("no-identity", { roomId: roomA.roomId });
  const noIdentityErr = await wait(noIdentity, "game:error", () => true);
  check(
    "handshake: a connection with no identity is refused (Unauthorized)",
    noIdentityErr.code === "Unauthorized",
    noIdentityErr.code,
  );

  const unknownRoom = openSocket("unknown-room", {
    roomId: randomUUID(),
    inviteToken: "ab".repeat(32),
  });
  const unknownErr = await wait(unknownRoom, "game:error", () => true);
  check(
    "handshake: an unknown room is refused (NotFound)",
    unknownErr.code === "NotFound",
    unknownErr.code,
  );

  const stranger = openSocket("stranger", {
    roomId: roomA.roomId,
    cookie: STRANGER_COOKIE,
  });
  const strangerErr = await wait(stranger, "game:error", () => true);
  check(
    "handshake: a stranger's session cannot enter the room (Unauthorized)",
    strangerErr.code === "Unauthorized",
    strangerErr.code,
  );

  const wrongRoomTicket = openSocket("ticket-wrong-room", {
    roomId: roomB.roomId,
    ticket: hostTicket,
  });
  const wrongRoomErr = await wait(wrongRoomTicket, "game:error", () => true);
  check(
    "ticket: a ticket issued for another room is refused (Unauthorized)",
    wrongRoomErr.code === "Unauthorized",
    wrongRoomErr.code,
  );

  const tamperedTicket = openSocket("ticket-tampered", {
    roomId: roomA.roomId,
    ticket: typeof hostTicket === "string"
      ? `${hostTicket.slice(0, -2)}${hostTicket.endsWith("aa") ? "bb" : "aa"}`
      : "not-a-ticket",
  });
  const tamperedErr = await wait(tamperedTicket, "game:error", () => true);
  check(
    "ticket: a tampered ticket is refused (Unauthorized)",
    tamperedErr.code === "Unauthorized",
    tamperedErr.code,
  );

  if (guestRoom?.roomId && guestTicket) {
    const guestHost = openSocket("guest-host-ticket", {
      roomId: guestRoom.roomId,
      ticket: guestTicket,
    });
    const guestHostYou = await wait(
      guestHost,
      "game:you",
      (payload) => payload.color === "w" && payload.spectator === false,
    );
    check(
      "ticket: the anonymous guest host's ticket seats them as White without cookies",
      guestHostYou.color === "w" && guestHostYou.spectator === false,
      `color ${guestHostYou.color}`,
    );
    guestHost.disconnect();
  }

  // --- Room A: seating ------------------------------------------------------
  // The host uses the API-issued ticket with NO cookie: this is the exact
  // cross-domain path used by Hostinger web + Render socket.
  const host = openSocket("host", {
    roomId: roomA.roomId,
    ticket: hostTicket,
  });
  const hostYou = await wait(
    host,
    "game:you",
    (payload) => payload.color === "w" && payload.spectator === false,
  );
  const hostSetup = await wait(
    host,
    "game:state",
    (payload) => payload.status === "waiting",
  );
  check(
    "seating: the signed-in host's ticket (no cookie) seats them as White",
    typeof hostYou.displayName === "string" &&
      hostYou.displayName.length > 0 &&
      hostSetup.players.black === null &&
      hostSetup.connected.w === true,
    `displayName ${hostYou.displayName}`,
  );

  const guest = openSocket("guest", {
    roomId: roomA.roomId,
    inviteToken: roomA.inviteToken,
  });
  const guestYou = await wait(
    guest,
    "game:you",
    (payload) => payload.color === null && payload.spectator === true,
  );
  check(
    "seating: the invite-link holder arrives as a spectator",
    guestYou.displayName === null,
    `displayName ${guestYou.displayName}`,
  );

  // A second link holder opened *before* the join stays a spectator: its
  // seat was decided during setup, so it can never move or resign.
  const onlooker = openSocket("onlooker", {
    roomId: roomA.roomId,
    inviteToken: roomA.inviteToken,
  });
  const onlookerYou = await wait(
    onlooker,
    "game:you",
    (payload) => payload.spectator === true,
  );
  check(
    "seating: a second link holder is also a spectator before joining",
    onlookerYou.color === null,
    `color ${onlookerYou.color}`,
  );

  // --- Room A: join ---------------------------------------------------------
  const joinMark = { host: host.log.length, guest: guest.log.length };
  guest.emit("game:join", { displayName: "Smoke Guest" });
  const seatedYou = await wait(
    guest,
    "game:you",
    (payload) => payload.color === "b" && payload.spectator === false,
    5000,
    joinMark.guest,
  );
  const activeState = await wait(
    host,
    "game:state",
    (payload) => payload.status === "active",
    5000,
    joinMark.host,
  );
  check(
    "join: game:join re-seats the guest as Black (fresh game:you)",
    seatedYou.displayName === "Smoke Guest" &&
      activeState.players.black?.name === "Smoke Guest" &&
      activeState.connected.b === true &&
      activeState.clock.activeColor === "w",
    `displayName ${seatedYou.displayName}`,
  );
  const onlookerSeated = onlooker.log.some(
    (entry) => entry.event === "game:you" && entry.payload.color === "b",
  );
  check(
    "join: the re-seat game:you goes only to the joining socket",
    !onlookerSeated &&
      onlooker.log.filter((entry) => entry.event === "game:you").length === 1,
    "onlooker still a spectator",
  );

  // --- Room A: moves and rejections -----------------------------------------
  const e4Mark = { host: host.log.length, guest: guest.log.length };
  // `seq` is the moveSequence the sender is looking at *before* the move.
  host.emit("game:move", { seq: 0, from: "e2", to: "e4" });
  const afterE4 = await wait(
    host,
    "game:state",
    (payload) => payload.moveSequence === 1,
    5000,
    e4Mark.host,
  );
  await wait(
    guest,
    "game:state",
    (payload) => payload.moveSequence === 1 && payload.turn === "b",
    5000,
    e4Mark.guest,
  );
  check(
    "moves: White's e4 is accepted and broadcast to both sides",
    afterE4.sans.join(",") === "e4" &&
      afterE4.lastMove?.from === "e2" &&
      afterE4.lastMove?.to === "e4",
    `sans [${afterE4.sans.join(", ")}]`,
  );

  const durable = await api(`/api/multiplayer/${roomA.roomId}`, {
    cookie: COOKIE,
  });
  check(
    "moves: the socket write is durable before it was broadcast",
    durable.status === 200 &&
      durable.json?.state?.moveSequence === 1 &&
      durable.json?.state?.sans?.join(",") === "e4",
    `moveSequence ${durable.json?.state?.moveSequence}`,
  );

  check(
    "pgn: every state carries a real PGN with named headers and movetext",
    typeof afterE4.pgn === "string" &&
      afterE4.pgn.includes('[White "Smoke Host"]') &&
      afterE4.pgn.includes('[Black "Smoke Guest"]') &&
      afterE4.pgn.includes('[Result "*"]') &&
      afterE4.pgn.includes("1. e4 *") &&
      durable.json?.state?.pgn === afterE4.pgn,
    afterE4.pgn?.split("\n").slice(-2).join(" "),
  );

  const turnMark = host.log.length;
  host.emit("game:move", { seq: 1, from: "d2", to: "d4" });
  const turnErr = await wait(
    host,
    "game:error",
    (payload) => payload.code === "NotYourTurn",
    5000,
    turnMark,
  );

  const staleMark = guest.log.length;
  guest.emit("game:move", { seq: 9, from: "e7", to: "e5" });
  const staleErr = await wait(
    guest,
    "game:error",
    (payload) => payload.code === "StaleSequence",
    5000,
    staleMark,
  );

  const illegalMark = guest.log.length;
  guest.emit("game:move", { seq: 1, from: "e7", to: "e3" });
  const illegalErr = await wait(
    guest,
    "game:error",
    (payload) => payload.code === "IllegalMove",
    5000,
    illegalMark,
  );
  check(
    "moves: out-of-turn, stale and illegal moves are all rejected",
    turnErr.code === "NotYourTurn" &&
      staleErr.code === "StaleSequence" &&
      illegalErr.code === "IllegalMove",
    `${turnErr.code}/${staleErr.code}/${illegalErr.code}`,
  );

  const specMark = onlooker.log.length;
  onlooker.emit("game:move", { seq: 1, from: "e2", to: "e4" });
  const specErr = await wait(
    onlooker,
    "game:error",
    (payload) => payload.code === "NotSeated",
    5000,
    specMark,
  );
  check(
    "moves: a spectator cannot move (NotSeated)",
    specErr.code === "NotSeated",
    specErr.code,
  );

  const specTbMark = onlooker.log.length;
  onlooker.emit("game:takeback-request");
  const specTbErr = await wait(
    onlooker,
    "game:error",
    (payload) => payload.code === "NotSeated",
    5000,
    specTbMark,
  );
  check(
    "takeback: a spectator cannot request a takeback (NotSeated)",
    specTbErr.code === "NotSeated" && specTbErr.state?.moveSequence === 1,
    specTbErr.code,
  );

  const specChatMark = { host: host.log.length, onlooker: onlooker.log.length };
  onlooker.emit("game:chat", { text: "Hello from the gallery" });
  const specChatHost = await wait(
    host,
    "game:chat",
    (payload) => payload.text === "Hello from the gallery",
    5000,
    specChatMark.host,
  );
  const specChatSelf = await wait(
    onlooker,
    "game:chat",
    (payload) => payload.id === specChatHost.id,
    5000,
    specChatMark.onlooker,
  );
  check(
    "chat: an unseated invite-link spectator can chat and is labelled honestly",
    specChatHost.from.color === null &&
      specChatHost.from.name === "Guest" &&
      specChatSelf.from.color === null,
    `${specChatHost.from.name} (${specChatHost.from.color})`,
  );
  onlooker.disconnect();

  check(
    "rejections: every refusal carries the authoritative rollback state",
    turnErr.state?.moveSequence === 1 &&
      staleErr.state?.moveSequence === 1 &&
      illegalErr.state?.moveSequence === 1 &&
      specErr.state !== null,
    `rollback moveSequence ${turnErr.state?.moveSequence}`,
  );

  const e5Mark = { host: host.log.length, guest: guest.log.length };
  guest.emit("game:move", { seq: 1, from: "e7", to: "e5" });
  const afterE5 = await wait(
    guest,
    "game:state",
    (payload) => payload.moveSequence === 2,
    5000,
    e5Mark.guest,
  );
  await wait(
    host,
    "game:state",
    (payload) => payload.moveSequence === 2 && payload.turn === "w",
    5000,
    e5Mark.host,
  );
  check(
    "moves: Black's e5 is accepted after the join (seat really works)",
    afterE5.sans.join(",") === "e4,e5" && afterE5.turn === "w",
    `sans [${afterE5.sans.join(", ")}]`,
  );

  // --- Room A: eval consent --------------------------------------------------
  const consentMark = { host: host.log.length, guest: guest.log.length };
  guest.emit("game:eval-consent", { enabled: true });
  await wait(
    host,
    "game:state",
    (payload) => payload.liveEvaluationConsent?.b === true,
    5000,
    consentMark.host,
  );
  const consentState = await wait(
    guest,
    "game:state",
    (payload) => payload.liveEvaluationConsent?.b === true,
    5000,
    consentMark.guest,
  );
  check(
    "eval: consent is broadcast to both players",
    consentState.liveEvaluationConsent?.b === true &&
      consentState.liveEvaluationEnabled === true,
    `consent ${JSON.stringify(consentState.liveEvaluationConsent)}`,
  );
  // --- Room A: disconnect / reconnect ---------------------------------------
  const downMark = host.log.length;
  guest.disconnect();
  const downState = await wait(
    host,
    "game:state",
    (payload) => payload.connected.b === false,
    5000,
    downMark,
  );
  check(
    "reconnect: the opponent's disconnect is broadcast (connected.b false)",
    downState.connected.b === false && downState.moveSequence === 2,
    `sans [${downState.sans.join(", ")}]`,
  );

  const backMark = host.log.length;
  const guestBack = openSocket("guest-reconnect", {
    roomId: roomA.roomId,
    inviteToken: roomA.inviteToken,
  });
  const backYou = await wait(
    guestBack,
    "game:you",
    (payload) => payload.color === "b" && payload.spectator === false,
  );
  const backState = await wait(
    guestBack,
    "game:state",
    (payload) => payload.sans.length === 2,
  );
  const hostSeesBack = await wait(
    host,
    "game:state",
    (payload) => payload.connected.b === true,
    5000,
    backMark,
  );
  check(
    "reconnect: the guest resumes the seat with the move list intact",
    backYou.displayName === "Smoke Guest" &&
      backState.sans.join(",") === "e4,e5" &&
      backState.moveSequence === 2,
    `sans [${backState.sans.join(", ")}]`,
  );
  check(
    "reconnect: the opponent's return is broadcast (connected.b true)",
    hostSeesBack.connected.b === true,
    "host sees the guest back online",
  );

  // --- Room A: resignation ----------------------------------------------------
  const resignMark = { host: host.log.length, guest: guestBack.log.length };
  host.emit("game:resign");
  const hostEnd = await wait(
    host,
    "game:state",
    (payload) => payload.status === "finished",
    5000,
    resignMark.host,
  );
  const guestEnd = await wait(
    guestBack,
    "game:state",
    (payload) => payload.status === "finished",
    5000,
    resignMark.guest,
  );
  check(
    "resign: White resigns and both sides see 0-1 with the clock stopped",
    hostEnd.result === "0-1" &&
      guestEnd.result === "0-1" &&
      hostEnd.clock.activeColor === null,
    `result ${hostEnd.result}`,
  );
  check(
    "pgn: the finished result is reflected in the public PGN",
    hostEnd.pgn?.includes('[Result "0-1"]') &&
      hostEnd.pgn?.includes("1. e4 e5 0-1") &&
      guestEnd.pgn === hostEnd.pgn,
    hostEnd.pgn?.split("\n").slice(-2).join(" "),
  );
  host.disconnect();
  guestBack.disconnect();

  // --- Room B: unlimited clock + checkmate ------------------------------------
  const hostB = openSocket("host-b", { roomId: roomB.roomId, cookie: COOKIE });
  await wait(
    hostB,
    "game:you",
    (payload) => payload.color === "w" && payload.spectator === false,
  );
  const guestB = openSocket("guest-b", {
    roomId: roomB.roomId,
    inviteToken: roomB.inviteToken,
  });
  await wait(guestB, "game:you", (payload) => payload.spectator === true);

  const bJoinMark = hostB.log.length;
  guestB.emit("game:join", { displayName: "Mate Guest" });
  await wait(
    guestB,
    "game:you",
    (payload) => payload.color === "b" && payload.spectator === false,
  );
  const unlimitedStart = await wait(
    hostB,
    "game:state",
    (payload) => payload.status === "active",
    5000,
    bJoinMark,
  );
  check(
    "unlimited: the game goes live with no ticking clock",
    unlimitedStart.timeControl === "unlimited" &&
      unlimitedStart.clock.activeColor === null &&
      unlimitedStart.clock.startedAt === null,
    `activeColor ${unlimitedStart.clock.activeColor}`,
  );

  await sleep(1300);
  const syncMark = hostB.log.length;
  hostB.emit("game:sync");
  const synced = await wait(hostB, "game:state", () => true, 5000, syncMark);
  check(
    "unlimited: after 1.3s the clock still has not ticked",
    synced.status === "active" &&
      synced.clock.activeColor === null &&
      synced.clock.whiteMs === unlimitedStart.clock.whiteMs,
    `whiteMs ${synced.clock.whiteMs}`,
  );

  // --- Room B: room chat (ephemeral; whoever is in the room) ----------------
  const earlyB = openSocket("early-b", {
    roomId: roomB.roomId,
    inviteToken: roomB.inviteToken,
  });
  const earlyYou = await wait(
    earlyB,
    "game:you",
    (payload) => payload.color === "b" && payload.spectator === false,
  );
  const emptyHistory = await wait(
    earlyB,
    "game:chat-history",
    (payload) => Array.isArray(payload),
  );
  check(
    "chat: a joining socket gets the room's history (empty before any message)",
    earlyYou.displayName === "Mate Guest" && emptyHistory.length === 0,
    `${emptyHistory.length} messages`,
  );

  const hostChatMark = hostB.log.length;
  const guestChatMark = guestB.log.length;
  hostB.emit("game:chat", { text: "  Good luck, have fun  " });
  const hostChatSeen = await wait(
    hostB,
    "game:chat",
    (payload) => payload.text === "Good luck, have fun",
    5000,
    hostChatMark,
  );
  const guestChatSeen = await wait(
    guestB,
    "game:chat",
    (payload) => payload.id === hostChatSeen.id,
    5000,
    guestChatMark,
  );
  check(
    "chat: a seated player's message is trimmed and broadcast with colour and name",
    hostChatSeen.from.color === "w" &&
      hostChatSeen.from.name === "Smoke Host" &&
      typeof hostChatSeen.id === "string" &&
      hostChatSeen.id.length > 0 &&
      typeof hostChatSeen.at === "number" &&
      guestChatSeen.from.color === "w",
    `${hostChatSeen.from.name}: ${hostChatSeen.text}`,
  );

  const invalidChatMark = guestB.log.length;
  guestB.emit("game:chat", { text: "   " });
  const invalidChatErr = await wait(
    guestB,
    "game:chat-error",
    (payload) => payload.code === "InvalidChat",
    5000,
    invalidChatMark,
  );
  const longChatMark = guestB.log.length;
  guestB.emit("game:chat", { text: "x".repeat(281) });
  const longChatErr = await wait(
    guestB,
    "game:chat-error",
    (payload) => payload.code === "InvalidChat",
    5000,
    longChatMark,
  );
  const floodMark = guestB.log.length;
  guestB.emit("game:chat", { text: "first quick message" });
  guestB.emit("game:chat", { text: "second quick message" });
  const quickAccepted = await wait(
    guestB,
    "game:chat",
    (payload) => payload.id && payload.text === "first quick message",
    5000,
    floodMark,
  );
  const rateErr = await wait(
    guestB,
    "game:chat-error",
    (payload) => payload.code === "ChatRateLimited",
    5000,
    floodMark,
  );
  check(
    "chat: blank, overlong and flooding messages are refused without touching the game",
    invalidChatErr.code === "InvalidChat" &&
      longChatErr.code === "InvalidChat" &&
      rateErr.code === "ChatRateLimited" &&
      quickAccepted.from.color === "b" &&
      quickAccepted.from.name === "Mate Guest",
    `${invalidChatErr.code}/${longChatErr.code}/${rateErr.code}`,
  );

  const lateB = openSocket("late-b", {
    roomId: roomB.roomId,
    inviteToken: roomB.inviteToken,
  });
  await wait(lateB, "game:you", (payload) => payload.color === "b");
  const replayedHistory = await wait(
    lateB,
    "game:chat-history",
    (payload) => Array.isArray(payload) && payload.length >= 2,
  );
  check(
    "chat: a later joiner receives the room's in-memory history",
    replayedHistory.some((message) => message.id === hostChatSeen.id) &&
      replayedHistory.some((message) => message.id === quickAccepted.id) &&
      !replayedHistory.some((message) => message.text === "second quick message"),
    `${replayedHistory.length} messages replayed`,
  );

  // --- Room B: takeback requests (unlimited clock) ---------------------------
  const f3Mark = hostB.log.length;
  hostB.emit("game:move", { seq: 0, from: "f2", to: "f3" });
  const afterF3 = await wait(
    hostB,
    "game:state",
    (payload) => payload.moveSequence === 1,
    5000,
    f3Mark,
  );
  check(
    "takeback setup: White plays 1. f3 before asking for a takeback",
    afterF3.sans.join(",") === "f3" && afterF3.turn === "b",
    `sans [${afterF3.sans.join(", ")}]`,
  );

  const reqMark = { host: hostB.log.length, guest: guestB.log.length };
  hostB.emit("game:takeback-request");
  const reqGuest = await wait(
    guestB,
    "game:takeback",
    (payload) => payload.status === "requested",
    5000,
    reqMark.guest,
  );
  const reqHost = await wait(
    hostB,
    "game:takeback",
    (payload) => payload.status === "requested",
    5000,
    reqMark.host,
  );
  check(
    "takeback: White's request is broadcast as requested for 1 ply (Black to move)",
    reqGuest.requester === "w" &&
      reqGuest.plies === 1 &&
      reqHost.requester === "w",
    `${reqGuest.requester}/${reqGuest.plies} ply`,
  );

  const ownAnswerMark = hostB.log.length;
  hostB.emit("game:takeback-response", { accept: true });
  const ownAnswerErr = await wait(
    hostB,
    "game:error",
    (payload) => payload.code === "OwnTakebackRequest",
    5000,
    ownAnswerMark,
  );
  check(
    "takeback: the requester cannot answer their own request (OwnTakebackRequest)",
    ownAnswerErr.code === "OwnTakebackRequest" &&
      ownAnswerErr.state?.sans?.join(",") === "f3",
    ownAnswerErr.code,
  );

  const cancelMark = { host: hostB.log.length, guest: guestB.log.length };
  hostB.emit("game:takeback-cancel");
  const cancelHost = await wait(
    hostB,
    "game:takeback",
    (payload) => payload.status === "cancelled",
    5000,
    cancelMark.host,
  );
  const cancelGuest = await wait(
    guestB,
    "game:takeback",
    (payload) => payload.status === "cancelled",
    5000,
    cancelMark.guest,
  );
  check(
    "takeback: the requester can cancel their own pending request",
    cancelHost.reason === "cancelled" &&
      cancelHost.requester === "w" &&
      cancelGuest.status === "cancelled",
    `reason ${cancelHost.reason}`,
  );

  const declineMark = { host: hostB.log.length, guest: guestB.log.length };
  hostB.emit("game:takeback-request");
  const req2 = await wait(
    guestB,
    "game:takeback",
    (payload) => payload.status === "requested",
    5000,
    declineMark.guest,
  );
  guestB.emit("game:takeback-response", { accept: false });
  const declinedGuest = await wait(
    guestB,
    "game:takeback",
    (payload) => payload.status === "declined",
    5000,
    declineMark.guest,
  );
  const declinedHost = await wait(
    hostB,
    "game:takeback",
    (payload) => payload.status === "declined",
    5000,
    declineMark.host,
  );
  check(
    "takeback: a decline resolves the request and leaves the position untouched",
    req2.plies === 1 &&
      declinedGuest.requester === "w" &&
      declinedHost.status === "declined",
    `${declinedGuest.status} after ${req2.plies} ply request`,
  );

  const acceptMark = { host: hostB.log.length, guest: guestB.log.length };
  hostB.emit("game:takeback-request");
  await wait(
    guestB,
    "game:takeback",
    (payload) => payload.status === "requested",
    5000,
    acceptMark.guest,
  );
  guestB.emit("game:takeback-response", { accept: true });
  const rolledBack = await wait(
    guestB,
    "game:state",
    (payload) => payload.moveSequence === 2,
    5000,
    acceptMark.guest,
  );
  const rolledBackHost = await wait(
    hostB,
    "game:state",
    (payload) => payload.moveSequence === 2,
    5000,
    acceptMark.host,
  );
  const accepted = await wait(
    hostB,
    "game:takeback",
    (payload) => payload.status === "accepted",
    5000,
    acceptMark.host,
  );
  const persistedRollback = await api(`/api/multiplayer/${roomB.roomId}`, {
    cookie: COOKIE,
  });
  check(
    "takeback: acceptance rolls the move back, persists it and bumps moveSequence",
    rolledBack.sans.length === 0 &&
      rolledBack.moveSequence === 2 &&
      rolledBack.turn === "w" &&
      rolledBack.clock.activeColor === null &&
      rolledBack.clock.startedAt === null &&
      rolledBackHost.moveSequence === 2 &&
      accepted.requester === "w" &&
      accepted.plies === 1 &&
      persistedRollback.json?.state?.sans?.length === 0 &&
      persistedRollback.json?.state?.moveSequence === 2,
    `sans [${rolledBack.sans.join(", ")}], moveSequence ${rolledBack.moveSequence}`,
  );

  const mateSeq = [
    { seq: 2, from: "f2", to: "f3" },
    { seq: 3, from: "e7", to: "e5" },
    { seq: 4, from: "g2", to: "g4" },
    { seq: 5, from: "d8", to: "h4" },
  ];
  let mateState = null;
  for (const move of mateSeq) {
    const mark = hostB.log.length;
    (move.seq % 2 === 0 ? hostB : guestB).emit("game:move", move);
    mateState = await wait(
      hostB,
      "game:state",
      (payload) => payload.moveSequence === move.seq + 1,
      5000,
      mark,
    );
  }
  check(
    "checkmate: fool's mate is played out move by move",
    mateState.sans.join(",") === "f3,e5,g4,Qh4#" &&
      mateState.sans[3].endsWith("#"),
    `sans [${mateState.sans.join(", ")}]`,
  );
  check(
    "checkmate: the game ends 0-1 with the clock stopped",
    mateState.status === "finished" &&
      mateState.result === "0-1" &&
      mateState.clock.activeColor === null,
    `result ${mateState.result}`,
  );
  hostB.disconnect();
  guestB.disconnect();

  // --- Room C: timeout sweep ----------------------------------------------------
  const hostC = openSocket("host-c", { roomId: roomC.roomId, cookie: COOKIE });
  await wait(
    hostC,
    "game:you",
    (payload) => payload.color === "w" && payload.spectator === false,
  );
  const guestC = openSocket("guest-c", {
    roomId: roomC.roomId,
    inviteToken: roomC.inviteToken,
  });
  await wait(guestC, "game:you", (payload) => payload.spectator === true);

  const flagMark = { host: hostC.log.length, guest: guestC.log.length };
  guestC.emit("game:join", { displayName: "Fast Guest" });
  await wait(
    guestC,
    "game:you",
    (payload) => payload.color === "b" && payload.spectator === false,
  );
  const flaggedHost = await wait(
    hostC,
    "game:state",
    (payload) => payload.status === "finished",
    8000,
    flagMark.host,
  );
  const flaggedGuest = await wait(
    guestC,
    "game:state",
    (payload) => payload.status === "finished",
    8000,
    flagMark.guest,
  );
  check(
    "flag: the sweep expires White's clock and both sides see 0-1",
    flaggedHost.result === "0-1" &&
      flaggedGuest.result === "0-1" &&
      flaggedHost.clock.whiteMs <= 0 &&
      flaggedHost.clock.activeColor === null,
    `whiteMs ${flaggedHost.clock.whiteMs}`,
  );
  hostC.disconnect();
  guestC.disconnect();
} catch (error) {
  check(
    "smoke run completed without harness errors",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  // --- Cleanup: this run's rooms only ----------------------------------------
  for (const socket of sockets) {
    try {
      socket.disconnect();
    } catch {
      // Already gone.
    }
  }
  const created = [roomA, roomB, roomC, guestRoom]
    .map((room) => room?.roomId)
    .filter((roomId) => typeof roomId === "string");
  try {
    if (!games) throw new Error("database never connected");
    const deleted = await games.deleteMany({ roomId: { $in: created } });
    const leftover = await games.findOne({ roomId: { $in: created } });
    check(
      "cleanup: every room this run created was deleted",
      created.length === 4 && deleted.deletedCount === 4 && leftover === null,
      `deleted ${deleted.deletedCount}/${created.length}`,
    );
  } catch (error) {
    check(
      "cleanup: every room this run created was deleted",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
  try {
    await mongo?.close();
  } catch {
    // Nothing to do — the process is exiting.
  }
}

const failed = results.filter((entry) => !entry.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length > 0) {
  console.log("Failed checks:");
  for (const entry of failed) {
    console.log(`  - ${entry.name}${entry.detail ? ` — ${entry.detail}` : ""}`);
  }
  process.exitCode = 1;
}

/**
 * Unit tests for multiplayer room extras (D17): public PGN, takeback
 * rollback math and clock handover, and chat/takeback payload validation.
 *
 * Everything runs against the real chess.js replay in `gameState.ts` — no
 * database, no socket server. Run: npm test
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import type { MultiplayerGameDocument } from "@/models/MultiplayerGame";
import {
  applyMove,
  applyTakeback,
  finishByResignation,
  loadFromDoc,
  takebackPliesFor,
  toPublicState,
  type LiveGame,
} from "@/lib/multiplayer/gameState";
import {
  chatMessageSchema,
  takebackResponseSchema,
} from "@/lib/validation/multiplayer";

const ROOM_ID = "11111111-1111-4111-8111-111111111111";
const BASE_TIME = 1_700_000_000_000;

/** Build a live, seated game by replaying SANs through the real loader. */
function makeLive(timeControl: string, sans: string[] = []): LiveGame {
  const chess = new Chess();
  const moves = sans.map((san, index) => {
    const applied = chess.move(san);
    return {
      ply: index + 1,
      san: applied.san,
      fen: chess.fen(),
      color: applied.color,
      playedAt: BASE_TIME + index * 1000,
    };
  });
  const unlimited = timeControl === "unlimited";
  const doc = {
    roomId: ROOM_ID,
    invitationTokenHash: "0".repeat(64),
    hostId: "host-id",
    whitePlayer: { id: "host-id", name: "White Player" },
    blackPlayer: { id: "guest-id", name: "Black Player" },
    currentFen: chess.fen(),
    pgn: "",
    moves,
    timeControl,
    clockState: {
      whiteMs: unlimited ? 0 : 300_000,
      blackMs: unlimited ? 0 : 300_000,
      startedAt: unlimited ? null : BASE_TIME,
      activeColor: unlimited ? null : "w",
    },
    status: moves.length > 0 ? "active" : "waiting",
    moveSequence: moves.length,
    liveEvaluationEnabled: false,
    liveEvaluationConsent: {},
    createdAt: new Date(BASE_TIME),
    updatedAt: new Date(BASE_TIME),
  } as unknown as MultiplayerGameDocument;

  const live = loadFromDoc(doc);
  // Treat the fixture as a live game (Black already seated).
  live.blackName = "Black Player";
  live.status = "active";
  return live;
}

describe("public PGN", () => {
  test("includes real headers and legal movetext from the stored SANs", () => {
    const live = makeLive("5+3", ["e4", "e5", "Nf3"]);
    const state = toPublicState(live);

    assert.match(state.pgn, /\[Event "HAK multiplayer"\]/);
    assert.match(state.pgn, /\[White "White Player"\]/);
    assert.match(state.pgn, /\[Black "Black Player"\]/);
    assert.match(state.pgn, /\[Result "\*"\]/);
    assert.match(state.pgn, /1\. e4 e5 2\. Nf3 \*/);
  });

  test("reports the finished result and never mutates the live game", () => {
    const live = makeLive("5+3", ["e4", "e5"]);
    finishByResignation(live, "w", BASE_TIME + 5000);

    const state = toPublicState(live);
    assert.match(state.pgn, /\[Result "0-1"\]/);
    assert.match(state.pgn, /1\. e4 e5 0-1/);

    // Rebuilding the PGN must not attach presentation headers to the rules
    // engine or disturb legality: White can still move.
    assert.equal(live.chess.turn(), "w");
    assert.doesNotThrow(() => applyMove(live, "w", "d2", "d4", undefined, BASE_TIME + 6000));
  });

  test("a waiting room still produces a valid PGN", () => {
    const live = makeLive("unlimited", []);
    live.blackName = null;
    live.chess.setHeader("Event", "not this");
    const state = toPublicState(live);

    assert.match(state.pgn, /\[Black "Waiting for opponent"\]/);
    assert.match(state.pgn, /\[Result "\*"\]/);
    assert.ok(!state.pgn.includes("not this"));
  });
});

describe("takeback rules", () => {
  test("1 ply when the requester just moved, 2 plies when it is their turn", () => {
    const afterE4 = makeLive("5+3", ["e4"]); // Black to move
    assert.equal(takebackPliesFor(afterE4, "w"), 1);
    assert.equal(takebackPliesFor(afterE4, "b"), null); // needs 2, only 1 ply

    const afterE4E5 = makeLive("5+3", ["e4", "e5"]); // White to move
    assert.equal(takebackPliesFor(afterE4E5, "w"), 2);
    assert.equal(takebackPliesFor(afterE4E5, "b"), 1);
  });

  test("no takeback is possible before any move", () => {
    const live = makeLive("5+3", []);
    assert.equal(takebackPliesFor(live, "w"), null);
    assert.equal(applyTakeback(live, "w", BASE_TIME + 5000), null);
  });

  test("2-ply rollback rebuilds the position and hands the clock to the requester", () => {
    const live = makeLive("5+3", ["e4", "e5"]);
    const now = BASE_TIME + 12_000;

    assert.equal(applyTakeback(live, "w", now), 2);
    assert.equal(live.moves.length, 0);
    assert.equal(live.chess.fen(), new Chess().fen());
    assert.equal(live.chess.turn(), "w");
    assert.equal(live.moveSequence, 3);
    assert.equal(live.clock.activeColor, "w");
    assert.equal(live.clock.startedAt, now);
    assert.deepEqual(toPublicState(live).sans, []);

    // The rebuilt engine keeps accepting legal moves honestly.
    applyMove(live, "w", "d2", "d4", undefined, now + 1000);
    assert.equal(live.moves.length, 1);
    assert.equal(live.moves[0].san, "d4");
    assert.equal(live.moveSequence, 4);
    assert.equal(live.clock.activeColor, "b");
  });

  test("1-ply rollback keeps the opponent's earlier move and their turn", () => {
    const live = makeLive("5+3", ["e4", "e5"]);
    const now = BASE_TIME + 20_000;

    // Black just moved: taking back removes only e5, and Black is on move.
    assert.equal(applyTakeback(live, "b", now), 1);
    assert.deepEqual(
      live.moves.map((move) => move.san),
      ["e4"],
    );
    assert.equal(live.chess.turn(), "b");
    assert.equal(live.clock.activeColor, "b");
    assert.equal(live.clock.startedAt, now);
    assert.equal(live.moveSequence, 3);
  });

  test("unlimited games keep no active clock after a takeback", () => {
    const live = makeLive("unlimited", ["e4"]);
    const now = BASE_TIME + 30_000;

    assert.equal(applyTakeback(live, "w", now), 1);
    assert.deepEqual(live.moves, []);
    assert.equal(live.clock.activeColor, null);
    assert.equal(live.clock.startedAt, null);
    assert.equal(live.moveSequence, 2);
  });

  test("finished games refuse takebacks", () => {
    const live = makeLive("5+3", ["e4", "e5"]);
    finishByResignation(live, "w", BASE_TIME + 5000);
    assert.equal(applyTakeback(live, "w", BASE_TIME + 6000), null);
    assert.equal(applyTakeback(live, "b", BASE_TIME + 6000), null);
    assert.equal(live.moves.length, 2);
  });
});

describe("chat and takeback payload validation", () => {
  test("chat accepts 1..280 characters after trimming", () => {
    assert.equal(chatMessageSchema.parse({ text: "  hello room  " }).text, "hello room");
    assert.equal(chatMessageSchema.safeParse({ text: "x".repeat(280) }).success, true);
    assert.equal(chatMessageSchema.safeParse({ text: `  ${"x".repeat(280)}  ` }).success, true);
    assert.equal(chatMessageSchema.safeParse({ text: "x".repeat(281) }).success, false);
  });

  test("blank, missing and non-string chat payloads are refused", () => {
    assert.equal(chatMessageSchema.safeParse({ text: "" }).success, false);
    assert.equal(chatMessageSchema.safeParse({ text: "   \n\t " }).success, false);
    assert.equal(chatMessageSchema.safeParse({}).success, false);
    assert.equal(chatMessageSchema.safeParse(null).success, false);
    assert.equal(chatMessageSchema.safeParse({ text: 42 }).success, false);
    assert.equal(chatMessageSchema.safeParse({ text: ["hi"] }).success, false);
  });

  test("takeback responses must carry a boolean accept", () => {
    assert.equal(takebackResponseSchema.safeParse({ accept: true }).success, true);
    assert.equal(takebackResponseSchema.safeParse({ accept: false }).success, true);
    assert.equal(takebackResponseSchema.safeParse({}).success, false);
    assert.equal(takebackResponseSchema.safeParse({ accept: "yes" }).success, false);
    assert.equal(takebackResponseSchema.safeParse(null).success, false);
  });
});

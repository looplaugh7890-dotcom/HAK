/**
 * Unit tests for multiplayer side selection (D23): host colour resolution,
 * invite seat selection, schema validation and public state when either seat
 * starts empty.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import type { MultiplayerGameDocument } from "@/models/MultiplayerGame";
import {
  loadFromDoc,
  toPublicState,
} from "@/lib/multiplayer/gameState";
import { createGameSchema } from "@/lib/validation/multiplayer";
import {
  colorLabel,
  openSeatColor,
  oppositeColor,
  resolveHostColor,
} from "@/lib/multiplayer/sides";

const ROOM_ID = "22222222-2222-4222-8222-222222222222";
const BASE_TIME = 1_700_000_000_000;

function makeDoc(
  overrides: Partial<MultiplayerGameDocument>,
): MultiplayerGameDocument {
  return {
    _id: ROOM_ID,
    roomId: ROOM_ID,
    invitationTokenHash: "0".repeat(64),
    hostId: "host-id",
    whitePlayer: { id: "host-id", name: "Host" },
    blackPlayer: null,
    currentFen: new Chess().fen(),
    pgn: "",
    moves: [],
    timeControl: "5+3",
    clockState: {
      whiteMs: 300_000,
      blackMs: 300_000,
      startedAt: null,
      activeColor: null,
    },
    status: "waiting",
    moveSequence: 0,
    liveEvaluationEnabled: false,
    liveEvaluationConsent: {},
    createdAt: new Date(BASE_TIME),
    updatedAt: new Date(BASE_TIME),
    ...overrides,
  } as MultiplayerGameDocument;
}

describe("side preference helpers", () => {
  test("explicit choices map to their colour", () => {
    assert.equal(resolveHostColor("white", 1), "w");
    assert.equal(resolveHostColor("black", 0), "b");
  });

  test("random is decided by the supplied bit", () => {
    assert.equal(resolveHostColor("random", 0), "w");
    assert.equal(resolveHostColor("random", 1), "b");
    // Modulo keeps any even/odd integer safe.
    assert.equal(resolveHostColor("random", 2), "w");
    assert.equal(resolveHostColor("random", 3), "b");
  });

  test("open seat is the opposite of the filled one; null once both are full", () => {
    assert.equal(openSeatColor(false, true), "w");
    assert.equal(openSeatColor(true, false), "b");
    assert.equal(openSeatColor(true, true), null);
    assert.equal(openSeatColor(false, false), "w");
  });

  test("colour labels and opposite sides", () => {
    assert.equal(colorLabel("w"), "White");
    assert.equal(colorLabel("b"), "Black");
    assert.equal(oppositeColor("w"), "b");
    assert.equal(oppositeColor("b"), "w");
  });
});

describe("create game schema sidePreference", () => {
  const base = {
    timeControl: "5+3" as const,
    liveEvaluationEnabled: true,
  };

  test("defaults to White when omitted (older clients keep working)", () => {
    assert.equal(createGameSchema.parse(base).sidePreference, "white");
  });

  test("accepts White, Black and Random", () => {
    for (const sidePreference of ["white", "black", "random"] as const) {
      assert.equal(
        createGameSchema.parse({ ...base, sidePreference }).sidePreference,
        sidePreference,
      );
    }
  });

  test("rejects unknown sides and malformed payloads", () => {
    assert.equal(
      createGameSchema.safeParse({ ...base, sidePreference: "green" }).success,
      false,
    );
    assert.equal(
      createGameSchema.safeParse({ ...base, sidePreference: 1 }).success,
      false,
    );
  });
});

describe("waiting rooms with either host colour", () => {
  test("host as Black leaves White open and keeps White to move", () => {
    const live = loadFromDoc(
      makeDoc({
        whitePlayer: null,
        blackPlayer: { id: "host-id", name: "Host" },
      }),
    );
    const state = toPublicState(live);

    assert.equal(live.whiteName, null);
    assert.equal(live.blackName, "Host");
    assert.equal(state.players.white, null);
    assert.deepEqual(state.players.black, { name: "Host" });
    assert.equal(state.turn, "w");
    assert.match(state.pgn, /\[White "Waiting for opponent"\]/);
    assert.match(state.pgn, /\[Black "Host"\]/);
  });

  test("host as White leaves Black open", () => {
    const live = loadFromDoc(makeDoc({}));
    const state = toPublicState(live);

    assert.equal(state.players.white?.name, "Host");
    assert.equal(state.players.black, null);
    assert.equal(state.turn, "w");
  });

  test("once the guest joins, both seats are reported in their colours", () => {
    const live = loadFromDoc(
      makeDoc({
        whitePlayer: { id: "host-id", name: "Host" },
        blackPlayer: { id: "guest-id", name: "Guest" },
        status: "active",
      }),
    );
    const state = toPublicState(live);

    assert.equal(state.players.white?.name, "Host");
    assert.equal(state.players.black?.name, "Guest");
  });
});

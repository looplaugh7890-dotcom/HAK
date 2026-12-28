/**
 * Stockfish bot configuration and pure UCI move helpers.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  BOT_LEVELS,
  DEFAULT_BOT_LEVEL,
  botDisplayName,
  botLevel,
} from "@/lib/engine/bot-levels";
import {
  isValidPosition,
  parseUciMove,
  uciMoveToSan,
} from "@/lib/engine/bot";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const CASTLING_FEN = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
const PROMOTION_FEN = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1";

describe("bot levels", () => {
  test("cover beginner through grandmaster with strictly rising strength", () => {
    assert.equal(BOT_LEVELS.length, 7);
    assert.equal(BOT_LEVELS[0].key, "beginner");
    assert.equal(BOT_LEVELS[0].skill, 0);
    assert.equal(BOT_LEVELS[0].depth, 1);
    assert.equal(BOT_LEVELS[0].elo, 400);
    const last = BOT_LEVELS[BOT_LEVELS.length - 1];
    assert.equal(last.key, "grandmaster");
    assert.equal(last.skill, 20);
    assert.equal(last.depth, 12);
    assert.equal(last.elo, 2800);

    for (let i = 1; i < BOT_LEVELS.length; i += 1) {
      const previous = BOT_LEVELS[i - 1];
      const current = BOT_LEVELS[i];
      assert.ok(current.skill > previous.skill, `${current.key} skill rises`);
      assert.ok(current.depth > previous.depth, `${current.key} depth rises`);
      assert.ok(current.elo > previous.elo, `${current.key} elo rises`);
      assert.ok(current.skill >= 0 && current.skill <= 20);
      assert.ok(current.hint.length > 0);
    }
  });

  test("lookup falls back to the default intermediate level", () => {
    assert.equal(DEFAULT_BOT_LEVEL.key, "intermediate");
    assert.equal(botLevel("intermediate").key, "intermediate");
    assert.equal(botLevel("unknown").key, "intermediate");
    assert.equal(botDisplayName(botLevel("advanced")), "Stockfish Advanced");
  });
});

describe("UCI move parsing", () => {
  test("accepts a legal normal move and rejects illegal or malformed ones", () => {
    const move = parseUciMove(START_FEN, "e2e4");
    assert.deepEqual(move, { uci: "e2e4", from: "e2", to: "e4", promotion: undefined });
    assert.equal(parseUciMove(START_FEN, "e2e5"), null);
    assert.equal(parseUciMove(START_FEN, "e7e5"), null, "wrong side to move");
    assert.equal(parseUciMove(START_FEN, "e2e4q"), null, "no promotion on a quiet move");
    assert.equal(parseUciMove(START_FEN, "not-a-move"), null);
    assert.equal(parseUciMove("garbage", "e2e4"), null);
  });

  test("converts castling UCI coordinates to standard SAN", () => {
    const move = parseUciMove(CASTLING_FEN, "e1g1");
    assert.deepEqual(move, { uci: "e1g1", from: "e1", to: "g1", promotion: undefined });
    assert.equal(uciMoveToSan(CASTLING_FEN, "e1g1"), "O-O");
    assert.equal(uciMoveToSan(CASTLING_FEN, "e8c8"), null, "Black cannot move on White's turn");
  });

  test("preserves promotion piece and renders check in SAN", () => {
    const move = parseUciMove(PROMOTION_FEN, "a7a8q");
    assert.deepEqual(move, { uci: "a7a8q", from: "a7", to: "a8", promotion: "q" });
    assert.equal(uciMoveToSan(PROMOTION_FEN, "a7a8q"), "a8=Q+");
    assert.equal(parseUciMove(PROMOTION_FEN, "a7a8k"), null, "king is not a promotion option");
    assert.equal(uciMoveToSan(PROMOTION_FEN, "a7a8"), null, "promotion piece is required");
  });

  test("validates positions without guessing", () => {
    assert.equal(isValidPosition(START_FEN), true);
    assert.equal(isValidPosition("not a fen"), false);
    assert.equal(isValidPosition(""), false);
  });
});

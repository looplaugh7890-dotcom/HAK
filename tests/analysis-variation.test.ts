/**
 * Custom variation helpers: every trial move is validated by chess.js, a
 * variation never mutates the analysed game, and branching truncates the
 * abandoned continuation.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  appendVariationMove,
  formatVariationLine,
  playVariationMove,
  playVariationSan,
  variationFen,
  type VariationMove,
} from "@/lib/analysis/variation";

const START_FEN = new Chess().fen();

describe("playVariationMove / playVariationSan", () => {
  test("plays a legal move and records the resulting FEN", () => {
    const move = playVariationMove(START_FEN, "e2", "e4");
    assert.ok(move);
    assert.equal(move.san, "e4");
    const chess = new Chess(START_FEN);
    chess.move("e4");
    assert.equal(move.fen, chess.fen());
  });

  test("rejects illegal moves instead of throwing", () => {
    assert.equal(playVariationMove(START_FEN, "e2", "e5"), null);
    // Black moving on White's turn is illegal in this position.
    assert.equal(playVariationMove(START_FEN, "e7", "e5"), null);
    assert.equal(playVariationMove("not a fen", "e2", "e4"), null);
    // A pawn cannot capture diagonally onto an empty square.
    assert.equal(playVariationMove("8/8/8/8/8/8/4P3/4K2k w - - 0 1", "e2", "d3"), null);
    assert.equal(playVariationMove("8/8/8/8/8/8/4P3/4K2k w - - 0 1", "e2", "e5"), null);
  });

  test("handles promotion choices", () => {
    const fen = "8/4P1k1/8/8/8/8/8/4K3 w - - 0 1";
    const queen = playVariationMove(fen, "e7", "e8", "q");
    assert.ok(queen);
    assert.equal(queen.san, "e8=Q");
    assert.equal(queen.promotion, "q");
    const knight = playVariationMove(fen, "e7", "e8", "n");
    assert.ok(knight);
    assert.equal(knight.san, "e8=N+");
    assert.equal(knight.promotion, "n");
  });

  test("plays SAN only when legal in the given position", () => {
    const move = playVariationSan(START_FEN, "Nf3");
    assert.ok(move);
    assert.equal(move.san, "Nf3");
    assert.equal(move.from, "g1");
    assert.equal(move.to, "f3");
    assert.equal(playVariationSan(START_FEN, "Qh5"), null);
    assert.equal(playVariationSan(START_FEN, "not-a-move"), null);
  });
});

describe("variationFen", () => {
  const e4 = playVariationMove(START_FEN, "e2", "e4")!;
  const e5 = playVariationMove(e4.fen, "e7", "e5")!;
  const moves = [e4, e5];

  test("returns the base FEN for index 0 or no moves", () => {
    assert.equal(variationFen(START_FEN, moves, 0), START_FEN);
    assert.equal(variationFen(START_FEN, [], 3), START_FEN);
  });

  test("returns the FEN at the requested move and clamps past the end", () => {
    assert.equal(variationFen(START_FEN, moves, 1), e4.fen);
    assert.equal(variationFen(START_FEN, moves, 2), e5.fen);
    assert.equal(variationFen(START_FEN, moves, 99), e5.fen);
  });
});

describe("appendVariationMove", () => {
  const e4 = playVariationMove(START_FEN, "e2", "e4")!;
  const e5 = playVariationMove(e4.fen, "e7", "e5")!;
  const nf3 = playVariationSan(e5.fen, "Nf3")!;
  const c5 = playVariationSan(e4.fen, "c5")!;

  test("starts a new variation from null", () => {
    const state = appendVariationMove(null, 0, e4);
    assert.deepEqual(state, { basePly: 0, moves: [e4], viewIndex: 1 });
  });

  test("appends after the viewed move and advances the cursor", () => {
    const first = appendVariationMove(null, 0, e4);
    const second = appendVariationMove(first, 0, e5);
    assert.deepEqual(second.moves, [e4, e5]);
    assert.equal(second.viewIndex, 2);
    assert.equal(second.basePly, 0);
  });

  test("moving from an earlier point truncates the abandoned continuation", () => {
    const full = { basePly: 0, moves: [e4, e5, nf3], viewIndex: 1 };
    const branched = appendVariationMove(full, 0, c5);
    assert.deepEqual(branched.moves, [e4, c5]);
    assert.equal(branched.viewIndex, 2);
    assert.equal(branched.basePly, 0);
  });

  test("anchors to the existing base ply even when a new base is passed", () => {
    const state = appendVariationMove(
      { basePly: 6, moves: [e4], viewIndex: 1 },
      99,
      e5,
    );
    assert.equal(state.basePly, 6);
    assert.deepEqual(state.moves, [e4, e5]);
  });

  test("never mutates the analysed game or the previous state", () => {
    const state = { basePly: 0, moves: [e4, e5, nf3], viewIndex: 1 };
    const snapshot = state.moves.slice();
    appendVariationMove(state, 0, c5);
    assert.deepEqual(state.moves, snapshot);
    assert.equal(state.viewIndex, 1);
  });
});

describe("formatVariationLine", () => {
  const e4 = playVariationMove(START_FEN, "e2", "e4")!;
  const e5 = playVariationMove(e4.fen, "e7", "e5")!;
  const nf3 = playVariationSan(e5.fen, "Nf3")!;

  test("numbers moves from the base ply", () => {
    assert.equal(formatVariationLine(0, [e4, e5, nf3]), "1. e4 1... e5 2. Nf3");
    assert.equal(formatVariationLine(1, [e5, nf3]), "1... e5 2. Nf3");
    assert.equal(formatVariationLine(4, [e5, nf3]), "3. e5 3... Nf3");
    assert.equal(formatVariationLine(5, [e5, nf3]), "3... e5 4. Nf3");
  });

  test("truncates long lines with an ellipsis marker", () => {
    assert.equal(formatVariationLine(0, [e4, e5], 2), "1. e4 1... e5");
    assert.equal(formatVariationLine(0, [e4, e5], 1), "1. e4 …");
  });

  test("empty variation formats as an empty string", () => {
    assert.equal(formatVariationLine(0, []), "");
  });
});

describe("variation move shape", () => {
  test("includes optional promotion only when one happened", () => {
    const quiet: VariationMove = playVariationMove(START_FEN, "e2", "e4")!;
    assert.equal("promotion" in quiet, false);
  });
});

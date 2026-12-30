/**
 * Chess status/draw and check-highlight tests.
 *
 * Covers the history-dependent rules (threefold repetition, 50-move rule) and
 * the stale-status regression where a king square kept a red check highlight
 * from an earlier line after branching to a new move at the same ply.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  getGameStatus,
  positionAfterHistory,
  replaySan,
} from "@/lib/chess/game";
import { selectStatus, useGame, type PlyRecord } from "@/stores/game-store";

const START_FEN = new Chess().fen();

function pliesFor(sans: string[]): PlyRecord[] {
  const chess = new Chess(START_FEN);
  const plies: PlyRecord[] = [];
  for (const san of sans) {
    const move = chess.move(san);
    plies.push({ san: move.san, from: move.from, to: move.to, fen: move.after });
  }
  return plies;
}

function statusForLine(sans: string[]) {
  const plies = pliesFor(sans);
  useGame.setState({
    startFen: START_FEN,
    plies,
    viewPly: plies.length,
    selected: null,
    targets: [],
    pendingPromotion: null,
    meta: null,
  });
  return selectStatus(useGame.getState());
}

describe("chess draw rules", () => {
  test("threefold repetition is detected when the move history is replayed", () => {
    const sans = ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"];
    // A bare FEN cannot know the position repeated three times.
    const finalFen = pliesFor(sans).at(-1)!.fen;
    assert.equal(new Chess(finalFen).isThreefoldRepetition(), false);

    const withHistory = positionAfterHistory(START_FEN, sans);
    assert.equal(withHistory.isThreefoldRepetition(), true);

    const status = statusForLine(sans);
    assert.equal(status.isGameOver, true);
    assert.equal(status.result, "1/2-1/2");
    assert.match(status.reason, /threefold/i);
  });

  test("stalemate and insufficient material are reported as draws", () => {
    const stalemate = getGameStatus(new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"));
    assert.equal(stalemate.isGameOver, true);
    assert.equal(stalemate.result, "1/2-1/2");
    assert.equal(stalemate.reason, "Stalemate");
    assert.equal(stalemate.checkSquare, null);

    const bareKings = getGameStatus(new Chess("8/8/4k3/8/8/4K3/8/8 w - - 0 1"));
    assert.equal(bareKings.isGameOver, true);
    assert.equal(bareKings.reason, "Draw by insufficient material");
  });

  test("the 50-move rule is reported as a draw", () => {
    const status = getGameStatus(
      new Chess("8/8/4k3/8/8/4K3/4P3/8 w - - 100 80"),
    );
    assert.equal(status.isGameOver, true);
    assert.equal(status.result, "1/2-1/2");
    assert.match(status.reason, /50-move/i);
  });

  test("checkmate keeps its check square and winner", () => {
    // Fool's mate: 1. f3 e5 2. g4 Qh4#
    const check = replaySan(["f3", "e5", "g4", "Qh4#"]);
    const status = getGameStatus(check);
    assert.equal(status.isGameOver, true);
    assert.equal(status.reason, "Checkmate");
    assert.equal(status.result, "0-1");
    assert.equal(status.matedColor, "w");
    assert.equal(status.checkSquare, "e1");
  });
});

describe("check highlight freshness", () => {
  test("a different line at the same ply never inherits a stale check square", () => {
    // Line A: 1. e4 f6 2. Qh5+ — Black is in check on e8 after ply 3.
    const checked = statusForLine(["e4", "f6", "Qh5+"]);
    assert.equal(checked.checkSquare, "e8");

    // Line B reaches the same ply count with no check at all. Previously the
    // ply-keyed status cache returned line A's status, lighting up the king.
    const quiet = statusForLine(["e4", "e5", "Nf3"]);
    assert.equal(quiet.checkSquare, null);
    assert.equal(quiet.isGameOver, false);
  });
});

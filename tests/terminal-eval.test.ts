/**
 * Terminal positions (checkmate / stalemate) in the analysis runner.
 *
 * A finished position has no legal move, so Stockfish replies with
 * `bestmove (none)`. That used to be mistaken for a cancelled run and the
 * last position of every game went unanalysed ("Stopped after N of N+1
 * positions"). These tests pin the fix:
 *
 * - `terminalEval` derives the rule-fixed score from chess.js (never from
 *   engine output): ±MATE_CP with `mate: 0` for checkmate, 0 for stalemate;
 * - `analyseGame` records that evaluation without sending the terminal
 *   position to the engine, so the run completes all positions;
 * - `deriveAnalysis` then produces one row per move, including the mating
 *   move, with the terminal evaluation as `evalAfter`.
 *
 * Run: npm test
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { analyseGame, terminalEval } from "@/lib/engine/analyse";
import { deriveAnalysis } from "@/lib/analysis/rows";
import { MATE_CP } from "@/lib/engine/uci";
import type { AnalysisResult, EngineSession } from "@/lib/engine/stockfish";

function fenAfter(sans: string[]): string {
  const chess = new Chess();
  for (const san of sans) {
    const move = chess.move(san);
    assert.ok(move, `fixture move must be legal: ${san}`);
  }
  return chess.fen();
}

function uciOf(fen: string): string {
  const move = new Chess(fen).moves({ verbose: true })[0];
  assert.ok(move, `position must have a legal move: ${fen}`);
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

/** A fake engine session: answers every search with the first legal move. */
function fakeSession(): EngineSession & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    identity: { name: "Fixture Engine", author: "tests" },
    async analyze(fen: string): Promise<AnalysisResult> {
      calls.push(fen);
      const move = uciOf(fen);
      return {
        bestmove: move,
        info: {
          depth: 10,
          score: { kind: "cp", value: 20 },
          pv: [move],
        },
        lines: [{ move, score: { kind: "cp", value: 20 }, depth: 10 }],
      };
    },
    option() {},
    stop() {},
    dispose() {},
  };
}

const FOOLS_MATE = ["f3", "e5", "g4", "Qh4#"];
const SCHOLARS_MATE = ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"];

describe("terminalEval", () => {
  test("returns null while legal moves remain", () => {
    const start = new Chess().fen();
    assert.equal(terminalEval({ fen: start, turn: "w" }), null);
  });

  test("checkmate: White is mated → -MATE_CP with mate 0", () => {
    const fen = fenAfter(FOOLS_MATE);
    const value = terminalEval({ fen, turn: "w" });
    assert.deepEqual(value, { cp: -MATE_CP, mate: 0 });
  });

  test("checkmate: Black is mated → +MATE_CP with mate 0", () => {
    const fen = fenAfter(SCHOLARS_MATE);
    const value = terminalEval({ fen, turn: "b" });
    assert.deepEqual(value, { cp: MATE_CP, mate: 0 });
  });

  test("stalemate: dead draw with no mate flag", () => {
    // Black king h8, White queen f7 and king g6: no legal move, no check.
    const fen = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1";
    const chess = new Chess(fen);
    assert.equal(chess.isStalemate(), true);
    assert.deepEqual(terminalEval({ fen, turn: "b" }), { cp: 0 });
  });
});

describe("analyseGame on a game that ends in checkmate", () => {
  test("completes every position without sending the terminal one to the engine", async () => {
    const session = fakeSession();
    const result = await analyseGame({
      session,
      sans: FOOLS_MATE,
      depth: 10,
    });

    assert.equal(result.cancelled, false);
    assert.equal(result.evals.length, FOOLS_MATE.length + 1);
    assert.equal(
      session.calls.length,
      FOOLS_MATE.length,
      "terminal position must not be searched (no bestmove (none) handling)",
    );

    const last = result.evals[result.evals.length - 1];
    assert.equal(last.terminal, true);
    assert.equal(last.bestMove, "");
    assert.equal(last.pv.length, 0);
    assert.equal(last.depth, 0);
    assert.equal(last.cp, -MATE_CP);
    assert.equal(last.mate, 0);

    for (const point of result.evals.slice(0, -1)) {
      assert.equal(point.terminal, undefined);
      assert.ok(point.bestMove, "searched positions keep a real engine best move");
    }
  });

  test("deriveAnalysis grades the mating move too", async () => {
    const session = fakeSession();
    const result = await analyseGame({
      session,
      sans: SCHOLARS_MATE,
      depth: 10,
    });
    const derived = deriveAnalysis(result.evals, SCHOLARS_MATE);

    assert.equal(
      derived.rows.length,
      SCHOLARS_MATE.length,
      "every move of the game has a row — the mating move included",
    );
    const lastRow = derived.rows[derived.rows.length - 1];
    assert.equal(lastRow.playedMove, "Qxf7#");
    assert.equal(lastRow.evalAfter, MATE_CP);
    assert.equal(lastRow.evalAfterMate, 0);
  });

  test("a stalemate ending also completes", async () => {
    // 1. e4 e5 2. Qh5?? (not stalemate) — use a direct stalemate sequence:
    // 1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. Qxc7 Rah6 5. h4 f6 6. Qxd7+ Kf7
    // 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 — stalemate.
    const sans = [
      "e3", "a5", "Qh5", "Ra6", "Qxa5", "h5", "Qxc7", "Rah6",
      "h4", "f6", "Qxd7+", "Kf7", "Qxb7", "Qd3", "Qxb8", "Qh7",
      "Qxc8", "Kg6", "Qe6",
    ];
    const finalFen = fenAfter(sans);
    assert.equal(new Chess(finalFen).isStalemate(), true);

    const session = fakeSession();
    const result = await analyseGame({ session, sans, depth: 10 });
    assert.equal(result.cancelled, false);
    assert.equal(result.evals.length, sans.length + 1);
    assert.equal(session.calls.length, sans.length);
    const last = result.evals[result.evals.length - 1];
    assert.equal(last.terminal, true);
    assert.equal(last.cp, 0);
    assert.equal(last.mate, undefined);

    const derived = deriveAnalysis(result.evals, sans);
    assert.equal(derived.rows.length, sans.length);
  });
});

describe("analyseGame on a non-terminal position", () => {
  test("a missing engine best move still cancels the run honestly", async () => {
    const session: EngineSession = {
      identity: { name: "Fixture Engine", author: "tests" },
      async analyze(): Promise<AnalysisResult> {
        return { info: {}, lines: [] };
      },
      option() {},
      stop() {},
      dispose() {},
    };
    const result = await analyseGame({ session, sans: FOOLS_MATE, depth: 10 });
    assert.equal(result.cancelled, true);
    assert.equal(result.evals.length, 0);
  });
});

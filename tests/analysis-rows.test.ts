/**
 * End-to-end test of the analysis derivation: real SAN sequence → real
 * positions (chess.js) → search-shaped evaluation fixtures → classified rows.
 *
 * This is the proof that Brilliant and Great are *assignable*: the same code
 * path the browser and the server both run (shared `deriveAnalysis`) grants
 * them when the evidence is present and withholds them when it is not.
 *
 * Evaluations and engine lines are documented fixtures standing in for
 * engine output — no engine runs in this test. Everything positional
 * (legality, legal-move counts, material change, SAN/UCI conversion) is
 * computed from the real board.
 *
 * Run: npm test
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { deriveAnalysis, type EvalPoint } from "@/lib/analysis/rows";

/**
 * King's Gambit Accepted with the classical g5-h6 line. Book prefix:
 * "e4 e5 f4 exf4" → bookPlyLimit 4, so ply ≥ 4 can carry grades.
 * 1.e4 e5 2.f4 exf4 3.Nf3 g5 4.h4 g4 5.Ng5 h6?? 6.Nxf7! Kxf7
 */
const SANS = [
  "e4",
  "e5",
  "f4",
  "exf4",
  "Nf3",
  "g5",
  "h4",
  "g4",
  "Ng5",
  "h6",
  "Nxf7",
  "Kxf7",
];

/** White-perspective evaluation per position (start + one per move). */
const CP = [0, 10, 5, 0, -300, -40, -45, -40, -50, -45, 30, 10, 15];

function buildFens(sans: string[]): string[] {
  const game = new Chess();
  const fens = [game.fen()];
  for (const san of sans) {
    const move = game.move(san);
    assert.ok(move, `fixture move must be legal: ${san}`);
    fens.push(game.fen());
  }
  return fens;
}

function uciOf(fen: string, san: string): string {
  const move = new Chess(fen)
    .moves({ verbose: true })
    .find((candidate) => candidate.san === san);
  assert.ok(move, `san ${san} must be legal in ${fen}`);
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

const FENS = buildFens(SANS);

function buildEvals(): EvalPoint[] {
  const evals: EvalPoint[] = SANS.map((san, ply) => ({
    ply,
    cp: CP[ply],
    bestMove: uciOf(FENS[ply], san),
    pv: [],
    depth: 18,
  }));
  // Final position: the engine still has to report something legal.
  const lastMove = new Chess(FENS[FENS.length - 1]).moves({ verbose: true })[0];
  assert.ok(lastMove, "the final position must have a legal move");
  evals.push({
    ply: SANS.length,
    cp: CP[SANS.length],
    bestMove: `${lastMove.from}${lastMove.to}${lastMove.promotion ?? ""}`,
    pv: [],
    depth: 18,
  });

  // Ply 4 (Nf3): the great-move fixture — v3 save path (win% ≈ 24.9 → 46.3)
  // with a best-vs-second margin of 120 (−300 vs −420): enough for great
  // (≥ 100), short of brilliant (≥ 150). Sacrifice is 0, so only the save
  // path can grant the label.
  evals[4] = {
    ...evals[4],
    lines: [
      { move: evals[4].bestMove, cp: -300, depth: 18 },
      { move: uciOf(FENS[4], "Be2"), cp: -420, depth: 18 },
    ],
  };

  // Ply 10 (Nxf7!): the brilliant fixture — capture sacrificed 200cp net
  // (knight for pawn across move + recapture), margin 180 (30 vs −150),
  // win-probability loss ≈ 1.84pp (≤ 2), eval after +30 (≥ −200).
  evals[10] = {
    ...evals[10],
    lines: [
      { move: evals[10].bestMove, cp: 30, depth: 18 },
      { move: uciOf(FENS[10], "Be2"), cp: -150, depth: 18 },
    ],
  };

  return evals;
}

describe("deriveAnalysis end to end", () => {
  const derived = deriveAnalysis(buildEvals(), SANS);

  test("identifies the book prefix", () => {
    assert.equal(derived.bookPlyLimit, 4);
    assert.equal(derived.classificationVersion, 3);
  });

  test("produces one row per move with real SAN", () => {
    assert.equal(derived.rows.length, SANS.length);
    assert.equal(derived.rows[10].playedMove, "Nxf7");
    assert.equal(derived.rows[10].bestMove, "Nxf7");
    assert.equal(derived.positions.length, SANS.length + 1);
  });

  test("opening plies are graded book", () => {
    for (const row of derived.rows.slice(0, 4)) {
      assert.equal(row.classification, "book", `ply ${row.ply}`);
    }
  });

  test("ply 4 is granted Great with its evidence recorded", () => {
    const row = derived.rows[4];
    assert.equal(row.classification, "great");
    assert.equal(row.marginCp, 120); // −300 vs −420, mover perspective
    assert.equal(row.alternativeMove, "Be2");
    assert.equal(row.centipawnLoss, 0);
  });

  test("ply 10 is granted Brilliant from a real sacrifice", () => {
    const row = derived.rows[10];
    assert.equal(row.classification, "brilliant");
    assert.equal(row.playedMove, "Nxf7");
    assert.equal(row.sacrificeCp, 200); // knight (300) given for pawn (100)
    assert.equal(row.marginCp, 180); // 30 vs −150
    assert.equal(row.alternativeMove, "Be2");
    assert.equal(row.centipawnLoss, 20);
  });

  test("ordinary best moves stay best", () => {
    for (const ply of [5, 6, 7, 8, 9, 11]) {
      assert.equal(derived.rows[ply].classification, "best", `ply ${ply}`);
    }
  });

  test("accuracies are computed from real losses and stay in range", () => {
    assert.equal(derived.whiteAccuracy, 99);
    assert.equal(derived.blackAccuracy, 90.9);
    assert.ok(derived.whiteAccuracy >= 0 && derived.whiteAccuracy <= 100);
    assert.ok(derived.blackAccuracy >= 0 && derived.blackAccuracy <= 100);
  });

  test("critical positions come from evaluation swings", () => {
    const plies = derived.criticalPositions.map((entry) => entry.ply);
    assert.deepEqual(plies, [3, 4]); // exf4 wins a pawn, Nf3 transforms it
    const nF3 = derived.criticalPositions.find((entry) => entry.ply === 4);
    assert.equal(nF3?.swing, 260);
  });
});

describe("deriveAnalysis without MultiPV evidence", () => {
  const singleLine = buildEvals().map((point): EvalPoint => {
    const { lines, ...rest } = point;
    void lines; // deliberately dropped: this run has no alternates
    return rest;
  });
  const derived = deriveAnalysis(singleLine, SANS);

  test("brilliant and great are withheld when no alternatives exist", () => {
    // Same evaluations, same sacrifices — but uniqueness cannot be measured,
    // so the labels are honestly not emitted rather than guessed.
    assert.equal(derived.rows[4].classification, "best");
    assert.equal(derived.rows[10].classification, "best");
    assert.equal(derived.rows[4].marginCp, undefined);
    assert.equal(derived.rows[4].alternativeMove, undefined);
  });

  test("material evidence is still recorded on its own", () => {
    assert.equal(derived.rows[10].sacrificeCp, 200);
  });
});

describe("deriveAnalysis with a stale alternate line", () => {
  const stale = buildEvals().map((point, index): EvalPoint => {
    if (index !== 10 || !point.lines) return point;
    // Simulate a MultiPV line the engine reported at a shallower depth and
    // never refreshed before bestmove: it must not become a uniqueness margin.
    return {
      ...point,
      lines: [
        point.lines[0],
        { ...point.lines[1], cp: 30, depth: 16 },
      ],
    };
  });
  const derived = deriveAnalysis(stale, SANS);

  test("shallower alternate lines are filtered out", () => {
    const row = derived.rows[10];
    assert.equal(row.marginCp, undefined);
    assert.equal(row.alternativeMove, undefined);
    assert.equal(row.classification, "best");
  });
});

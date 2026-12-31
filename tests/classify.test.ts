/**
 * Unit tests for ChessVerse's move-classification engine (v3).
 *
 * Positions are real: every FEN is a legal chess position and every legal
 * move count is derived from chess.js at test time. Evaluations, alternative
 * lines and sacrifice figures are documented **fixtures** that stand in for
 * engine output — there is no engine in unit tests, and nothing here claims
 * Stockfish produced these numbers. What is under test is the decision logic:
 * given real search-shaped evidence, does the classifier assign the right
 * label, and does it refuse to assign brilliant/great when evidence is
 * missing?
 *
 * v3 grades ordinary moves by **win-probability loss** (percentage points)
 * instead of raw centipawn loss, requires a real material sacrifice for
 * Brilliant and stricter MultiPV uniqueness for both Brilliant and Great, and
 * has no quiet evaluation-gain path.
 *
 * Run: npm test
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  accuracyFromLosses,
  centipawnLoss,
  classifyMove,
  CLASSIFICATION_THRESHOLDS,
  CLASSIFICATION_VERSION,
  isCriticalSwing,
  moverEval,
  winProbability,
  winProbabilityLoss,
  type MoveContext,
} from "@/lib/chess/classify";

/** Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 — White to move. */
const ITALIAN =
  "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";

/** Two Knights after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 — Black to move. */
const TWO_KNIGHTS =
  "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 4 4";

/** White queen checks on g7 with the black king on h8 — exactly one legal move. */
const FORCED = "7k/6Q1/8/8/8/8/8/K7 b - - 0 1";

function legalCount(fen: string): number {
  return new Chess(fen).moves().length;
}

function base(overrides: Partial<MoveContext>): MoveContext {
  return {
    ply: 10,
    color: "w",
    playedSan: "d3",
    bestSan: "O-O",
    legalMoveCount: legalCount(ITALIAN),
    evalBeforeCp: 0,
    evalAfterCp: 0,
    bookPlyLimit: 0,
    ...overrides,
  };
}

describe("version and constants", () => {
  test("classification algorithm version is 3", () => {
    assert.equal(CLASSIFICATION_VERSION, 3);
  });

  test("thresholds are exported as one configurable object", () => {
    assert.ok(CLASSIFICATION_THRESHOLDS.winLoss.mistake > 0);
    assert.ok(
      CLASSIFICATION_THRESHOLDS.winLoss.excellent <
        CLASSIFICATION_THRESHOLDS.winLoss.good,
    );
    assert.ok(
      CLASSIFICATION_THRESHOLDS.winLoss.good <
        CLASSIFICATION_THRESHOLDS.winLoss.inaccuracy,
    );
    assert.ok(
      CLASSIFICATION_THRESHOLDS.winLoss.inaccuracy <
        CLASSIFICATION_THRESHOLDS.winLoss.mistake,
    );
    assert.ok(CLASSIFICATION_THRESHOLDS.brilliant.minMargin > 0);
    assert.ok(CLASSIFICATION_THRESHOLDS.great.minMargin > 0);
    assert.ok(
      CLASSIFICATION_THRESHOLDS.brilliant.minMargin >
        CLASSIFICATION_THRESHOLDS.great.minMargin,
      "brilliant demands more uniqueness than great",
    );
  });
});

describe("win probability", () => {
  test("maps centipawns to winning chances with documented reference points", () => {
    assert.ok(Math.abs(winProbability(0) - 50) < 1e-9);
    assert.ok(Math.abs(winProbability(100) - 59.1) < 0.1);
    assert.ok(Math.abs(winProbability(300) - 75.1) < 0.1);
    assert.ok(Math.abs(winProbability(500) - 86.3) < 0.1);
    assert.ok(Math.abs(winProbability(-100) - 40.9) < 0.1);
    assert.ok(Math.abs(winProbability(100) + winProbability(-100) - 100) < 1e-6);
    // Saturation keeps mate-mapped values finite and near 0/100.
    assert.ok(winProbability(9950) > 99.9);
    assert.ok(winProbability(-9950) < 0.1);
  });

  test("winProbabilityLoss is mover-relative and clamped at 0", () => {
    // White drops from equality to −40cp: a positive win-probability loss.
    const loss = winProbabilityLoss("w", 0, -40);
    assert.ok(loss > 0 && loss < 5);
    // Black's view of the same evaluation change is a gain, not a loss.
    assert.equal(winProbabilityLoss("b", 0, -40), 0);
    // Improvement never banks as a negative loss.
    assert.equal(winProbabilityLoss("w", -300, 100), 0);
  });

  test("the same centipawn drop costs less when the position is already decided", () => {
    // A 300cp slip around equality moves winning chances far more than a
    // 150cp slip from +9 to +7.5.
    const nearEqual = winProbabilityLoss("w", 0, -300);
    const decided = winProbabilityLoss("w", 900, 750);
    assert.ok(nearEqual > 20);
    assert.ok(decided < 5);
    assert.ok(nearEqual > decided * 4);
  });
});

describe("perspective helpers", () => {
  test("moverEval flips for Black", () => {
    assert.equal(moverEval("w", 42), 42);
    assert.equal(moverEval("b", 42), -42);
  });

  test("centipawnLoss measures from the mover's side and clamps at 0", () => {
    // White blunders from +50 to −300: loses 350.
    assert.equal(centipawnLoss("w", 50, -300), 350);
    // Black's evaluation goes from −100 to +150 (Black's view: +100 → −150).
    assert.equal(centipawnLoss("b", -100, 150), 250);
    // An improvement never banks as a negative loss.
    assert.equal(centipawnLoss("w", -200, 100), 0);
  });

  test("mate-mapped scores order correctly for loss", () => {
    // White had mate in the bag (mapped 9950) and only found +200: blunder.
    const judgement = classifyMove(
      base({ playedSan: "d3", bestSan: "O-O", evalBeforeCp: 9950, evalAfterCp: 200 }),
    );
    assert.equal(judgement.classification, "blunder");
    assert.equal(judgement.centipawnLoss, 9750);
    assert.ok(judgement.winPercentLoss > 20);
  });

  test("accuracy curve: documented reference points", () => {
    assert.equal(accuracyFromLosses([]), 0);
    assert.equal(accuracyFromLosses([0]), 100);
    assert.equal(accuracyFromLosses([60]), 60.7);
    assert.equal(accuracyFromLosses([0, 150]), 52.2);
  });

  test("critical swing flags at the threshold", () => {
    assert.equal(isCriticalSwing(150), true);
    assert.equal(isCriticalSwing(-150), true);
    assert.equal(isCriticalSwing(149), false);
  });
});

describe("guards: forced and book", () => {
  test("a position with exactly one legal move is always forced", () => {
    const count = legalCount(FORCED);
    assert.equal(count, 1, "the test position must genuinely be forced");
    // Even with brilliant-looking evidence, forced wins.
    const judgement = classifyMove(
      base({
        ply: 20,
        color: "b",
        playedSan: "Kxg7",
        bestSan: "Kxg7",
        legalMoveCount: count,
        evalBeforeCp: -9000,
        evalAfterCp: -9000,
        secondEvalCp: -9500,
        sacrificeCp: 900,
      }),
    );
    assert.equal(judgement.classification, "forced");
  });

  test("moves inside the identified opening are book, never brilliant", () => {
    const judgement = classifyMove(
      base({
        ply: 3,
        playedSan: "d3",
        bestSan: "d3",
        bookPlyLimit: 4,
        evalBeforeCp: 20,
        evalAfterCp: 15,
        secondEvalCp: -80,
        sacrificeCp: 500,
      }),
    );
    assert.equal(judgement.classification, "book");
  });
});

describe("brilliant", () => {
  test("sound sacrifice: engine's unique top move that gives up material", () => {
    // Bxf7+ in the Italian — a capture, so only the sacrifice path applies.
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: 20,
        evalAfterCp: 10, // win-probability loss ≈ 0.9pp ≤ 2
        secondEvalCp: -140, // margin = 20 − (−140) = 160 ≥ 150
        sacrificeCp: 300, // ≥ 200
      }),
    );
    assert.equal(judgement.classification, "brilliant");
    assert.ok(judgement.winPercentLoss <= 2);
  });

  test("quiet gain alone is no longer a brilliant path (v3)", () => {
    // Big evaluation jump and a large margin, but no material was given up:
    // v3 only awards Brilliant for a real, measurable sacrifice.
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: -50,
        evalAfterCp: 200,
        secondEvalCp: -120, // margin 170
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("without alternative lines there is no uniqueness evidence: not brilliant", () => {
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: 20,
        evalAfterCp: 10,
        // secondEvalCp deliberately absent — single-line run.
        sacrificeCp: 800,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("a smaller best-vs-second gap demotes brilliant to great", () => {
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: 20,
        evalAfterCp: 10,
        secondEvalCp: -100, // margin 120: enough for great (≥100), short of brilliant (≥150)
        sacrificeCp: 800,
      }),
    );
    assert.equal(judgement.classification, "great");
  });

  test("a material sacrifice needs a large uniqueness margin", () => {
    // Old v2 fixtures (margin 80) used to pass; v3 requires 150.
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: 20,
        evalAfterCp: 10,
        secondEvalCp: -60, // margin 80: short of great (100) and brilliant (150)
        sacrificeCp: 300,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("a move without a material giveaway cannot be brilliant", () => {
    // Big win-probability gain and uniqueness, but zero sacrifice: neither
    // the Brilliant nor the Great evidence path applies.
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: -100,
        evalAfterCp: 150,
        secondEvalCp: -250, // margin 150
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("an unsound position after the sacrifice is never brilliant", () => {
    // Objectively lost after the move (−410 for White): brilliant requires
    // minEvalAfter −200. The sacrifice evidence still earns 'great' (margin 100).
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: -400,
        evalAfterCp: -410, // win-probability loss ≈ 0.25pp
        secondEvalCp: -500, // margin 100
        sacrificeCp: 500,
      }),
    );
    assert.equal(judgement.classification, "great");
    assert.notEqual(judgement.classification, "brilliant");
  });

  test("a move the engine did not choose can never be brilliant", () => {
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "O-O",
        evalBeforeCp: 500,
        evalAfterCp: -100, // win-probability loss ≈ 45pp
        secondEvalCp: -100,
        sacrificeCp: 800,
      }),
    );
    assert.equal(judgement.classification, "blunder");
  });
});

describe("great", () => {
  test("save: rescuing a clearly worse position with unique engine agreement", () => {
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: -200, // win% ≈ 32.1 ≤ saveBeforeWin 40
        evalAfterCp: -40, // win% ≈ 46.4 ≥ saveAfterWin 45
        secondEvalCp: -310, // margin 110: enough for great (≥100), short of brilliant (≥150)
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "great");
  });

  test("an evaluation gain alone is not a Great path (v3)", () => {
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: 0,
        evalAfterCp: 120, // gain 120, but no sacrifice and no save
        secondEvalCp: -45, // margin 45 < great.minMargin 100 anyway
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("a rescue from a merely equal position is not a save", () => {
    // before −40 (win% 46.4 > 40) does not satisfy saveBeforeWin.
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: -40,
        evalAfterCp: 60,
        secondEvalCp: -180, // margin 140
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("without uniqueness evidence even a save stays 'best'", () => {
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: -300,
        evalAfterCp: -40,
        // no secondEvalCp
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });
});

describe("win-probability loss thresholds (move not chosen by the engine)", () => {
  // From equality (evalBefore 0cp = 50%), each evalAfter value yields a
  // win-probability loss just inside/outside a v3 threshold.
  const boundaries: Array<[number, string]> = [
    [-21, "excellent"], // ≈ 1.93pp
    [-22, "good"], // ≈ 2.02pp
    [-54, "good"], // ≈ 4.96pp
    [-55, "inaccuracy"], // ≈ 5.04pp
    [-110, "inaccuracy"], // ≈ 9.99pp
    [-111, "mistake"], // ≈ 10.08pp
    [-230, "mistake"], // ≈ 19.99pp
    [-231, "blunder"], // ≈ 20.07pp
  ];

  for (const [evalAfterCp, expected] of boundaries) {
    test(`eval 0 → ${evalAfterCp} (${(50 - winProbability(evalAfterCp)).toFixed(2)}pp) → ${expected}`, () => {
      const judgement = classifyMove(
        base({
          playedSan: "d3",
          bestSan: "O-O", // not the engine's choice
          evalBeforeCp: 0,
          evalAfterCp,
        }),
      );
      assert.equal(judgement.classification, expected);
      assert.equal(judgement.centipawnLoss, -evalAfterCp);
      assert.ok(Math.abs(judgement.winPercentLoss - (50 - winProbability(evalAfterCp))) < 1e-9);
    });
  }

  test("a decided position tolerates a large centipawn drop without a blunder label", () => {
    // +900cp to +650cp is 250cp of raw loss but only ~2.2pp of win chances.
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "O-O",
        evalBeforeCp: 900,
        evalAfterCp: 650,
      }),
    );
    assert.equal(judgement.centipawnLoss, 250);
    assert.ok(judgement.winPercentLoss < 5);
    assert.equal(judgement.classification, "good");
  });
});

describe("black perspective", () => {
  test("Black's brilliant sacrifice uses mover-perspective margins", () => {
    // Black to move in the Two Knights. Inputs are White-perspective:
    // Black is better (−100), stays better after the sac (−80), and the
    // second line (+60) is much worse for Black.
    const count = legalCount(TWO_KNIGHTS);
    assert.ok(count > 1, "the test position must not be forced");
    const judgement = classifyMove(
      base({
        ply: 8,
        color: "b",
        playedSan: "Nxe4",
        bestSan: "Nxe4",
        legalMoveCount: count,
        evalBeforeCp: -100,
        evalAfterCp: -80, // Black loses 20cp ≈ 1.9pp of win chances
        secondEvalCp: 60, // Black-perspective second line −60; margin 100 − (−60) = 160
        sacrificeCp: 400,
      }),
    );
    assert.equal(judgement.classification, "brilliant");
    assert.equal(judgement.centipawnLoss, 20);
  });

  test("Black's loss is measured in Black's favour", () => {
    const judgement = classifyMove(
      base({
        ply: 8,
        color: "b",
        playedSan: "Nxe4",
        bestSan: "O-O",
        legalMoveCount: legalCount(TWO_KNIGHTS),
        evalBeforeCp: -100, // Black a pawn up
        evalAfterCp: 150, // now White is better: Black threw away 250cp
      }),
    );
    assert.equal(judgement.centipawnLoss, 250);
    assert.ok(judgement.winPercentLoss > 20);
    assert.equal(judgement.classification, "blunder");
  });
});

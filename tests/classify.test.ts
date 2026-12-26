/**
 * Unit tests for ChessVerse's move-classification engine (v2).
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
  test("classification algorithm version is 2", () => {
    assert.equal(CLASSIFICATION_VERSION, 2);
  });

  test("thresholds are exported as one configurable object", () => {
    assert.ok(CLASSIFICATION_THRESHOLDS.loss.mistake > 0);
    assert.ok(CLASSIFICATION_THRESHOLDS.brilliant.minMargin > 0);
    assert.ok(CLASSIFICATION_THRESHOLDS.great.minMargin > 0);
    assert.ok(
      CLASSIFICATION_THRESHOLDS.brilliant.minMargin >
        CLASSIFICATION_THRESHOLDS.great.minMargin,
      "brilliant demands more uniqueness than great",
    );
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
        evalAfterCp: 10, // loss 10 ≤ 25
        secondEvalCp: -60, // margin = 20 − (−60) = 80 ≥ 60
        sacrificeCp: 300, // ≥ 200
      }),
    );
    assert.equal(judgement.classification, "brilliant");
  });

  test("quiet transformative gain: non-capture with a real evaluation jump", () => {
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: -50,
        evalAfterCp: 200, // gain 250 ≥ 150, loss 0
        secondEvalCp: -120, // margin 170 ≥ 60
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "brilliant");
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

  test("a small best-vs-second gap demotes brilliant to great", () => {
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: 20,
        evalAfterCp: 10,
        secondEvalCp: -20, // margin 40: fine for great (≥40), short of brilliant (≥60)
        sacrificeCp: 800,
      }),
    );
    assert.equal(judgement.classification, "great");
  });

  test("a capture without a material giveaway cannot be quiet-brilliant", () => {
    // Big gain and uniqueness, but the move is a capture and sacrificed
    // nothing — the quiet path is for non-captures, the sacrifice path for
    // material given up. Neither applies, so the move is only 'best'.
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: -100,
        evalAfterCp: 150, // gain 250 ≥ 150
        secondEvalCp: -250, // margin 150 ≥ 60
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "best");
  });

  test("an unsound position after the sacrifice is never brilliant", () => {
    // objectively lost after the move (−410 for White): brilliant requires
    // minEvalAfter −200. The sacrifice evidence still earns 'great'.
    const judgement = classifyMove(
      base({
        playedSan: "Bxf7+",
        bestSan: "Bxf7+",
        evalBeforeCp: -400,
        evalAfterCp: -410, // loss 10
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
        evalAfterCp: -100, // loss 600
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
        evalBeforeCp: -200, // ≤ saveBefore −150
        evalAfterCp: -40, // ≥ saveAfter −50, gain 160
        secondEvalCp: -250, // margin 50: enough for great, short of brilliant
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "great");
  });

  test("gain: a clear evaluation improvement from the mover's point of view", () => {
    const judgement = classifyMove(
      base({
        playedSan: "d3",
        bestSan: "d3",
        evalBeforeCp: 0,
        evalAfterCp: 120, // gain 120 ≥ great.minGain 100
        secondEvalCp: -45, // margin 45 ≥ 40, < 60
        sacrificeCp: 0,
      }),
    );
    assert.equal(judgement.classification, "great");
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

describe("loss thresholds (move not chosen by the engine)", () => {
  const boundaries: Array<[number, string]> = [
    [20, "excellent"],
    [21, "good"],
    [50, "good"],
    [51, "inaccuracy"],
    [100, "inaccuracy"],
    [101, "mistake"],
    [250, "mistake"],
    [251, "blunder"],
  ];

  for (const [loss, expected] of boundaries) {
    test(`loss ${loss} → ${expected}`, () => {
      const judgement = classifyMove(
        base({
          playedSan: "d3",
          bestSan: "O-O", // not the engine's choice
          evalBeforeCp: 100,
          evalAfterCp: 100 - loss,
        }),
      );
      assert.equal(judgement.classification, expected);
      assert.equal(judgement.centipawnLoss, loss);
    });
  }
});

describe("black perspective", () => {
  test("Black's brilliant sacrifice uses mover-perspective margins", () => {
    // Black to move in the Two Knights. Inputs are White-perspective:
    // Black is better (−100), stays better after the sac (−80), and the
    // second line (+20) is much worse for Black.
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
        evalAfterCp: -80, // Black loses only 20 (after − before)
        secondEvalCp: 20, // margin = 100 − (−20) = 120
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
        evalAfterCp: 150, // now White is better: Black threw away 250
      }),
    );
    assert.equal(judgement.centipawnLoss, 250);
    assert.equal(judgement.classification, "mistake");
  });
});

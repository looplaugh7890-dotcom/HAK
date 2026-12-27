/**
 * Coach explanations are derived strictly from real AnalysisRow fields.
 * These tests pin the evidence wording and make sure missing evidence is never
 * invented (for example: no sacrifice point when sacrificeCp is absent).
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisRow } from "@/lib/analysis/rows";
import { coachForMove, formatEvalText, moveLabel } from "@/lib/analysis/coach";

function row(overrides: Partial<AnalysisRow>): AnalysisRow {
  return {
    ply: 4,
    moveNumber: 3,
    color: "w",
    playedMove: "Nf3",
    bestMove: "Nf3",
    evalBefore: 20,
    evalAfter: 25,
    classification: "best",
    pv: ["d7d5", "e4d5"],
    centipawnLoss: 0,
    depth: 14,
    ...overrides,
  };
}

describe("formatEvalText / moveLabel", () => {
  test("formats pawns, mate scores and missing values", () => {
    assert.equal(formatEvalText(124, undefined), "+1.24");
    assert.equal(formatEvalText(-35, undefined), "-0.35");
    assert.equal(formatEvalText(0, undefined), "0.00");
    assert.equal(formatEvalText(9000, 2), "+M2");
    assert.equal(formatEvalText(-9000, -3), "-M3");
    assert.equal(formatEvalText(undefined, undefined), "–");
    assert.equal(formatEvalText(100, 0), "#");
  });

  test("labels moves with the correct move-number notation", () => {
    assert.equal(moveLabel(row({ moveNumber: 3, color: "w", playedMove: "Nf3" })), "3. Nf3");
    assert.equal(moveLabel(row({ moveNumber: 3, color: "b", playedMove: "Nf6" })), "3... Nf6");
  });
});

describe("coachForMove", () => {
  test("explains a blunder with the engine's real alternatives and evidence", () => {
    const insight = coachForMove(
      row({
        classification: "blunder",
        playedMove: "Qh5",
        bestMove: "Nf3",
        evalBefore: 30,
        evalAfter: -470,
        centipawnLoss: 500,
        alternativeMove: "Nc3",
        marginCp: 65,
        depth: 16,
        pv: ["Nf3", "d5", "exd5"],
      }),
    );

    assert.equal(insight.classification, "blunder");
    assert.equal(insight.moveLabel, "3. Qh5");
    assert.equal(insight.headline, "Blunder");
    assert.match(insight.summary, /Qh5 is a blunder/);
    assert.match(insight.summary, /500cp/);
    assert.match(insight.summary, /from \+0\.30 to -4\.70/);
    assert.match(insight.summary, /Nf3/);
    assert.equal(
      insight.points.find((point) => point.label === "Evaluation")?.value,
      "+0.30 → -4.70",
    );
    assert.equal(
      insight.points.find((point) => point.label === "Engine's choice")?.value,
      "Nf3",
    );
    assert.equal(
      insight.points.find((point) => point.label === "Runner-up move")?.value,
      "Nc3",
    );
    assert.equal(
      insight.points.find((point) => point.label === "Uniqueness margin")?.value,
      "65 cp",
    );
    assert.equal(
      insight.points.find((point) => point.label === "Searched depth")?.value,
      "depth 16",
    );
    // No sacrifice evidence was supplied, so no sacrifice point is invented.
    assert.equal(
      insight.points.find((point) => point.label === "Material given up"),
      undefined,
    );
    assert.match(insight.tip ?? "", /Nf3/);
    assert.match(insight.tip ?? "", /Nf3 d5 exd5/);
  });

  test("a played engine choice is marked as played in the points", () => {
    const insight = coachForMove(
      row({
        classification: "best",
        playedMove: "Nf3",
        bestMove: "Nf3",
        pv: ["d5", "exd5"],
      }),
    );
    assert.equal(
      insight.points.find((point) => point.label === "Engine's choice")?.value,
      "Nf3 (played)",
    );
    assert.equal(insight.headline, "Best move");
    assert.match(insight.summary, /first choice/);
    assert.match(insight.tip ?? "", /d5 exd5/);
  });

  test("brilliant mentions only measured sacrifice and margin evidence", () => {
    const withEvidence = coachForMove(
      row({
        ply: 10,
        moveNumber: 6,
        classification: "brilliant",
        playedMove: "Nxf7",
        bestMove: "Nxf7",
        evalBefore: 30,
        evalAfter: -50,
        sacrificeCp: 200,
        marginCp: 80,
        centipawnLoss: 20,
        pv: [],
      }),
    );
    assert.match(withEvidence.summary, /Stockfish's first choice/);
    assert.match(withEvidence.summary, /gives up 2\.00 pawns of material/);
    assert.match(withEvidence.summary, /0\.80 pawns clear of the runner-up/);
    assert.equal(
      withEvidence.points.find((point) => point.label === "Material given up")?.value,
      "2.00 pawns (200 cp)",
    );
    assert.equal(
      withEvidence.points.find((point) => point.label === "Centipawn loss")?.value,
      "20 cp (0.20 pawns)",
    );
    assert.equal(withEvidence.tip, null);

    const withoutEvidence = coachForMove(
      row({ classification: "brilliant", playedMove: "Nxf7", bestMove: "Nxf7", pv: [] }),
    );
    assert.doesNotMatch(withoutEvidence.summary, /material/);
    assert.doesNotMatch(withoutEvidence.summary, /runner-up/);
  });

  test("book moves cite the opening name when provided", () => {
    const insight = coachForMove(
      row({ classification: "book", playedMove: "e4", bestMove: "e4", pv: [] }),
      { openingName: "King's Pawn Game" },
    );
    assert.match(insight.summary, /King's Pawn Game/);
    assert.match(insight.summary, /not graded for brilliance or errors/);
    assert.match(insight.tip ?? "", /King's Pawn Game/);
  });

  test("forced moves explain there was no decision to grade", () => {
    const insight = coachForMove(
      row({ classification: "forced", playedMove: "Kxf7", bestMove: "Kxf7", pv: [] }),
    );
    assert.match(insight.summary, /only legal move/);
    assert.equal(insight.headline, "Forced move");
  });

  test("inaccuracy and mistake use their own loss thresholds wording", () => {
    const inaccuracy = coachForMove(
      row({
        classification: "inaccuracy",
        playedMove: "a3",
        bestMove: "Nf3",
        centipawnLoss: 75,
        evalBefore: 10,
        evalAfter: -65,
        pv: [],
      }),
    );
    assert.match(inaccuracy.summary, /inaccuracy/);
    assert.match(inaccuracy.summary, /75cp/);
    assert.match(inaccuracy.summary, /Nf3/);

    const mistake = coachForMove(
      row({
        classification: "mistake",
        playedMove: "g4",
        bestMove: "d4",
        centipawnLoss: 180,
        evalBefore: 15,
        evalAfter: -165,
        pv: [],
      }),
    );
    assert.match(mistake.summary, /mistake/);
    assert.match(mistake.summary, /180cp/);
    assert.match(mistake.summary, /d4/);
  });
});

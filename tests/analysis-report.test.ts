/**
 * Game-report arithmetic: every classification is tallied from real
 * `AnalysisRow` records and always appears in canonical order, including zeros.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { MOVE_CLASSIFICATIONS } from "@/lib/chess/classify";
import type { AnalysisRow } from "@/lib/analysis/rows";
import {
  buildClassificationReport,
  CLASSIFICATION_ORDER,
  ERROR_CLASSIFICATIONS,
  POSITIVE_CLASSIFICATIONS,
} from "@/lib/analysis/report";

function row(overrides: Partial<AnalysisRow>): AnalysisRow {
  return {
    ply: 0,
    moveNumber: 1,
    color: "w",
    playedMove: "e4",
    bestMove: "e4",
    evalBefore: 0,
    evalAfter: 0,
    classification: "best",
    pv: [],
    centipawnLoss: 0,
    depth: 12,
    ...overrides,
  };
}

describe("buildClassificationReport", () => {
  const rows: AnalysisRow[] = [
    row({ ply: 0, moveNumber: 1, color: "w", classification: "book", evalBefore: 0, evalAfter: 10 }),
    row({ ply: 1, moveNumber: 1, color: "b", classification: "best", evalBefore: 10, evalAfter: 10 }),
    row({ ply: 2, moveNumber: 2, color: "w", classification: "brilliant", evalBefore: 10, evalAfter: 160 }),
    row({ ply: 3, moveNumber: 2, color: "b", classification: "blunder", evalBefore: 160, evalAfter: -90 }),
    row({ ply: 4, moveNumber: 3, color: "w", classification: "best", evalBefore: -90, evalAfter: -80 }),
    row({ ply: 5, moveNumber: 3, color: "b", classification: "inaccuracy", evalBefore: -80, evalAfter: -80 }),
  ];
  const report = buildClassificationReport(rows);

  test("uses the canonical classification order and lists all labels", () => {
    assert.deepEqual(CLASSIFICATION_ORDER, MOVE_CLASSIFICATIONS);
    assert.equal(report.rows.length, 10);
    assert.deepEqual(
      report.rows.map((entry) => entry.classification),
      [...MOVE_CLASSIFICATIONS],
    );
  });

  test("splits every tally by White, Black and Total", () => {
    const byLabel = Object.fromEntries(
      report.rows.map((entry) => [entry.classification, entry]),
    );
    assert.deepEqual(byLabel.book, { classification: "book", white: 1, black: 0, total: 1 });
    assert.deepEqual(byLabel.brilliant, { classification: "brilliant", white: 1, black: 0, total: 1 });
    assert.deepEqual(byLabel.best, { classification: "best", white: 1, black: 1, total: 2 });
    assert.deepEqual(byLabel.blunder, { classification: "blunder", white: 0, black: 1, total: 1 });
    assert.deepEqual(byLabel.inaccuracy, { classification: "inaccuracy", white: 0, black: 1, total: 1 });
    // Labels with no occurrences stay visible with explicit zeros.
    assert.deepEqual(byLabel.great, { classification: "great", white: 0, black: 0, total: 0 });
    assert.deepEqual(byLabel.mistake, { classification: "mistake", white: 0, black: 0, total: 0 });
  });

  test("totals always equal the number of graded moves", () => {
    assert.equal(report.whiteMoves, 3);
    assert.equal(report.blackMoves, 3);
    assert.equal(report.totalMoves, rows.length);
    const summed = report.rows.reduce((sum, entry) => sum + entry.total, 0);
    assert.equal(summed, report.totalMoves);
    const positive = POSITIVE_CLASSIFICATIONS.reduce(
      (sum, label) => sum + report.rows.find((entry) => entry.classification === label)!.total,
      0,
    );
    const errors = ERROR_CLASSIFICATIONS.reduce(
      (sum, label) => sum + report.rows.find((entry) => entry.classification === label)!.total,
      0,
    );
    assert.equal(positive + errors, report.totalMoves);
  });

  test("critical count and biggest swing use real evaluation changes", () => {
    // Swings: +10, 0, +150 (critical), -250 (critical), +10, 0.
    assert.equal(report.criticalCount, 2);
    assert.deepEqual(report.biggestSwing, { ply: 3, swingCp: -250 });
  });

  test("the critical threshold is inclusive at 150cp", () => {
    const boundary = buildClassificationReport([
      row({ ply: 0, color: "w", evalBefore: 0, evalAfter: 150 }),
      row({ ply: 1, color: "b", evalBefore: 0, evalAfter: 149 }),
    ]);
    assert.equal(boundary.criticalCount, 1);
  });

  test("empty input produces an explicit zero report", () => {
    const empty = buildClassificationReport([]);
    assert.equal(empty.totalMoves, 0);
    assert.equal(empty.criticalCount, 0);
    assert.equal(empty.biggestSwing, null);
    assert.equal(empty.rows.length, 10);
    assert.ok(empty.rows.every((entry) => entry.total === 0));
  });
});

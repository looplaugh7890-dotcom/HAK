/**
 * Puzzle data integrity and pure trainer helpers.
 *
 * Every shipped puzzle must be a legal position, a forced checking mate of
 * exactly its declared length, end in checkmate, and sit inside its declared
 * difficulty rating band. The forced-mate check is brute-force over all
 * defender replies (checks-only for the attacker, which is how the lines were
 * selected) so a broken line can never slip into the dataset.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { PUZZLES } from "@/lib/puzzles/data";
import {
  DIFFICULTY_BANDS,
  DIFFICULTY_ORDER,
  bandForRating,
  countByDifficulty,
  expectedSolverPly,
  formatMoveLine,
  getPuzzlePlies,
  isMatingMove,
  isSolverPly,
  lastMoveAtPly,
  matchesSolutionPly,
  positionAtPly,
  ratingRangeLabel,
  replaySolution,
  solverMoveCount,
  validatePuzzle,
} from "@/lib/puzzles/logic";
import type { Puzzle } from "@/lib/puzzles/types";

/** Can the side to move force checkmate within `plies`, checking all the way? */
function forcedMateWithChecks(chess: Chess, plies: number): boolean {
  if (plies <= 0) return false;
  for (const move of chess.moves({ verbose: true })) {
    // Beyond mate-in-1 only checks are considered, matching how the lines
    // were constructed (all solver moves in the dataset give check).
    if (plies >= 3 && !/[+#]/.test(move.san)) continue;
    chess.move(move.san);
    let ok = false;
    if (chess.isCheckmate()) {
      ok = plies >= 1;
    } else if (
      plies >= 3 &&
      !chess.isDraw() &&
      !chess.isStalemate() &&
      !chess.isGameOver()
    ) {
      ok = true;
      for (const reply of chess.moves()) {
        chess.move(reply);
        const sub = forcedMateWithChecks(chess, plies - 2);
        chess.undo();
        if (!sub) {
          ok = false;
          break;
        }
      }
    }
    chess.undo();
    if (ok) return true;
  }
  return false;
}

/** The first move forces mate for every defence reply. */
function firstMoveForcesMate(puzzle: Puzzle): boolean {
  const plies = replaySolution(puzzle);
  if (plies.length === 1) {
    const chess = new Chess(puzzle.fen);
    chess.move(plies[0].san);
    return chess.isCheckmate();
  }
  const chess = new Chess(puzzle.fen);
  chess.move(plies[0].san);
  if (chess.isCheckmate()) return plies.length === 1;
  for (const reply of chess.moves()) {
    chess.move(reply);
    const holds = forcedMateWithChecks(chess, plies.length - 2);
    chess.undo();
    if (!holds) return false;
  }
  return true;
}

describe("puzzle data", () => {
  test("every puzzle passes full validation (FEN, SAN line, mate, band)", () => {
    for (const puzzle of PUZZLES) {
      assert.deepEqual(
        validatePuzzle(puzzle),
        [],
        `${puzzle.id} should be valid`,
      );
    }
  });

  test("ids are unique and every difficulty band has a full set", () => {
    const ids = new Set(PUZZLES.map((puzzle) => puzzle.id));
    assert.equal(ids.size, PUZZLES.length, "puzzle ids are unique");

    const counts = countByDifficulty(PUZZLES);
    for (const key of DIFFICULTY_ORDER) {
      assert.ok(
        counts[key].total >= 4,
        `${key} band has at least four puzzles`,
      );
    }
    assert.equal(PUZZLES.length, 12);
  });

  test("ratings sit inside their declared band and rise across bands", () => {
    let previousMax = 0;
    for (const key of DIFFICULTY_ORDER) {
      const band = DIFFICULTY_BANDS[key];
      const inBand = PUZZLES.filter((puzzle) => puzzle.difficulty === key);
      const ratings = inBand.map((puzzle) => puzzle.rating).sort((a, b) => a - b);
      assert.ok(ratings[0] >= band.ratingMin, `${key} lower bound`);
      if (band.ratingMax !== null) {
        assert.ok(
          ratings[ratings.length - 1] <= band.ratingMax,
          `${key} upper bound`,
        );
      }
      assert.ok(ratings[0] > previousMax, `${key} starts above lower bands`);
      previousMax = ratings[ratings.length - 1];
      for (const puzzle of inBand) {
        assert.equal(bandForRating(puzzle.rating), key);
      }
    }
    assert.equal(ratingRangeLabel("easy"), "600–1199");
    assert.equal(ratingRangeLabel("medium"), "1200–1799");
    assert.equal(ratingRangeLabel("hard"), "1800+");
    assert.equal(bandForRating(599), null);
  });

  test("every line is a forced checking mate in exactly its length", () => {
    for (const puzzle of PUZZLES) {
      const plies = replaySolution(puzzle);
      assert.equal(plies.length % 2, 1, `${puzzle.id} ends on solver move`);
      assert.ok(
        firstMoveForcesMate(puzzle),
        `${puzzle.id} first move forces mate against every defence`,
      );
      if (plies.length >= 3) {
        assert.equal(
          forcedMateWithChecks(new Chess(puzzle.fen), plies.length - 2),
          false,
          `${puzzle.id} is not a shorter checking mate`,
        );
      }
      // Every solver move in the scripted line gives check or mate.
      for (let i = 0; i < plies.length; i += 2) {
        assert.ok(
          /[+#]/.test(plies[i].san),
          `${puzzle.id} solver ply ${i + 1} (${plies[i].san}) gives check`,
        );
      }
    }
  });

  test("starting positions have the solver to move and the opponent out of check", () => {
    for (const puzzle of PUZZLES) {
      const chess = new Chess(puzzle.fen);
      assert.equal(chess.turn(), "w", `${puzzle.id} white to move`);
      assert.equal(chess.inCheck(), false, `${puzzle.id} solver not in check`);
      const fields = puzzle.fen.split(" ");
      fields[1] = "b";
      assert.equal(
        new Chess(fields.join(" ")).inCheck(),
        false,
        `${puzzle.id} opponent not already in check`,
      );
      assert.equal(puzzle.goal, "mate");
    }
  });
});

describe("puzzle replay helpers", () => {
  const medium = PUZZLES.find((puzzle) => puzzle.id === "medium-deflection");
  assert.ok(medium, "medium-deflection fixture exists");

  test("replay produces positions and last-move squares for each ply", () => {
    const plies = getPuzzlePlies(medium);
    assert.equal(plies.length, 3);
    assert.equal(plies[0].from, "g3");
    assert.equal(plies[0].to, "b8");
    assert.equal(positionAtPly(medium, plies, 0), medium.fen);
    assert.equal(positionAtPly(medium, plies, 1), plies[0].fenAfter);
    assert.equal(positionAtPly(medium, plies, 99), plies[2].fenAfter);
    assert.equal(lastMoveAtPly(plies, 0), null);
    assert.deepEqual(lastMoveAtPly(plies, 1), { from: "g3", to: "b8" });
    assert.deepEqual(lastMoveAtPly(plies, 3), { from: "b8", to: "c8" });
  });

  test("solver plies alternate and the expected move tracks the cursor", () => {
    const plies = getPuzzlePlies(medium);
    assert.equal(isSolverPly(0), true);
    assert.equal(isSolverPly(1), false);
    assert.equal(isSolverPly(2), true);
    assert.equal(solverMoveCount(medium), 2);

    const first = expectedSolverPly(plies, 0);
    assert.ok(first);
    assert.equal(first.san, "Qb8+");
    assert.equal(expectedSolverPly(plies, 1), null, "defence is scripted");
    assert.equal(expectedSolverPly(plies, 3), null, "past the end");
    assert.equal(expectedSolverPly(plies, -1), null);

    assert.equal(matchesSolutionPly(first, "g3", "b8"), true);
    assert.equal(matchesSolutionPly(first, "g3", "c7"), false);
    assert.equal(matchesSolutionPly(first, "g3", "b8", "q"), false);
  });

  test("mating moves are recognised, including alternative mates", () => {
    const easy = PUZZLES.find((puzzle) => puzzle.id === "easy-back-rank-queen");
    assert.ok(easy);
    // Both Qd8# and Qa8# mate in the same easy position.
    assert.equal(isMatingMove(easy.fen, "d5", "d8"), true);
    assert.equal(isMatingMove(easy.fen, "d5", "a8"), true);
    // A quiet legal move is not mate; an illegal move is rejected safely.
    assert.equal(isMatingMove(easy.fen, "d5", "d7"), false);
    assert.equal(isMatingMove(easy.fen, "d5", "e6"), false);
    assert.equal(isMatingMove(easy.fen, "g1", "g2"), false);
    assert.equal(isMatingMove("not a fen", "d5", "d8"), false);
  });

  test("formatMoveLine only renders the requested number of plies", () => {
    const plies = getPuzzlePlies(medium);
    assert.equal(formatMoveLine(medium, plies, 0), "");
    assert.equal(formatMoveLine(medium, plies, 1), "1. Qb8+");
    assert.equal(formatMoveLine(medium, plies, 2), "1. Qb8+ Rc8");
    assert.equal(formatMoveLine(medium, plies), "1. Qb8+ Rc8 2. Qxc8#");
  });

  test("replaySolution throws on an illegal line", () => {
    const broken: Puzzle = {
      ...medium,
      id: "broken",
      solution: ["Qb8+", "Rc8", "Qa1#"],
    };
    assert.throws(() => replaySolution(broken), /illegal move/i);
  });

  test("validatePuzzle reports band, parity and legality problems", () => {
    const outOfBand: Puzzle = { ...medium, rating: 900 };
    assert.ok(
      validatePuzzle(outOfBand).some((error) => error.includes("outside")),
    );

    const evenLine: Puzzle = { ...medium, solution: ["Qb8+", "Rc8"] };
    assert.ok(
      validatePuzzle(evenLine).some((error) => error.includes("odd number")),
    );

    const illegal: Puzzle = { ...medium, solution: ["Qb8+", "Rc8", "Qa1#"] };
    assert.ok(
      validatePuzzle(illegal).some((error) => error.includes("illegal move")),
    );

    const notMate: Puzzle = { ...medium, solution: ["Qb8+", "Rc8", "Qxc8"] };
    assert.ok(
      validatePuzzle(notMate).some((error) => error.includes("non-canonical")),
    );

    const badFen: Puzzle = { ...medium, fen: "garbage" };
    assert.ok(
      validatePuzzle(badFen).some((error) => error.includes("invalid FEN")),
    );

    const badId: Puzzle = { ...medium, id: "  " };
    assert.ok(validatePuzzle(badId).some((error) => error.includes("id")));
  });

  test("countByDifficulty tallies solved puzzles per band", () => {
    const solved = new Set(["easy-back-rank-queen", "hard-rook-lift"]);
    const counts = countByDifficulty(PUZZLES, (id) => solved.has(id));
    assert.deepEqual(counts, {
      easy: { total: 4, solved: 1 },
      medium: { total: 4, solved: 0 },
      hard: { total: 4, solved: 1 },
    });
  });
});

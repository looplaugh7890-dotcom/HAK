import { Chess, type Square } from "chess.js";
import type {
  Puzzle,
  PuzzleDifficulty,
  PuzzleDifficultyBand,
  SolutionPly,
} from "./types";

export const DIFFICULTY_ORDER: readonly PuzzleDifficulty[] = [
  "easy",
  "medium",
  "hard",
];

export const DIFFICULTY_BANDS: Record<PuzzleDifficulty, PuzzleDifficultyBand> = {
  easy: {
    key: "easy",
    label: "Easy",
    ratingMin: 600,
    ratingMax: 1199,
    blurb: "One-move finishes and foundational patterns.",
  },
  medium: {
    key: "medium",
    label: "Medium",
    ratingMin: 1200,
    ratingMax: 1799,
    blurb: "Two-move combinations that reward calculation.",
  },
  hard: {
    key: "hard",
    label: "Hard",
    ratingMin: 1800,
    ratingMax: null,
    blurb: "Multi-move forcing sequences with quiet keys.",
  },
};

const PROMOTIONS = new Set(["q", "r", "b", "n"]);

function parseFenField(fen: string, field: number): string {
  return fen.trim().split(/\s+/)[field] ?? "";
}

function sideToMove(fen: string): "w" | "b" {
  return parseFenField(fen, 1) === "b" ? "b" : "w";
}

/** True when the opponent of the side to move is already in check. */
function opponentIsInCheck(fen: string): boolean {
  try {
    const fields = fen.trim().split(/\s+/);
    fields[1] = sideToMove(fen) === "w" ? "b" : "w";
    return new Chess(fields.join(" ")).inCheck();
  } catch {
    return false;
  }
}

export function bandForRating(rating: number): PuzzleDifficulty | null {
  for (const key of DIFFICULTY_ORDER) {
    const band = DIFFICULTY_BANDS[key];
    if (
      rating >= band.ratingMin &&
      (band.ratingMax === null || rating <= band.ratingMax)
    ) {
      return key;
    }
  }
  return null;
}

export function ratingRangeLabel(difficulty: PuzzleDifficulty): string {
  const band = DIFFICULTY_BANDS[difficulty];
  return band.ratingMax === null
    ? `${band.ratingMin}+`
    : `${band.ratingMin}–${band.ratingMax}`;
}

/**
 * Replay the SAN solution from the puzzle FEN. Throws on an illegal or
 * non-canonical move so the data file can never contain a bogus line.
 */
export function replaySolution(puzzle: Puzzle): SolutionPly[] {
  const chess = new Chess(puzzle.fen);
  const plies: SolutionPly[] = [];
  puzzle.solution.forEach((san, index) => {
    const fenBefore = chess.fen();
    let move;
    try {
      move = chess.move(san);
    } catch (error) {
      throw new Error(
        `Puzzle ${puzzle.id}: illegal move "${san}" at ply ${index + 1}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (!move) {
      throw new Error(
        `Puzzle ${puzzle.id}: illegal move "${san}" at ply ${index + 1}`,
      );
    }
    if (move.san !== san) {
      throw new Error(
        `Puzzle ${puzzle.id}: non-canonical SAN "${san}" (expected "${move.san}")`,
      );
    }
    if (move.promotion && !PROMOTIONS.has(move.promotion)) {
      throw new Error(
        `Puzzle ${puzzle.id}: invalid promotion "${move.promotion}" at ply ${index + 1}`,
      );
    }
    plies.push({
      index,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion as SolutionPly["promotion"],
      fenBefore,
      fenAfter: chess.fen(),
    });
  });
  return plies;
}

const pliesCache = new Map<string, SolutionPly[]>();

/** Cached solution plies for a puzzle (keyed by id + FEN + line). */
export function getPuzzlePlies(puzzle: Puzzle): SolutionPly[] {
  const key = `${puzzle.id}|${puzzle.fen}|${puzzle.solution.join(" ")}`;
  const cached = pliesCache.get(key);
  if (cached) return cached;
  const plies = replaySolution(puzzle);
  pliesCache.set(key, plies);
  return plies;
}

/**
 * Validate a puzzle's rating band, position legality and complete solution.
 * Returns a human-readable error list; an empty list means valid.
 */
export function validatePuzzle(puzzle: Puzzle): string[] {
  const errors: string[] = [];

  if (!puzzle.id.trim()) errors.push("id is empty");
  if (!puzzle.title.trim()) errors.push("title is empty");
  if (!puzzle.idea.trim()) errors.push("idea is empty");
  if (!puzzle.theme.trim()) errors.push("theme is empty");

  const band = DIFFICULTY_BANDS[puzzle.difficulty];
  if (!band) {
    errors.push(`unknown difficulty "${String(puzzle.difficulty)}"`);
  } else if (
    !Number.isInteger(puzzle.rating) ||
    puzzle.rating < band.ratingMin ||
    (band.ratingMax !== null && puzzle.rating > band.ratingMax)
  ) {
    errors.push(
      `rating ${puzzle.rating} is outside the ${band.label} band (${ratingRangeLabel(puzzle.difficulty)})`,
    );
  }

  if (!Array.isArray(puzzle.solution) || puzzle.solution.length === 0) {
    errors.push("solution is empty");
    return errors;
  }
  if (puzzle.solution.length % 2 === 0) {
    errors.push("solution must contain an odd number of plies (solver moves last)");
  }

  let chess: Chess | null = null;
  try {
    chess = new Chess(puzzle.fen);
  } catch (error) {
    errors.push(
      `invalid FEN: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!chess) return errors;

  if (chess.isGameOver()) {
    errors.push("starting position is already over");
  }
  if (chess.inCheck()) {
    // The solver may be in check only if a move gets out of it; that is legal,
    // so nothing to report here.
  }
  if (opponentIsInCheck(puzzle.fen)) {
    errors.push("the side not to move is already in check");
  }

  puzzle.solution.forEach((san, index) => {
    try {
      const move = chess.move(san);
      if (!move) {
        errors.push(`illegal move "${san}" at ply ${index + 1}`);
        return;
      }
      if (move.san !== san) {
        errors.push(
          `non-canonical SAN "${san}" at ply ${index + 1} (expected "${move.san}")`,
        );
      }
    } catch (error) {
      errors.push(
        `illegal move "${san}" at ply ${index + 1}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  });

  if (errors.length === 0) {
    if (puzzle.goal === "mate" && !chess.isCheckmate()) {
      errors.push("solution does not end in checkmate");
    }
  }

  return errors;
}

/** True when `ply` is the solver's turn (even index in the line). */
export function isSolverPly(index: number): boolean {
  return index % 2 === 0;
}

/** Number of moves the solver has to find. */
export function solverMoveCount(puzzle: Puzzle): number {
  return Math.ceil(puzzle.solution.length / 2);
}

export function positionAtPly(
  puzzle: Puzzle,
  plies: readonly SolutionPly[],
  cursor: number,
): string {
  if (cursor <= 0 || plies.length === 0) return puzzle.fen;
  const bounded = Math.min(cursor, plies.length);
  return plies[bounded - 1].fenAfter;
}

export function lastMoveAtPly(
  plies: readonly SolutionPly[],
  cursor: number,
): { from: Square; to: Square } | null {
  if (cursor <= 0 || plies.length === 0) return null;
  const bounded = Math.min(cursor, plies.length);
  const ply = plies[bounded - 1];
  return { from: ply.from, to: ply.to };
}

/** The move the solver is expected to find from the current position. */
export function expectedSolverPly(
  plies: readonly SolutionPly[],
  cursor: number,
): SolutionPly | null {
  if (cursor < 0 || cursor >= plies.length) return null;
  if (!isSolverPly(cursor)) return null;
  return plies[cursor];
}

/** Compare a board move with the expected solution ply. */
export function matchesSolutionPly(
  expected: SolutionPly,
  from: Square,
  to: Square,
  promotion?: string,
): boolean {
  if (expected.from !== from || expected.to !== to) return false;
  const expectedPromotion = expected.promotion ?? null;
  const givenPromotion = promotion ?? null;
  return expectedPromotion === givenPromotion;
}

/** Apply one expected ply to `fenBefore` and return the chess.js move. */
export function playPuzzlePly(ply: SolutionPly) {
  const chess = new Chess(ply.fenBefore);
  return chess.move({
    from: ply.from,
    to: ply.to,
    promotion: ply.promotion,
  });
}

/**
 * True when `from -> to` is a legal move in `fen` that delivers checkmate.
 * The trainer accepts any mating move on the final solver ply, so a puzzle
 * with an equally valid alternative mate never rejects a correct solution.
 */
export function isMatingMove(
  fen: string,
  from: Square,
  to: Square,
  promotion?: SolutionPly["promotion"],
): boolean {
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from, to, promotion });
    return Boolean(move) && chess.isCheckmate();
  } catch {
    return false;
  }
}

/**
 * Render a SAN line with move numbers, e.g. "1. Qg8+ Rxg8 2. Nf7#".
 * Only the first `count` plies are included so the UI never spoils moves
 * the solver has not played yet.
 */
export function formatMoveLine(
  puzzle: Puzzle,
  plies: readonly SolutionPly[],
  count = plies.length,
): string {
  const fields = puzzle.fen.trim().split(/\s+/);
  let turn: "w" | "b" = fields[1] === "b" ? "b" : "w";
  let moveNumber = Number(fields[5]) || 1;
  const tokens: string[] = [];
  for (let i = 0; i < Math.min(count, plies.length); i += 1) {
    if (turn === "w") tokens.push(`${moveNumber}.`);
    else if (i === 0) tokens.push(`${moveNumber}...`);
    tokens.push(plies[i].san);
    if (turn === "w") {
      turn = "b";
    } else {
      turn = "w";
      moveNumber += 1;
    }
  }
  return tokens.join(" ");
}

/** Count puzzles and solved puzzles per difficulty. */
export function countByDifficulty(
  puzzles: readonly Puzzle[],
  isSolved: (id: string) => boolean = () => false,
): Record<PuzzleDifficulty, { total: number; solved: number }> {
  const counts: Record<PuzzleDifficulty, { total: number; solved: number }> = {
    easy: { total: 0, solved: 0 },
    medium: { total: 0, solved: 0 },
    hard: { total: 0, solved: 0 },
  };
  for (const puzzle of puzzles) {
    const bucket = counts[puzzle.difficulty];
    bucket.total += 1;
    if (isSolved(puzzle.id)) bucket.solved += 1;
  }
  return counts;
}

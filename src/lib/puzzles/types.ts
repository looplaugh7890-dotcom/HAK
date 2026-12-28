import type { Square } from "chess.js";

export type PuzzleDifficulty = "easy" | "medium" | "hard";

export type PuzzleGoal = "mate";

export interface Puzzle {
  /** Stable identifier, also used as the progress key in localStorage. */
  id: string;
  title: string;
  /** Short coaching note shown when the solution is revealed. */
  idea: string;
  /** Tactic family, e.g. "Smothered mate". */
  theme: string;
  difficulty: PuzzleDifficulty;
  /**
   * Curated puzzle rating on the standard puzzle-Elo scale. Ratings stay
   * inside the difficulty band declared in `DIFFICULTY_BANDS`.
   */
  rating: number;
  /** Legal starting position with the solver to move. */
  fen: string;
  /**
   * Engine-checked main line in SAN, starting with the solver's move.
   * Even indices are solver moves; odd indices are scripted defences.
   * Every line is odd-length so the solver delivers the final move.
   */
  solution: readonly string[];
  goal: PuzzleGoal;
}

export interface PuzzleDifficultyBand {
  key: PuzzleDifficulty;
  label: string;
  /** Inclusive lower bound for puzzle ratings in this band. */
  ratingMin: number;
  /** Inclusive upper bound, or `null` for an open top band. */
  ratingMax: number | null;
  blurb: string;
}

export interface SolutionPly {
  index: number;
  san: string;
  from: Square;
  to: Square;
  promotion?: "q" | "r" | "b" | "n";
  /** FEN before this ply. */
  fenBefore: string;
  /** FEN after this ply. */
  fenAfter: string;
}

export interface PuzzleProgressEntry {
  solved: boolean;
  /** ISO timestamp of the first solve. */
  solvedAt: string;
  /** Wrong legal attempts made before solving. */
  mistakes: number;
  /** Hint requests used before solving. */
  hints: number;
}

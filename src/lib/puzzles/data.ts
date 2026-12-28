import type { Puzzle } from "./types";

/**
 * Curated mate puzzles.
 *
 * Every position is legal, the side to move is not in check while the
 * opponent is not already in check, and each line has been replayed with
 * chess.js and checked with Stockfish (depth 12) — see
 * `tests/puzzles.test.ts`, which re-validates all of it on every test run.
 *
 * Ratings are curated puzzle-Elo estimates on the standard scale and always
 * sit inside their difficulty band (`DIFFICULTY_BANDS`):
 *   easy   600–1199   one-move finishes
 *   medium 1200–1799  two-move combinations
 *   hard   1800+      three-move forcing sequences
 *
 * This module stays free of runtime chess.js imports so server components
 * (dashboard counts) can read it without loading the engine.
 */
export const PUZZLES: readonly Puzzle[] = [
  // ── Easy ────────────────────────────────────────────────────────────────
  {
    id: "easy-back-rank-queen",
    title: "Back to the eighth",
    idea: "The black king is boxed in by its own pawns. Bring the queen to the back rank with check — there is no escape square and nothing can block.",
    theme: "Back-rank mate",
    difficulty: "easy",
    rating: 780,
    fen: "6k1/5ppp/8/3Q4/8/8/8/6K1 w - - 0 1",
    solution: ["Qd8#"],
    goal: "mate",
  },
  {
    id: "easy-rook-ladder",
    title: "Rook lift",
    idea: "One rook already cuts off the seventh rank. The second rook steps up to the eighth and mates along the edge.",
    theme: "Back-rank mate",
    difficulty: "easy",
    rating: 880,
    fen: "7k/R7/8/8/8/8/8/1R4K1 w - - 0 1",
    solution: ["Rb8#"],
    goal: "mate",
  },
  {
    id: "easy-knight-corner",
    title: "Cornered",
    idea: "The king is buried behind its own rook and pawns. The knight finishes the job from f7 — the rook on g8 cannot capture it.",
    theme: "Smothered mate",
    difficulty: "easy",
    rating: 980,
    fen: "6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1",
    solution: ["Nf7#"],
    goal: "mate",
  },
  {
    id: "easy-pawn-shield",
    title: "Through the shield",
    idea: "The rook on f1 seals f7 and f8. The bishop on c2 guards h7, so the queen can crash through the pawn shield with mate.",
    theme: "Pawn-shield mate",
    difficulty: "easy",
    rating: 1120,
    fen: "6k1/6pp/8/8/8/7Q/2B5/5RK1 w - - 0 1",
    solution: ["Qxh7#"],
    goal: "mate",
  },

  // ── Medium ──────────────────────────────────────────────────────────────
  {
    id: "medium-deflection",
    title: "Deflection on the back rank",
    idea: "Qb8+ forces the rook to interpose on c8. The bishop on h3 guards the capture square, so Qxc8 is mate.",
    theme: "Deflection",
    difficulty: "medium",
    rating: 1280,
    fen: "6k1/5ppp/2r5/8/8/6QB/8/6K1 w - - 0 1",
    solution: ["Qb8+", "Rc8", "Qxc8#"],
    goal: "mate",
  },
  {
    id: "medium-knight-fork",
    title: "Knight on the seventh",
    idea: "Ne7+ drives the king to f8 (or h8). Either way Qd8 is mate: the queen covers the whole back rank while the knight watches c8.",
    theme: "Royal fork",
    difficulty: "medium",
    rating: 1370,
    fen: "6k1/5ppp/8/3N4/3Q3r/8/8/6K1 w - - 0 1",
    solution: ["Ne7+", "Kf8", "Qd8#"],
    goal: "mate",
  },
  {
    id: "medium-smothered",
    title: "Smothered finish",
    idea: "Qg8+ throws the queen at the rook. After Rxg8 the king has smothered itself and Nf7 is mate.",
    theme: "Smothered mate",
    difficulty: "medium",
    rating: 1490,
    fen: "5r1k/6pp/7N/3Q4/8/8/8/6K1 w - - 0 1",
    solution: ["Qg8+", "Rxg8", "Nf7#"],
    goal: "mate",
  },
  {
    id: "medium-corner-check",
    title: "From the corner",
    idea: "Qa8+ checks along the eighth rank. The rook is forced to block on e8, where the queen takes it with mate.",
    theme: "Back-rank mate",
    difficulty: "medium",
    rating: 1610,
    fen: "6k1/5ppp/4r3/8/Q7/8/7B/6K1 w - - 0 1",
    solution: ["Qa8+", "Re8", "Qxe8#"],
    goal: "mate",
  },

  // ── Hard ────────────────────────────────────────────────────────────────
  {
    id: "hard-queen-sacrifice",
    title: "Clear the eighth",
    idea: "Qxf7+ sacrifices the queen to drag the king onto h8. Qe8+ forces the bishop to f8, and Qxf8 finishes the job.",
    theme: "Back-rank clearance",
    difficulty: "hard",
    rating: 1860,
    fen: "6kN/5ppp/8/8/1b6/8/8/5QK1 w - - 0 1",
    solution: ["Qxf7+", "Kxh8", "Qe8+", "Bf8", "Qxf8#"],
    goal: "mate",
  },
  {
    id: "hard-rook-lift",
    title: "Lift and sacrifice",
    idea: "Re8+ forces the knight to f8. Rxf8+ drags the king onto f8, and Qd8 is mate along the open eighth rank.",
    theme: "Back-rank clearance",
    difficulty: "hard",
    rating: 1940,
    fen: "6k1/5ppp/6n1/8/3Q4/8/B7/4R1K1 w - - 0 1",
    solution: ["Re8+", "Nf8", "Rxf8+", "Kxf8", "Qd8#"],
    goal: "mate",
  },
  {
    id: "hard-knight-screen",
    title: "The knight screen",
    idea: "Qxf7+ sends the king to h8. Qf8+ forces the defending knight to g8, where it blocks its own king's escape — Nf7 is smothered mate.",
    theme: "Smothered mate",
    difficulty: "hard",
    rating: 2030,
    fen: "3N2k1/4nppp/8/8/5N2/8/Q7/6K1 w - - 0 1",
    solution: ["Qxf7+", "Kh8", "Qf8+", "Ng8", "Nf7#"],
    goal: "mate",
  },
  {
    id: "hard-rook-sacrifice",
    title: "Rook sacrifice",
    idea: "Rb8+ forces the bishop to f8. Rxf8+ pulls the king onto f8 and removes the defender of d8, so Qd8 is mate.",
    theme: "Deflection",
    difficulty: "hard",
    rating: 2170,
    fen: "6k1/1R3ppp/8/Q7/1b6/8/8/6K1 w - - 0 1",
    solution: ["Rb8+", "Bf8", "Rxf8+", "Kxf8", "Qd8#"],
    goal: "mate",
  },
];

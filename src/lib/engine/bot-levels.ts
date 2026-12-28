/**
 * Stockfish bot levels — beginner to grandmaster.
 *
 * Stockfish exposes a `Skill Level` UCI option (0 = weakest, 20 = strongest)
 * which deliberately picks weaker moves; each level also caps the search
 * depth so a beginner answers almost at once while a grandmaster takes a
 * little longer. The Elo figures are rough guides for choosing an opponent,
 * not guarantees — the engine is the same Stockfish build at every level.
 */
export interface BotLevel {
  /** Stable key used in URLs, stores and tests. */
  key: string;
  /** Display name shown in the opponent picker. */
  label: string;
  /** Stockfish skill level 0-20. */
  skill: number;
  /** Search depth in plies for the bot's own moves. */
  depth: number;
  /** Approximate Elo for this level (informational only). */
  elo: number;
  /** Short hint shown under the picker. */
  hint: string;
}

export const BOT_LEVELS: BotLevel[] = [
  {
    key: "beginner",
    label: "Beginner",
    skill: 0,
    depth: 1,
    elo: 400,
    hint: "Makes frequent mistakes — good for learning the rules.",
  },
  {
    key: "novice",
    label: "Novice",
    skill: 3,
    depth: 2,
    elo: 800,
    hint: "Knows the basics but still misses simple tactics.",
  },
  {
    key: "intermediate",
    label: "Intermediate",
    skill: 6,
    depth: 4,
    elo: 1200,
    hint: "Solid club player — watch out for loose pieces.",
  },
  {
    key: "advanced",
    label: "Advanced",
    skill: 10,
    depth: 6,
    elo: 1600,
    hint: "Strong club player — punishes obvious mistakes.",
  },
  {
    key: "expert",
    label: "Expert",
    skill: 14,
    depth: 8,
    elo: 2000,
    hint: "Tournament strength — few obvious errors.",
  },
  {
    key: "master",
    label: "Master",
    skill: 18,
    depth: 10,
    elo: 2400,
    hint: "Master strength — expect deep calculation.",
  },
  {
    key: "grandmaster",
    label: "Grandmaster",
    skill: 20,
    depth: 12,
    elo: 2800,
    hint: "Full Stockfish strength — very hard to beat.",
  },
];

/** Look up a level by key; falls back to intermediate. */
export function botLevel(key: string): BotLevel {
  return BOT_LEVELS.find((l) => l.key === key) ?? BOT_LEVELS[2];
}

/** Default level (intermediate). */
export const DEFAULT_BOT_LEVEL = BOT_LEVELS[2];

/** Display name for the bot side in headings and PGN headers. */
export function botDisplayName(level: BotLevel): string {
  return `Stockfish ${level.label}`;
}

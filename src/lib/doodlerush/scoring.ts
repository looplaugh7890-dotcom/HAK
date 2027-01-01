import {
  DOODLE_DRAWER_POINTS_PER_GUESSER,
  DOODLE_MAX_GUESS_POINTS,
  DOODLE_MIN_GUESS_POINTS,
} from "./types";

/**
 * DoodleRush scoring — server-authoritative and deliberately simple enough
 * for players to understand at a glance.
 *
 * A correct guesser earns between 50 and 1000 points based on how much of
 * the turn's drawing time was left when they answered. The drawer earns a
 * flat 100 points for every player who guesses correctly.
 */

export function guessPoints(remainingMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return DOODLE_MIN_GUESS_POINTS;
  }
  const clampedRemaining = Math.min(
    durationMs,
    Math.max(0, Number.isFinite(remainingMs) ? remainingMs : 0),
  );
  const raw = Math.round(
    DOODLE_MAX_GUESS_POINTS * (clampedRemaining / durationMs),
  );
  return Math.min(
    DOODLE_MAX_GUESS_POINTS,
    Math.max(DOODLE_MIN_GUESS_POINTS, raw),
  );
}

export function drawerPointsForCorrectGuesses(correctCount: number): number {
  return Math.max(0, Math.floor(correctCount)) * DOODLE_DRAWER_POINTS_PER_GUESSER;
}

export function formatScore(points: number): string {
  return points.toLocaleString("en-US");
}

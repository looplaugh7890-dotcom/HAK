/**
 * Pure sound-cue derivation for Snakes & Ladders.
 *
 * Kept out of the React hook so the "which event makes which sound" rules are
 * deterministic and unit-tested. The hook turns these cues into the shared
 * audio pool (see `useSnakeSounds`).
 */

import type { SnakeColor, SnakeState } from "@/lib/snake/types";

export type SnakeSoundCue = "dice" | "move" | "ladder" | "snake" | "win";

/** The counters used to detect what changed between two states. */
export interface SnakeSoundSnapshot {
  rolls: number;
  winner: SnakeColor | null;
}

export function snakeSoundSnapshot(state: SnakeState | null): SnakeSoundSnapshot | null {
  if (!state) return null;
  return {
    rolls: state.rolls,
    winner: state.winner,
  };
}

/**
 * Cues for the transition to `next` from `previous` (both from the same
 * game). The first snapshot (`previous === null`) is silent so joining a game
 * in progress or mounting a room never replays old sounds. Monotonic counters
 * make a rematch reset (`rolls` going back to 0) silent too.
 */
export function snakeSoundCues(
  previous: SnakeSoundSnapshot | null,
  next: SnakeState,
): SnakeSoundCue[] {
  if (!previous) return [];
  const cues: SnakeSoundCue[] = [];

  if (next.rolls > previous.rolls) {
    cues.push("dice");
    const action = next.lastAction;
    if (action && action.kind === "roll" && !action.skipped) {
      if (action.portal?.kind === "ladder") cues.push("ladder");
      else if (action.portal?.kind === "snake") cues.push("snake");
      else cues.push("move");
    }
  }

  if (next.winner !== null && previous.winner === null) {
    cues.push("win");
  }

  return cues;
}

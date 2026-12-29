/**
 * Pure sound-cue derivation for Ludo (D23 polish).
 *
 * Kept out of the React hook so the "which event makes which sound" rules are
 * deterministic and unit-tested. The hook turns these cues into the shared
 * audio pool (see `useLudoSounds`).
 */

import type { LudoColor, LudoState } from "@/lib/ludo/types";

export type LudoSoundCue = "dice" | "move" | "capture" | "home" | "win";

/** The counters used to detect what changed between two states. */
export interface LudoSoundSnapshot {
  rolls: number;
  moves: number;
  winner: LudoColor | null;
}

export function ludoSoundSnapshot(state: LudoState | null): LudoSoundSnapshot | null {
  if (!state) return null;
  return {
    rolls: state.rolls,
    moves: state.moves,
    winner: state.winner,
  };
}

/**
 * Cues for the transition to `next` from `previous` (both from the same
 * game). The first snapshot (`previous === null`) is silent so joining a game
 * in progress or mounting a room never replays old sounds. Monotonic counters
 * make a rematch reset (`rolls` going back to 0) silent too.
 */
export function ludoSoundCues(
  previous: LudoSoundSnapshot | null,
  next: LudoState,
): LudoSoundCue[] {
  if (!previous) return [];
  const cues: LudoSoundCue[] = [];

  if (next.rolls > previous.rolls) {
    cues.push("dice");
  }

  if (next.moves > previous.moves && next.lastAction?.kind === "move") {
    const action = next.lastAction;
    if ((action.capturedCount ?? 0) > 0) {
      cues.push("capture");
    } else if (action.reachedHome) {
      cues.push("home");
    } else {
      cues.push("move");
    }
  }

  if (next.winner !== null && previous.winner === null) {
    cues.push("win");
  }

  return cues;
}

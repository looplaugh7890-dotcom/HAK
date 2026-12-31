/**
 * Pure sound-cue derivation for UNO.
 *
 * Kept out of the React hook so the "which event makes which sound" rules are
 * deterministic and unit-tested. The hook turns these cues into the shared
 * audio pool (see `useUnoSounds`). UNO reuses the existing sound files.
 */

import type { PublicUnoState } from "./types";

export type UnoSoundCue =
  | "play"
  | "special"
  | "draw"
  | "penalty"
  | "uno"
  | "win";

/** The counters used to detect what changed between two states. */
export interface UnoSoundSnapshot {
  actionSeq: number;
  winner: number | null;
}

export function unoSoundSnapshot(
  state: Pick<PublicUnoState, "actionSeq" | "winner"> | null,
): UnoSoundSnapshot | null {
  if (!state) return null;
  return { actionSeq: state.actionSeq, winner: state.winner };
}

/**
 * Cues for the transition to `next` from `previous` (both from the same
 * game). The first snapshot (`previous === null`) is silent, and a rematch
 * reset (`actionSeq` dropping back to 0) is silent too, so mounting a room or
 * starting a fresh deal never replays old sounds.
 */
export function unoSoundCues(
  previous: UnoSoundSnapshot | null,
  next: PublicUnoState,
): UnoSoundCue[] {
  if (!previous) return [];
  if (next.actionSeq <= previous.actionSeq) return [];

  const cues: UnoSoundCue[] = [];
  const last = next.lastAction;
  if (last) {
    switch (last.type) {
      case "play": {
        if (last.card.color === "wild" || last.card.rank === "skip" || last.card.rank === "reverse" || last.card.rank === "draw_two") {
          cues.push("special");
        } else {
          cues.push("play");
        }
        if (last.penalty > 0 || last.effectDraw > 0) cues.push("penalty");
        break;
      }
      case "draw":
        if (last.count > 0) cues.push("draw");
        break;
      case "call-uno":
        cues.push("uno");
        break;
      case "choose-color":
        cues.push("special");
        if (last.drew > 0) cues.push("penalty");
        break;
      case "pass":
      case "resign":
      case "start":
        break;
    }
  }

  if (next.winner !== null && previous.winner === null) {
    cues.push("win");
  }
  return cues;
}

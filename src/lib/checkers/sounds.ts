/**
 * Pure sound-cue derivation for Checkers.
 *
 * Kept out of the React hook so the "which event makes which sound" rules are
 * deterministic and unit-tested. The hook turns these cues into the shared
 * audio pool (see `useCheckersSounds`).
 */

import type { CheckersColor, CheckersDrawReason, CheckersState } from "./types";

export type CheckersSoundCue = "move" | "capture" | "promote" | "win" | "draw";

/** The counters used to detect what changed between two states. */
export interface CheckersSoundSnapshot {
  moves: number;
  pathLength: number;
  winner: CheckersColor | null;
  drawReason: CheckersDrawReason | null;
}

export function checkersSoundSnapshot(
  state: CheckersState | null,
): CheckersSoundSnapshot | null {
  if (!state) return null;
  return {
    moves: state.moves,
    pathLength: state.lastMove ? state.lastMove.path.length : 0,
    winner: state.winner,
    drawReason: state.drawReason,
  };
}

/**
 * Cues for the transition to `next` from `previous` (both from the same
 * game). The first snapshot (`previous === null`) is silent so joining a game
 * in progress or mounting a room never replays old sounds. A rematch reset
 * (`moves` returning to 0, `lastMove` cleared) is silent too.
 */
export function checkersSoundCues(
  previous: CheckersSoundSnapshot | null,
  next: CheckersState,
): CheckersSoundCue[] {
  if (!previous) return [];
  const cues: CheckersSoundCue[] = [];
  const last = next.lastMove;

  const newTurn = next.moves > previous.moves;
  const newChainStep =
    next.chain !== null && last !== null && last.path.length > previous.pathLength;

  if (last && (newTurn || newChainStep)) {
    if (last.captures.length > 0) cues.push("capture");
    else cues.push("move");
    if (last.kinged) cues.push("promote");
  }

  if (next.winner !== null && previous.winner === null) {
    cues.push("win");
  } else if (next.drawReason !== null && previous.drawReason === null) {
    cues.push("draw");
  }

  return cues;
}

/**
 * Pure roll-presentation derivation for Ludo (D25).
 *
 * The engine switches `turn` immediately when a roll has no legal move, and
 * keeps `state.dice` as the last thrown value. Rendering the active dock from
 * `state.dice` alone therefore showed the previous roller's number on the next
 * player's die (and hid a no-move roll entirely). These helpers separate "what
 * the active dock should show" from "what was just rolled" so the board dock
 * shows a blank waiting die for the new turn while the turn card always shows
 * the actual roll — including no-move and forfeit rolls.
 */

import type { LudoColor, LudoState } from "@/lib/ludo/types";

export type LudoRollOutcome = "move" | "no-moves" | "forfeit";

export interface LudoRollPresentation {
  /** The seat whose roll this was. */
  color: LudoColor;
  /** The value rolled, 1..6. */
  value: number;
  outcome: LudoRollOutcome;
  /** True when the active board dock already shows this throw (the roller is moving). */
  shownInDock: boolean;
  /** True when a no-move six leaves the same player to roll again. */
  rollAgain: boolean;
  /** True when play has already passed to another player. */
  passed: boolean;
  /** Short status line explaining what the roll means. */
  note: string;
}

/**
 * The latest roll that should still be shown as a result, or null before the
 * first roll, after a move has been completed, or once the game is finished
 * (the result card takes over then).
 */
export function rollPresentation(state: LudoState): LudoRollPresentation | null {
  if (state.winner !== null || state.phase === "finished") return null;
  const action = state.lastAction;
  if (!action) return null;
  if (
    action.kind !== "roll" &&
    action.kind !== "no-moves" &&
    action.kind !== "forfeit"
  ) {
    return null;
  }
  const value = action.dice ?? state.dice;
  if (value === null || value < 1 || value > 6) return null;

  const outcome: LudoRollOutcome = action.kind === "roll" ? "move" : action.kind;
  const samePlayer = state.turn === action.color;
  const shownInDock =
    outcome === "move" && state.phase === "move" && samePlayer;
  const rollAgain =
    outcome === "no-moves" && state.phase === "roll" && samePlayer;
  const passed = state.turn !== action.color;

  let note: string;
  if (outcome === "move") note = "Choose a move.";
  else if (outcome === "forfeit") note = "Three 6s in a row — turn forfeited.";
  else if (rollAgain) note = "No legal move — roll again.";
  else note = "No legal move — turn passes.";

  return {
    color: action.color,
    value,
    outcome,
    shownInDock,
    rollAgain,
    passed,
    note,
  };
}

/**
 * Face the active dock's die shows: the rolled value while that player owes a
 * move, otherwise null (a blank die waiting for the next throw). Without this
 * guard the next player's dock inherited the previous roll's face.
 */
export function dockDiceValue(state: LudoState): number | null {
  if (state.phase === "move" && state.dice !== null) return state.dice;
  return null;
}

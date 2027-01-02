import { snakePortalAt } from "./board";
import {
  SNAKE_ACTION_HISTORY,
  SNAKE_COLORS,
  SNAKE_FINISH,
  SNAKE_START,
  type SnakeAction,
  type SnakeColor,
  type SnakePlayer,
  type SnakePortal,
  type SnakeState,
} from "./types";

/**
 * Pure, immutable Snakes & Ladders rules engine.
 *
 * House rules (the classic family-table set):
 *  - Every player starts in the Start tray (position 0).
 *  - On your turn you roll one die and move that many squares forward along
 *    the serpentine path 1..100.
 *  - Landing on the foot of a ladder lifts you to its top; landing on the head
 *    of a snake drops you to its tail. A portal is resolved once (the classic
 *    set has no portals that land on another portal).
 *  - You need the exact roll to finish: a roll that would overshoot 100 is
 *    skipped and you stay put.
 *  - Rolling a 6 grants another roll. Three consecutive 6s forfeit the rest of
 *    the turn — the third 6 is never played.
 *  - The first player to reach square 100 wins immediately.
 */

function emptyPositions(): Record<SnakeColor, number> {
  return { red: SNAKE_START, green: SNAKE_START, yellow: SNAKE_START, blue: SNAKE_START };
}

function emptyCounts(): Record<SnakeColor, number> {
  return { red: 0, green: 0, yellow: 0, blue: 0 };
}

export interface CreateSnakeOptions {
  players: SnakePlayer[];
}

export function createSnakeGame({ players }: CreateSnakeOptions): SnakeState {
  if (players.length < 2 || players.length > SNAKE_COLORS.length) {
    throw new Error("Snakes & Ladders needs between 2 and 4 players.");
  }
  const seen = new Set<SnakeColor>();
  for (const player of players) {
    if (seen.has(player.color)) {
      throw new Error(`Duplicate seat colour: ${player.color}.`);
    }
    seen.add(player.color);
  }
  // Turn order follows the shared seat-colour order regardless of input order.
  const ordered = [...players].sort(
    (a, b) => SNAKE_COLORS.indexOf(a.color) - SNAKE_COLORS.indexOf(b.color),
  );
  return {
    players: ordered.map((player) => ({ ...player })),
    positions: emptyPositions(),
    turn: ordered[0].color,
    dice: null,
    sixStreak: 0,
    phase: "roll",
    winner: null,
    lastAction: null,
    recentActions: [],
    rolls: 0,
    actions: 0,
    ladders: emptyCounts(),
    snakes: emptyCounts(),
  };
}

/** Next player in seating order. */
export function nextPlayerColor(state: SnakeState, color: SnakeColor): SnakeColor {
  const index = state.players.findIndex((player) => player.color === color);
  if (index < 0) throw new Error(`Colour ${color} is not seated in this game.`);
  return state.players[(index + 1) % state.players.length].color;
}

export function playerFor(state: SnakeState, color: SnakeColor): SnakePlayer | null {
  return state.players.find((player) => player.color === color) ?? null;
}

/** Uniform die roll helper (injectable for deterministic tests). */
export function randomDie(rng: () => number = Math.random): number {
  const value = Math.floor(rng() * 6) + 1;
  return Math.min(6, Math.max(1, value));
}

/**
 * Roll the die for the current player and resolve the whole turn atomically.
 *
 * `value` is an optional fixed roll for tests and replays; the socket server
 * always passes a server-generated value so clients never control the roll.
 */
export function rollDice(state: SnakeState, value?: number): SnakeState {
  if (state.winner !== null || state.phase === "finished") {
    throw new Error("The game is already over.");
  }
  const dice = value ?? randomDie();
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new Error("A die roll must be an integer from 1 to 6.");
  }
  const color = state.turn;
  const from = state.positions[color] ?? SNAKE_START;
  const rolls = state.rolls + 1;
  const actionId = state.actions + 1;

  const append = (action: SnakeAction) =>
    [...state.recentActions, action].slice(-SNAKE_ACTION_HISTORY);

  // Third consecutive six: the whole turn is forfeited and the die is not played.
  if (dice === 6 && state.sixStreak >= 2) {
    const next = nextPlayerColor(state, color);
    const action: SnakeAction = {
      id: actionId,
      kind: "forfeit",
      color,
      dice,
      from,
      landing: null,
      portal: null,
      to: from,
      skipped: false,
      extraTurn: false,
      next,
      won: false,
    };
    return {
      ...state,
      dice,
      rolls,
      actions: actionId,
      sixStreak: 0,
      phase: "roll",
      turn: next,
      lastAction: action,
      recentActions: append(action),
    };
  }

  const sixStreak = dice === 6 ? state.sixStreak + 1 : 0;
  const landing = from + dice;

  // Overshoot: exact roll needed to finish, so stay put.
  if (landing > SNAKE_FINISH) {
    const extraTurn = dice === 6;
    const next = extraTurn ? color : nextPlayerColor(state, color);
    const action: SnakeAction = {
      id: actionId,
      kind: "roll",
      color,
      dice,
      from,
      landing: null,
      portal: null,
      to: from,
      skipped: true,
      extraTurn,
      next,
      won: false,
    };
    return {
      ...state,
      dice,
      rolls,
      actions: actionId,
      sixStreak,
      phase: "roll",
      turn: next,
      lastAction: action,
      recentActions: append(action),
    };
  }

  const portal: SnakePortal | null = snakePortalAt(landing);
  const to = portal ? portal.to : landing;
  const won = to === SNAKE_FINISH;

  const ladders: Record<SnakeColor, number> = { ...state.ladders };
  const snakes: Record<SnakeColor, number> = { ...state.snakes };
  if (portal?.kind === "ladder") ladders[color] = state.ladders[color] + 1;
  if (portal?.kind === "snake") snakes[color] = state.snakes[color] + 1;

  const extraTurn = !won && dice === 6;
  const next = won ? null : extraTurn ? color : nextPlayerColor(state, color);

  const action: SnakeAction = {
    id: actionId,
    kind: "roll",
    color,
    dice,
    from,
    landing,
    portal,
    to,
    skipped: false,
    extraTurn,
    next,
    won,
  };

  return {
    ...state,
    positions: { ...state.positions, [color]: to },
    dice,
    rolls,
    actions: actionId,
    sixStreak: won ? 0 : sixStreak,
    phase: won ? "finished" : "roll",
    winner: won ? color : null,
    turn: won ? color : (next as SnakeColor),
    ladders,
    snakes,
    lastAction: action,
    recentActions: append(action),
  };
}

/** Non-throwing variant used by UI layers: returns null for an invalid roll. */
export function tryRollDice(state: SnakeState, value?: number): SnakeState | null {
  try {
    return rollDice(state, value);
  } catch {
    return null;
  }
}

/**
 * Final standings: the winner first, then furthest along the board, then
 * most ladders climbed, then fewest snakes, then seat order.
 */
export function rankPlayers(state: SnakeState): SnakeColor[] {
  return state.players
    .map((player) => player.color)
    .sort((a, b) => {
      if (state.winner !== null) {
        if (a === state.winner) return -1;
        if (b === state.winner) return 1;
      }
      return (
        (state.positions[b] ?? 0) - (state.positions[a] ?? 0) ||
        state.ladders[b] - state.ladders[a] ||
        state.snakes[a] - state.snakes[b] ||
        SNAKE_COLORS.indexOf(a) - SNAKE_COLORS.indexOf(b)
      );
    });
}

function nameOf(state: SnakeState, color: SnakeColor): string {
  return (
    state.players.find((player) => player.color === color)?.name ??
    color.charAt(0).toUpperCase() + color.slice(1)
  );
}

/** Human-readable summary of the latest action, using the seats' names. */
export function describeAction(state: SnakeState): string | null {
  const action = state.lastAction;
  if (!action) return null;
  const name = nameOf(state, action.color);
  const nextName = action.next ? nameOf(state, action.next) : null;
  const turnLine = (who: string) => (who === "You" ? "Your turn." : `${who}'s turn.`);

  if (action.kind === "forfeit") {
    return `${name} rolled three 6s in a row — turn forfeited.${nextName ? ` ${turnLine(nextName)}` : ""}`;
  }

  let line: string;
  if (action.skipped) {
    line = `${name} rolled ${action.dice} but needs the exact roll to finish — stays on ${action.from}.`;
  } else if (action.portal?.kind === "ladder") {
    line = `${name} rolled ${action.dice}, climbed a ladder from ${action.portal.from} to ${action.portal.to}!`;
  } else if (action.portal?.kind === "snake") {
    line = `${name} rolled ${action.dice}, slid down a snake from ${action.portal.from} to ${action.portal.to}.`;
  } else {
    line = `${name} rolled ${action.dice} and moved from ${action.from} to ${action.to}.`;
  }

  if (action.won) {
    return `${line} ${name === "You" ? "You win" : `${name} wins`} the game!`;
  }
  if (action.extraTurn) return `${line} Extra roll!`;
  if (nextName) return `${line} ${turnLine(nextName)}`;
  return line;
}

export { SNAKE_FINISH, SNAKE_START };

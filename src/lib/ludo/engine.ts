import {
  LUDO_RING_LENGTH,
  LUDO_SAFE_RING_INDICES,
  LUDO_START_INDEX,
  isSafeProgress,
  ringIndexFor,
} from "./board";
import {
  LUDO_COLORS,
  LUDO_HOME,
  LUDO_HOME_LANE_FIRST,
  LUDO_MAIN_TRACK_LAST,
  LUDO_TOKENS_PER_PLAYER,
  LUDO_YARD,
  type LudoAction,
  type LudoCapture,
  type LudoColor,
  type LudoMove,
  type LudoPlayer,
  type LudoState,
} from "./types";

/**
 * Pure, immutable Ludo rules engine.
 *
 * House rules (the widely played "Ludo King" style):
 *  - A token leaves the yard only on a roll of 6, landing on its start square.
 *  - A token needs the exact roll to reach home (progress 56); overshooting
 *    is not a legal move.
 *  - Landing on an opponent token on an unsafe main-track cell sends every
 *    opponent token on that cell back to its yard. Safe cells (the four start
 *    squares and four star squares) and the private home lanes cannot be
 *    captured. Own tokens may stack anywhere.
 *  - Rolling a 6, capturing, or sending a token home grants another roll.
 *  - Three sixes in a row forfeit the rest of the turn (the third six is
 *    never played).
 *  - The first player to bring all four tokens home wins immediately.
 */

function emptyTokens(): Record<LudoColor, number[]> {
  return {
    red: Array<number>(LUDO_TOKENS_PER_PLAYER).fill(LUDO_YARD),
    green: Array<number>(LUDO_TOKENS_PER_PLAYER).fill(LUDO_YARD),
    yellow: Array<number>(LUDO_TOKENS_PER_PLAYER).fill(LUDO_YARD),
    blue: Array<number>(LUDO_TOKENS_PER_PLAYER).fill(LUDO_YARD),
  };
}

function emptyCounts(): Record<LudoColor, number> {
  return { red: 0, green: 0, yellow: 0, blue: 0 };
}

export interface CreateLudoOptions {
  players: LudoPlayer[];
}

export function createLudoGame({ players }: CreateLudoOptions): LudoState {
  if (players.length < 2 || players.length > LUDO_COLORS.length) {
    throw new Error("Ludo needs between 2 and 4 players.");
  }
  const seen = new Set<LudoColor>();
  for (const player of players) {
    if (seen.has(player.color)) {
      throw new Error(`Duplicate seat colour: ${player.color}.`);
    }
    seen.add(player.color);
  }
  // Clockwise turn order is fixed by the board, regardless of seat order.
  const ordered = [...players].sort(
    (a, b) => LUDO_COLORS.indexOf(a.color) - LUDO_COLORS.indexOf(b.color),
  );
  const first = ordered[0];
  return {
    players: ordered.map((player) => ({ ...player })),
    tokens: emptyTokens(),
    turn: first.color,
    dice: null,
    sixStreak: 0,
    phase: "roll",
    winner: null,
    lastAction: null,
    rolls: 0,
    captures: emptyCounts(),
    moves: 0,
  };
}

/** Next player clockwise in this game's seating. */
export function nextPlayerColor(state: LudoState, color: LudoColor): LudoColor {
  const index = state.players.findIndex((player) => player.color === color);
  if (index < 0) throw new Error(`Colour ${color} is not seated in this game.`);
  return state.players[(index + 1) % state.players.length].color;
}

export function playerFor(state: LudoState, color: LudoColor): LudoPlayer | null {
  return state.players.find((player) => player.color === color) ?? null;
}

/** Opponent tokens that would be captured by `color` landing on `to`. */
export function captureTargets(
  state: LudoState,
  color: LudoColor,
  to: number,
): LudoCapture[] {
  if (to < 0 || to > LUDO_MAIN_TRACK_LAST) return [];
  const ring = ringIndexFor(color, to);
  if (ring === null || LUDO_SAFE_RING_INDICES.has(ring)) return [];

  const captures: LudoCapture[] = [];
  for (const player of state.players) {
    if (player.color === color) continue;
    const tokens = state.tokens[player.color];
    for (let i = 0; i < LUDO_TOKENS_PER_PLAYER; i += 1) {
      const progress = tokens[i];
      if (progress < 0 || progress > LUDO_MAIN_TRACK_LAST) continue;
      if (ringIndexFor(player.color, progress) === ring) {
        captures.push({ color: player.color, tokenIndex: i, progress });
      }
    }
  }
  return captures;
}

function legalMovesForDice(state: LudoState, color: LudoColor, dice: number): LudoMove[] {
  const tokens = state.tokens[color];
  if (!tokens) return [];
  const moves: LudoMove[] = [];
  for (let i = 0; i < LUDO_TOKENS_PER_PLAYER; i += 1) {
    const from = tokens[i];
    let to: number;
    if (from === LUDO_YARD) {
      if (dice !== 6) continue;
      to = 0;
    } else if (from >= LUDO_HOME) {
      continue;
    } else {
      to = from + dice;
      if (to > LUDO_HOME) continue;
    }
    const captures = captureTargets(state, color, to);
    moves.push({
      tokenIndex: i,
      color,
      from,
      to,
      enters: from === LUDO_YARD,
      captures,
      finishes: to === LUDO_HOME,
      safe: to > LUDO_MAIN_TRACK_LAST || isSafeProgress(color, to),
    });
  }
  return moves;
}

/** Legal moves for the player whose turn it is (empty outside the move phase). */
export function getLegalMoves(state: LudoState): LudoMove[] {
  if (state.phase !== "move" || state.dice === null || state.winner !== null) return [];
  return legalMovesForDice(state, state.turn, state.dice);
}

/** Exposed for the bot: moves `color` would have with a given roll. */
export function movesForRoll(state: LudoState, color: LudoColor, dice: number): LudoMove[] {
  return legalMovesForDice(state, color, dice);
}

/** Uniform die roll helper (injectable for deterministic tests). */
export function randomDie(rng: () => number = Math.random): number {
  const value = Math.floor(rng() * 6) + 1;
  return Math.min(6, Math.max(1, value));
}

/**
 * Roll the die for the current player.
 *
 * `value` is an optional fixed roll for tests and replays; the socket server
 * always passes a server-generated value so clients never control the roll.
 */
export function rollDice(state: LudoState, value?: number): LudoState {
  if (state.winner !== null || state.phase === "finished") {
    throw new Error("The game is already over.");
  }
  if (state.phase !== "roll") {
    throw new Error("The current player must move before the next roll.");
  }
  const dice = value ?? randomDie();
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new Error("A die roll must be an integer from 1 to 6.");
  }
  const color = state.turn;
  const rolls = state.rolls + 1;

  // Third consecutive six: the whole turn is forfeited and the die is not played.
  if (dice === 6 && state.sixStreak >= 2) {
    const next = nextPlayerColor(state, color);
    return {
      ...state,
      dice,
      rolls,
      sixStreak: 0,
      phase: "roll",
      turn: next,
      lastAction: { kind: "forfeit", color, dice, next },
    };
  }

  const sixStreak = dice === 6 ? state.sixStreak + 1 : 0;
  const moves = legalMovesForDice(state, color, dice);

  if (moves.length === 0) {
    if (dice === 6) {
      // Nothing to move with a six: the player keeps the turn and rolls again.
      return {
        ...state,
        dice,
        rolls,
        sixStreak,
        phase: "roll",
        lastAction: {
          kind: "no-moves",
          color,
          dice,
          extraTurn: true,
          next: color,
        },
      };
    }
    const next = nextPlayerColor(state, color);
    return {
      ...state,
      dice,
      rolls,
      sixStreak: 0,
      phase: "roll",
      turn: next,
      lastAction: {
        kind: "no-moves",
        color,
        dice,
        extraTurn: false,
        next,
      },
    };
  }

  return {
    ...state,
    dice,
    rolls,
    sixStreak,
    phase: "move",
    lastAction: { kind: "roll", color, dice },
  };
}

/** Apply a legal move by token index. Throws when the move is not legal. */
export function applyMove(state: LudoState, tokenIndex: number): LudoState {
  const moves = getLegalMoves(state);
  const move = moves.find((candidate) => candidate.tokenIndex === tokenIndex);
  if (!move) {
    throw new Error("That move is not legal.");
  }
  const { color } = move;
  const dice = state.dice as number;

  const tokens: Record<LudoColor, number[]> = {
    ...state.tokens,
    [color]: state.tokens[color].map((progress, index) =>
      index === tokenIndex ? move.to : progress,
    ),
  };
  for (const capture of move.captures) {
    tokens[capture.color] = tokens[capture.color].map((progress, index) =>
      index === capture.tokenIndex ? LUDO_YARD : progress,
    );
  }

  const captures: Record<LudoColor, number> = {
    ...state.captures,
    [color]: state.captures[color] + move.captures.length,
  };

  const won = tokens[color].every((progress) => progress === LUDO_HOME);
  const reachedHome = move.to === LUDO_HOME;
  const capturedColors = [...new Set(move.captures.map((capture) => capture.color))];
  const extraTurn = !won && (dice === 6 || move.captures.length > 0 || reachedHome);
  const next = won ? null : extraTurn ? color : nextPlayerColor(state, color);

  const lastAction: LudoAction = {
    kind: "move",
    color,
    dice,
    tokenIndex,
    from: move.from,
    to: move.to,
    enters: move.enters,
    reachedHome,
    captured: capturedColors,
    capturedCount: move.captures.length,
    extraTurn,
    next,
  };

  if (won) {
    return {
      ...state,
      tokens,
      captures,
      phase: "finished",
      winner: color,
      sixStreak: state.sixStreak,
      moves: state.moves + 1,
      lastAction,
    };
  }

  return {
    ...state,
    tokens,
    captures,
    turn: next as LudoColor,
    phase: "roll",
    sixStreak: extraTurn ? state.sixStreak : 0,
    moves: state.moves + 1,
    lastAction,
  };
}

/** Non-throwing variant used by UI layers: returns null for an illegal move. */
export function tryApplyMove(state: LudoState, tokenIndex: number): LudoState | null {
  try {
    return applyMove(state, tokenIndex);
  } catch {
    return null;
  }
}

/** Number of tokens a colour has brought home. */
export function tokensHome(state: LudoState, color: LudoColor): number {
  return state.tokens[color].filter((progress) => progress === LUDO_HOME).length;
}

/** Total progress of a colour's tokens (yard = 0), used for rankings. */
export function totalProgress(state: LudoState, color: LudoColor): number {
  return state.tokens[color].reduce(
    (sum, progress) => sum + Math.max(0, progress + 1),
    0,
  );
}

/**
 * Final standings: the winner first, then whoever got more tokens home,
 * then total progress, then captures. Every active player appears once.
 */
export function rankPlayers(state: LudoState): LudoColor[] {
  return state.players
    .map((player) => player.color)
    .sort((a, b) => {
      if (state.winner !== null) {
        if (a === state.winner) return -1;
        if (b === state.winner) return 1;
      }
      return (
        tokensHome(state, b) - tokensHome(state, a) ||
        totalProgress(state, b) - totalProgress(state, a) ||
        state.captures[b] - state.captures[a] ||
        LUDO_COLORS.indexOf(a) - LUDO_COLORS.indexOf(b)
      );
    });
}

/** Human-readable summary of the latest action, using the seats' names. */
export function describeAction(state: LudoState): string | null {
  const action = state.lastAction;
  if (!action) return null;
  const nameOf = (color: LudoColor): string =>
    state.players.find((player) => player.color === color)?.name ??
    color.charAt(0).toUpperCase() + color.slice(1);
  const name = nameOf(action.color);
  const dice = action.dice ?? state.dice;
  const nextName = action.next ? nameOf(action.next) : null;
  const turnLine = (who: string) =>
    who === "You" ? "Your turn." : `${who}'s turn.`;
  const possessive = (who: string) => (who === "You" ? "your" : `${who}'s`);

  switch (action.kind) {
    case "roll":
      return `${name} rolled a ${dice}.`;
    case "forfeit":
      return `${name} rolled three 6s in a row — turn forfeited.`;
    case "no-moves":
      if (action.extraTurn) {
        return `${name} rolled a ${dice} but had no legal move — roll again.`;
      }
      return `${name} rolled a ${dice} with no legal move.${nextName ? ` ${turnLine(nextName)}` : ""}`;
    case "move": {
      const parts: string[] = [];
      if (action.capturedCount && action.capturedCount > 0) {
        const victims = (action.captured ?? []).map(nameOf);
        const victimPhrase =
          victims.length === 1
            ? `${possessive(victims[0])} token`
            : `${victims.slice(0, -1).join(", ")} and ${possessive(victims[victims.length - 1])} tokens`;
        parts.push(
          `${name} captured ${victimPhrase}${action.capturedCount > 1 && victims.length === 1 ? "s" : ""}!`,
        );
      }
      if (action.reachedHome) {
        parts.push(`${name} brought a token home!`);
      }
      if (action.enters) {
        parts.push(`${name} brought a token out of the yard.`);
      }
      if (parts.length === 0) {
        parts.push(`${name} moved ${dice} step${dice === 1 ? "" : "s"}.`);
      }
      if (state.winner === action.color) {
        parts.push(`${name} wins the game!`);
      } else if (action.extraTurn) {
        parts.push("Extra roll!");
      } else if (nextName) {
        parts.push(turnLine(nextName));
      }
      return parts.join(" ");
    }
    default:
      return null;
  }
}

/** Ring constants re-exported for convenience in UI/testing. */
export { LUDO_RING_LENGTH, LUDO_START_INDEX, LUDO_HOME_LANE_FIRST };

import {
  applyUnoAction,
  getPlayableCardIds,
  nextActivePlayer,
  pickDominantColor,
  unoCardPoints,
} from "./engine";
import {
  UNO_COLORS,
  type UnoAction,
  type UnoBotLevel,
  type UnoCard,
  type UnoColor,
  type UnoState,
} from "./types";

/**
 * UNO bot opponent (D28).
 *
 * Three levels share the same legal-action surface, so a bot can never make
 * an illegal play at any difficulty:
 *  - `easy` picks a random legal card and a random Wild colour, and forgets
 *    to call UNO about three times in ten (taking the automatic penalty).
 *  - `medium` uses a positional heuristic: go out when possible, punish a
 *    next player who is close to winning, keep Wild cards for later and lean
 *    into its strongest colour.
 *  - `hard` looks one action ahead: every legal card (and every colour for a
 *    Wild) is applied to a copy of the state and scored with a positional
 *    evaluation based only on its own hand and public hand counts.
 *
 * Bots return one `UnoAction` at a time. When they need to call UNO first,
 * that is a separate `call-uno` action — the same two-step flow a human uses.
 */

function clampIndex(value: number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(length - 1, Math.max(0, Math.floor(value * length)));
}

function bestColorForHand(hand: readonly UnoCard[], excludedId?: string): UnoColor {
  const remaining = excludedId
    ? hand.filter((card) => card.id !== excludedId)
    : hand;
  return pickDominantColor(remaining);
}

function playableCardsFor(state: UnoState, player: number): UnoCard[] {
  const hand = state.hands[player];
  return getPlayableCardIds(state, player)
    .map((id) => hand.find((card) => card.id === id))
    .filter((card): card is UnoCard => card !== undefined);
}

/** Medium difficulty: static positional score for one playable card. */
function mediumScore(
  state: UnoState,
  player: number,
  card: UnoCard,
): number {
  const hand = state.hands[player];
  const next = nextActivePlayer(state, player, 1);
  const nextCount = state.hands[next].length;
  const activePlayers = state.active.reduce((sum, value) => sum + (value ? 1 : 0), 0);
  let score = 0;

  if (hand.length === 1) score += 1000; // Going out wins immediately.

  switch (card.rank) {
    case "wild_draw_four":
      score += nextCount <= 2 ? 170 : 28;
      break;
    case "draw_two":
      score += nextCount <= 2 ? 155 : 58;
      break;
    case "skip":
      score += nextCount <= 2 ? 150 : 56;
      break;
    case "reverse":
      score += nextCount <= 2 ? (activePlayers === 2 ? 145 : 96) : 40;
      break;
    case "wild":
      score += 22; // Flexible, but the hand needs cards more than Wilds.
      break;
    default: {
      const value = Number(card.rank);
      score += 8 + value * 1.4; // Shed high numbers before low ones.
      break;
    }
  }

  if (card.color !== "wild" && card.color === state.activeColor) {
    score += 26; // Keep playing in the colour the hand already supports.
  }
  return score;
}

/** Hard difficulty: one-step lookahead value from the bot's point of view. */
function evaluateState(state: UnoState, me: number): number {
  if (state.winner !== null) {
    return state.winner === me ? 1_000_000 : -1_000_000;
  }
  const hand = state.hands[me];
  const count = hand.length;
  const points = hand.reduce((sum, card) => sum + unoCardPoints(card), 0);
  const wilds = hand.reduce(
    (sum, card) => sum + (card.color === "wild" ? 1 : 0),
    0,
  );
  const colorMatches =
    state.activeColor === null
      ? 0
      : hand.reduce(
          (sum, card) => sum + (card.color === state.activeColor ? 1 : 0),
          0,
        );

  let score = -count * 260 - points * 0.9 + wilds * 42 + colorMatches * 7;

  const chooser =
    state.phase === "choose-color" && state.pendingColor
      ? state.pendingColor.player
      : null;
  const nextToAct = chooser ?? state.turn;
  if (nextToAct === me) {
    if (count === 1) score += 90;
  } else if (state.active[nextToAct]) {
    const nextCount = state.hands[nextToAct].length;
    if (nextCount === 1) score -= 175;
    else if (nextCount === 2) score -= 34;
  }

  for (let seat = 0; seat < state.players; seat += 1) {
    if (seat === me || seat === nextToAct || !state.active[seat]) continue;
    if (state.hands[seat].length === 1) score -= 42;
  }

  const activePlayers = state.active.reduce(
    (sum, value) => sum + (value ? 1 : 0),
    0,
  );
  score -= (activePlayers - 1) * 18;
  return score;
}

function choosePlay(
  state: UnoState,
  player: number,
  playable: readonly UnoCard[],
  level: UnoBotLevel,
  rng: () => number,
): UnoAction {
  const hand = state.hands[player];

  if (level === "easy") {
    const card = playable[clampIndex(rng(), playable.length)];
    if (card.color === "wild") {
      const color = UNO_COLORS[clampIndex(rng(), UNO_COLORS.length)];
      return { type: "play", player, cardId: card.id, color };
    }
    return { type: "play", player, cardId: card.id };
  }

  if (level === "medium") {
    let best = playable[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const card of playable) {
      const score = mediumScore(state, player, card) + (card.id === best.id ? 0 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = card;
      }
    }
    if (best.color === "wild") {
      return {
        type: "play",
        player,
        cardId: best.id,
        color: bestColorForHand(hand, best.id),
      };
    }
    return { type: "play", player, cardId: best.id };
  }

  // Hard: evaluate every legal card; Wild cards are evaluated for all colours.
  let bestAction: UnoAction | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const card of playable) {
    if (card.color === "wild") {
      for (const color of UNO_COLORS) {
        try {
          const next = applyUnoAction(state, {
            type: "play",
            player,
            cardId: card.id,
            color,
          });
          const score = evaluateState(next, player);
          if (score > bestScore) {
            bestScore = score;
            bestAction = { type: "play", player, cardId: card.id, color };
          }
        } catch {
          // The engine never produces an illegal play from `playable`, but a
          // defensive skip keeps a bot from stalling if state is unexpected.
        }
      }
    } else {
      try {
        const next = applyUnoAction(state, {
          type: "play",
          player,
          cardId: card.id,
        });
        const score = evaluateState(next, player);
        if (score > bestScore) {
          bestScore = score;
          bestAction = { type: "play", player, cardId: card.id };
        }
      } catch {
        // See above.
      }
    }
  }

  if (bestAction) return bestAction;
  // Fallback: first playable card (never expected to be needed).
  return { type: "play", player, cardId: playable[0].id };
}

/**
 * Pick the bot's next action. Returns an action for the current seat (or the
 * seat that must choose a Wild colour). Throws when the game is already over.
 */
export function chooseBotAction(
  state: UnoState,
  level: UnoBotLevel,
  rng: () => number = Math.random,
): UnoAction {
  if (state.phase === "finished" || state.winner !== null) {
    throw new Error("The game is already over.");
  }

  if (state.phase === "choose-color" && state.pendingColor) {
    const player = state.pendingColor.player;
    const hand = state.hands[player];
    const color =
      level === "easy"
        ? UNO_COLORS[clampIndex(rng(), UNO_COLORS.length)]
        : bestColorForHand(hand);
    return { type: "choose-color", player, color };
  }

  const player = state.turn;
  const hand = state.hands[player];

  if (state.phase === "drawn") {
    const drawn = state.drawnCardId
      ? hand.find((card) => card.id === state.drawnCardId)
      : undefined;
    if (!drawn) return { type: "pass", player };
    if (hand.length === 2 && !state.unoCalled) {
      const callsUno = level === "easy" ? rng() < 0.72 : true;
      if (callsUno) return { type: "call-uno", player };
    }
    return choosePlay(state, player, [drawn], level, rng);
  }

  const playable = playableCardsFor(state, player);
  if (playable.length === 0) return { type: "draw", player };

  if (hand.length === 2 && !state.unoCalled) {
    const callsUno = level === "easy" ? rng() < 0.72 : true;
    if (callsUno) return { type: "call-uno", player };
  }

  return choosePlay(state, player, playable, level, rng);
}

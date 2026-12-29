import {
  LUDO_RING_LENGTH,
  LUDO_SAFE_RING_INDICES,
  ringIndexFor,
} from "./board";
import { getLegalMoves, movesForRoll } from "./engine";
import {
  LUDO_MAIN_TRACK_LAST,
  LUDO_TOKENS_PER_PLAYER,
  LUDO_YARD,
  type LudoBotLevel,
  type LudoColor,
  type LudoMove,
  type LudoState,
} from "./types";

/**
 * Ludo bot opponent.
 *
 * Three levels share one positional scoring function:
 *  - `easy` mostly plays at random, but still notices captures and finishing.
 *  - `medium` weighs captures, safe squares, home-lane progress and the
 *    expected risk of leaving a token within one die roll of an opponent.
 *  - `hard` additionally values future capture chances (attack potential)
 *    and penalises exposed tokens a little more.
 *
 * The bot only chooses among the moves the engine reports as legal, so it can
 * never produce an illegal move on any difficulty.
 */

/** Intrinsic worth of a token at a progress value (higher = more valuable). */
function tokenWorth(progress: number): number {
  if (progress <= LUDO_YARD) return 10;
  return 12 + progress * 0.45;
}

/**
 * Expected loss from an opponent capturing a token of `color` sitting on
 * `progress` (unsafe main-track cells only), assuming each opponent token can
 * move on the next roll with probability 1/6 per die face.
 */
export function captureRisk(state: LudoState, color: LudoColor, progress: number): number {
  if (progress < 0 || progress > LUDO_MAIN_TRACK_LAST) return 0;
  const ring = ringIndexFor(color, progress);
  if (ring === null || LUDO_SAFE_RING_INDICES.has(ring)) return 0;

  let risk = 0;
  for (const player of state.players) {
    if (player.color === color) continue;
    const tokens = state.tokens[player.color];
    for (let i = 0; i < LUDO_TOKENS_PER_PLAYER; i += 1) {
      const opponent = tokens[i];
      if (opponent < 0 || opponent > LUDO_MAIN_TRACK_LAST) continue;
      const opponentRing = ringIndexFor(player.color, opponent);
      if (opponentRing === null) continue;
      const gap = (ring - opponentRing + LUDO_RING_LENGTH) % LUDO_RING_LENGTH;
      if (gap >= 1 && gap <= 6) {
        // Opponent may need to leave a safe cell / move their own token, but
        // one of six rolls landing exactly on `gap` captures us.
        risk += (tokenWorth(progress) + 14) / 6;
      }
    }
  }
  return risk;
}

function ringRiskForRing(ring: number, state: LudoState, color: LudoColor): number {
  if (LUDO_SAFE_RING_INDICES.has(ring)) return 0;
  let risk = 0;
  for (const player of state.players) {
    if (player.color === color) continue;
    const tokens = state.tokens[player.color];
    for (let i = 0; i < LUDO_TOKENS_PER_PLAYER; i += 1) {
      const opponent = tokens[i];
      if (opponent < 0 || opponent > LUDO_MAIN_TRACK_LAST) continue;
      const opponentRing = ringIndexFor(player.color, opponent);
      if (opponentRing === null) continue;
      const gap = (ring - opponentRing + LUDO_RING_LENGTH) % LUDO_RING_LENGTH;
      if (gap >= 1 && gap <= 6) risk += 1 / 6;
    }
  }
  return risk;
}

/** Expected captures available to `color` with its next roll. */
export function attackPotential(state: LudoState, color: LudoColor): number {
  let potential = 0;
  for (const player of state.players) {
    if (player.color === color) continue;
    const victims = state.tokens[player.color];
    for (let v = 0; v < LUDO_TOKENS_PER_PLAYER; v += 1) {
      const progress = victims[v];
      if (progress < 0 || progress > LUDO_MAIN_TRACK_LAST) continue;
      const ring = ringIndexFor(player.color, progress);
      if (ring === null || LUDO_SAFE_RING_INDICES.has(ring)) continue;
      const reward = tokenWorth(progress) + 16;
      for (let i = 0; i < LUDO_TOKENS_PER_PLAYER; i += 1) {
        const own = state.tokens[color][i];
        if (own < 0 || own > LUDO_MAIN_TRACK_LAST) continue;
        const ownRing = ringIndexFor(color, own);
        if (ownRing === null) continue;
        const gap = (ring - ownRing + LUDO_RING_LENGTH) % LUDO_RING_LENGTH;
        if (gap >= 1 && gap <= 6) potential += reward / 6;
      }
    }
  }
  return potential;
}

/** Tokens after a candidate move (captures applied), for lookahead scoring. */
function projectTokens(state: LudoState, move: LudoMove): Record<LudoColor, number[]> {
  const tokens: Record<LudoColor, number[]> = {
    red: [...state.tokens.red],
    green: [...state.tokens.green],
    yellow: [...state.tokens.yellow],
    blue: [...state.tokens.blue],
  };
  tokens[move.color][move.tokenIndex] = move.to;
  for (const capture of move.captures) {
    tokens[capture.color][capture.tokenIndex] = LUDO_YARD;
  }
  return tokens;
}

/** Expected capture value the opponent can get on their immediate next roll. */
function worstIncomingCapture(
  state: LudoState,
  tokens: Record<LudoColor, number[]>,
  color: LudoColor,
): number {
  const after: LudoState = { ...state, tokens };
  let worst = 0;
  for (const player of state.players) {
    if (player.color === color) continue;
    // What would this opponent's best one-roll capture be worth?
    let expected = 0;
    for (let die = 1; die <= 6; die += 1) {
      const replies = movesForRoll(after, player.color, die);
      let best = 0;
      for (const reply of replies) {
        if (reply.captures.length === 0) continue;
        // Only count captures of the mover's tokens.
        const ownCaptures = reply.captures.filter((c) => c.color === color);
        if (ownCaptures.length === 0) continue;
        let gain = 0;
        for (const capture of ownCaptures) {
          gain += tokenWorth(capture.progress) + 14;
        }
        best = Math.max(best, gain);
      }
      expected += best / 6;
    }
    worst = Math.max(worst, expected);
  }
  return worst;
}

function scoreMove(
  state: LudoState,
  move: LudoMove,
  level: LudoBotLevel,
  rng: () => number,
): number {
  if (level === "easy") {
    let score = rng() * 36;
    if (move.captures.length > 0) score += 48 + 6 * move.captures.length;
    if (move.finishes) score += 55;
    else if (move.to >= 51) score += 12;
    if (move.enters) score += 10;
    score += move.to * 0.2;
    return score;
  }

  const aggressive = level === "hard" ? 1.25 : 1;
  let score = 0;

  // Raw advancement.
  if (move.enters) {
    score += 30;
    const waiting = state.tokens[move.color].filter((p) => p === LUDO_YARD).length;
    score += Math.min(2, waiting) * 3;
  } else {
    score += (move.to - move.from) * 0.85;
  }

  // Captures: immediate material swing plus denying the opponent a runner.
  if (move.captures.length > 0) {
    for (const capture of move.captures) {
      score += (64 + tokenWorth(capture.progress)) * aggressive;
    }
  }

  // Home lane and home are valuable and safe.
  if (move.finishes) {
    score += 86;
  } else if (move.to >= 51) {
    score += 22 + (move.to - 50) * 2.5;
  }

  // Destination danger (main track only).
  if (move.to <= LUDO_MAIN_TRACK_LAST) {
    const ring = ringIndexFor(move.color, move.to);
    if (ring !== null && LUDO_SAFE_RING_INDICES.has(ring)) {
      score += 17;
    } else if (ring !== null) {
      const risk = ringRiskForRing(ring, state, move.color);
      score -= risk * (tokenWorth(move.to) + 14) * (level === "hard" ? 1.35 : 1.05);
    }
  }

  // Future capture chances.
  const tokensAfter = projectTokens(state, move);
  const afterState: LudoState = { ...state, tokens: tokensAfter };
  score += attackPotential(afterState, move.color) * (level === "hard" ? 0.6 : 0.2);

  if (level === "hard") {
    // Look one roll ahead: how much can an opponent capture from us?
    score -= worstIncomingCapture(state, tokensAfter, move.color) * 0.55;
    // Prefer moving the token that is closest to home when otherwise equal.
    score += move.to * 0.05;
  }

  return score;
}

/**
 * Pick a legal token index for the player to move. Falls back to the first
 * legal move if anything unexpected happens; never returns an illegal index.
 */
export function chooseBotMove(
  state: LudoState,
  level: LudoBotLevel = "medium",
  rng: () => number = Math.random,
): number {
  const moves = getLegalMoves(state);
  if (moves.length === 0) {
    throw new Error("The bot has no legal move to choose.");
  }
  if (moves.length === 1) return moves[0].tokenIndex;

  // Easy bots sometimes just pick any legal move.
  if (level === "easy" && rng() < 0.3) {
    const pick = Math.min(moves.length - 1, Math.floor(rng() * moves.length));
    return moves[pick].tokenIndex;
  }

  let best = moves[0];
  let bestScore = -Infinity;
  for (const move of moves) {
    const score = scoreMove(state, move, level, rng);
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best.tokenIndex;
}

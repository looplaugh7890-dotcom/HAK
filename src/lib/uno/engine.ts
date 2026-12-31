import {
  UNO_COLORS,
  UNO_COLOR_LABELS,
  UNO_DECK_SIZE,
  UNO_DEFAULT_SEED,
  UNO_HAND_SIZE,
  UNO_MAX_PLAYERS,
  UNO_MIN_PLAYERS,
  type CreateUnoOptions,
  type PublicUnoState,
  type UnoAction,
  type UnoCard,
  type UnoColor,
  type UnoLastAction,
  type UnoRank,
  type UnoState,
  type UnoWinReason,
} from "./types";

/**
 * Pure, immutable UNO engine (D28).
 *
 * House rules implemented exactly as the table enforces them:
 *  - Standard 108-card deck, 7 cards each, 2–10 players. Player 0 starts.
 *  - Match the top card by colour or rank (number, Skip, Reverse or Draw Two).
 *    Wild cards match anything.
 *  - Skip skips the next active player. Reverse flips direction; with two
 *    active players it acts as Skip. Draw Two makes the next active player
 *    draw two and lose their turn. Wild Draw Four does the same with four
 *    cards — but only when the player holds no card of the current colour.
 *  - No stacking: a Draw Two / Wild Draw Four is answered by drawing and
 *    losing the turn, never by another card.
 *  - If you cannot or choose not to play, draw one card. If it is playable you
 *    may play that card or pass; otherwise your turn ends automatically.
 *  - Call UNO before playing your second-to-last card. If you forget, you
 *    automatically draw two. Calling UNO never protects a player who then
 *    draws or passes instead.
 *  - First to empty their hand wins. Resigning removes a player from the
 *    round (their hand returns to the draw pile); the last active player
 *    wins. There are no draws.
 *  - The first card is applied by its own rule: Wild is chosen by the first
 *    player who then plays; Skip skips the first player; Reverse sends play
 *    the other way; Draw Two makes the first player draw two and lose their
 *    turn; Wild Draw Four is shuffled back and redrawn.
 *
 * Every action clones the state before mutating it, so callers can freeze
 * the input and replay actions deterministically. Hidden information (full
 * hands, draw pile order, PRNG state) is stripped by `publicUnoState`.
 */

export const UNO_RANK_LABELS: Record<UnoRank, string> = {
  "0": "0",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
  skip: "Skip",
  reverse: "Reverse",
  draw_two: "Draw Two",
  wild: "Wild",
  wild_draw_four: "Wild Draw Four",
};

export class UnoRuleError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "UnoRuleError";
    this.code = code;
  }
}

function fail(code: string, message: string): never {
  throw new UnoRuleError(code, message);
}

/* -------------------------------------------------------------------------
 * Deck, shuffle and random numbers
 * ------------------------------------------------------------------------- */

/** Build the standard 108-card deck in a fixed order with unique ids. */
export function createUnoDeck(): UnoCard[] {
  const deck: UnoCard[] = [];
  for (const color of UNO_COLORS) {
    deck.push({ id: `${color}-0-a`, color, rank: "0" });
    for (let value = 1; value <= 9; value += 1) {
      const rank = String(value) as UnoRank;
      deck.push({ id: `${color}-${rank}-a`, color, rank });
      deck.push({ id: `${color}-${rank}-b`, color, rank });
    }
    for (const rank of ["skip", "reverse", "draw_two"] as const) {
      deck.push({ id: `${color}-${rank}-a`, color, rank });
      deck.push({ id: `${color}-${rank}-b`, color, rank });
    }
  }
  for (let copy = 0; copy < 4; copy += 1) {
    const suffix = String.fromCharCode(97 + copy);
    deck.push({ id: `wild-${suffix}`, color: "wild", rank: "wild" });
    deck.push({
      id: `wild_draw_four-${suffix}`,
      color: "wild",
      rank: "wild_draw_four",
    });
  }
  return deck;
}

/** One step of a deterministic mulberry32 generator. */
function nextRandom(rngState: number): { value: number; state: number } {
  const state = (rngState + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state };
}

/** Fisher–Yates shuffle returning a fresh array and the advanced PRNG state. */
export function shuffleUno<T>(
  items: readonly T[],
  rngState: number,
): { items: T[]; rngState: number } {
  const out = [...items];
  let state = rngState >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    const random = nextRandom(state);
    state = random.state;
    const j = Math.floor(random.value * (i + 1));
    const swap = out[i];
    out[i] = out[j];
    out[j] = swap;
  }
  return { items: out, rngState: state };
}

/* -------------------------------------------------------------------------
 * Card helpers
 * ------------------------------------------------------------------------- */

export function unoRankLabel(rank: UnoRank): string {
  return UNO_RANK_LABELS[rank];
}

/** Human-readable card name, e.g. "Red 7", "Green Skip", "Wild". */
export function unoCardLabel(card: UnoCard): string {
  const rank = UNO_RANK_LABELS[card.rank];
  return card.color === "wild"
    ? rank
    : `${UNO_COLOR_LABELS[card.color]} ${rank}`;
}

/** Classic UNO scoring value for a card left in hand. */
export function unoCardPoints(card: UnoCard): number {
  if (card.rank === "wild" || card.rank === "wild_draw_four") return 50;
  if (card.rank === "skip" || card.rank === "reverse" || card.rank === "draw_two") {
    return 20;
  }
  return Number(card.rank);
}

function topCard(state: UnoState): UnoCard {
  const card = state.discard[state.discard.length - 1];
  if (!card) fail("CorruptState", "The discard pile is empty.");
  return card;
}

function activeCount(state: UnoState): number {
  return state.active.reduce((count, value) => count + (value ? 1 : 0), 0);
}

/**
 * A card is playable against the current colour, the top card's rank, or by
 * being a Wild. Wild Draw Four is legal only when the hand holds no card of
 * the current colour.
 */
export function isCardPlayable(
  card: UnoCard,
  top: UnoCard | null,
  activeColor: UnoColor | null,
  hand: readonly UnoCard[],
): boolean {
  if (card.rank === "wild") return true;
  if (card.rank === "wild_draw_four") {
    if (activeColor === null) return true;
    return !hand.some(
      (candidate) =>
        candidate.color !== "wild" &&
        candidate.color === activeColor &&
        candidate.id !== card.id,
    );
  }
  if (card.color !== "wild" && card.color === activeColor) return true;
  if (top && card.rank === top.rank) return true;
  return false;
}

/** The dominant colour in a hand (ties resolved in UNO_COLORS order). */
export function pickDominantColor(hand: readonly UnoCard[]): UnoColor {
  const counts: Record<UnoColor, number> = {
    red: 0,
    yellow: 0,
    green: 0,
    blue: 0,
  };
  for (const card of hand) {
    if (card.color !== "wild") counts[card.color] += 1;
  }
  let best: UnoColor = UNO_COLORS[0];
  for (const color of UNO_COLORS) {
    if (counts[color] > counts[best]) best = color;
  }
  return best;
}

/* -------------------------------------------------------------------------
 * State copies and turn order
 * ------------------------------------------------------------------------- */

function cloneLastAction(action: UnoLastAction | null): UnoLastAction | null {
  if (!action) return null;
  switch (action.type) {
    case "play":
      return { ...action, card: { ...action.card } };
    case "start":
      return { ...action, firstCard: { ...action.firstCard } };
    default:
      return { ...action };
  }
}

function cloneState(state: UnoState): UnoState {
  return {
    ...state,
    hands: state.hands.map((hand) => hand.map((card) => ({ ...card }))),
    drawPile: state.drawPile.map((card) => ({ ...card })),
    discard: state.discard.map((card) => ({ ...card })),
    active: [...state.active],
    pendingColor: state.pendingColor ? { ...state.pendingColor } : null,
    lastAction: cloneLastAction(state.lastAction),
  };
}

/**
 * Walk `steps` active seats from `from` in the state's direction (skipping
 * inactive seats and `from` itself). With two active players, `steps = 2`
 * therefore returns to `from` — which is exactly what Skip, Reverse and a
 * resolved Draw Two should do.
 */
export function nextActivePlayer(
  state: Pick<UnoState, "active" | "direction">,
  from: number,
  steps = 1,
): number {
  const total = state.active.length;
  if (total === 0) return 0;
  let index = from;
  let remaining = Math.max(1, steps);
  let guard = 0;
  const limit = total * (remaining + 2) + 8;
  while (remaining > 0 && guard < limit) {
    index = (index + state.direction + total) % total;
    if (state.active[index]) remaining -= 1;
    guard += 1;
  }
  return index;
}

function drawInto(
  state: UnoState,
  player: number,
  count: number,
): UnoCard[] {
  const drawn: UnoCard[] = [];
  for (let i = 0; i < count; i += 1) {
    if (state.drawPile.length === 0) {
      if (state.discard.length <= 1) break;
      const top = state.discard[state.discard.length - 1];
      const recycled = state.discard.slice(0, -1);
      const shuffled = shuffleUno(recycled, state.rngState);
      state.drawPile = shuffled.items;
      state.rngState = shuffled.rngState;
      state.discard = [{ ...top }];
    }
    const card = state.drawPile.pop();
    if (!card) break;
    state.hands[player].push(card);
    drawn.push(card);
  }
  return drawn;
}

function finishState(
  state: UnoState,
  winner: number,
  reason: UnoWinReason,
): void {
  state.phase = "finished";
  state.winner = winner;
  state.winReason = reason;
  state.pendingColor = null;
  state.drawnCardId = null;
  state.unoCalled = false;
}

/* -------------------------------------------------------------------------
 * Creation
 * ------------------------------------------------------------------------- */

export function createUnoGame(options: CreateUnoOptions): UnoState {
  const { players } = options;
  if (
    !Number.isInteger(players) ||
    players < UNO_MIN_PLAYERS ||
    players > UNO_MAX_PLAYERS
  ) {
    fail(
      "InvalidPlayers",
      `UNO needs between ${UNO_MIN_PLAYERS} and ${UNO_MAX_PLAYERS} players.`,
    );
  }
  let rngState = (options.seed ?? UNO_DEFAULT_SEED) >>> 0;
  const firstShuffle = shuffleUno(createUnoDeck(), rngState);
  rngState = firstShuffle.rngState;
  let drawPile = firstShuffle.items;

  const hands: UnoCard[][] = Array.from({ length: players }, () => []);
  for (let round = 0; round < UNO_HAND_SIZE; round += 1) {
    for (let player = 0; player < players; player += 1) {
      const card = drawPile.pop();
      if (!card) fail("CorruptState", "The deck ran out while dealing.");
      hands[player].push(card);
    }
  }

  let first = drawPile.pop();
  if (!first) fail("CorruptState", "The deck has no starting card.");
  // Official rule: an initial Wild Draw Four is returned and the next card
  // is turned over instead.
  let guard = 0;
  while (first.rank === "wild_draw_four" && guard < 64) {
    drawPile.push(first);
    const reshuffled = shuffleUno(drawPile, rngState);
    drawPile = reshuffled.items;
    rngState = reshuffled.rngState;
    const next = drawPile.pop();
    if (!next) fail("CorruptState", "The deck ran out while redrawing.");
    first = next;
    guard += 1;
  }

  const state: UnoState = {
    players,
    hands,
    drawPile,
    discard: [first],
    activeColor: first.color === "wild" ? null : first.color,
    turn: 0,
    direction: 1,
    phase: "play",
    pendingColor: null,
    drawnCardId: null,
    unoCalled: false,
    active: Array.from({ length: players }, () => true),
    winner: null,
    winReason: null,
    lastAction: { type: "start", firstCard: { ...first } },
    actionSeq: 0,
    rngState,
  };

  // The first card's own rule applies.
  if (first.rank === "wild") {
    state.phase = "choose-color";
    state.pendingColor = {
      player: 0,
      cardType: "wild",
      fromPlay: false,
    };
    state.activeColor = null;
  } else if (first.rank === "skip") {
    state.turn = nextActivePlayer(state, 0, 1);
  } else if (first.rank === "reverse") {
    state.direction = -1;
    state.turn = nextActivePlayer(state, 0, 1);
  } else if (first.rank === "draw_two") {
    drawInto(state, 0, 2);
    state.turn = nextActivePlayer(state, 0, 1);
  }

  return state;
}

/* -------------------------------------------------------------------------
 * Actions
 * ------------------------------------------------------------------------- */

function applyColorEffect(
  state: UnoState,
  player: number,
  rank: UnoRank,
): { target: number | null; drew: number } {
  switch (rank) {
    case "skip":
      state.turn = nextActivePlayer(state, player, 2);
      return { target: null, drew: 0 };
    case "reverse": {
      state.direction = state.direction === 1 ? -1 : 1;
      const steps = activeCount(state) === 2 ? 2 : 1;
      state.turn = nextActivePlayer(state, player, steps);
      return { target: null, drew: 0 };
    }
    case "draw_two": {
      const target = nextActivePlayer(state, player, 1);
      const drew = drawInto(state, target, 2).length;
      state.turn = nextActivePlayer(state, player, 2);
      return { target, drew };
    }
    default:
      state.turn = nextActivePlayer(state, player, 1);
      return { target: null, drew: 0 };
  }
}

function applyWildEffect(
  state: UnoState,
  player: number,
  cardType: "wild" | "wild_draw_four",
  color: UnoColor,
): { target: number | null; drew: number } {
  state.activeColor = color;
  if (cardType === "wild_draw_four") {
    const target = nextActivePlayer(state, player, 1);
    const drew = drawInto(state, target, 4).length;
    state.turn = nextActivePlayer(state, player, 2);
    return { target, drew };
  }
  state.turn = nextActivePlayer(state, player, 1);
  return { target: null, drew: 0 };
}

/**
 * Resolve a pending wild choice without finishing the game or advancing the
 * action counter. Returns the public draw-two/draw-four effect summary.
 */
function resolveColorChoice(
  state: UnoState,
  color: UnoColor,
): { target: number | null; drew: number } {
  const pending = state.pendingColor;
  if (!pending) return { target: null, drew: 0 };
  state.pendingColor = null;
  state.phase = "play";
  if (!pending.fromPlay) {
    // Initial Wild: the first player names the colour and then plays.
    state.activeColor = color;
    return { target: null, drew: 0 };
  }
  return applyWildEffect(state, pending.player, pending.cardType, color);
}

function applyPlay(
  state: UnoState,
  player: number,
  cardId: string,
  chosenColor: UnoColor | undefined,
): void {
  if (state.phase === "drawn" && state.drawnCardId !== cardId) {
    fail(
      "MustPlayDrawn",
      "After drawing you may only play the card you drew, or pass.",
    );
  }
  const hand = state.hands[player];
  const index = hand.findIndex((card) => card.id === cardId);
  if (index < 0) fail("NotInHand", "That card is not in your hand.");
  const card = hand[index];
  const top = topCard(state);
  if (!isCardPlayable(card, top, state.activeColor, hand)) {
    if (card.rank === "wild_draw_four") {
      fail(
        "IllegalWildDrawFour",
        "Wild Draw Four can only be played when you hold no card of the current colour.",
      );
    }
    fail(
      "IllegalPlay",
      `${unoCardLabel(card)} cannot be played on ${unoCardLabel(top)}.`,
    );
  }

  const isWild = card.color === "wild";
  let declaredColor: UnoColor | null = null;
  if (isWild && chosenColor !== undefined && chosenColor !== null) {
    if (!UNO_COLORS.includes(chosenColor)) {
      fail("InvalidColor", "Choose red, yellow, green or blue.");
    }
    declaredColor = chosenColor;
  }

  const hadCalledUno = state.unoCalled;
  hand.splice(index, 1);
  state.discard.push(card);
  state.drawnCardId = null;
  state.unoCalled = false;

  const droppedToOne = hand.length === 1;
  let penalty = 0;
  if (droppedToOne && !hadCalledUno) {
    // Automatic missed-UNO penalty: the moment a player drops to one card
    // without calling UNO, they draw two.
    penalty = drawInto(state, player, 2).length;
  }
  const calledUno = droppedToOne && hadCalledUno;
  const emptiedHand = hand.length === 0;

  if (!isWild) {
    state.activeColor = card.color as UnoColor;
    state.phase = "play";
    const effect = applyColorEffect(state, player, card.rank);
    if (emptiedHand) finishState(state, player, "empty-hand");
    state.lastAction = {
      type: "play",
      player,
      card: { ...card },
      color: null,
      calledUno,
      penalty,
      target: effect.target,
      effectDraw: effect.drew,
    };
  } else if (declaredColor) {
    state.phase = "play";
    const effect = applyWildEffect(
      state,
      player,
      card.rank === "wild_draw_four" ? "wild_draw_four" : "wild",
      declaredColor,
    );
    if (emptiedHand) finishState(state, player, "empty-hand");
    state.lastAction = {
      type: "play",
      player,
      card: { ...card },
      color: declaredColor,
      calledUno,
      penalty,
      target: effect.target,
      effectDraw: effect.drew,
    };
  } else {
    // The colour is chosen in a second step. The turn stays with this player
    // until the choice resolves the card.
    state.phase = "choose-color";
    state.activeColor = null;
    state.pendingColor = {
      player,
      cardType: card.rank === "wild_draw_four" ? "wild_draw_four" : "wild",
      fromPlay: true,
    };
    state.lastAction = {
      type: "play",
      player,
      card: { ...card },
      color: null,
      calledUno,
      penalty,
      target: null,
      effectDraw: 0,
    };
  }
  state.actionSeq += 1;
}

function applyChooseColor(state: UnoState, player: number, color: UnoColor) {
  const pending = state.pendingColor;
  if (state.phase !== "choose-color" || !pending) {
    fail("NoColorChoice", "No wild colour is waiting to be chosen.");
  }
  if (pending.player !== player || state.turn !== player) {
    fail("NotChoosingColor", "Only the player who played the Wild chooses its colour.");
  }
  if (!UNO_COLORS.includes(color)) {
    fail("InvalidColor", "Choose red, yellow, green or blue.");
  }

  const initial = !pending.fromPlay;
  const cardType = pending.cardType;
  // resolveColorChoice clears pendingColor, so remember the chooser first.
  const effect = resolveColorChoice(state, color);
  if (state.hands[player].length === 0) {
    finishState(state, player, "empty-hand");
  }
  state.lastAction = {
    type: "choose-color",
    player,
    color,
    cardType,
    initial,
    target: effect.target,
    drew: effect.drew,
  };
  state.actionSeq += 1;
}

function applyDraw(state: UnoState, player: number): void {
  if (state.phase === "drawn") {
    fail("MustPlayDrawn", "Play the drawn card or pass.");
  }
  state.unoCalled = false;
  const drawn = drawInto(state, player, 1);
  const card = drawn[0] ?? null;
  const playable = card
    ? isCardPlayable(card, topCard(state), state.activeColor, state.hands[player])
    : false;
  if (card && playable) {
    state.phase = "drawn";
    state.drawnCardId = card.id;
  } else {
    state.phase = "play";
    state.drawnCardId = null;
    state.turn = nextActivePlayer(state, player, 1);
  }
  state.lastAction = {
    type: "draw",
    player,
    count: drawn.length,
    playable,
  };
  state.actionSeq += 1;
}

function applyPass(state: UnoState, player: number): void {
  if (state.phase !== "drawn" || !state.drawnCardId) {
    fail("NothingToPass", "You can only pass after drawing a playable card.");
  }
  state.phase = "play";
  state.drawnCardId = null;
  state.unoCalled = false;
  state.turn = nextActivePlayer(state, player, 1);
  state.lastAction = { type: "pass", player };
  state.actionSeq += 1;
}

function applyCallUno(state: UnoState, player: number): void {
  if (state.phase !== "play" && state.phase !== "drawn") {
    fail("CannotCallUno", "Call UNO just before playing your second-to-last card.");
  }
  if (state.unoCalled) {
    fail("AlreadyCalled", "You already called UNO this turn.");
  }
  if (state.hands[player].length !== 2) {
    fail(
      "CannotCallUno",
      "Call UNO when you hold exactly two cards, just before playing your second-to-last card.",
    );
  }
  state.unoCalled = true;
  state.lastAction = { type: "call-uno", player };
  state.actionSeq += 1;
}

function applyResign(state: UnoState, player: number): UnoState {
  const draft = state;
  // If this player is in the middle of choosing a wild colour, resolve that
  // choice first so the game never stalls on an unresolved card effect.
  if (draft.phase === "choose-color" && draft.pendingColor?.player === player) {
    const color = pickDominantColor(draft.hands[player]);
    const cardType = draft.pendingColor.cardType;
    const initial = !draft.pendingColor.fromPlay;
    const effect = resolveColorChoice(draft, color);
    if (draft.hands[player].length === 0) {
      // The player emptied their hand with the wild; they win instead.
      finishState(draft, player, "empty-hand");
      draft.lastAction = {
        type: "choose-color",
        player,
        color,
        cardType,
        initial,
        target: effect.target,
        drew: effect.drew,
      };
      draft.actionSeq += 1;
      return draft;
    }
  }

  const returned = draft.hands[player];
  draft.hands[player] = [];
  if (returned.length > 0) {
    draft.drawPile.push(...returned);
    const shuffled = shuffleUno(draft.drawPile, draft.rngState);
    draft.drawPile = shuffled.items;
    draft.rngState = shuffled.rngState;
  }
  draft.active[player] = false;

  const remaining = activeCount(draft);
  if (remaining <= 1) {
    const winner = draft.active.findIndex(Boolean);
    finishState(draft, winner, "last-active");
    draft.turn = winner;
    draft.lastAction = { type: "resign", player };
    draft.actionSeq += 1;
    return draft;
  }

  if (draft.turn === player) {
    // Only the player whose turn it is owns the per-turn flags. Another
    // player resigning mid-draw must not clear the active player's drawn card.
    draft.unoCalled = false;
    draft.drawnCardId = null;
    draft.pendingColor = null;
    draft.phase = "play";
    draft.turn = nextActivePlayer(draft, player, 1);
  }
  draft.lastAction = { type: "resign", player };
  draft.actionSeq += 1;
  return draft;
}

/**
 * Apply one action and return the next state. The input is never mutated.
 * Throws `UnoRuleError` with a stable `code` when the action is illegal.
 */
export function applyUnoAction(state: UnoState, action: UnoAction): UnoState {
  if (state.phase === "finished") {
    fail("Finished", "The game is already over.");
  }
  if (
    !Number.isInteger(action.player) ||
    action.player < 0 ||
    action.player >= state.players
  ) {
    fail("InvalidPlayer", "That player seat does not exist.");
  }
  if (!state.active[action.player]) {
    fail("Eliminated", "You have already left this game.");
  }

  const draft = cloneState(state);
  const player = action.player;

  if (action.type === "resign") {
    return applyResign(draft, player);
  }
  if (action.type === "choose-color") {
    applyChooseColor(draft, player, action.color);
    return draft;
  }
  if (draft.phase === "choose-color") {
    fail("ChooseColor", "Choose a colour for the Wild card first.");
  }
  if (draft.turn !== player) {
    fail("NotYourTurn", "It is not your turn.");
  }

  switch (action.type) {
    case "play":
      applyPlay(draft, player, action.cardId, action.color);
      return draft;
    case "draw":
      applyDraw(draft, player);
      return draft;
    case "pass":
      applyPass(draft, player);
      return draft;
    case "call-uno":
      applyCallUno(draft, player);
      return draft;
    default:
      fail("InvalidAction", "Unknown UNO action.");
  }
}

/** Convenience wrapper: legal actions return the next state, illegal ones null. */
export function tryApplyUnoAction(
  state: UnoState,
  action: UnoAction,
): UnoState | null {
  try {
    return applyUnoAction(state, action);
  } catch (error) {
    if (error instanceof UnoRuleError) return null;
    throw error;
  }
}

/* -------------------------------------------------------------------------
 * Legal-card helpers and public redaction
 * ------------------------------------------------------------------------- */

/** Cards the given player (default: side to move) may legally play now. */
export function getPlayableCardIds(state: UnoState, player?: number): string[] {
  const seat = player ?? state.turn;
  if (state.phase === "finished" || state.phase === "choose-color") return [];
  if (!state.active[seat] || seat !== state.turn) return [];
  const hand = state.hands[seat];
  const top = topCard(state);
  if (state.phase === "drawn") {
    if (!state.drawnCardId) return [];
    const drawn = hand.find((card) => card.id === state.drawnCardId);
    return drawn && isCardPlayable(drawn, top, state.activeColor, hand)
      ? [drawn.id]
      : [];
  }
  return hand
    .filter((card) => isCardPlayable(card, top, state.activeColor, hand))
    .map((card) => card.id);
}

/** Legal card ids for the viewer of a redacted snapshot. */
export function getPublicPlayableCardIds(state: PublicUnoState): string[] {
  if (state.phase === "finished" || state.phase === "choose-color") return [];
  const seat = state.yourIndex;
  if (seat === null || !state.active[seat] || seat !== state.turn) return [];
  const hand = state.yourHand;
  const top = state.topCard;
  if (state.phase === "drawn") {
    if (!state.drawnCardId) return [];
    const drawn = hand.find((card) => card.id === state.drawnCardId);
    return drawn && isCardPlayable(drawn, top, state.activeColor, hand)
      ? [drawn.id]
      : [];
  }
  return hand
    .filter((card) => isCardPlayable(card, top, state.activeColor, hand))
    .map((card) => card.id);
}

/**
 * Redacted snapshot for one viewer. Full hands, the draw pile order and the
 * PRNG state never cross this boundary; only the viewer's own hand is kept.
 */
export function publicUnoState(
  state: UnoState,
  viewerIndex: number | null,
): PublicUnoState {
  const viewer =
    viewerIndex !== null &&
    Number.isInteger(viewerIndex) &&
    viewerIndex >= 0 &&
    viewerIndex < state.players
      ? viewerIndex
      : null;
  const top = state.discard[state.discard.length - 1] ?? null;
  return {
    players: state.players,
    handCounts: state.hands.map((hand) => hand.length),
    yourIndex: viewer,
    yourHand: viewer === null ? [] : state.hands[viewer].map((card) => ({ ...card })),
    topCard: top ? { ...top } : null,
    discardCount: state.discard.length,
    drawPileCount: state.drawPile.length,
    activeColor: state.activeColor,
    turn: state.turn,
    direction: state.direction,
    phase: state.phase,
    pendingColor: state.pendingColor ? { ...state.pendingColor } : null,
    drawnCardId: viewer !== null && viewer === state.turn ? state.drawnCardId : null,
    unoCalled: state.unoCalled,
    active: [...state.active],
    winner: state.winner,
    winReason: state.winReason,
    lastAction: cloneLastAction(state.lastAction),
    actionSeq: state.actionSeq,
  };
}

/* -------------------------------------------------------------------------
 * Descriptions (ticker, log, result card)
 * ------------------------------------------------------------------------- */

function seatName(names: readonly string[], index: number | null): string {
  if (index === null) return "";
  return names[index] ?? `Player ${index + 1}`;
}

/** Seats named "You" (the viewer) use second-person verbs in descriptions. */
function verbFor(name: string, third: string, second: string): string {
  return name === "You" ? second : third;
}

function describeDrawFollowUp(
  target: number | null,
  drew: number,
  names: readonly string[],
): string {
  if (target === null || drew <= 0) return "";
  const name = seatName(names, target);
  return ` ${name} drew ${drew} and ${verbFor(name, "is", "are")} skipped.`;
}

export function describeUnoLastAction(
  action: UnoLastAction | null,
  names: readonly string[],
  turn?: number,
): string | null {
  if (!action) return null;
  switch (action.type) {
    case "start": {
      const first = action.firstCard;
      let text = `First card: ${unoCardLabel(first)}.`;
      const firstSeat = seatName(names, 0);
      if (first.rank === "wild") {
        text += ` ${firstSeat} ${verbFor(firstSeat, "chooses", "choose")} the starting colour.`;
      } else if (first.rank === "skip") {
        text += ` ${firstSeat} ${verbFor(firstSeat, "is", "are")} skipped.`;
      } else if (first.rank === "reverse") {
        text += " Play reverses direction.";
      } else if (first.rank === "draw_two") {
        text += ` ${firstSeat} ${verbFor(firstSeat, "draws", "draw")} 2 and ${verbFor(firstSeat, "is", "are")} skipped.`;
      }
      return text;
    }
    case "play": {
      const who = seatName(names, action.player);
      const card = unoCardLabel(action.card);
      let text = `${who} played ${card}.`;
      if (action.calledUno) text += " UNO!";
      if (action.penalty > 0) {
        text += ` Forgot to call UNO — drew ${action.penalty}.`;
      }
      if (action.card.rank === "skip") text += " Next player is skipped.";
      if (action.card.rank === "reverse") text += " Direction reverses.";
      if (action.card.rank === "draw_two") {
        text += describeDrawFollowUp(action.target, action.effectDraw, names);
      }
      if (action.card.rank === "wild_draw_four") {
        if (action.color) text += ` Colour is ${UNO_COLOR_LABELS[action.color]}.`;
        text += describeDrawFollowUp(action.target, action.effectDraw, names);
      } else if (action.card.rank === "wild" && action.color) {
        text += ` Colour is ${UNO_COLOR_LABELS[action.color]}.`;
      }
      return text;
    }
    case "draw": {
      const who = seatName(names, action.player);
      const amount =
        action.count === 0
          ? "no card (the pile is empty)"
          : action.count === 1
            ? "a card"
            : `${action.count} cards`;
      let text = `${who} drew ${amount}.`;
      if (action.playable) text += " The drawn card can be played.";
      return text;
    }
    case "pass":
      return `${seatName(names, action.player)} passed.`;
    case "call-uno":
      return `${seatName(names, action.player)} called UNO!`;
    case "choose-color": {
      const who = seatName(names, action.player);
      const color = UNO_COLOR_LABELS[action.color];
      if (action.initial) return `${who} chose ${color} to start.`;
      let text = `${who} chose ${color}.`;
      if (action.cardType === "wild_draw_four") {
        text += describeDrawFollowUp(action.target, action.drew, names);
        if (action.target === null && action.drew === 0) {
          // Earlier summaries may omit the target; the next turn is skipped.
          if (turn !== undefined) text += " The next player is skipped.";
        }
      }
      return text;
    }
    case "resign":
      return `${seatName(names, action.player)} resigned.`;
  }
}

export function describeUnoResult(
  state: Pick<UnoState, "winner" | "winReason" | "players">,
  names: readonly string[],
): string {
  if (state.winner === null) return "Game over.";
  const who = seatName(names, state.winner);
  const second = who === "You";
  if (state.winReason === "last-active") {
    return second
      ? "You win — last player standing."
      : `${who} wins — last player standing.`;
  }
  return second
    ? "You win — first to empty your hand."
    : `${who} wins — first to empty their hand.`;
}

/** Type guard for terminal states. */
export function isUnoFinished(
  state: Pick<PublicUnoState, "phase" | "winner"> | null | undefined,
): boolean {
  return Boolean(state && (state.phase === "finished" || state.winner !== null));
}

export { UNO_DECK_SIZE };

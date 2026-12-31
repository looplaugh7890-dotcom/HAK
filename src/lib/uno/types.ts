/**
 * Core UNO types shared by the pure engine, the bot, the socket server and
 * the browser. No runtime dependencies, Node or DOM APIs.
 */

export const UNO_COLORS = ["red", "yellow", "green", "blue"] as const;
export type UnoColor = (typeof UNO_COLORS)[number];
export type UnoCardColor = UnoColor | "wild";

export const UNO_COLOR_LABELS: Record<UnoColor, string> = {
  red: "Red",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
};

export const UNO_RANKS = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "skip",
  "reverse",
  "draw_two",
  "wild",
  "wild_draw_four",
] as const;
export type UnoRank = (typeof UNO_RANKS)[number];

export const UNO_BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type UnoBotLevel = (typeof UNO_BOT_LEVELS)[number];

export const UNO_MIN_PLAYERS = 2;
export const UNO_MAX_PLAYERS = 10;
export const UNO_HAND_SIZE = 7;
export const UNO_DECK_SIZE = 108;
/** Default seed for deterministic previews; real games pass a fresh seed. */
export const UNO_DEFAULT_SEED = 0x1a2b3c4d;

/** Bot display names by seat index (seat 0 is always the human host). */
export const UNO_BOT_NAMES = [
  "Ruby Bot",
  "Amber Bot",
  "Jade Bot",
  "Cobalt Bot",
  "Sunny Bot",
  "Olive Bot",
  "Coral Bot",
  "Violet Bot",
  "Teal Bot",
  "Slate Bot",
] as const;

export function unoBotName(seatIndex: number): string {
  return UNO_BOT_NAMES[seatIndex % UNO_BOT_NAMES.length];
}

export interface UnoCard {
  /** Unique id for the physical card, e.g. `red-7-a` or `wild-a`. */
  id: string;
  color: UnoCardColor;
  rank: UnoRank;
}

export type UnoPhase = "play" | "drawn" | "choose-color" | "finished";
export type UnoWinReason = "empty-hand" | "last-active";

/** A wild card waiting for its player to name the next colour. */
export interface UnoPendingColor {
  /** Seat index choosing the colour. */
  player: number;
  cardType: "wild" | "wild_draw_four";
  /** False only for the initial Wild card that opens the game. */
  fromPlay: boolean;
}

/** Public summary of the latest action, used by the ticker and sound cues. */
export type UnoLastAction =
  | {
      type: "play";
      player: number;
      card: UnoCard;
      /** Declared colour for a wild card played in one step, else null. */
      color: UnoColor | null;
      /** True when the player had safely called UNO before dropping to one. */
      calledUno: boolean;
      /** Cards drawn by the player for forgetting to call UNO (0 or 2). */
      penalty: number;
      /** Seat that drew cards from the card effect, if any. */
      target: number | null;
      /** Cards the target actually drew from the card effect. */
      effectDraw: number;
    }
  | {
      type: "draw";
      player: number;
      count: number;
      /** True when the drawn card may now be played (phase "drawn"). */
      playable: boolean;
    }
  | { type: "pass"; player: number }
  | { type: "call-uno"; player: number }
  | {
      type: "choose-color";
      player: number;
      color: UnoColor;
      cardType: "wild" | "wild_draw_four";
      /** True when the card was the initial Wild that opened the game. */
      initial: boolean;
      target: number | null;
      drew: number;
    }
  | { type: "resign"; player: number }
  | { type: "start"; firstCard: UnoCard };

export interface UnoState {
  players: number;
  /** Full hands, indexed by seat (0..players-1). Hidden from other viewers. */
  hands: UnoCard[][];
  /** Face-down draw pile; the top card is the last element. */
  drawPile: UnoCard[];
  /** Discard pile; the top (active) card is the last element. */
  discard: UnoCard[];
  /** Current colour to match, or null while a wild colour is being chosen. */
  activeColor: UnoColor | null;
  /** Seat index whose turn it is. */
  turn: number;
  /** 1 = clockwise (increasing seat index), -1 = counter-clockwise. */
  direction: 1 | -1;
  phase: UnoPhase;
  pendingColor: UnoPendingColor | null;
  /** After drawing a playable card: that card's id, playable-or-pass. */
  drawnCardId: string | null;
  /** True when the current player has already called UNO this turn. */
  unoCalled: boolean;
  /** False for players who resigned; their turns are skipped. */
  active: boolean[];
  winner: number | null;
  winReason: UnoWinReason | null;
  lastAction: UnoLastAction | null;
  /** Monotonic action counter (0 at the deal). */
  actionSeq: number;
  /** Seeded PRNG state for shuffles during play (never sent to clients). */
  rngState: number;
}

export interface CreateUnoOptions {
  players: number;
  /** Seed for the deterministic shuffle; pass a fresh value per real game. */
  seed?: number;
}

export type UnoAction =
  | { type: "play"; player: number; cardId: string; color?: UnoColor }
  | { type: "draw"; player: number }
  | { type: "pass"; player: number }
  | { type: "call-uno"; player: number }
  | { type: "choose-color"; player: number; color: UnoColor }
  | { type: "resign"; player: number };

/** Action shape sent by browser clients (the server adds `player`). */
export type UnoActionRequest =
  | { type: "play"; cardId: string; color?: UnoColor }
  | { type: "draw" }
  | { type: "pass" }
  | { type: "call-uno" }
  | { type: "choose-color"; color: UnoColor }
  | { type: "resign" };

/**
 * Viewer-redacted snapshot safe to send over the wire: only the viewer's own
 * hand is visible; every other hand is just a count. Draw pile order and the
 * PRNG state are never included.
 */
export interface PublicUnoState {
  players: number;
  handCounts: number[];
  /** Viewer's seat index, or null for a spectator. */
  yourIndex: number | null;
  yourHand: UnoCard[];
  topCard: UnoCard | null;
  discardCount: number;
  drawPileCount: number;
  activeColor: UnoColor | null;
  turn: number;
  direction: 1 | -1;
  phase: UnoPhase;
  pendingColor: UnoPendingColor | null;
  /** Only ever set when the viewer is the player who drew it. */
  drawnCardId: string | null;
  unoCalled: boolean;
  active: boolean[];
  winner: number | null;
  winReason: UnoWinReason | null;
  lastAction: UnoLastAction | null;
  actionSeq: number;
}

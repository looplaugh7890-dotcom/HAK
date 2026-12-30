import { create } from "zustand";
import { Chess, type Move, type Square } from "chess.js";
import {
  getGameStatus,
  legalDestinations,
  needsPromotion,
  positionAfterHistory,
  tryMove,
  type GameStatus,
} from "@/lib/chess/game";

export type PromotionPiece = "q" | "r" | "b" | "n";

export interface PlyRecord {
  san: string;
  from: Square;
  to: Square;
  /** FEN immediately after this ply. */
  fen: string;
}

interface PendingPromotion {
  from: Square;
  to: Square;
}

export interface GameState {
  /** FEN of the starting position. */
  startFen: string;
  /** Every committed ply, in order. */
  plies: PlyRecord[];
  /** Which ply the board is currently showing (0 = start position). */
  viewPly: number;

  selected: Square | null;
  targets: Square[];
  pendingPromotion: PendingPromotion | null;

  /** Populated by `loadGame` when replaying an imported/finished game. */
  meta: { white: string; black: string; result: string } | null;

  newGame: (startFen?: string) => void;
  loadGame: (sans: string[], opts?: { startFen?: string; meta?: GameState["meta"] }) => void;
  move: (from: Square, to: Square, promotion?: PromotionPiece) => Move | null;
  beginPromotion: (from: Square, to: Square) => void;
  cancelPromotion: () => void;
  undo: () => void;
  redo: () => void;
  /** Permanently remove the last committed ply (real take-back in play mode). */
  takeBack: () => void;
  goTo: (ply: number) => void;
  step: (delta: number) => void;
  select: (square: Square | null) => void;
  clearInteraction: () => void;
}

/** Build a Chess instance representing the position at `ply`. */
function chessAt(startFen: string, plies: PlyRecord[], ply: number): Chess {
  return new Chess(ply === 0 ? startFen : plies[ply - 1].fen);
}

export const useGame = create<GameState>((set, get) => ({
  startFen: new Chess().fen(),
  plies: [],
  viewPly: 0,
  selected: null,
  targets: [],
  pendingPromotion: null,
  meta: null,

  newGame: (startFen) =>
    set({
      startFen: startFen ?? new Chess().fen(),
      plies: [],
      viewPly: 0,
      selected: null,
      targets: [],
      pendingPromotion: null,
      meta: null,
    }),

  loadGame: (sans, opts) => {
    const startFen = opts?.startFen ?? new Chess().fen();
    const chess = new Chess(startFen);
    const plies: PlyRecord[] = [];

    for (const san of sans) {
      const move = chess.move(san);
      plies.push({ san: move.san, from: move.from, to: move.to, fen: move.after });
    }

    set({
      startFen,
      plies,
      viewPly: plies.length,
      selected: null,
      targets: [],
      pendingPromotion: null,
      meta: opts?.meta ?? null,
    });
  },

  move: (from, to, promotion) => {
    const { startFen, plies, viewPly } = get();
    const chess = chessAt(startFen, plies, viewPly);

    // Moving from a non-final ply branches the timeline: drop the "future".
    const head = plies.slice(0, viewPly);

    const move = tryMove(chess, from, to, promotion);
    if (!move) return null;

    set({
      plies: [
        ...head,
        { san: move.san, from: move.from, to: move.to, fen: move.after },
      ],
      viewPly: viewPly + 1,
      selected: null,
      targets: [],
      pendingPromotion: null,
    });

    return move;
  },

  beginPromotion: (from, to) => set({ pendingPromotion: { from, to } }),
  cancelPromotion: () => set({ pendingPromotion: null, selected: null, targets: [] }),

  undo: () => {
    const { viewPly } = get();
    if (viewPly === 0) return;
    set({ viewPly: viewPly - 1, selected: null, targets: [] });
  },

  redo: () => {
    const { viewPly, plies } = get();
    if (viewPly >= plies.length) return;
    set({ viewPly: viewPly + 1, selected: null, targets: [] });
  },

  takeBack: () => {
    const { viewPly, plies } = get();
    if (viewPly === 0) return;
    const keep = viewPly - 1;
    set({
      plies: plies.slice(0, keep),
      viewPly: keep,
      selected: null,
      targets: [],
      pendingPromotion: null,
    });
  },

  goTo: (ply) => {
    const { plies } = get();
    const clamped = Math.max(0, Math.min(ply, plies.length));
    set({ viewPly: clamped, selected: null, targets: [] });
  },

  step: (delta) => {
    const { viewPly, plies } = get();
    const next = Math.max(0, Math.min(viewPly + delta, plies.length));
    set({ viewPly: next, selected: null, targets: [] });
  },

  select: (square) => {
    const { startFen, plies, viewPly, selected } = get();

    if (square === null) {
      set({ selected: null, targets: [] });
      return;
    }

    // Clicking the selected square again deselects.
    if (selected === square) {
      set({ selected: null, targets: [] });
      return;
    }

    if (selected) {
      const chess = chessAt(startFen, plies, viewPly);

      if (needsPromotion(chess, selected, square)) {
        set({ pendingPromotion: { from: selected, to: square } });
        return;
      }

      if (get().move(selected, square)) return;
    }

    const chess = chessAt(startFen, plies, viewPly);
    const targets = legalDestinations(chess, square);

    // Clicking a square with no legal move clears the selection instead of
    // leaving a dead highlight behind.
    set({
      selected: targets.length > 0 ? square : null,
      targets: targets.length > 0 ? targets : [],
    });
  },

  clearInteraction: () => set({ selected: null, targets: [] }),
}));

/* --------------------------- Derived selectors ---------------------------- */

/** Position FEN at the current view ply. */
export function selectFen(s: GameState): string {
  return s.viewPly === 0 ? s.startFen : s.plies[s.viewPly - 1].fen;
}

export function selectChess(s: GameState): Chess {
  return chessAt(s.startFen, s.plies, s.viewPly);
}

/**
 * Last move, or `null`.
 *
 * The returned object is memoised per ply record so the reference is stable
 * across renders — an unstable selector here re-renders the board forever.
 */
const lastMoveCache = new WeakMap<PlyRecord, { from: Square; to: Square }>();

export function selectLastMove(s: GameState): { from: Square; to: Square } | null {
  if (s.viewPly === 0) return null;
  const ply = s.plies[s.viewPly - 1];
  let hit = lastMoveCache.get(ply);
  if (!hit) {
    hit = { from: ply.from, to: ply.to };
    lastMoveCache.set(ply, hit);
  }
  return hit;
}

/**
 * Status of the position currently on screen.
 *
 * Only meaningful at the final ply — when reviewing an earlier position the
 * game is not "over", so callers should check `viewPly === plies.length`.
 *
 * The position is replayed from the start so chess.js has the full move
 * history (needed for threefold repetition and the 50-move rule), and the
 * cache key is the whole move line — keying by ply number alone returned a
 * stale status (including a phantom check highlight) after branching or
 * starting a new line at the same ply.
 *
 * Memoised by line key: `getGameStatus` builds a fresh object every call, and
 * returning a new reference each render makes `useSyncExternalStore` loop.
 */
const statusCache = new Map<string, GameStatus>();

export function selectStatus(s: GameState): GameStatus {
  const line = s.plies
    .slice(0, s.viewPly)
    .map((ply) => ply.san)
    .join(" ");
  const key = `${s.startFen}#${line}`;
  const cached = statusCache.get(key);
  if (cached) return cached;

  const status = getGameStatus(
    positionAfterHistory(
      s.startFen,
      s.plies.slice(0, s.viewPly).map((ply) => ply.san),
    ),
  );
  if (statusCache.size > 128) statusCache.clear();
  statusCache.set(key, status);
  return status;
}

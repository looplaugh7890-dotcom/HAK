/**
 * Puzzle training progress.
 *
 * Only serialisable results live here (solved / mistakes / hints per puzzle);
 * the trainer derives the board from chess.js on every render. Persisted under
 * the existing `chessverse-*` namespace so a browser keeps one data prefix.
 */
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { PuzzleProgressEntry } from "@/lib/puzzles/types";

export const PUZZLE_STORAGE_KEY = "chessverse-puzzles";

export interface PuzzleState {
  progress: Record<string, PuzzleProgressEntry>;
  /** Count a wrong legal attempt on an unsolved puzzle. */
  recordMistake: (id: string) => void;
  /** Count a hint request on an unsolved puzzle. */
  recordHint: (id: string) => void;
  /** Mark solved once (keeps the first solve timestamp). */
  markSolved: (id: string) => void;
  /** Clear one puzzle's stored result. */
  resetPuzzle: (id: string) => void;
  /** Clear all puzzle results. */
  resetAll: () => void;
}

function emptyEntry(): PuzzleProgressEntry {
  return {
    solved: false,
    solvedAt: "",
    mistakes: 0,
    hints: 0,
  };
}

export const usePuzzleStore = create<PuzzleState>()(
  persist(
    (set) => ({
      progress: {},

      recordMistake: (id) =>
        set((state) => {
          const existing = state.progress[id];
          // Solved results are a matter of record — don't rewrite history by
          // replaying a puzzle and missing.
          if (existing?.solved) return state;
          return {
            progress: {
              ...state.progress,
              [id]: { ...(existing ?? emptyEntry()), mistakes: (existing?.mistakes ?? 0) + 1 },
            },
          };
        }),

      recordHint: (id) =>
        set((state) => {
          const existing = state.progress[id];
          if (existing?.solved) return state;
          return {
            progress: {
              ...state.progress,
              [id]: { ...(existing ?? emptyEntry()), hints: (existing?.hints ?? 0) + 1 },
            },
          };
        }),

      markSolved: (id) =>
        set((state) => {
          const existing = state.progress[id];
          if (existing?.solved) return state;
          return {
            progress: {
              ...state.progress,
              [id]: {
                solved: true,
                solvedAt: new Date().toISOString(),
                mistakes: existing?.mistakes ?? 0,
                hints: existing?.hints ?? 0,
              },
            },
          };
        }),

      resetPuzzle: (id) =>
        set((state) => {
          if (!(id in state.progress)) return state;
          const next = { ...state.progress };
          delete next[id];
          return { progress: next };
        }),

      resetAll: () => set({ progress: {} }),
    }),
    {
      name: PUZZLE_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      version: 1,
      partialize: (state) => ({ progress: state.progress }),
    },
  ),
);

/** `useSyncExternalStore` needs a stable subscribe; this only answers hydration. */
const subscribeNever = () => () => {};
const hydratedOnClient = () => true;
const hydratedOnServer = () => false;

/**
 * True after hydration. The server snapshot is `false` and the client
 * snapshot is `true`, so consumers can render the persisted progress only
 * on the client without an effect writing state.
 */
export function usePuzzleHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    hydratedOnClient,
    hydratedOnServer,
  );
}

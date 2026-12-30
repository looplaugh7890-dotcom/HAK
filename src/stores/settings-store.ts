import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { DEFAULT_THEME_ID } from "@/lib/chess/themes";
import {
  DEFAULT_DICE_SKIN,
  resolveDiceSkin,
  type LudoDiceSkinId,
} from "@/lib/ludo/diceSkins";

/**
 * User-facing board preferences.
 *
 * Persisted to localStorage so the board looks right before (and without) a
 * server round-trip. These are *presentation* settings only — nothing that
 * affects chess legality ever lives here.
 */
export interface SettingsState {
  boardTheme: string;
  /** Light/dark square colours used when `boardTheme === "custom"`. */
  customBoard: { light: string; dark: string };
  pieceSet: string;
  boardOrientation: "white" | "black";
  showCoordinates: boolean;
  moveSounds: boolean;
  evaluationBarEnabled: boolean;
  /** Desktop sidebar collapsed to an icon rail (>= lg only). */
  sidebarCollapsed: boolean;
  /** Board-first chrome: hides the top bar so the board gains its height. */
  focusMode: boolean;
  /** Ludo dice skin shared by local tables and live rooms (D25). */
  diceSkin: LudoDiceSkinId;

  setBoardTheme: (id: string) => void;
  setCustomBoard: (colors: { light: string; dark: string }) => void;
  setPieceSet: (id: string) => void;
  setBoardOrientation: (orientation: "white" | "black") => void;
  toggleOrientation: () => void;
  setShowCoordinates: (value: boolean) => void;
  setMoveSounds: (value: boolean) => void;
  setEvaluationBarEnabled: (value: boolean) => void;
  setSidebarCollapsed: (value: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setFocusMode: (value: boolean) => void;
  toggleFocusMode: () => void;
  setDiceSkin: (id: string) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      boardTheme: DEFAULT_THEME_ID,
      customBoard: { light: "#e9edf0", dark: "#769656" },
      pieceSet: "classic",
      boardOrientation: "white",
      showCoordinates: true,
      moveSounds: true,
      evaluationBarEnabled: true,
      sidebarCollapsed: false,
      focusMode: false,
      diceSkin: DEFAULT_DICE_SKIN,

      setBoardTheme: (id) => set({ boardTheme: id }),
      setCustomBoard: (colors) => set({ customBoard: colors }),
      setPieceSet: (id) => set({ pieceSet: id }),
      setBoardOrientation: (orientation) => set({ boardOrientation: orientation }),
      toggleOrientation: () =>
        set((s) => ({
          boardOrientation: s.boardOrientation === "white" ? "black" : "white",
        })),
      setShowCoordinates: (value) => set({ showCoordinates: value }),
      setMoveSounds: (value) => set({ moveSounds: value }),
      setEvaluationBarEnabled: (value) => set({ evaluationBarEnabled: value }),
      setSidebarCollapsed: (value) => set({ sidebarCollapsed: value }),
      toggleSidebarCollapsed: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setFocusMode: (value) => set({ focusMode: value }),
      toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
      setDiceSkin: (id) => set({ diceSkin: resolveDiceSkin(id) }),
    }),
    {
      name: "chessverse-settings",
      storage: createJSONStorage(() => localStorage),
      version: 1,
      // Only persist presentation fields; actions are rebuilt each load.
      partialize: (s) => ({
        boardTheme: s.boardTheme,
        customBoard: s.customBoard,
        pieceSet: s.pieceSet,
        boardOrientation: s.boardOrientation,
        showCoordinates: s.showCoordinates,
        moveSounds: s.moveSounds,
        evaluationBarEnabled: s.evaluationBarEnabled,
        sidebarCollapsed: s.sidebarCollapsed,
        focusMode: s.focusMode,
        diceSkin: s.diceSkin,
      }),
    },
  ),
);

/** `useSyncExternalStore` needs a stable subscribe; this only answers hydration. */
const subscribeNever = () => () => {};
const hydratedOnClient = () => true;
const hydratedOnServer = () => false;

/**
 * True after hydration. The server snapshot is `false` and the client
 * snapshot is `true`, so components reading persisted presentation fields
 * (like the dice skin) can fall back to the default on the server and first
 * hydration render without a mismatch.
 */
export function useSettingsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    hydratedOnClient,
    hydratedOnServer,
  );
}

/**
 * Bot game configuration — which level and colour the next bot game uses.
 *
 * Only serialisable UI state lives here. The Stockfish sessions themselves are
 * created and disposed by the Play page (React refs/effects), so navigating
 * away always shuts the workers down and hot reloads can never leak them.
 */
import { create } from "zustand";
import type { BotLevel } from "@/lib/engine/bot-levels";
import { DEFAULT_BOT_LEVEL } from "@/lib/engine/bot-levels";

export interface BotState {
  /** Whether the current local game is against a Stockfish bot. */
  vsBot: boolean;
  /** Level the bot plays at (skill + search depth). */
  level: BotLevel;
  /** Colour the human plays; the bot takes the opposite side. */
  playerColor: "w" | "b";
  /**
   * Increments whenever a fresh engine session should be created. The Play
   * page keys its local engine state on this so retries and new games reload
   * cleanly without storing engine objects here.
   */
  attempt: number;

  /** Start (or restart) a bot game, optionally switching level/colour. */
  startBotGame: (opts?: { level?: BotLevel; playerColor?: "w" | "b" }) => void;
  /** Return to a local game (the position stays as it is). */
  stopBotGame: () => void;
  /** Retry loading the engine after a failure without resetting the game. */
  retryBotEngine: () => void;
}

export const useBotStore = create<BotState>((set) => ({
  vsBot: false,
  level: DEFAULT_BOT_LEVEL,
  playerColor: "w",
  attempt: 0,

  startBotGame: ({ level, playerColor } = {}) =>
    set((s) => {
      const nextLevel = level ?? s.level;
      const nextColor = playerColor ?? s.playerColor;
      const needsFreshEngine = !s.vsBot || s.level.key !== nextLevel.key;
      return {
        vsBot: true,
        level: nextLevel,
        playerColor: nextColor,
        attempt: needsFreshEngine ? s.attempt + 1 : s.attempt,
      };
    }),

  stopBotGame: () => set({ vsBot: false }),

  retryBotEngine: () => set((s) => ({ attempt: s.attempt + 1 })),
}));

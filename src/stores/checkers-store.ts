"use client";

import { useSyncExternalStore } from "react";
import { readStoredCheckersName } from "@/lib/checkers/client";
import { CHECKERS_BOT_LEVELS, type CheckersBotLevel } from "@/lib/checkers/types";

/**
 * Checkers local-play statistics and remembered display name (D27).
 *
 * Local games never leave the browser, so their record is a small
 * localStorage document read through `useSyncExternalStore` (hydration-safe:
 * the server renders the empty snapshot, the client swaps in stored values
 * right after mount). Multiplayer rooms are ephemeral by design and are not
 * counted here — the numbers shown are only what this browser actually
 * played, never an estimate.
 */

export interface CheckersLevelStats {
  /** Games against the bot at this difficulty. */
  games: number;
  /** Of those, games won by the human seat. */
  humanWins: number;
  /** Of those, drawn games. */
  draws: number;
}

export interface CheckersStats {
  totalGames: number;
  /** Games won by a human seat (includes pass-and-play). */
  humanWins: number;
  /** Games won by a bot seat. */
  botWins: number;
  /** Drawn games (forty-move rule or threefold repetition). */
  draws: number;
  /** Pass-and-play games (no bots at the table). */
  passAndPlay: number;
  /** Breakdown of bot games by difficulty. */
  byLevel: Record<CheckersBotLevel, CheckersLevelStats>;
}

export type CheckersLocalOutcomeKind = "human" | "bot" | "draw";

export interface CheckersLocalOutcome {
  /** True when no seat at the table was a bot (pass-and-play). */
  passAndPlay: boolean;
  /** Who won, or "draw" when the game ended level. */
  result: CheckersLocalOutcomeKind;
  /** Bot difficulty used when the game had a bot seat. */
  level: CheckersBotLevel;
}

const STATS_KEY = "chessverse_checkers_stats";

function blankByLevel(): Record<CheckersBotLevel, CheckersLevelStats> {
  return {
    easy: { games: 0, humanWins: 0, draws: 0 },
    medium: { games: 0, humanWins: 0, draws: 0 },
    hard: { games: 0, humanWins: 0, draws: 0 },
  };
}

function blankStats(): CheckersStats {
  return {
    totalGames: 0,
    humanWins: 0,
    botWins: 0,
    draws: 0,
    passAndPlay: 0,
    byLevel: blankByLevel(),
  };
}

const EMPTY_STATS: CheckersStats = blankStats();

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function parseStats(raw: string | null): CheckersStats {
  if (!raw) return blankStats();
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return blankStats();
    const rawLevels =
      data.byLevel && typeof data.byLevel === "object"
        ? (data.byLevel as Record<string, unknown>)
        : {};
    const byLevel = blankByLevel();
    for (const level of CHECKERS_BOT_LEVELS) {
      const entry = rawLevels[level];
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      byLevel[level] = {
        games: safeCount(record.games),
        humanWins: safeCount(record.humanWins),
        draws: safeCount(record.draws),
      };
    }
    return {
      totalGames: safeCount(data.totalGames),
      humanWins: safeCount(data.humanWins),
      botWins: safeCount(data.botWins),
      draws: safeCount(data.draws),
      passAndPlay: safeCount(data.passAndPlay),
      byLevel,
    };
  } catch {
    return blankStats();
  }
}

// Parsed snapshot cache: `useSyncExternalStore` requires `getSnapshot` to
// return the same reference until the underlying storage actually changes.
let cachedRaw: string | null | undefined = undefined;
let cachedStats: CheckersStats = EMPTY_STATS;

function readStats(): CheckersStats {
  if (typeof window === "undefined") return EMPTY_STATS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STATS_KEY);
  } catch {
    return EMPTY_STATS;
  }
  if (raw === cachedRaw) return cachedStats;
  cachedRaw = raw;
  cachedStats = parseStats(raw);
  return cachedStats;
}

const listeners = new Set<() => void>();
let storageBound = false;

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function subscribeStats(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageBound && typeof window !== "undefined") {
    storageBound = true;
    // Another tab played a game or reset the record: invalidate and notify.
    window.addEventListener("storage", (event) => {
      if (event.key === STATS_KEY || event.key === null) {
        cachedRaw = undefined;
        emit();
      }
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Record a finished local game. Called exactly once per finished game.
 * Draws count as a finished game but never as a human or bot win.
 */
export function recordCheckersResult(outcome: CheckersLocalOutcome): void {
  if (typeof window === "undefined") return;
  const current = readStats();
  const levelEntry = current.byLevel[outcome.level];
  const humanWin = outcome.result === "human" ? 1 : 0;
  const botWin = outcome.result === "bot" ? 1 : 0;
  const draw = outcome.result === "draw" ? 1 : 0;
  const next: CheckersStats = {
    totalGames: current.totalGames + 1,
    humanWins: current.humanWins + humanWin,
    botWins: current.botWins + botWin,
    draws: current.draws + draw,
    passAndPlay: current.passAndPlay + (outcome.passAndPlay ? 1 : 0),
    byLevel: {
      ...current.byLevel,
      [outcome.level]: outcome.passAndPlay
        ? levelEntry
        : {
            games: levelEntry.games + 1,
            humanWins: levelEntry.humanWins + humanWin,
            draws: levelEntry.draws + draw,
          },
    },
  };
  const serialized = JSON.stringify(next);
  try {
    window.localStorage.setItem(STATS_KEY, serialized);
  } catch {
    // Storage unavailable (private mode / quota): the game still finishes,
    // only the local record is skipped.
    return;
  }
  cachedRaw = serialized;
  cachedStats = next;
  emit();
}

/** Alias kept for callers that prefer the shared naming with Ludo. */
export const recordLocalGame = recordCheckersResult;

export function resetCheckersStats(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STATS_KEY);
  } catch {
    return;
  }
  cachedRaw = null;
  cachedStats = blankStats();
  emit();
}

/** Reactive local-play record for this browser. */
export function useCheckersStats(): CheckersStats {
  return useSyncExternalStore(subscribeStats, readStats, () => EMPTY_STATS);
}

const subscribeNever = () => () => {};

/** Remembered display name for Checkers rooms (empty string until set). */
export function useCheckersName(): string {
  return useSyncExternalStore(subscribeNever, readStoredCheckersName, () => "");
}

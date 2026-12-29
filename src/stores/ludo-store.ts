"use client";

import { useSyncExternalStore } from "react";
import { readStoredLudoName } from "@/lib/ludo/client";
import { LUDO_BOT_LEVELS, type LudoBotLevel } from "@/lib/ludo/types";

/**
 * Ludo local-play statistics and remembered display name (D22).
 *
 * Local games never leave the browser, so their record is a small
 * localStorage document read through `useSyncExternalStore` (hydration-safe:
 * the server renders the empty snapshot, the client swaps in stored values
 * right after mount). Multiplayer rooms are ephemeral by design and are not
 * counted here — the numbers shown are only what this browser actually
 * played, never an estimate.
 */

export interface LudoLevelStats {
  /** Games against at least one bot at this difficulty. */
  games: number;
  /** Of those, games won by a human seat. */
  humanWins: number;
}

export interface LudoStats {
  totalGames: number;
  /** Games won by a human seat (includes pass-and-play). */
  humanWins: number;
  /** Games won by a bot seat. */
  botWins: number;
  /** Games with no bots at all (two or more humans sharing the device). */
  passAndPlay: number;
  /** Breakdown of bot games by difficulty. */
  byLevel: Record<LudoBotLevel, LudoLevelStats>;
}

export interface LocalGameOutcome {
  /** True when no seat at the table was a bot. */
  passAndPlay: boolean;
  /** True when the winning seat was a bot. */
  botWon: boolean;
  /** Global bot difficulty used for this game. */
  level: LudoBotLevel;
}

const STATS_KEY = "chessverse_ludo_stats";

function blankByLevel(): Record<LudoBotLevel, LudoLevelStats> {
  return {
    easy: { games: 0, humanWins: 0 },
    medium: { games: 0, humanWins: 0 },
    hard: { games: 0, humanWins: 0 },
  };
}

function blankStats(): LudoStats {
  return {
    totalGames: 0,
    humanWins: 0,
    botWins: 0,
    passAndPlay: 0,
    byLevel: blankByLevel(),
  };
}

const EMPTY_STATS: LudoStats = blankStats();

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function parseStats(raw: string | null): LudoStats {
  if (!raw) return blankStats();
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return blankStats();
    const rawLevels =
      data.byLevel && typeof data.byLevel === "object"
        ? (data.byLevel as Record<string, unknown>)
        : {};
    const byLevel = blankByLevel();
    for (const level of LUDO_BOT_LEVELS) {
      const entry = rawLevels[level];
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      byLevel[level] = {
        games: safeCount(record.games),
        humanWins: safeCount(record.humanWins),
      };
    }
    return {
      totalGames: safeCount(data.totalGames),
      humanWins: safeCount(data.humanWins),
      botWins: safeCount(data.botWins),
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
let cachedStats: LudoStats = EMPTY_STATS;

function readStats(): LudoStats {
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

/** Record a finished local game. Called exactly once per finished game. */
export function recordLocalGame(outcome: LocalGameOutcome): void {
  if (typeof window === "undefined") return;
  const current = readStats();
  const levelEntry = current.byLevel[outcome.level];
  const next: LudoStats = {
    totalGames: current.totalGames + 1,
    humanWins: current.humanWins + (outcome.botWon ? 0 : 1),
    botWins: current.botWins + (outcome.botWon ? 1 : 0),
    passAndPlay: current.passAndPlay + (outcome.passAndPlay ? 1 : 0),
    byLevel: {
      ...current.byLevel,
      [outcome.level]: outcome.passAndPlay
        ? levelEntry
        : {
            games: levelEntry.games + 1,
            humanWins: levelEntry.humanWins + (outcome.botWon ? 0 : 1),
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

export function resetLudoStats(): void {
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
export function useLudoStats(): LudoStats {
  return useSyncExternalStore(subscribeStats, readStats, () => EMPTY_STATS);
}

const subscribeNever = () => () => {};

/** Remembered display name for Ludo rooms (empty string until set). */
export function useLudoName(): string {
  return useSyncExternalStore(subscribeNever, readStoredLudoName, () => "");
}

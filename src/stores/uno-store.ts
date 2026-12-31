"use client";

import { useSyncExternalStore } from "react";
import { readStoredUnoName } from "@/lib/uno/client";
import { UNO_BOT_LEVELS, type UnoBotLevel } from "@/lib/uno/types";

/**
 * UNO local-play statistics and remembered display name (D28).
 *
 * Local games never leave the browser, so their record is a small
 * localStorage document read through `useSyncExternalStore` (hydration-safe:
 * the server renders the empty snapshot, the client swaps in stored values
 * right after mount). Multiplayer rooms are ephemeral by design and are not
 * counted here — the numbers shown are only what this browser actually
 * played, never an estimate.
 */

export interface UnoLevelStats {
  /** Games against the bot at this difficulty. */
  games: number;
  /** Of those, games won by a human seat. */
  humanWins: number;
}

export interface UnoStats {
  totalGames: number;
  /** Games won by a human seat (includes pass-and-play). */
  humanWins: number;
  /** Games won by a bot seat. */
  botWins: number;
  /** Pass-and-play games (no bots at the table). */
  passAndPlay: number;
  /** Breakdown of bot games by difficulty. */
  byLevel: Record<UnoBotLevel, UnoLevelStats>;
}

export interface UnoLocalOutcome {
  /** True when no seat at the table was a bot (pass-and-play). */
  passAndPlay: boolean;
  /** True when the winning seat was a human seat. */
  humanWon: boolean;
  /** Bot difficulty used when the game had a bot seat. */
  level: UnoBotLevel;
}

const STATS_KEY = "chessverse_uno_stats";

function blankByLevel(): Record<UnoBotLevel, UnoLevelStats> {
  return {
    easy: { games: 0, humanWins: 0 },
    medium: { games: 0, humanWins: 0 },
    hard: { games: 0, humanWins: 0 },
  };
}

function blankStats(): UnoStats {
  return {
    totalGames: 0,
    humanWins: 0,
    botWins: 0,
    passAndPlay: 0,
    byLevel: blankByLevel(),
  };
}

const EMPTY_STATS: UnoStats = blankStats();

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function parseStats(raw: string | null): UnoStats {
  if (!raw) return blankStats();
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return blankStats();
    const rawLevels =
      data.byLevel && typeof data.byLevel === "object"
        ? (data.byLevel as Record<string, unknown>)
        : {};
    const byLevel = blankByLevel();
    for (const level of UNO_BOT_LEVELS) {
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
let cachedStats: UnoStats = EMPTY_STATS;

function readStats(): UnoStats {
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
 * Pass-and-play games still count as a human win (a human seat always wins)
 * but are kept out of the per-difficulty bot breakdown.
 */
export function recordUnoResult(outcome: UnoLocalOutcome): void {
  if (typeof window === "undefined") return;
  const current = readStats();
  const levelEntry = current.byLevel[outcome.level];
  const humanWin = outcome.humanWon ? 1 : 0;
  const botWin = outcome.humanWon ? 0 : 1;
  const next: UnoStats = {
    totalGames: current.totalGames + 1,
    humanWins: current.humanWins + humanWin,
    botWins: current.botWins + botWin,
    passAndPlay: current.passAndPlay + (outcome.passAndPlay ? 1 : 0),
    byLevel: {
      ...current.byLevel,
      [outcome.level]: outcome.passAndPlay
        ? levelEntry
        : {
            games: levelEntry.games + 1,
            humanWins: levelEntry.humanWins + humanWin,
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

export function resetUnoStats(): void {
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
export function useUnoStats(): UnoStats {
  return useSyncExternalStore(subscribeStats, readStats, () => EMPTY_STATS);
}

const subscribeNever = () => () => {};

/** Remembered display name for UNO rooms (empty string until set). */
export function useUnoName(): string {
  return useSyncExternalStore(subscribeNever, readStoredUnoName, () => "");
}

"use client";

import { useSyncExternalStore } from "react";
import { readStoredSnakeName } from "@/lib/snake/client";

/**
 * Snakes & Ladders local-play statistics and remembered display name.
 *
 * Local games never leave the browser, so their record is a small
 * localStorage document read through `useSyncExternalStore` (hydration-safe:
 * the server renders the empty snapshot, the client swaps in stored values
 * right after mount). Multiplayer rooms are ephemeral by design and are not
 * counted here. Snakes & Ladders has no decisions, so there is deliberately
 * no per-difficulty breakdown — only honest win/loss totals.
 */

export interface SnakeStats {
  totalGames: number;
  /** Games won by a human seat (includes pass-and-play). */
  humanWins: number;
  /** Games won by a bot seat. */
  botWins: number;
  /** Games with no bots at all (two or more humans sharing the device). */
  passAndPlay: number;
}

export interface LocalSnakeOutcome {
  /** True when no seat at the table was a bot. */
  passAndPlay: boolean;
  /** True when the winning seat was a bot. */
  botWon: boolean;
}

const STATS_KEY = "chessverse_snake_stats";

function blankStats(): SnakeStats {
  return {
    totalGames: 0,
    humanWins: 0,
    botWins: 0,
    passAndPlay: 0,
  };
}

const EMPTY_STATS: SnakeStats = blankStats();

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function parseStats(raw: string | null): SnakeStats {
  if (!raw) return blankStats();
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    if (!data || typeof data !== "object") return blankStats();
    return {
      totalGames: safeCount(data.totalGames),
      humanWins: safeCount(data.humanWins),
      botWins: safeCount(data.botWins),
      passAndPlay: safeCount(data.passAndPlay),
    };
  } catch {
    return blankStats();
  }
}

// Parsed snapshot cache: `useSyncExternalStore` requires `getSnapshot` to
// return the same reference until the underlying storage actually changes.
let cachedRaw: string | null | undefined = undefined;
let cachedStats: SnakeStats = EMPTY_STATS;

function readStats(): SnakeStats {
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
export function recordLocalGame(outcome: LocalSnakeOutcome): void {
  if (typeof window === "undefined") return;
  const current = readStats();
  const next: SnakeStats = {
    totalGames: current.totalGames + 1,
    humanWins: current.humanWins + (outcome.botWon ? 0 : 1),
    botWins: current.botWins + (outcome.botWon ? 1 : 0),
    passAndPlay: current.passAndPlay + (outcome.passAndPlay ? 1 : 0),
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

export function resetSnakeStats(): void {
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
export function useSnakeStats(): SnakeStats {
  return useSyncExternalStore(subscribeStats, readStats, () => EMPTY_STATS);
}

const subscribeNever = () => () => {};

/** Remembered display name for Snakes & Ladders rooms (empty until set). */
export function useSnakeName(): string {
  return useSyncExternalStore(subscribeNever, readStoredSnakeName, () => "");
}

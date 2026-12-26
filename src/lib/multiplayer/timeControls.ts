import type { ClockState } from "@/models/MultiplayerGame";

/**
 * Time controls for private multiplayer (Phase 5, D12).
 *
 * Pure module: imported by Next route handlers, the lobby UI and the
 * standalone socket server alike — it must never touch `next/headers`.
 * Format is "<minutes>+<increment seconds>", or "unlimited".
 */
export const TIME_CONTROLS = [
  "1+0",
  "3+2",
  "5+3",
  "10+0",
  "15+10",
  "unlimited",
] as const;

export type TimeControl = (typeof TIME_CONTROLS)[number];

export interface ParsedTimeControl {
  /** Starting milliseconds for each side; null for unlimited. */
  baseMs: number | null;
  /** Increment milliseconds added to the mover after each move. */
  incMs: number;
}

const TIME_CONTROL_PATTERN = /^(\d+)\+(\d+)$/;

/** Type guard for values arriving from a document or the wire. */
export function isTimeControl(value: string): value is TimeControl {
  return (TIME_CONTROLS as readonly string[]).includes(value);
}

/** Parse a time control label; `unlimited` yields null baseMs. */
export function parseTimeControl(timeControl: TimeControl): ParsedTimeControl {
  if (timeControl === "unlimited") return { baseMs: null, incMs: 0 };
  const match = TIME_CONTROL_PATTERN.exec(timeControl);
  if (!match) {
    // Enum validation makes this unreachable; fail loudly rather than
    // silently inventing a clock.
    throw new Error(`Unrecognised time control: ${timeControl}`);
  }
  return {
    baseMs: Number(match[1]) * 60_000,
    incMs: Number(match[2]) * 1_000,
  };
}

/**
 * Initial clock for a game. Timed games start with both banks full and no
 * side ticking — the clock begins when the game status becomes `active`
 * (guest joins). Unlimited games keep `activeColor: null` forever, so the
 * socket server never ticks or flags them.
 */
export function initialClock(timeControl: TimeControl): ClockState {
  const { baseMs } = parseTimeControl(timeControl);
  if (baseMs === null) {
    return { whiteMs: 0, blackMs: 0, startedAt: null, activeColor: null };
  }
  return {
    whiteMs: baseMs,
    blackMs: baseMs,
    startedAt: null,
    activeColor: null,
  };
}

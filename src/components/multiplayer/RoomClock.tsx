"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { formatClock, remainingMs } from "@/lib/multiplayer/client";
import type { PublicGameState } from "@/lib/multiplayer/gameState";

export interface RoomClockProps {
  clock: PublicGameState["clock"];
  color: "w" | "b";
  className?: string;
}

/**
 * One side's clock, ticking locally from the server's `startedAt` anchor.
 *
 * The server only broadcasts clock *changes* (moves, flags, joins), so the
 * display derives the countdown itself and re-renders every 100 ms while it
 * is this side's turn. Unlimited games keep `activeColor: null`, so no
 * interval ever runs and the row shows the bank instead of a countdown.
 *
 * The parent keys this component by `startedAt` (`key={`${color}-${clock.startedAt}`}`),
 * so every turn change remounts it with a fresh `now` — the anchor is never
 * stale when a clock starts ticking, without writing state from an effect.
 */
export function RoomClock({ clock, color, className }: RoomClockProps) {
  const ticking = clock.activeColor === color && clock.startedAt !== null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [ticking, clock.startedAt, clock.activeColor]);

  const ms = remainingMs(clock, color, now);
  const low = ticking && ms < 20_000;

  return (
    <span
      className={cn(
        "rounded-md border px-2.5 py-1 font-mono text-sm tabular-nums",
        ticking ? "border-primary/50 bg-primary/10" : "border-border bg-surface",
        low && "border-destructive/60 bg-destructive/10 text-destructive",
        className,
      )}
      aria-label={`${color === "w" ? "White" : "Black"} clock: ${formatClock(ms)}`}
    >
      {formatClock(ms)}
    </span>
  );
}

"use client";

import type { CSSProperties, ReactNode } from "react";
import { Bot, Crown, Trophy } from "lucide-react";
import { UnoAvatar, unoSeatColor } from "@/components/uno/UnoPlayers";
import type { UnoBoardSeat } from "@/components/uno/UnoBoard";
import { describeUnoResult } from "@/lib/uno/engine";
import { UNO_COLORS, type PublicUnoState } from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * Finished-round summary for UNO (D28): winner banner, standings ordered by
 * cards left (winner first, resigned players last) and an action slot for
 * rematch / reopen / setup buttons. Copy comes from the pure engine's
 * `describeUnoResult` so the result card and the activity ticker agree.
 */

const CONFETTI = Array.from({ length: 20 }, (_, index) => ({
  left: 3 + index * 4.9,
  delay: (index % 6) * 0.11,
  drift: (index % 2 === 0 ? 1 : -1) * (12 + (index % 4) * 8),
  spin: (index % 2 === 0 ? 1 : -1) * (180 + (index % 5) * 90),
  color: UNO_COLORS[index % UNO_COLORS.length],
}));

export interface UnoResultCardProps {
  state: PublicUnoState;
  seats: readonly UnoBoardSeat[];
  title?: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}

export function UnoResultCard({
  state,
  seats,
  title,
  description,
  actions,
  className,
}: UnoResultCardProps) {
  const names = seats.map((seat) => seat.name);
  const winner = state.winner;
  const winnerSeat = winner !== null ? (seats.find((seat) => seat.seat === winner) ?? null) : null;
  const winnerName =
    winner !== null ? (winnerSeat?.name ?? names[winner] ?? `Player ${winner + 1}`) : null;
  const winnerColor = unoSeatColor(winner);

  const activeSeats = seats.filter(
    (seat) => seat.seat === winner || state.active[seat.seat],
  );
  const outSeats = seats.filter(
    (seat) => seat.seat !== winner && !state.active[seat.seat],
  );
  const ordered = [
    ...activeSeats.sort((a, b) => {
      if (a.seat === winner) return -1;
      if (b.seat === winner) return 1;
      const diff =
        (state.handCounts[a.seat] ?? 0) - (state.handCounts[b.seat] ?? 0);
      return diff !== 0 ? diff : a.seat - b.seat;
    }),
    ...outSeats.sort((a, b) => a.seat - b.seat),
  ];

  const defaultDescription = `${describeUnoResult(state, names)} ${state.actionSeq} action${state.actionSeq === 1 ? "" : "s"} played.`;

  return (
    <section
      className={cn("panel overflow-hidden rounded-2xl", className)}
      data-uno-color={winnerColor ?? undefined}
      aria-live="polite"
      aria-label="Round result"
    >
      <div className="relative flex flex-wrap items-center gap-3 overflow-hidden border-b border-border px-4 py-4 sm:px-5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(34rem 11rem at 0% 0%, color-mix(in srgb, var(--uno-fill, var(--primary)) 18%, transparent), transparent 72%)",
          }}
        />
        {winner !== null ? (
          <span className="uno-confetti" aria-hidden="true">
            {CONFETTI.map((piece, index) => (
              <span
                key={index}
                className="uno-confetti-piece"
                data-uno-color={piece.color}
                style={
                  {
                    left: `${piece.left}%`,
                    "--confetti-delay": `${piece.delay}s`,
                    "--confetti-drift": `${piece.drift}px`,
                    "--confetti-spin": `${piece.spin}deg`,
                  } as CSSProperties
                }
              />
            ))}
          </span>
        ) : null}
        <span className="uno-result-trophy relative grid size-11 shrink-0 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <Trophy className="size-5" aria-hidden="true" />
        </span>
        <div className="relative min-w-0 flex-1">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
            Final result
          </p>
          <h2 className="mt-0.5 text-balance text-lg font-semibold tracking-tight text-foreground">
            {title ?? (winnerName ? `${winnerName} wins!` : "Round over")}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {description ?? defaultDescription}
          </p>
        </div>
      </div>

      <ol className="grid gap-2 p-3 sm:p-4">
        {ordered.map((seat, index) => {
          const isWinner = seat.seat === winner;
          const isOut = state.active[seat.seat] === false;
          const cards = state.handCounts[seat.seat] ?? 0;
          const color = unoSeatColor(seat.seat);
          return (
            <li
              key={seat.seat}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-2",
                isWinner
                  ? "border-primary/35 bg-primary/[0.06]"
                  : "border-border/70 bg-surface/40",
                isOut && "opacity-75",
              )}
              data-uno-color={color ?? undefined}
            >
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full border border-border bg-background/60 font-mono text-xs font-semibold text-muted-foreground"
                aria-label={`Place ${index + 1}`}
              >
                {index + 1}
              </span>
              <UnoAvatar seat={seat.seat} name={seat.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                  <span className="truncate">{seat.name}</span>
                  {seat.isBot ? (
                    <Bot
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-label="Bot"
                    />
                  ) : null}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {isOut
                    ? "Resigned — left the round"
                    : isWinner
                      ? "Empty hand — round winner"
                      : `${cards} card${cards === 1 ? "" : "s"} left`}
                </p>
              </div>
              {isWinner ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                  <Crown className="size-3" aria-hidden="true" />
                  Winner
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      {actions ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-5">
          {actions}
        </div>
      ) : null}
    </section>
  );
}

export default UnoResultCard;

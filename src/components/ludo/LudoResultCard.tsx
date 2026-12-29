"use client";

import type { CSSProperties, ReactNode } from "react";
import { Crown, Trophy } from "lucide-react";
import { LudoAvatar } from "@/components/ludo/LudoPlayers";
import { LUDO_COLOR_LABELS } from "@/lib/ludo/board";
import { playerFor, rankPlayers, tokensHome } from "@/lib/ludo/engine";
import { LUDO_COLORS, type LudoState } from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

const CONFETTI = Array.from({ length: 16 }, (_, index) => ({
  left: 4 + index * 6,
  delay: (index % 6) * 0.11,
  drift: (index % 2 === 0 ? 1 : -1) * (12 + (index % 4) * 7),
  spin: (index % 2 === 0 ? 1 : -1) * (180 + (index % 5) * 90),
  color: LUDO_COLORS[index % LUDO_COLORS.length],
}));

/**
 * Finished-game summary (D22): winner banner, final standings computed by the
 * pure engine's `rankPlayers` (winner first, then tokens home, progress and
 * captures) and an action slot for rematch / setup buttons.
 */

export interface LudoResultCardProps {
  state: LudoState;
  /** Overrides the default "<winner> wins!" headline. */
  title?: string;
  description?: string;
  /** Buttons or links shown in the footer. */
  actions?: ReactNode;
  className?: string;
}

export function LudoResultCard({
  state,
  title,
  description,
  actions,
  className,
}: LudoResultCardProps) {
  const winnerColor = state.winner;
  const winner = winnerColor ? playerFor(state, winnerColor) : null;
  const ranking = rankPlayers(state);

  return (
    <section
      className={cn("panel overflow-hidden rounded-2xl", className)}
      data-ludo-color={winnerColor ?? undefined}
      aria-live="polite"
      aria-label="Game result"
    >
      <div className="relative flex flex-wrap items-center gap-3 overflow-hidden border-b border-border px-4 py-4 sm:px-5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(34rem 11rem at 0% 0%, color-mix(in srgb, var(--ludo-fill, var(--primary)) 18%, transparent), transparent 72%)",
          }}
        />
        {winner ? (
          <span className="ludo-confetti" aria-hidden="true">
            {CONFETTI.map((piece, index) => (
              <span
                key={index}
                className="ludo-confetti-piece"
                data-ludo-color={piece.color}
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
        <span className="ludo-result-trophy relative grid size-11 shrink-0 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <Trophy className="size-5" aria-hidden="true" />
        </span>
        <div className="relative min-w-0 flex-1">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
            Final result
          </p>
          <h2 className="mt-0.5 text-balance text-lg font-semibold tracking-tight text-foreground">
            {title ?? (winner ? `${winner.name} wins!` : "Game over")}
          </h2>
          {description ? (
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>

      <ol className="grid gap-2 p-3 sm:p-4">
        {ranking.map((color, index) => {
          const player = playerFor(state, color);
          const name = player?.name ?? LUDO_COLOR_LABELS[color];
          const home = tokensHome(state, color);
          const captures = state.captures[color];
          const isWinner = color === winnerColor;
          return (
            <li
              key={color}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-2",
                isWinner
                  ? "border-primary/35 bg-primary/[0.06]"
                  : "border-border/70 bg-surface/40",
              )}
              data-ludo-color={color}
            >
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full border border-border bg-background/60 font-mono text-xs font-semibold text-muted-foreground"
                aria-label={`Place ${index + 1}`}
              >
                {index + 1}
              </span>
              <LudoAvatar color={color} name={name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {name}
                  {player?.isBot ? (
                    <span className="ml-1.5 text-xs font-normal text-dim">
                      Bot
                    </span>
                  ) : null}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {home} of 4 home
                  {" · "}
                  {captures} capture{captures === 1 ? "" : "s"}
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

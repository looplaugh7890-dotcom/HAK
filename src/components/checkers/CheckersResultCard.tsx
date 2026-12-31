"use client";

import type { CSSProperties, ReactNode } from "react";
import { Crown, Trophy } from "lucide-react";
import {
  CheckersAvatar,
  resolveCheckersPlayers,
  type CheckersPlayerMap,
} from "@/components/checkers/CheckersPlayers";
import {
  describeCheckersResult,
  kingCount,
  pieceCount,
} from "@/lib/checkers/engine";
import {
  CHECKERS_COLORS,
  type CheckersColor,
  type CheckersState,
} from "@/lib/checkers/types";
import { cn } from "@/lib/utils";

const CONFETTI = Array.from({ length: 16 }, (_, index) => ({
  left: 4 + index * 6,
  delay: (index % 6) * 0.11,
  drift: (index % 2 === 0 ? 1 : -1) * (12 + (index % 4) * 7),
  spin: (index % 2 === 0 ? 1 : -1) * (180 + (index % 5) * 90),
  color: CHECKERS_COLORS[index % CHECKERS_COLORS.length],
}));

/**
 * Finished-game summary (D27): winner (or draw) banner, both armies'
 * remaining material, captures and an action slot for rematch / setup
 * buttons. The copy comes from the pure engine's result descriptions so the
 * result card and the activity log never disagree.
 */

export interface CheckersResultCardProps {
  state: CheckersState;
  players?: CheckersPlayerMap;
  /** Overrides the default "<winner> wins!" / "It's a draw" headline. */
  title?: string;
  description?: string;
  /** Buttons or links shown in the footer. */
  actions?: ReactNode;
  className?: string;
}

export function CheckersResultCard({
  state,
  players,
  title,
  description,
  actions,
  className,
}: CheckersResultCardProps) {
  const resolved = resolveCheckersPlayers(players);
  const names = { red: resolved.red.name, black: resolved.black.name };
  const winnerColor = state.winner;
  const winnerName = winnerColor ? resolved[winnerColor].name : null;
  const isDraw = state.drawReason !== null;
  const order: CheckersColor[] = winnerColor
    ? [winnerColor, winnerColor === "red" ? "black" : "red"]
    : ["red", "black"];
  const defaultDescription = `${describeCheckersResult(state, names)} ${state.moves} move${state.moves === 1 ? "" : "s"} played.`;

  return (
    <section
      className={cn("panel overflow-hidden rounded-2xl", className)}
      data-checkers-color={winnerColor ?? undefined}
      aria-live="polite"
      aria-label="Game result"
    >
      <div className="relative flex flex-wrap items-center gap-3 overflow-hidden border-b border-border px-4 py-4 sm:px-5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(34rem 11rem at 0% 0%, color-mix(in srgb, var(--checkers-fill, var(--primary)) 18%, transparent), transparent 72%)",
          }}
        />
        {winnerColor ? (
          <span className="checkers-confetti" aria-hidden="true">
            {CONFETTI.map((piece, index) => (
              <span
                key={index}
                className="checkers-confetti-piece"
                data-checkers-color={piece.color}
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
        <span className="checkers-result-trophy relative grid size-11 shrink-0 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <Trophy className="size-5" aria-hidden="true" />
        </span>
        <div className="relative min-w-0 flex-1">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
            Final result
          </p>
          <h2 className="mt-0.5 text-balance text-lg font-semibold tracking-tight text-foreground">
            {title ??
              (winnerName
                ? `${winnerName} wins!`
                : isDraw
                  ? "It's a draw"
                  : "Game over")}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {description ?? defaultDescription}
          </p>
        </div>
      </div>

      <ol className="grid gap-2 p-3 sm:p-4">
        {order.map((color, index) => {
          const player = resolved[color];
          const piecesLeft = pieceCount(state.board, color);
          const kingsLeft = kingCount(state.board, color);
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
              data-checkers-color={color}
            >
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full border border-border bg-background/60 font-mono text-xs font-semibold text-muted-foreground"
                aria-label={`Place ${index + 1}`}
              >
                {index + 1}
              </span>
              <CheckersAvatar color={color} name={player.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {player.name}
                  {player.isBot ? (
                    <span className="ml-1.5 text-xs font-normal text-dim">
                      Bot
                    </span>
                  ) : null}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {piecesLeft} piece{piecesLeft === 1 ? "" : "s"} left
                  {kingsLeft > 0
                    ? ` · ${kingsLeft} king${kingsLeft === 1 ? "" : "s"}`
                    : ""}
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

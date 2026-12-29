"use client";

import type { ReactNode } from "react";
import { Bot, Star } from "lucide-react";
import { LUDO_COLOR_LABELS } from "@/lib/ludo/board";
import { tokensHome } from "@/lib/ludo/engine";
import type { LudoColor, LudoState } from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

/**
 * Ludo seat cards and avatars (D22).
 *
 * `LudoAvatar` resolves its colour from `data-ludo-color` (the shared Ludo
 * palette in globals.css) and falls back to a neutral chip for spectators.
 * `LudoSeatCard` is the single seat presentation used by the local game, the
 * multiplayer roster and the waiting room, so a seat looks the same whether
 * it is you, a friend or a bot.
 */

export function LudoAvatar({
  color,
  name,
  size = "md",
  className,
}: {
  color: LudoColor | null;
  name?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const fallback = color ? LUDO_COLOR_LABELS[color].charAt(0) : "?";
  const initial = (name ?? "").trim().charAt(0).toUpperCase() || fallback;
  if (!color) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "grid shrink-0 place-items-center rounded-full border border-border bg-secondary font-semibold text-secondary-foreground",
          size === "sm"
            ? "size-[1.55rem] text-[0.68rem]"
            : "size-[2.1rem] text-[0.82rem]",
          className,
        )}
      >
        {initial}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-ludo-color={color}
      className={cn(
        "ludo-avatar",
        size === "sm" && "ludo-avatar-sm",
        className,
      )}
    >
      {initial}
    </span>
  );
}

export interface LudoSeatCardProps {
  color: LudoColor;
  name: string;
  isBot?: boolean;
  /** Active turn: highlights the seat with its colour. */
  isActive?: boolean;
  /** Tokens home out of four; omit to hide the pip row (e.g. waiting room). */
  tokensHome?: number;
  /** Captures made; shown only when greater than zero. */
  captures?: number;
  /** Inline tags such as "You", "Host" or "Away". */
  tags?: ReactNode;
  /** Right-aligned slot (buttons, mic indicator…). */
  trailing?: ReactNode;
  className?: string;
}

export function LudoSeatCard({
  color,
  name,
  isBot = false,
  isActive = false,
  tokensHome: homeCount,
  captures,
  tags,
  trailing,
  className,
}: LudoSeatCardProps) {
  const showMeta =
    typeof homeCount === "number" || (typeof captures === "number" && captures > 0);
  const homeLabel =
    typeof homeCount === "number"
      ? `${homeCount} of 4 tokens home`
      : undefined;
  return (
    <div
      className={cn("ludo-seat", isActive && "is-active", className)}
      data-ludo-color={color}
      aria-current={isActive ? "true" : undefined}
    >
      <LudoAvatar color={color} name={name} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="truncate text-sm font-semibold leading-tight text-foreground">
            {name}
          </span>
          {isBot ? (
            <>
              <Bot
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <span className="sr-only">bot</span>
            </>
          ) : null}
          {tags}
        </div>
        {showMeta ? (
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            {typeof homeCount === "number" ? (
              <span
                className="inline-flex items-center gap-0.5"
                title={homeLabel}
                aria-label={homeLabel}
              >
                {Array.from({ length: 4 }, (_, index) => (
                  <span
                    key={index}
                    aria-hidden="true"
                    className={cn(
                      "ludo-pip-dot",
                      index < homeCount && "is-filled",
                    )}
                  />
                ))}
              </span>
            ) : null}
            {typeof captures === "number" && captures > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 font-mono tabular-nums"
                title={`${captures} capture${captures === 1 ? "" : "s"}`}
              >
                <Star className="size-3" aria-hidden="true" />
                {captures}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      {trailing ? (
        <div className="flex shrink-0 items-center gap-1">{trailing}</div>
      ) : null}
    </div>
  );
}

export interface LudoPlayersProps {
  state: LudoState;
  /** `bar` is a responsive grid above the board; `stack` a vertical list. */
  layout?: "bar" | "stack";
  /** Extra tags per seat colour (e.g. "You"). */
  tags?: Partial<Record<LudoColor, ReactNode>>;
  className?: string;
}

/** All seated players with live token, capture and turn information. */
export function LudoPlayers({
  state,
  layout = "bar",
  tags,
  className,
}: LudoPlayersProps) {
  const activeColor = state.winner === null ? state.turn : null;

  if (layout === "stack") {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {state.players.map((player) => (
          <LudoSeatCard
            key={player.color}
            color={player.color}
            name={player.name}
            isBot={player.isBot}
            isActive={activeColor === player.color}
            tokensHome={tokensHome(state, player.color)}
            captures={state.captures[player.color]}
            tags={tags?.[player.color]}
          />
        ))}
      </div>
    );
  }

  const columns =
    state.players.length === 2
      ? "grid-cols-2"
      : state.players.length === 3
        ? "grid-cols-2 sm:grid-cols-3"
        : "grid-cols-2 lg:grid-cols-4";

  return (
    <div className={cn("grid gap-2", columns, className)}>
      {state.players.map((player) => (
        <LudoSeatCard
          key={player.color}
          color={player.color}
          name={player.name}
          isBot={player.isBot}
          isActive={activeColor === player.color}
          tokensHome={tokensHome(state, player.color)}
          captures={state.captures[player.color]}
          tags={tags?.[player.color]}
        />
      ))}
    </div>
  );
}

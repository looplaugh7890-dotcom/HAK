"use client";

import type { ReactNode } from "react";
import { Bot, Flag, TrendingDown } from "lucide-react";
import { SNAKE_COLOR_LABELS } from "@/lib/snake/board";
import type { SnakeColor, SnakeState } from "@/lib/snake/types";
import { cn } from "@/lib/utils";

/**
 * Snakes & Ladders seat cards and avatars.
 *
 * `SnakeAvatar` resolves its colour from `data-snake-color` (the shared HAK
 * palette in globals.css) and falls back to a neutral chip for spectators.
 * `SnakeSeatCard` is the single seat presentation used by the local table,
 * the live roster and the waiting room, so a seat looks the same everywhere.
 */

export function SnakeAvatar({
  color,
  name,
  size = "md",
  className,
}: {
  color: SnakeColor | null;
  name?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const fallback = color ? SNAKE_COLOR_LABELS[color].charAt(0) : "?";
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
      data-snake-color={color}
      className={cn(
        "snake-avatar",
        size === "sm" && "snake-avatar-sm",
        className,
      )}
    >
      {initial}
    </span>
  );
}

export interface SnakeSeatCardProps {
  color: SnakeColor;
  name: string;
  isBot?: boolean;
  /** Active turn: highlights the seat with its colour. */
  isActive?: boolean;
  /** Current square (0 = Start tray, 100 = finished); omit to hide meta. */
  position?: number;
  /** Ladders climbed so far; shown only when greater than zero. */
  ladders?: number;
  /** Snakes slid down so far; shown only when greater than zero. */
  snakes?: number;
  /** Inline tags such as "You", "Host" or "Away". */
  tags?: ReactNode;
  /** Right-aligned slot (buttons, mic indicator...). */
  trailing?: ReactNode;
  className?: string;
}

export function positionLabel(position: number): string {
  if (position <= 0) return "Start";
  if (position >= 100) return "100 · Home";
  return `Square ${position}`;
}

export function SnakeSeatCard({
  color,
  name,
  isBot = false,
  isActive = false,
  position,
  ladders,
  snakes,
  tags,
  trailing,
  className,
}: SnakeSeatCardProps) {
  const hasPosition = typeof position === "number";
  const progress = hasPosition ? Math.min(100, Math.max(0, position)) : 0;
  const showMeta =
    hasPosition || (typeof ladders === "number" && ladders > 0) || (typeof snakes === "number" && snakes > 0);

  return (
    <div
      className={cn("snake-seat", isActive && "is-active", className)}
      data-snake-color={color}
      aria-current={isActive ? "true" : undefined}
    >
      <SnakeAvatar color={color} name={name} />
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
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            {hasPosition ? (
              <>
                <span
                  className="inline-flex items-center gap-1 font-mono tabular-nums"
                  title={`Position: ${positionLabel(position)}`}
                >
                  {position >= 100 ? (
                    <Flag className="size-3 text-primary" aria-hidden="true" />
                  ) : null}
                  {positionLabel(position)}
                </span>
                <span
                  aria-hidden="true"
                  className="snake-seat-bar"
                  title={`${progress} of 100 squares`}
                >
                  <span
                    className="snake-seat-bar-fill"
                    style={{ width: `${progress}%` }}
                  />
                </span>
              </>
            ) : null}
            {typeof ladders === "number" && ladders > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 font-mono tabular-nums"
                title={`${ladders} ladder${ladders === 1 ? "" : "s"} climbed`}
              >
                <span aria-hidden="true">↑</span>
                {ladders}
                <span className="sr-only">
                  ladder{ladders === 1 ? "" : "s"}
                </span>
              </span>
            ) : null}
            {typeof snakes === "number" && snakes > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 font-mono tabular-nums"
                title={`${snakes} snake${snakes === 1 ? "" : "s"} slid down`}
              >
                <TrendingDown className="size-3" aria-hidden="true" />
                {snakes}
                <span className="sr-only">
                  snake{snakes === 1 ? "" : "s"}
                </span>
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

export interface SnakePlayersProps {
  state: SnakeState;
  /** `bar` is a responsive grid above the board; `stack` a vertical list. */
  layout?: "bar" | "stack";
  /** Extra tags per seat colour (e.g. "You"). */
  tags?: Partial<Record<SnakeColor, ReactNode>>;
  className?: string;
}

/** All seated players with live position, ladder and snake statistics. */
export function SnakePlayers({
  state,
  layout = "bar",
  tags,
  className,
}: SnakePlayersProps) {
  const activeColor = state.winner === null ? state.turn : null;

  if (layout === "stack") {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {state.players.map((player) => (
          <SnakeSeatCard
            key={player.color}
            color={player.color}
            name={player.name}
            isBot={player.isBot}
            isActive={activeColor === player.color}
            position={state.positions[player.color] ?? 0}
            ladders={state.ladders[player.color]}
            snakes={state.snakes[player.color]}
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
        <SnakeSeatCard
          key={player.color}
          color={player.color}
          name={player.name}
          isBot={player.isBot}
          isActive={activeColor === player.color}
          position={state.positions[player.color] ?? 0}
          ladders={state.ladders[player.color]}
          snakes={state.snakes[player.color]}
          tags={tags?.[player.color]}
        />
      ))}
    </div>
  );
}

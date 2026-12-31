"use client";

import type { ReactNode } from "react";
import { Bot, Star } from "lucide-react";
import { kingCount, pieceCount } from "@/lib/checkers/engine";
import {
  CHECKERS_COLOR_LABELS,
  type CheckersColor,
  type CheckersState,
} from "@/lib/checkers/types";
import { cn } from "@/lib/utils";

/**
 * Checkers seat cards and avatars (D27).
 *
 * `CheckersAvatar` resolves its colour from `data-checkers-color` (the shared
 * Checkers palette in globals.css) and falls back to a neutral chip for
 * spectators. `CheckersSeatCard` is the single seat presentation used by the
 * local game, the live room roster and the waiting room, so a seat looks the
 * same whether it is you, a friend or a bot.
 */

export interface CheckersPlayerInfo {
  name: string;
  isBot: boolean;
}

export type CheckersPlayerMap = Partial<Record<CheckersColor, CheckersPlayerInfo>>;

/** Fill in missing seats with their colour label. */
export function resolveCheckersPlayers(
  players?: CheckersPlayerMap,
): Record<CheckersColor, CheckersPlayerInfo> {
  const resolve = (color: CheckersColor): CheckersPlayerInfo =>
    players?.[color] ?? {
      name: CHECKERS_COLOR_LABELS[color],
      isBot: false,
    };
  return { red: resolve("red"), black: resolve("black") };
}

export function CheckersAvatar({
  color,
  name,
  size = "md",
  className,
}: {
  color: CheckersColor | null;
  name?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const fallback = color ? CHECKERS_COLOR_LABELS[color].charAt(0) : "?";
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
      data-checkers-color={color}
      className={cn(
        "checkers-avatar",
        size === "sm" && "checkers-avatar-sm",
        className,
      )}
    >
      {initial}
    </span>
  );
}

export interface CheckersSeatCardProps {
  color: CheckersColor;
  name: string;
  isBot?: boolean;
  /** Active turn: highlights the seat with its colour. */
  isActive?: boolean;
  /** Pieces still on the board; omit to hide the material line. */
  pieces?: number;
  /** Kings among those pieces. */
  kings?: number;
  /** Captures made; shown only when greater than zero. */
  captures?: number;
  /** Inline tags such as "You", "Host" or "Away". */
  tags?: ReactNode;
  /** Right-aligned slot (buttons, mic indicator…). */
  trailing?: ReactNode;
  className?: string;
}

export function CheckersSeatCard({
  color,
  name,
  isBot = false,
  isActive = false,
  pieces,
  kings,
  captures,
  tags,
  trailing,
  className,
}: CheckersSeatCardProps) {
  const showMeta =
    typeof pieces === "number" || (typeof captures === "number" && captures > 0);
  return (
    <div
      className={cn("checkers-seat", isActive && "is-active", className)}
      data-checkers-color={color}
      aria-current={isActive ? "true" : undefined}
    >
      <CheckersAvatar color={color} name={name} />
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
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            {typeof pieces === "number" ? (
              <span
                className="font-mono tabular-nums"
                title={`${pieces} piece${pieces === 1 ? "" : "s"} on the board`}
              >
                {pieces} piece{pieces === 1 ? "" : "s"}
              </span>
            ) : null}
            {typeof kings === "number" && kings > 0 ? (
              <span
                className="font-mono tabular-nums text-foreground/80"
                title={`${kings} king${kings === 1 ? "" : "s"}`}
              >
                {kings} king{kings === 1 ? "" : "s"}
              </span>
            ) : null}
            {typeof captures === "number" && captures > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 font-mono tabular-nums"
                title={`${captures} capture${captures === 1 ? "" : "s"}`}
                aria-label={`${captures} capture${captures === 1 ? "" : "s"}`}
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

export interface CheckersPlayersProps {
  state: CheckersState;
  players?: CheckersPlayerMap;
  /** `bar` is a responsive grid above the board; `stack` a vertical list. */
  layout?: "bar" | "stack";
  /** Extra tags per seat colour (e.g. "You"). */
  tags?: Partial<Record<CheckersColor, ReactNode>>;
  className?: string;
}

/** Both seated players with live piece, king, capture and turn information. */
export function CheckersPlayers({
  state,
  players,
  layout = "bar",
  tags,
  className,
}: CheckersPlayersProps) {
  const resolved = resolveCheckersPlayers(players);
  const finished = state.winner !== null || state.drawReason !== null;
  const activeColor = finished ? null : state.turn;
  const colors: CheckersColor[] = ["red", "black"];

  if (layout === "stack") {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {colors.map((color) => (
          <CheckersSeatCard
            key={color}
            color={color}
            name={resolved[color].name}
            isBot={resolved[color].isBot}
            isActive={activeColor === color}
            pieces={pieceCount(state.board, color)}
            kings={kingCount(state.board, color)}
            captures={state.captures[color]}
            tags={tags?.[color]}
          />
        ))}
      </div>
    );
  }

  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      {colors.map((color) => (
        <CheckersSeatCard
          key={color}
          color={color}
          name={resolved[color].name}
          isBot={resolved[color].isBot}
          isActive={activeColor === color}
          pieces={pieceCount(state.board, color)}
          kings={kingCount(state.board, color)}
          captures={state.captures[color]}
          tags={tags?.[color]}
        />
      ))}
    </div>
  );
}

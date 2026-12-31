"use client";

import type { ReactNode } from "react";
import { Bot } from "lucide-react";
import {
  UNO_COLORS,
  type UnoBotLevel,
  type UnoColor,
} from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * UNO seat cards and avatars (D28).
 *
 * Seats have no fixed team colour in UNO, so each seat is tinted by its index
 * cycled through the four UNO colours (`unoSeatColor(seat)`). The avatar and
 * seat card resolve `--uno-fill` from `data-uno-color`, matching the shared
 * UNO palette in globals.css.
 */

export const UNO_LEVEL_LABELS: Record<UnoBotLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

/** Stable UNO colour for a seat index (or null for spectators). */
export function unoSeatColor(seat: number | null | undefined): UnoColor | null {
  if (seat === null || seat === undefined || !Number.isInteger(seat) || seat < 0) {
    return null;
  }
  return UNO_COLORS[seat % UNO_COLORS.length];
}

export function UnoAvatar({
  seat,
  name,
  size = "md",
  className,
}: {
  seat: number | null | undefined;
  name?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const color = unoSeatColor(seat);
  const fallback = color ? color.charAt(0).toUpperCase() : "?";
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
      data-uno-color={color}
      className={cn("uno-avatar", size === "sm" && "uno-avatar-sm", className)}
    >
      {initial}
    </span>
  );
}

export interface UnoSeatCardProps {
  seat: number;
  name: string;
  isBot?: boolean;
  /** Active turn / chooser highlight. */
  isActive?: boolean;
  /** Cards left in hand (shown when defined). */
  cards?: number;
  /** Player resigned: dim the card and mark them out. */
  out?: boolean;
  /** Inline tags such as "You", "Host", "Away". */
  tags?: ReactNode;
  /** Right-aligned slot (buttons, mic indicator, select…). */
  trailing?: ReactNode;
  className?: string;
}

export function UnoSeatCard({
  seat,
  name,
  isBot = false,
  isActive = false,
  cards,
  out = false,
  tags,
  trailing,
  className,
}: UnoSeatCardProps) {
  const color = unoSeatColor(seat) ?? UNO_COLORS[0];
  return (
    <div
      className={cn(
        "uno-seat",
        isActive && "is-active",
        out && "is-out",
        className,
      )}
      data-uno-color={color}
      aria-current={isActive ? "true" : undefined}
    >
      <UnoAvatar seat={seat} name={name} />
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
        {typeof cards === "number" || out ? (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            {out ? (
              <span className="font-medium">Left the round</span>
            ) : typeof cards === "number" ? (
              <span
                className="font-mono tabular-nums"
                title={`${cards} card${cards === 1 ? "" : "s"} in hand`}
              >
                {cards} card{cards === 1 ? "" : "s"}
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

export default UnoSeatCard;

"use client";

import { cn } from "@/lib/utils";

export interface PlayerCardProps {
  name: string;
  color: "w" | "b";
  active: boolean;
  /** Material advantage string, e.g. "+3". Empty when level. */
  advantage?: string;
  /** Piece types captured by this player, e.g. ["p","n"]. */
  captured?: string[];
  /** Right-hand slot — multiplayer passes its clock here. */
  trailing?: React.ReactNode;
  className?: string;
}

const GLYPH: Record<string, string> = {
  p: "♟",
  n: "♞",
  b: "♝",
  r: "♜",
  q: "♛",
  k: "♚",
};

/**
 * Player strip above/below the board: identity, captured material and the
 * move indicator. Quiet by design — the board stays the centerpiece.
 */
export function PlayerCard({
  name,
  color,
  active,
  advantage,
  captured = [],
  trailing,
  className,
}: PlayerCardProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-1 transition-colors duration-200",
        active
          ? "border-primary/50 bg-primary/[0.07]"
          : "border-border bg-surface",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-md text-lg leading-none shadow-inner",
          color === "w"
            ? "bg-[#e6ebe2] text-[#1e2126]"
            : "bg-[#20261f] text-[#f1f3ef]",
        )}
      >
        {color === "w" ? "♔" : "♚"}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold leading-tight">{name}</p>
          {captured.length > 0 ? (
            <span
              title="Captured pieces"
              aria-label={`Captured: ${captured.join(", ")}`}
              className="shrink-0 font-mono text-xs leading-none text-dim"
            >
              {captured.map((t) => GLYPH[t] ?? "").join("")}
            </span>
          ) : null}
          {active ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-medium leading-none text-primary">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              To move
            </span>
          ) : null}
        </div>
        {/* The piece glyph and the card's position already say the colour;
            keep it for screen readers without spending a line on it. */}
        <span className="sr-only">{color === "w" ? "White" : "Black"}</span>
      </div>

      {advantage ? (
        <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
          {advantage}
        </span>
      ) : null}

      {trailing}
    </div>
  );
}

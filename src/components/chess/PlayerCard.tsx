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
          ? "border-primary/45 bg-[linear-gradient(90deg,color-mix(in_srgb,var(--primary)_12%,transparent),transparent_70%)] shadow-[inset_0_1px_0_0_rgb(255_255_255/0.04)]"
          : "border-border bg-surface/80",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg border text-lg leading-none shadow-[0_1px_0_0_rgb(255_255_255/0.12)_inset,0_4px_10px_-6px_rgba(0,0,0,0.6)]",
          color === "w"
            ? "border-black/10 bg-[#e6ebe2] text-[#1e2126]"
            : "border-white/10 bg-[#20261f] text-[#f1f3ef]",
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

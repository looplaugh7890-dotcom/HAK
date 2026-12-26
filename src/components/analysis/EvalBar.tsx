"use client";

import { cn } from "@/lib/utils";

export interface EvalBarProps {
  /** Evaluation from White's perspective, centipawns. `undefined` while unknown. */
  cp?: number;
  /** Moves to mate from White's perspective, when the score is a mate. */
  mate?: number;
  /** True while the engine is still searching this position. */
  live?: boolean;
  /** Shown under the bar; defaults to the formatted evaluation. */
  caption?: string;
  className?: string;
}

/**
 * The vertical evaluation bar: White's share grows upwards from the bottom.
 *
 * The fill uses a logistic curve (`tanh`) rather than a linear scale, so a
 * playable ±1 pawn edge is visible while ±8 pawns still fills the bar. Mate
 * scores snap to a full bar. The number is always shown as text as well, so
 * the bar is never the only carrier of the evaluation.
 */
function whiteSharePercent(cp: number): number {
  const clamped = Math.max(-1200, Math.min(1200, cp));
  return 50 + 50 * Math.tanh(clamped / 800);
}

/** `+1.24`, `-0.35`, `+M4`, `#` (mate already delivered) — the same wording used everywhere on screen. */
export function formatEval(cp: number | undefined, mate: number | undefined): string {
  if (mate === 0) return "#";
  if (mate !== undefined) return `${mate > 0 ? "+" : "-"}M${Math.abs(mate)}`;
  if (cp === undefined) return "–";
  const pawns = cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

export function EvalBar({ cp, mate, live, caption, className }: EvalBarProps) {
  const share =
    mate !== undefined && mate !== 0
      ? mate > 0
        ? 100
        : 0
      : whiteSharePercent(cp ?? 0);
  const text = formatEval(cp, mate);

  return (
    <div className={cn("flex w-12 shrink-0 flex-col items-center gap-1.5", className)}>
      <div
        role="img"
        aria-label={`Evaluation ${text} for White`}
        className="relative min-h-40 w-12 flex-1 overflow-hidden rounded-md border border-border"
        style={{ backgroundColor: "var(--eval-black)" }}
      >
        <div
          className="absolute inset-x-0 bottom-0 transition-[height] duration-500 ease-out"
          style={{ height: `${share}%`, backgroundColor: "var(--eval-white)" }}
        />
        {live ? (
          <span
            aria-hidden="true"
            className="absolute top-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-success animate-pulse"
          />
        ) : null}
      </div>
      <span
        className={cn(
          "font-mono text-xs tabular-nums",
          (mate ?? cp ?? 0) > 0 ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {text}
      </span>
      {caption ? (
        <span className="w-full text-center text-xs leading-tight text-muted-foreground">
          {caption}
        </span>
      ) : null}
    </div>
  );
}

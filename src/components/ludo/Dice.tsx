"use client";

import type { LudoColor } from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

/**
 * Ivory six-sided die with ink pips (D22).
 *
 * Renders as a button when `onClick` is supplied (so it can be rolled with
 * mouse, touch or keyboard) and as a presentational die otherwise. A change
 * of `rollKey` remounts the cube so the roll animation replays for each new
 * throw; a null value shows a blank die before the first roll.
 */

/** Active pip positions on the 3 × 3 grid, indexed 0..8 (row-major). */
const PIPS: Record<number, readonly number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export interface DiceProps {
  /** Face to show; null before the first roll. */
  value: number | null;
  /** Monotonic roll counter: changing it replays the roll animation. */
  rollKey?: number | string;
  onClick?: () => void;
  disabled?: boolean;
  size?: "md" | "lg";
  /** Tints the focus ring in the roller's colour. */
  color?: LudoColor | null;
  label?: string;
  className?: string;
}

export function Dice({
  value,
  rollKey,
  onClick,
  disabled = false,
  size = "md",
  color = null,
  label,
  className,
}: DiceProps) {
  const face = value !== null && value >= 1 && value <= 6 ? value : null;
  const active = new Set(face ? PIPS[face] : []);
  const interactive = typeof onClick === "function";
  const animate = face !== null && rollKey !== undefined;
  const description =
    face === null ? "Die not rolled yet" : `Die showing ${face}`;
  const classes = cn(
    "ludo-die",
    size === "lg" && "ludo-die-lg",
    interactive && "ludo-die-interactive",
    animate && "is-rolling",
    className,
  );
  const pips = Array.from({ length: 9 }, (_, index) => (
    <span
      key={index}
      className={cn("ludo-die-pip", !active.has(index) && "is-off")}
      aria-hidden="true"
    />
  ));

  if (interactive) {
    return (
      <button
        key={`${rollKey ?? 0}`}
        type="button"
        className={classes}
        data-ludo-color={color ?? undefined}
        onClick={onClick}
        disabled={disabled}
        aria-label={label ?? (face === null ? "Roll the die" : `Roll the die (showing ${face})`)}
      >
        {pips}
      </button>
    );
  }

  return (
    <span
      key={`${rollKey ?? 0}`}
      className={classes}
      data-ludo-color={color ?? undefined}
      role="img"
      aria-label={label ?? description}
    >
      {pips}
    </span>
  );
}

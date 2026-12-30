"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_DICE_SKIN,
  resolveDiceSkin,
  type LudoDiceSkinId,
} from "@/lib/ludo/diceSkins";
import type { LudoColor } from "@/lib/ludo/types";
import { useSettings, useSettingsHydrated } from "@/stores/settings-store";
import { cn } from "@/lib/utils";

/**
 * Glossy six-sided die with deep ink pips (D22, darkened + animated in D23
 * polish, skinnable in D25).
 *
 * Renders as a button when `onClick` is supplied (so it can be rolled with
 * mouse, touch or keyboard) and as a presentational die otherwise. A change
 * of `rollKey` remounts the cube so the tumble animation replays for each new
 * throw, and while the tumble plays the pips flicker through random faces
 * before settling on the real rolled value. A null value shows a blank die
 * before the first roll. Reduced-motion users get the settled face only.
 *
 * Colours come from `data-dice-skin` (see globals.css). An explicit `skin`
 * prop wins (used by picker previews); otherwise the stored preference is
 * read hydration-safely so server HTML and the first client paint agree.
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

const FACE_FLICKER_MS = 55;
/** Must finish at or just before the CSS tumble settles (`ludo-die-roll`). */
const SETTLE_MS = 390;

export interface DiceProps {
  /** Face to show; null before the first roll. */
  value: number | null;
  /** Monotonic roll counter: changing it replays the roll animation. */
  rollKey?: number | string;
  onClick?: () => void;
  disabled?: boolean;
  size?: "sm" | "md" | "lg";
  /** Tints the focus ring in the roller's colour. */
  color?: LudoColor | null;
  /** Explicit skin override (picker previews); defaults to the stored setting. */
  skin?: LudoDiceSkinId;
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
  skin,
  label,
  className,
}: DiceProps) {
  const storedSkin = useSettings((state) => state.diceSkin);
  const hydrated = useSettingsHydrated();
  const skinId = resolveDiceSkin(
    skin ?? (hydrated ? storedSkin : DEFAULT_DICE_SKIN),
  );

  const face = value !== null && value >= 1 && value <= 6 ? value : null;
  const interactive = typeof onClick === "function";
  const animate = face !== null && rollKey !== undefined;

  // Face shown on the pips while the die tumbles; null means show the real roll.
  const [shuffleFace, setShuffleFace] = useState<number | null>(null);

  useEffect(() => {
    if (!animate || face === null) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const interval = window.setInterval(() => {
      setShuffleFace(1 + Math.floor(Math.random() * 6));
    }, FACE_FLICKER_MS);
    const settle = window.setTimeout(() => {
      window.clearInterval(interval);
      setShuffleFace(null);
    }, SETTLE_MS);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(settle);
    };
  }, [animate, face, rollKey]);

  const shownFace = shuffleFace ?? face;
  const active = new Set(shownFace ? PIPS[shownFace] : []);
  const description =
    face === null ? "Die not rolled yet" : `Die showing ${face}`;
  const classes = cn(
    "ludo-die",
    size === "sm" && "ludo-die-sm",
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
        data-dice-skin={skinId}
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
      data-dice-skin={skinId}
      role="img"
      aria-label={label ?? description}
    >
      {pips}
    </span>
  );
}

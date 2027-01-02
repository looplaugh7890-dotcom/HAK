"use client";

import type { CSSProperties } from "react";
import type { SnakeColor } from "@/lib/snake/types";
import { cn } from "@/lib/utils";

/**
 * 3D CSS cube die for Snakes & Ladders.
 *
 * The cube has six real faces (1 front, 6 back, 3 right, 4 left, 5 top,
 * 2 bottom). Showing a face is a rotation of the whole cube (`rotateX` /
 * `rotateY`), so changing `value` visibly rolls the cube over instead of
 * swapping pips. `rollKey` (the state's monotonic `rolls` counter) adds full
 * 360-degree turns on both axes and alternates a toss class, so every throw
 * tumbles across the board and settles on the rolled face. Reduced-motion
 * users get the settled face with no transition or toss.
 *
 * Renders as a button when `onClick` is supplied and as a presentational die
 * otherwise (for example inside the board's dice band or the result card).
 */

const PIPS: Record<number, readonly number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** Cube orientation `{ rx, ry }` that brings each face to the viewer. */
const ORIENTATION: Record<number, { rx: number; ry: number }> = {
  1: { rx: 0, ry: 0 },
  2: { rx: 90, ry: 0 },
  3: { rx: 0, ry: -90 },
  4: { rx: 0, ry: 90 },
  5: { rx: -90, ry: 0 },
  6: { rx: 0, ry: 180 },
};

const FACES = [1, 2, 3, 4, 5, 6] as const;

function normaliseFace(value: number | null): number {
  return value !== null && value >= 1 && value <= 6 ? Math.floor(value) : 1;
}

export interface SnakeDiceProps {
  /** Face to show; null before the first roll (shown as a blank-faced 1). */
  value: number | null;
  /** Monotonic roll counter: changing it rolls the cube to the new face. */
  rollKey?: number;
  size?: "sm" | "md" | "lg";
  /** Tints the die's frame and focus ring in the roller's colour. */
  color?: SnakeColor | null;
  onClick?: () => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export function SnakeDice({
  value,
  rollKey,
  size = "md",
  color = null,
  onClick,
  disabled = false,
  label,
  className,
}: SnakeDiceProps) {
  const rolled = value !== null && value >= 1 && value <= 6;
  const face = normaliseFace(rolled ? value : null);
  const base = ORIENTATION[face];
  const rolls = rollKey === undefined ? 0 : Math.max(0, Math.floor(rollKey));
  const rx = base.rx + rolls * 360;
  const ry = base.ry + rolls * 360;
  const rolling = rollKey !== undefined && rolls > 0;
  const tossClass = rolling ? (rolls % 2 === 0 ? "toss-a" : "toss-b") : undefined;

  const cube = (
    <span
      className={cn(
        "snake-dice-toss",
        tossClass,
        !rolled && "is-blank",
      )}
    >
      <span
        className="snake-dice-cube"
        style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}
        aria-hidden="true"
      >
        {FACES.map((faceValue) => {
          const active = new Set(PIPS[faceValue]);
          return (
            <span
              key={faceValue}
              className={`snake-dice-face snake-dice-face-${faceValue}`}
            >
              {Array.from({ length: 9 }, (_, index) => (
                <span
                  key={index}
                  className={cn(
                    "snake-dice-pip",
                    !active.has(index) && "is-off",
                  )}
                />
              ))}
            </span>
          );
        })}
      </span>
    </span>
  );

  const classes = cn(
    "snake-dice",
    size === "sm" && "snake-dice-sm",
    size === "lg" && "snake-dice-lg",
    typeof onClick === "function" && "snake-dice-interactive",
    className,
  );
  const style = {
    "--dice-size":
      size === "sm" ? "2.25rem" : size === "lg" ? "4rem" : "3.35rem",
  } as CSSProperties;

  if (typeof onClick === "function") {
    return (
      <button
        type="button"
        className={classes}
        data-snake-color={color ?? undefined}
        onClick={onClick}
        disabled={disabled}
        style={style}
        aria-label={
          label ??
          (rolled ? `Roll the die (showing ${face})` : "Roll the die")
        }
      >
        {cube}
      </button>
    );
  }

  return (
    <span
      className={classes}
      data-snake-color={color ?? undefined}
      style={style}
      role="img"
      aria-label={
        label ??
        (rolled ? `Die showing ${face}` : "Die not rolled yet")
      }
    >
      {cube}
    </span>
  );
}

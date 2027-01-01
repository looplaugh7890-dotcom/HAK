"use client";

import {
  Crown,
  Droplets,
  Flower2,
  Ghost,
  Heart,
  Leaf,
  Moon,
  Rocket,
  Sparkles,
  Star,
  Sun,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  DOODLE_AVATAR_LABELS,
  DOODLE_AVATAR_OPTIONS,
  type DoodleAvatar,
} from "@/lib/doodlerush/types";
import { cn } from "@/lib/utils";

/**
 * DoodleRush avatars: twelve friendly ink marks, each with its own tint.
 * Colours and gradients live in globals.css under `[data-doodle-avatar]`.
 */

export const DOODLE_AVATAR_ICONS: Record<DoodleAvatar, LucideIcon> = {
  splash: Droplets,
  spark: Sparkles,
  bloom: Flower2,
  bolt: Zap,
  crown: Crown,
  ghost: Ghost,
  heart: Heart,
  rocket: Rocket,
  leaf: Leaf,
  sun: Sun,
  moon: Moon,
  star: Star,
};

export function DoodleAvatarBadge({
  avatar,
  size = "md",
  className,
}: {
  avatar: DoodleAvatar;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = DOODLE_AVATAR_ICONS[avatar] ?? Sparkles;
  return (
    <span
      aria-hidden="true"
      data-doodle-avatar={avatar}
      className={cn(
        "doodle-avatar",
        size === "xs" && "doodle-avatar-xs",
        size === "sm" && "doodle-avatar-sm",
        size === "lg" && "doodle-avatar-lg",
        className,
      )}
    >
      <Icon />
    </span>
  );
}

export function DoodleAvatarPicker({
  value,
  onChange,
  disabled,
}: {
  value: DoodleAvatar;
  onChange: (avatar: DoodleAvatar) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Choose your avatar"
      className="grid grid-cols-6 gap-2"
    >
      {DOODLE_AVATAR_OPTIONS.map((avatar) => {
        const selected = avatar === value;
        return (
          <button
            key={avatar}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={DOODLE_AVATAR_LABELS[avatar]}
            title={DOODLE_AVATAR_LABELS[avatar]}
            disabled={disabled}
            onClick={() => onChange(avatar)}
            className={cn(
              "group flex items-center justify-center rounded-xl border p-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50",
              selected
                ? "border-primary bg-primary/10 shadow-[0_0_0_1px_color-mix(in_srgb,var(--primary)_35%,transparent)]"
                : "border-border/70 bg-background/40 hover:border-primary/40 hover:bg-secondary/60",
            )}
          >
            <DoodleAvatarBadge avatar={avatar} size="sm" />
          </button>
        );
      })}
    </div>
  );
}

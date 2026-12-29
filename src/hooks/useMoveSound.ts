"use client";

import { useCallback, useRef } from "react";
import { useSettings } from "@/stores/settings-store";

export type SoundKind =
  | "move"
  | "capture"
  | "check"
  | "castle"
  | "promote"
  | "illegal"
  | "win"
  | "lose"
  | "draw"
  | "tick"
  | "dice";

const SOURCES: Record<SoundKind, string> = {
  move: "/sounds/move.wav",
  capture: "/sounds/capture.wav",
  check: "/sounds/check.wav",
  castle: "/sounds/castle.wav",
  promote: "/sounds/promote.wav",
  illegal: "/sounds/illegal.wav",
  win: "/sounds/win.wav",
  lose: "/sounds/lose.wav",
  draw: "/sounds/draw.wav",
  tick: "/sounds/tick.wav",
  dice: "/sounds/dice.wav",
};

/**
 * Play a board sound effect.
 *
 * Audio elements are pooled and reused so rapid move sequences never allocate
 * (or GC) mid-animation. Every failure is swallowed: a blocked autoplay policy
 * or a missing file must never break gameplay.
 */
export function useMoveSound() {
  const enabled = useSettings((s) => s.moveSounds);
  const pool = useRef<Record<string, HTMLAudioElement[]>>({});
  const cursor = useRef<Record<string, number>>({});

  return useCallback(
    (kind: SoundKind) => {
      if (!enabled || typeof window === "undefined") return;

      try {
        const src = SOURCES[kind];
        let bucket = pool.current[src];

        if (!bucket) {
          bucket = Array.from({ length: 3 }, () => {
            const audio = new Audio(src);
            audio.preload = "auto";
            audio.volume = 0.7;
            return audio;
          });
          pool.current[src] = bucket;
          cursor.current[src] = 0;
        }

        const index = cursor.current[src] ?? 0;
        const audio = bucket[index % bucket.length];
        cursor.current[src] = index + 1;

        audio.currentTime = 0;
        void audio.play().catch(() => {
          /* autoplay blocked or file unavailable — ignore deliberately */
        });
      } catch {
        /* never let audio failures reach the game loop */
      }
    },
    [enabled],
  );
}

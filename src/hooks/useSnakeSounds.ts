"use client";

import { useEffect, useRef } from "react";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import {
  snakeSoundCues,
  snakeSoundSnapshot,
  type SnakeSoundCue,
} from "@/lib/snake/sounds";
import type { SnakeState } from "@/lib/snake/types";

const CUE_SOUND: Record<SnakeSoundCue, SoundKind> = {
  dice: "dice",
  move: "move",
  ladder: "promote",
  snake: "capture",
  win: "win",
};

/** Music-box style stagger: dice rattle, then the walk/portal, then the fanfare. */
const CUE_DELAY_MS: Record<SnakeSoundCue, number> = {
  dice: 0,
  move: 380,
  ladder: 760,
  snake: 900,
  win: 1250,
};

/**
 * Plays board sounds for Snakes & Ladders state transitions.
 *
 * Watches the authoritative `SnakeState` rather than click handlers so both
 * the local table and live rooms get identical cues — including bot and
 * opponent rolls: a dice rattle on every roll, a step knock for a plain move,
 * a rising chime for a ladder, a heavier hit for a snake and a win flourish
 * when the game ends. The first state seen (mount, rematch reset, reconnect
 * snapshot) stays silent, and all playback obeys the shared `moveSounds`
 * setting and swallows autoplay failures.
 */
export function useSnakeSounds(state: SnakeState | null) {
  const playSound = useMoveSound();
  const previousRef = useRef<ReturnType<typeof snakeSoundSnapshot>>(null);

  useEffect(() => {
    const previous = previousRef.current;
    const current = snakeSoundSnapshot(state);
    previousRef.current = current;
    if (!state || !current) return;

    const cues = snakeSoundCues(previous, state);
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (const cue of cues) {
      const delay = CUE_DELAY_MS[cue];
      if (delay <= 0) {
        playSound(CUE_SOUND[cue]);
      } else {
        timers.push(
          setTimeout(() => {
            playSound(CUE_SOUND[cue]);
          }, delay),
        );
      }
    }

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [state, playSound]);
}

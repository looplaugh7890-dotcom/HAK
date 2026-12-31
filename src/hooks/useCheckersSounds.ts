"use client";

import { useEffect, useRef } from "react";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import {
  checkersSoundCues,
  checkersSoundSnapshot,
  type CheckersSoundCue,
} from "@/lib/checkers/sounds";
import type { CheckersState } from "@/lib/checkers/types";

const CUE_SOUND: Record<CheckersSoundCue, SoundKind> = {
  move: "move",
  capture: "capture",
  promote: "promote",
  win: "win",
  draw: "draw",
};

/**
 * Plays board sounds for Checkers state transitions.
 *
 * Watches the authoritative `CheckersState` rather than individual click
 * handlers so both the local table and live rooms get identical cues —
 * including bot moves, opponent moves and server-driven updates: a knock for
 * a quiet move, a heavier hit for jumps, a chime when a man is crowned and a
 * flourish when the game ends. The first state seen (mount, rematch reset,
 * reconnect snapshot) stays silent, and all playback obeys the shared
 * `moveSounds` setting and swallows autoplay failures.
 */
export function useCheckersSounds(state: CheckersState | null) {
  const playSound = useMoveSound();
  const previousRef = useRef<ReturnType<typeof checkersSoundSnapshot>>(null);

  useEffect(() => {
    const previous = previousRef.current;
    const current = checkersSoundSnapshot(state);
    previousRef.current = current;
    if (!state || !current) return;

    const cues = checkersSoundCues(previous, state);
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    for (const cue of cues) {
      if (cue === "win" || cue === "draw") {
        // Let the final move sound land before the end-of-game flourish.
        timers.push(setTimeout(() => playSound(CUE_SOUND[cue]), 180));
      } else {
        playSound(CUE_SOUND[cue]);
      }
    }

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [state, playSound]);
}

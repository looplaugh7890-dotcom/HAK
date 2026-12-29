"use client";

import { useEffect, useRef } from "react";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import {
  ludoSoundCues,
  ludoSoundSnapshot,
  type LudoSoundCue,
} from "@/lib/ludo/sounds";
import type { LudoState } from "@/lib/ludo/types";

const CUE_SOUND: Record<Exclude<LudoSoundCue, "win">, SoundKind> = {
  dice: "dice",
  move: "move",
  capture: "capture",
  home: "promote",
};

/**
 * Plays board sounds for Ludo state transitions (D23 polish).
 *
 * Watches the authoritative `LudoState` rather than individual click handlers
 * so both the local table and live rooms get identical cues — including bot
 * rolls, opponent moves and server-driven updates: a dice rattle on every
 * roll, a knock for a move, a heavier hit for a capture, a chime for reaching
 * home and a win flourish when the game ends. The first state seen (mount,
 * rematch reset, reconnect snapshot) stays silent, and all playback obeys the
 * shared `moveSounds` setting and swallows autoplay failures.
 */
export function useLudoSounds(state: LudoState | null) {
  const playSound = useMoveSound();
  const previousRef = useRef<ReturnType<typeof ludoSoundSnapshot>>(null);

  useEffect(() => {
    const previous = previousRef.current;
    const current = ludoSoundSnapshot(state);
    previousRef.current = current;
    if (!state || !current) return;

    const cues = ludoSoundCues(previous, state);
    let winTimer: ReturnType<typeof setTimeout> | null = null;

    for (const cue of cues) {
      if (cue === "win") {
        // Let the final move sound land before the win flourish.
        winTimer = setTimeout(() => playSound("win"), 180);
      } else {
        playSound(CUE_SOUND[cue]);
      }
    }

    return () => {
      if (winTimer !== null) clearTimeout(winTimer);
    };
  }, [state, playSound]);
}

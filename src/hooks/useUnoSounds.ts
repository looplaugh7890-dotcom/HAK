"use client";

import { useEffect, useRef } from "react";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import {
  unoSoundCues,
  unoSoundSnapshot,
  type UnoSoundCue,
  type UnoSoundSnapshot,
} from "@/lib/uno/sounds";
import type { PublicUnoState } from "@/lib/uno/types";

const CUE_SOUND: Record<UnoSoundCue, SoundKind> = {
  play: "move",
  special: "check",
  draw: "tick",
  penalty: "capture",
  uno: "promote",
  win: "win",
};

/**
 * Plays table sounds for UNO state transitions.
 *
 * Watches the authoritative snapshot rather than individual click handlers so
 * both the local table and live rooms get identical cues — including bot moves
 * and opponent moves. The first state seen (mount, rematch reset, reconnect)
 * stays silent, and all playback obeys the shared `moveSounds` setting and
 * swallows autoplay failures.
 */
export function useUnoSounds(state: PublicUnoState | null): void {
  const playSound = useMoveSound();
  const previousRef = useRef<UnoSoundSnapshot | null>(null);

  useEffect(() => {
    const next = state ? unoSoundSnapshot(state) : null;
    const previous = previousRef.current;
    previousRef.current = next;
    if (!state || !next) return;
    const cues = unoSoundCues(previous, state);
    for (const cue of cues) playSound(CUE_SOUND[cue]);
  }, [state, playSound]);
}

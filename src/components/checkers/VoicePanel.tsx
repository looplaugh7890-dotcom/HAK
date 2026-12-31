"use client";

import { useEffect, useRef } from "react";
import {
  AudioLines,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckersAvatar } from "@/components/checkers/CheckersPlayers";
import type { CheckersVoiceParticipant } from "@/lib/checkers/protocol";
import type { UseCheckersVoiceResult } from "@/components/checkers/useCheckersVoice";
import { cn } from "@/lib/utils";

/**
 * Voice chat controls + participant list for a Checkers room (D27).
 *
 * Renders the remote audio elements for `voice.remoteStreams` (one hidden
 * `<audio>` per connected peer) and keeps the buttons honest: unsupported
 * browsers, denied microphones and signalling failures all show a plain
 * message instead of pretending a call is live.
 */

export interface VoicePanelProps {
  voice: UseCheckersVoiceResult;
  participants: CheckersVoiceParticipant[];
  selfId: string | null;
  className?: string;
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.srcObject = stream;
    void element.play().catch(() => {
      // Autoplay policies should allow this (the user just clicked Join);
      // if a browser still blocks it, the stream is attached and ready.
    });
    return () => {
      element.srcObject = null;
    };
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

export function VoicePanel({
  voice,
  participants,
  selfId,
  className,
}: VoicePanelProps) {
  const {
    supported,
    joined,
    joining,
    muted,
    speaking,
    error,
    remoteStreams,
    join,
    leave,
    toggleMute,
  } = voice;

  const inCall = participants.length;
  const connectedPeers = Object.keys(remoteStreams).length;

  let statusLine: string;
  if (!supported) {
    statusLine = "Not available in this browser";
  } else if (joining) {
    statusLine = "Starting your microphone…";
  } else if (joined) {
    statusLine =
      inCall > 1
        ? `${inCall} in call · ${connectedPeers} connected`
        : "You're on voice — waiting for others";
  } else if (inCall > 0) {
    statusLine = `${inCall} ${inCall === 1 ? "person" : "people"} on voice`;
  } else {
    statusLine = "No one is on voice yet";
  }

  return (
    <section
      className={cn("panel rounded-xl p-3.5", className)}
      aria-label="Voice chat"
    >
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-primary/25 bg-primary/[0.08] text-primary">
          <AudioLines className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold tracking-tight">Voice chat</h2>
          <p className="truncate text-[11px] text-muted-foreground">
            {statusLine}
          </p>
        </div>
        {joined ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10.5px] font-semibold text-success">
            <Radio className="size-3" aria-hidden="true" />
            Live
          </span>
        ) : null}
      </div>

      {/* Remote peer audio (invisible). */}
      <div aria-hidden="true">
        {participants.map((participant) => {
          if (participant.socketId === selfId) return null;
          const stream = remoteStreams[participant.socketId];
          if (!stream) return null;
          return (
            <RemoteAudio key={participant.socketId} stream={stream} />
          );
        })}
      </div>

      {!supported ? (
        <p className="mt-3 rounded-lg border border-border/80 bg-surface/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          Voice chat needs a browser with WebRTC and microphone access. Text
          chat still works everywhere.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {joined ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={muted ? "default" : "outline"}
                  className="h-8 gap-1.5"
                  onClick={toggleMute}
                  aria-pressed={muted}
                >
                  {muted ? (
                    <MicOff className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Mic className="size-3.5" aria-hidden="true" />
                  )}
                  {muted ? "Unmute" : "Mute"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 text-destructive hover:text-destructive"
                  onClick={leave}
                >
                  <PhoneOff className="size-3.5" aria-hidden="true" />
                  Leave voice
                </Button>
                <span
                  className={cn(
                    "ml-auto inline-flex items-center gap-1.5 text-[11px] font-medium",
                    speaking && !muted ? "text-success" : "text-dim",
                  )}
                  aria-live="polite"
                >
                  {speaking && !muted ? (
                    <>
                      <AudioLines className="size-3.5" aria-hidden="true" />
                      Speaking
                    </>
                  ) : muted ? (
                    <>
                      <MicOff className="size-3" aria-hidden="true" />
                      Muted
                    </>
                  ) : (
                    <>
                      <Headphones className="size-3.5" aria-hidden="true" />
                      Listening
                    </>
                  )}
                </span>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5"
                  onClick={() => void join()}
                  disabled={joining}
                >
                  <Mic className="size-3.5" aria-hidden="true" />
                  {joining ? "Starting…" : "Join voice"}
                </Button>
                <span className="text-[11px] leading-snug text-dim">
                  Peer-to-peer audio — mic stays off until you join.
                </span>
              </>
            )}
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs leading-relaxed text-destructive"
            >
              <TriangleAlert
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{error}</span>
            </p>
          ) : null}
        </>
      )}

      {participants.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1.5">
          {participants.map((participant) => {
            const isSelf = participant.socketId === selfId;
            const isSpeaking = isSelf && speaking && !muted;
            const isMuted = participant.muted;
            return (
              <li
                key={participant.socketId}
                className="flex items-center gap-2 rounded-lg border border-border/70 bg-surface/40 px-2.5 py-1.5"
              >
                <CheckersAvatar
                  color={participant.color}
                  name={participant.name}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                  {participant.name}
                  {isSelf ? (
                    <span className="ml-1.5 font-normal text-dim">You</span>
                  ) : null}
                </span>
                {isSpeaking ? (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-success">
                    <AudioLines className="size-3" aria-hidden="true" />
                    Speaking
                  </span>
                ) : isMuted ? (
                  <span
                    className="text-dim"
                    title="Muted"
                    aria-label="Muted"
                  >
                    <MicOff className="size-3.5" aria-hidden="true" />
                  </span>
                ) : (
                  <span
                    className="text-success"
                    title="Unmuted"
                    aria-label="Unmuted"
                  >
                    <Mic className="size-3.5" aria-hidden="true" />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

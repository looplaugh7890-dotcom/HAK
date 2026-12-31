"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Socket } from "socket.io-client";
import { emitWithAck } from "@/lib/checkers/client";
import type {
  CheckersAck,
  CheckersVoiceJoinAck,
  CheckersVoiceParticipant,
  CheckersVoiceSignalData,
  CheckersVoiceSignalPayload,
} from "@/lib/checkers/protocol";

/**
 * WebRTC voice mesh for a Checkers room (D27).
 *
 * Audio flows peer-to-peer; the `/checkers` namespace only relays join/leave/
 * mute state and SDP/ICE signalling (`checkers:voice-join`,
 * `checkers:voice-state`, `checkers:voice-signal`). To avoid glare each pair
 * has one deterministic initiator: the peer with the lexicographically smaller
 * socket id creates the offer, the other answers. A connection is created
 * lazily when the server's participant list says the other side is in voice,
 * and closed as soon as they leave.
 *
 * Mute is implemented twice on purpose: the local track is disabled (peers
 * receive silence) and the muted flag is broadcast so the UI can show it.
 * Speaking detection is purely local (WebAudio RMS with a short hold) and
 * never leaves the browser.
 *
 * Honest failure modes: unsupported browsers get `supported: false`; denied
 * or missing microphones surface a specific message in `error`; on strict
 * NATs without a configured TURN server a peer connection can fail, which
 * drops that peer's stream and retries from the initiator side.
 */

const STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302",
];
const SPEAK_ON_RMS = 0.045;
const SPEAK_OFF_RMS = 0.02;
const SPEAK_HOLD_MS = 250;
const ANALYSER_FFT_SIZE = 512;

export type VoiceRemoteStreams = Record<string, MediaStream>;

export interface UseCheckersVoiceResult {
  /** False in browsers without WebRTC / getUserMedia. */
  supported: boolean;
  joined: boolean;
  joining: boolean;
  muted: boolean;
  /** Local microphone is picking up speech (never sent to the server). */
  speaking: boolean;
  error: string | null;
  /** Remote audio streams keyed by the peer's socket id. */
  remoteStreams: VoiceRemoteStreams;
  join: () => Promise<void>;
  leave: () => void;
  toggleMute: () => void;
  clearError: () => void;
}

function voiceSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  return (
    typeof RTCPeerConnection !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

const subscribeNever = () => () => {};

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: STUN_URLS }];
  // Optional TURN relay for strict NATs. Next.js inlines these static
  // `process.env.NEXT_PUBLIC_*` reads at build time. Unset = STUN only.
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    const urls = turnUrl
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        username: process.env.NEXT_PUBLIC_TURN_USERNAME ?? "",
        credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL ?? "",
      });
    }
  }
  return servers;
}

function microphoneErrorMessage(error: unknown): string {
  const name =
    error instanceof Error || (typeof DOMException !== "undefined" && error instanceof DOMException)
      ? (error as { name?: string }).name ?? ""
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Microphone permission was blocked. Allow microphone access for this site and try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No microphone was found. Connect one and try again.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your microphone is in use by another app. Close it and try again.";
    case "SecurityError":
      return "Voice chat needs a secure connection (HTTPS or localhost).";
    default:
      return "Could not start voice chat. Check your microphone and try again.";
  }
}

export function useCheckersVoice(
  socket: Socket | null,
  selfId: string | null,
  participants: CheckersVoiceParticipant[],
): UseCheckersVoiceResult {
  const supported = useSyncExternalStore(
    subscribeNever,
    voiceSupported,
    () => false,
  );

  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<VoiceRemoteStreams>({});

  const socketRef = useRef<Socket | null>(socket);
  const selfIdRef = useRef<string | null>(selfId);
  const joinedRef = useRef(false);
  const joiningRef = useRef(false);
  const mutedRef = useRef(false);
  const speakingRef = useRef(false);
  const sessionRef = useRef(0);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(
    new Map(),
  );
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const offerToRef = useRef<(remoteId: string) => void>(() => {});

  useEffect(() => {
    socketRef.current = socket;
  }, [socket]);

  useEffect(() => {
    selfIdRef.current = selfId;
  }, [selfId]);

  const closePeer = useCallback((remoteId: string) => {
    const pc = peersRef.current.get(remoteId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Already closed.
      }
      peersRef.current.delete(remoteId);
    }
    pendingCandidatesRef.current.delete(remoteId);
    setRemoteStreams((prev) => {
      if (!(remoteId in prev)) return prev;
      const next = { ...prev };
      delete next[remoteId];
      return next;
    });
  }, []);

  const resetVoice = useCallback(() => {
    sessionRef.current += 1;
    joinedRef.current = false;
    joiningRef.current = false;
    mutedRef.current = false;
    speakingRef.current = false;
    for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
    pendingCandidatesRef.current.clear();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      void ctx.close().catch(() => {
        // Ignore a context that was already closed.
      });
    }
    const stream = localStreamRef.current;
    localStreamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    setJoined(false);
    setJoining(false);
    setMuted(false);
    setSpeaking(false);
    setRemoteStreams((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, [closePeer]);

  const sendSignal = useCallback((to: string, data: CheckersVoiceSignalData) => {
    const current = socketRef.current;
    if (!current || !joinedRef.current) return;
    current.emit("checkers:voice-signal", { to, data });
  }, []);

  const flushCandidates = useCallback(async (remoteId: string) => {
    const pc = peersRef.current.get(remoteId);
    const queue = pendingCandidatesRef.current.get(remoteId);
    if (!pc || !queue || queue.length === 0) return;
    pendingCandidatesRef.current.delete(remoteId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // A candidate can go stale if the peer connection moved on.
      }
    }
  }, []);

  const ensurePeer = useCallback(
    (remoteId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServers() });
      peersRef.current.set(remoteId, pc);

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const json = event.candidate.toJSON();
        sendSignal(remoteId, {
          type: "candidate",
          candidate: {
            candidate: json.candidate,
            sdpMid: json.sdpMid ?? null,
            sdpMLineIndex: json.sdpMLineIndex ?? null,
            usernameFragment: json.usernameFragment ?? null,
          },
        });
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        setRemoteStreams((prev) =>
          prev[remoteId] === stream ? prev : { ...prev, [remoteId]: stream },
        );
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState !== "failed") return;
        if (peersRef.current.get(remoteId) !== pc) return;
        // Drop the dead link. The deterministic initiator offers again; the
        // other side just waits for that fresh offer.
        closePeer(remoteId);
        const self = selfIdRef.current;
        if (joinedRef.current && self && self < remoteId) {
          offerToRef.current(remoteId);
        }
      };

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
      }
      return pc;
    },
    [closePeer, sendSignal],
  );

  const offerTo = useCallback(
    async (remoteId: string) => {
      if (!joinedRef.current || peersRef.current.has(remoteId)) return;
      try {
        const pc = ensurePeer(remoteId);
        const offer = await pc.createOffer();
        if (!joinedRef.current || peersRef.current.get(remoteId) !== pc) {
          return;
        }
        await pc.setLocalDescription(offer);
        sendSignal(remoteId, {
          type: "offer",
          sdp: pc.localDescription?.sdp ?? offer.sdp ?? "",
        });
      } catch (offerError) {
        console.warn("[checkers] voice offer failed", offerError);
        closePeer(remoteId);
      }
    },
    [ensurePeer, sendSignal, closePeer],
  );

  useEffect(() => {
    offerToRef.current = (remoteId: string) => {
      void offerTo(remoteId);
    };
  }, [offerTo]);

  const handleSignal = useCallback(
    async (payload: CheckersVoiceSignalPayload) => {
      if (!joinedRef.current) return;
      const { from, data } = payload;
      if (!from || from === selfIdRef.current) return;
      try {
        if (data.type === "offer") {
          let pc = peersRef.current.get(from);
          if (pc && pc.signalingState === "stable" && pc.remoteDescription) {
            // A fresh offer on an existing link means the other side rebuilt
            // its connection; start from a clean peer too.
            closePeer(from);
            pc = undefined;
          }
          const peer = pc ?? ensurePeer(from);
          await peer.setRemoteDescription({ type: "offer", sdp: data.sdp });
          await flushCandidates(from);
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          sendSignal(from, {
            type: "answer",
            sdp: peer.localDescription?.sdp ?? answer.sdp ?? "",
          });
        } else if (data.type === "answer") {
          const pc = peersRef.current.get(from);
          if (!pc || pc.signalingState !== "have-local-offer") return;
          await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
          await flushCandidates(from);
        } else if (data.type === "candidate") {
          const candidate = data.candidate;
          if (!candidate) return;
          const pc = peersRef.current.get(from);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(candidate);
            } catch {
              // Ignore stale candidates.
            }
          } else {
            const queue = pendingCandidatesRef.current.get(from) ?? [];
            queue.push(candidate);
            pendingCandidatesRef.current.set(from, queue);
          }
        }
      } catch (signalError) {
        console.warn("[checkers] voice signalling failed", signalError);
      }
    },
    [closePeer, ensurePeer, flushCandidates, sendSignal],
  );

  const startSpeaking = useCallback((stream: MediaStream) => {
    const AudioCtor =
      window.AudioContext ??
      (
        window as unknown as {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!AudioCtor) return;
    try {
      const ctx = new AudioCtor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = ANALYSER_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      void ctx.resume().catch(() => {});
      const data = new Uint8Array(analyser.fftSize);
      let lastLoudAt = 0;
      const tick = () => {
        const current = analyserRef.current;
        if (!current) return;
        current.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const value = (data[i] - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / data.length);
        const now = performance.now();
        if (mutedRef.current) {
          if (speakingRef.current) {
            speakingRef.current = false;
            setSpeaking(false);
          }
        } else if (rms > SPEAK_ON_RMS) {
          lastLoudAt = now;
          if (!speakingRef.current) {
            speakingRef.current = true;
            setSpeaking(true);
          }
        } else if (
          speakingRef.current &&
          rms < SPEAK_OFF_RMS &&
          now - lastLoudAt > SPEAK_HOLD_MS
        ) {
          speakingRef.current = false;
          setSpeaking(false);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (detectError) {
      console.warn("[checkers] speaking detection unavailable", detectError);
    }
  }, []);

  const join = useCallback(async () => {
    if (joinedRef.current || joiningRef.current) return;
    if (!supported) {
      setError("Voice chat is not supported in this browser.");
      return;
    }
    const currentSocket = socketRef.current;
    if (!currentSocket || !currentSocket.connected) {
      setError("You're offline. Reconnect before joining voice.");
      return;
    }
    joiningRef.current = true;
    setJoining(true);
    setError(null);
    const session = sessionRef.current;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (mediaError) {
      if (sessionRef.current === session) {
        joiningRef.current = false;
        setJoining(false);
        setError(microphoneErrorMessage(mediaError));
      }
      return;
    }

    if (sessionRef.current !== session || !currentSocket.connected) {
      for (const track of stream.getTracks()) track.stop();
      if (sessionRef.current === session) {
        joiningRef.current = false;
        setJoining(false);
        setError("The connection dropped while starting voice. Try again.");
      }
      return;
    }

    localStreamRef.current = stream;
    // Accept offers as soon as the server starts broadcasting our presence.
    joinedRef.current = true;

    let ack: CheckersAck<CheckersVoiceJoinAck>;
    try {
      ack = await emitWithAck<CheckersAck<CheckersVoiceJoinAck>>(
        currentSocket,
        "checkers:voice-join",
      );
    } catch {
      ack = {
        ok: false,
        code: "Timeout",
        error: "The voice server did not answer. Try again.",
      };
    }

    if (sessionRef.current !== session) {
      // Left, disconnected or unmounted while waiting for the ack.
      if (localStreamRef.current === stream) localStreamRef.current = null;
      joinedRef.current = false;
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    if (!ack.ok) {
      joinedRef.current = false;
      localStreamRef.current = null;
      for (const track of stream.getTracks()) track.stop();
      joiningRef.current = false;
      setJoining(false);
      setError(ack.error);
      return;
    }

    joinedRef.current = true;
    joiningRef.current = false;
    mutedRef.current = false;
    setJoined(true);
    setJoining(false);
    setMuted(false);
    startSpeaking(stream);
  }, [supported, startSpeaking]);

  const leave = useCallback(() => {
    const wasInVoice = joinedRef.current;
    resetVoice();
    setError(null);
    if (wasInVoice) {
      const current = socketRef.current;
      if (current && current.connected) {
        void emitWithAck<CheckersAck>(current, "checkers:voice-leave").catch(
          () => {},
        );
      }
    }
  }, [resetVoice]);

  const toggleMute = useCallback(() => {
    if (!joinedRef.current) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    const stream = localStreamRef.current;
    if (stream) {
      for (const track of stream.getAudioTracks()) track.enabled = !next;
    }
    if (next && speakingRef.current) {
      speakingRef.current = false;
      setSpeaking(false);
    }
    const current = socketRef.current;
    if (current && current.connected) {
      current.emit("checkers:voice-state", { muted: next });
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  // Relay signals while this socket is alive; a disconnect always ends voice
  // (the server drops the participant and socket ids change on reconnect).
  useEffect(() => {
    if (!socket) return;
    const onSignal = (payload: CheckersVoiceSignalPayload) => {
      void handleSignal(payload);
    };
    const onDisconnect = () => {
      resetVoice();
    };
    socket.on("checkers:voice-signal", onSignal);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("checkers:voice-signal", onSignal);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, handleSignal, resetVoice]);

  // Release the microphone and close peers when the room unmounts.
  useEffect(() => {
    return () => {
      resetVoice();
    };
  }, [resetVoice]);

  // Keep the mesh in step with the server's voice roster: offer to peers we
  // initiate with, and close links to anyone who left voice.
  useEffect(() => {
    if (!joined) return;
    const self = selfId;
    if (!self) return;
    const active = new Set(participants.map((p) => p.socketId));
    for (const remoteId of [...peersRef.current.keys()]) {
      if (!active.has(remoteId)) closePeer(remoteId);
    }
    for (const participant of participants) {
      const remoteId = participant.socketId;
      if (!remoteId || remoteId === self) continue;
      if (self < remoteId && !peersRef.current.has(remoteId)) {
        void offerTo(remoteId);
      }
    }
  }, [joined, participants, selfId, offerTo, closePeer]);

  return {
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
    clearError,
  };
}

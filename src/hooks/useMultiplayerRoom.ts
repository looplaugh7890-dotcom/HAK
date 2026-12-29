"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import {
  createRoomSocket,
  promotionFromSan,
  sansKey,
  socketUrl,
  type ConnectionStatus,
  type RoomError,
  type RoomIdentity,
} from "@/lib/multiplayer/client";
import {
  CHAT_HISTORY_LIMIT,
  type ChatErrorPayload,
  type ChatMessage,
  type TakebackEvent,
} from "@/lib/multiplayer/protocol";
import type { PublicGameState } from "@/lib/multiplayer/gameState";
import { useGame } from "@/stores/game-store";

/**
 * Live multiplayer room state (Phase 5, D12).
 *
 * The server is the single writer: this hook never mutates a position
 * itself. It wires the socket, mirrors the authoritative `game:state`
 * snapshots into the game store, and turns *local* edits (the player moving
 * on the board) into `game:move` requests.
 *
 * Optimistic flow:
 * 1. The player moves → the store gains one ply → the watcher below notices
 *    `store === server + 1` and emits `game:move` with the server's `seq`.
 * 2. A matching `game:state` confirms it; a `game:error` rolls the store
 *    back to the authoritative state the server included.
 * 3. Any store edit that is *not* a confirmed +1 (take-back, branch) is
 *    overwritten with the server position — the server always wins.
 *
 * The board page gates interaction to the final ply and the player's own
 * colour, so step 3 only ever fires as a safety net.
 *
 * State is keyed by room id instead of being reset inside the effect: a
 * snapshot left over from another room simply does not match, so the hook
 * reports the idle values without a state write during the effect body.
 */

export interface MultiplayerRoom {
  /** Socket lifecycle; `connected` means setup finished server-side. */
  status: ConnectionStatus;
  /** This socket's own seat, from `game:you` (null until setup ends). */
  identity: RoomIdentity | null;
  /** Latest authoritative snapshot; null until the first `game:state`. */
  state: PublicGameState | null;
  /** Set when the server refused the room outright — there is nothing to show. */
  fatal: string | null;
  /** Take the guest seat (emitted only after `game:you` says we are a spectator). */
  join: (displayName: string) => void;
  resign: () => void;
  setEvalConsent: (enabled: boolean) => void;
  resync: () => void;
  /** Ephemeral room chat, oldest first (at most 50 messages). */
  messages: ChatMessage[];
  /** The pending takeback request, if any; null once accepted/declined/cancelled. */
  takeback: TakebackEvent | null;
  /** Ask the opponent to take back the last move (or move and reply). */
  requestTakeback: () => void;
  /** Answer the opponent's pending takeback request. */
  respondTakeback: (accept: boolean) => void;
  /** Withdraw your own pending takeback request. */
  cancelTakeback: () => void;
  /** Send a plain-text chat message to the room (server re-validates). */
  sendChat: (text: string) => void;
}

interface RoomSnapshot {
  /** Room these values belong to; anything else is treated as not-yet-connected. */
  roomId: string;
  status: ConnectionStatus;
  identity: RoomIdentity | null;
  state: PublicGameState | null;
  fatal: string | null;
  messages: ChatMessage[];
  takeback: TakebackEvent | null;
}

const IDLE: RoomSnapshot = {
  roomId: "",
  status: "connecting",
  identity: null,
  state: null,
  fatal: null,
  messages: [],
  takeback: null,
};

/** Copy the server snapshot into the game store (board + move list + meta). */
function adoptState(state: PublicGameState): void {
  useGame.getState().loadGame(state.sans, {
    meta: {
      white: state.players.white?.name ?? "Waiting for an opponent",
      black: state.players.black?.name ?? "Waiting for an opponent",
      result: state.result ?? "*",
    },
  });
}

const URL_MISSING =
  "NEXT_PUBLIC_SOCKET_URL is not set, so live play is unavailable. Add it to .env.local.";

export function useMultiplayerRoom(
  roomId: string,
  inviteToken: string | null,
): MultiplayerRoom {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(IDLE);

  const socketRef = useRef<Socket | null>(null);
  const stateRef = useRef<PublicGameState | null>(null);
  const identityRef = useRef<RoomIdentity | null>(null);
  /** Full SAN list of the move in flight, or null when nothing is pending. */
  const pendingRef = useRef<string[] | null>(null);
  const fatalRef = useRef<string | null>(null);

  /** Merge a patch into this room's snapshot (socket callbacks only). */
  const patch = useCallback(
    (part: Partial<Omit<RoomSnapshot, "roomId">>) => {
      setSnapshot((prev) =>
        prev.roomId === roomId
          ? { ...prev, ...part }
          : { ...IDLE, roomId, ...part },
      );
    },
    [roomId],
  );

  const urlMissing = socketUrl() === null;

  // ---------------------------------------------------------------------
  // Connection
  // ---------------------------------------------------------------------

  useEffect(() => {
    if (urlMissing) return;

    // Refs are per-connection scratch space; resetting them here is not a
    // React state write, so the effect body stays free of setState.
    stateRef.current = null;
    identityRef.current = null;
    pendingRef.current = null;
    fatalRef.current = null;
    // A stale position from another game must never show under this room;
    // the authoritative `game:state` arrives at the end of server setup.
    useGame.getState().loadGame([]);

    // `urlMissing` already proved the URL exists, so this cannot throw.
    const socket = createRoomSocket(roomId, inviteToken);
    socketRef.current = socket;

    /** Apply a server snapshot, resolving any optimistic move first. */
    const applyState = (next: PublicGameState): void => {
      const previous = stateRef.current;
      stateRef.current = next;
      patch({ state: next });

      const pending = pendingRef.current;
      if (pending) {
        if (sansKey(pending) === sansKey(next.sans)) {
          pendingRef.current = null; // confirmed
        } else if (
          previous &&
          sansKey(next.sans) === sansKey(previous.sans)
        ) {
          // Server has not seen our move yet — keep waiting for it.
        } else {
          // Server moved on without our move: its position is the truth.
          pendingRef.current = null;
          toast.info("The position was refreshed from the server.");
        }
      }

      if (pendingRef.current === null) {
        const storeSans = useGame.getState().plies.map((ply) => ply.san);
        if (sansKey(storeSans) !== sansKey(next.sans)) adoptState(next);
      }
    };

    socket.on("connect", () => {
      // A fresh connection supersedes any refusal from a previous attempt.
      patch({ status: "connected", fatal: null });
    });
    socket.on("disconnect", () => {
      patch({ status: socket.active ? "reconnecting" : "failed" });
    });
    socket.on("connect_error", () => {
      patch({ status: socket.active ? "reconnecting" : "failed" });
    });
    socket.io.on("reconnect_attempt", () => {
      patch({ status: "reconnecting" });
    });

    socket.on("game:you", (payload: RoomIdentity) => {
      identityRef.current = payload;
      patch({ identity: payload });
    });

    socket.on("game:state", (payload: PublicGameState) => {
      applyState(payload);
    });

    socket.on("game:error", (error: RoomError) => {
      // Refusals that happen before any state exists leave nothing to play.
      if (
        !stateRef.current &&
        (error.code === "Unauthorized" ||
          error.code === "NotFound" ||
          error.code === "InvalidRoom" ||
          error.code === "ServerError")
      ) {
        fatalRef.current = error.message;
        patch({ fatal: error.message, status: "failed" });
        return;
      }

      pendingRef.current = null;
      const authoritative = error.state ?? stateRef.current;
      if (authoritative) {
        stateRef.current = authoritative;
        patch({ state: authoritative });
        adoptState(authoritative);
      }
      toast.error(error.message);
    });

    socket.on("game:chat-history", (history: ChatMessage[]) => {
      // Replaces the local list: server memory is the source of truth.
      const messages = Array.isArray(history) ? history.slice(-CHAT_HISTORY_LIMIT) : [];
      patch({ messages });
    });

    socket.on("game:chat", (message: ChatMessage) => {
      setSnapshot((prev) => {
        const base = prev.roomId === roomId ? prev : { ...IDLE, roomId };
        if (base.messages.some((entry) => entry.id === message.id)) return base;
        return {
          ...base,
          messages: [...base.messages, message].slice(-CHAT_HISTORY_LIMIT),
        };
      });
    });

    socket.on("game:chat-error", (error: ChatErrorPayload) => {
      toast.error(error.message);
    });

    socket.on("game:takeback", (event: TakebackEvent) => {
      if (event.status === "requested") {
        patch({ takeback: event });
        const me = identityRef.current?.color ?? null;
        if (me !== null && event.requester !== me) {
          toast.info("Your opponent requests a takeback.");
        }
        return;
      }
      patch({ takeback: null });
      const me = identityRef.current?.color ?? null;
      if (event.status === "accepted") {
        toast.success("Takeback accepted — the moves were taken back.");
      } else if (event.status === "declined" && me === event.requester) {
        toast.info("Your takeback request was declined.");
      } else if (
        event.status === "cancelled" &&
        event.reason === "disconnected" &&
        me === event.requester
      ) {
        toast.info("Takeback request cancelled — your opponent disconnected.");
      }
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      stateRef.current = null;
      identityRef.current = null;
      pendingRef.current = null;
      fatalRef.current = null;
    };
  }, [roomId, inviteToken, urlMissing, patch]);

  // ---------------------------------------------------------------------
  // Local edit -> move request (the store-divergence watcher)
  // ---------------------------------------------------------------------

  useEffect(() => {
    const unsubscribe = useGame.subscribe((next, previous) => {
      if (next.plies === previous.plies) return;

      const socket = socketRef.current;
      const server = stateRef.current;
      const seat = identityRef.current;
      const storeSans = next.plies.map((ply) => ply.san);

      if (!socket || !socket.connected || !server || !seat) return;

      // A move already in flight: wait for the server to answer it.
      if (pendingRef.current) return;

      const isOptimistic =
        server.status === "active" &&
        seat.color !== null &&
        next.viewPly === next.plies.length &&
        storeSans.length === server.sans.length + 1 &&
        sansKey(storeSans.slice(0, -1)) === sansKey(server.sans);

      if (isOptimistic) {
        const last = next.plies[next.plies.length - 1];
        pendingRef.current = storeSans;
        socket.emit("game:move", {
          seq: server.moveSequence,
          from: last.from,
          to: last.to,
          promotion: promotionFromSan(last.san),
        });
        return;
      }

      // Anything else (take-back, branch, stale list) is a local edit the
      // server never saw — the authoritative position overwrites it.
      if (sansKey(storeSans) !== sansKey(server.sans)) {
        adoptState(server);
      }
    });
    return unsubscribe;
  }, []);

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------

  const join = useCallback((displayName: string) => {
    socketRef.current?.emit("game:join", { displayName });
  }, []);

  const resign = useCallback(() => {
    socketRef.current?.emit("game:resign");
  }, []);

  const setEvalConsent = useCallback((enabled: boolean) => {
    socketRef.current?.emit("game:eval-consent", { enabled });
  }, []);

  const resync = useCallback(() => {
    socketRef.current?.emit("game:sync");
  }, []);

  const requestTakeback = useCallback(() => {
    socketRef.current?.emit("game:takeback-request");
  }, []);

  const respondTakeback = useCallback((accept: boolean) => {
    socketRef.current?.emit("game:takeback-response", { accept });
  }, []);

  const cancelTakeback = useCallback(() => {
    socketRef.current?.emit("game:takeback-cancel");
  }, []);

  const sendChat = useCallback((text: string) => {
    socketRef.current?.emit("game:chat", { text });
  }, []);

  /*
   * A snapshot left over from a different room never matches, so the idle
   * values are reported without any state write — switching rooms therefore
   * starts from "connecting" with no stale position, for free.
   */
  const current = snapshot.roomId === roomId ? snapshot : { ...IDLE, roomId };

  return {
    status: urlMissing ? "failed" : current.status,
    identity: current.identity,
    state: current.state,
    fatal: urlMissing ? URL_MISSING : current.fatal,
    join,
    resign,
    setEvalConsent,
    resync,
    messages: current.messages,
    takeback: current.takeback,
    requestTakeback,
    respondTakeback,
    cancelTakeback,
    sendChat,
  };
}

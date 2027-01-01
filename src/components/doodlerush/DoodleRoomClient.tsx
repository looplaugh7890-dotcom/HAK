"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  DoorOpen,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import { DoodleAvatarBadge, DoodleAvatarPicker } from "@/components/doodlerush/DoodleAvatar";
import { DoodleGameScreen, DoodleLobbyScreen } from "@/components/doodlerush/DoodleRoomScreens";
import { PageContainer } from "@/components/layout/PageContainer";
import { NoticeCard } from "@/components/layout/States";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  buildDoodleInviteLink,
  clearDoodleInvite,
  clearDoodleToken,
  clearLastDoodleRoom,
  createDoodleSocket,
  doodleSocketUrl,
  emitWithAck,
  readDoodleInvite,
  readDoodleMuted,
  readDoodleToken,
  readLastDoodleRoom,
  storeDoodleAvatar,
  storeDoodleInvite,
  storeDoodleMuted,
  storeDoodleName,
  storeDoodleToken,
  storeLastDoodleRoom,
} from "@/lib/doodlerush/client";
import type {
  DoodleAck,
  DoodleDrawBeginBroadcast,
  DoodleDrawEndBroadcast,
  DoodleDrawPointsBroadcast,
  DoodleDrawSyncBroadcast,
  DoodleJoinAck,
  DoodleKickedPayload,
  DoodleClosedPayload,
  DoodleRoomAck,
} from "@/lib/doodlerush/protocol";
import {
  DOODLE_CHAT_HISTORY_LIMIT,
  DOODLE_INVITE_TOKEN_PATTERN,
  type DoodleAvatar,
  type DoodleChatMessage,
  type DoodleDrawingSnapshot,
  type DoodleRoomView,
  type DoodleSettings,
  type DoodleStrokeOp,
  type DoodleYou,
} from "@/lib/doodlerush/types";
import { useDoodleAvatar, useDoodleName } from "@/stores/doodlerush-store";

/**
 * Live DoodleRush room (D29).
 *
 * One socket owns the whole visit. The join command is emitted on every
 * `connect`, carrying the seat token from sessionStorage (so a refresh or
 * reconnect reclaims the same seat) and the invitation token from the link
 * (needed only for a brand-new seat). The server answers with a tailored room
 * snapshot, the chat log and a full canvas snapshot. Every mutation is a
 * command with an acknowledgement; room and canvas broadcasts keep the client
 * in sync. Unmounting only disconnects — leaving a seat is an explicit action.
 */

type RoomStatus = "connecting" | "connected" | "reconnecting" | "failed";

interface FatalState {
  code: string;
  message: string;
  canChangeName: boolean;
  canRetry: boolean;
}

type ConfirmState =
  | { kind: "kick"; playerId: string; name: string }
  | { kind: "close" }
  | { kind: "leave" }
  | null;

const subscribeNever = () => () => {};

function fatalTitle(code: string): string {
  switch (code) {
    case "RoomNotFound":
      return "Room not found";
    case "Kicked":
      return "Removed from the room";
    case "Closed":
      return "Room closed";
    case "GameInProgress":
      return "Match already in progress";
    case "RoomFull":
      return "This room is full";
    case "InviteRequired":
    case "InvalidInvite":
      return "Invitation required";
    case "SeatExpired":
      return "Seat expired";
    case "NameTaken":
      return "That name is taken";
    case "Config":
      return "Live rooms are not configured";
    default:
      return "Couldn't join the room";
  }
}

function changeableName(code: string): boolean {
  // Only a rejected profile can be fixed by editing the name/avatar. Missing
  // or invalid invitations cannot — the gate would just resubmit the same
  // credential and fail again — so those fall back to the landing page.
  return code === "NameTaken" || code === "Invalid";
}

export interface DoodleRoomClientProps {
  code: string;
  initialInviteToken: string | null;
}

export function DoodleRoomClient({
  code,
  initialInviteToken,
}: DoodleRoomClientProps) {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const storedName = useDoodleName();
  const storedAvatar = useDoodleAvatar();
  const socketUrlConfigured = doodleSocketUrl() !== null;

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [avatarDraft, setAvatarDraft] = useState<DoodleAvatar | null>(null);
  const name = (nameDraft ?? storedName).trim();
  const hasStoredName = storedName.trim().length > 0;
  const avatar: DoodleAvatar = avatarDraft ?? storedAvatar ?? "splash";

  const [status, setStatus] = useState<RoomStatus>("connecting");
  const [fatal, setFatal] = useState<FatalState | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [room, setRoom] = useState<DoodleRoomView | null>(null);
  const [you, setYou] = useState<DoodleYou | null>(null);
  const [messages, setMessages] = useState<DoodleChatMessage[]>([]);
  const [drawing, setDrawing] = useState<DoodleDrawingSnapshot | null>(null);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [muted, setMuted] = useState<boolean>(() => readDoodleMuted());

  const [manualJoin, setManualJoin] = useState(false);
  const [overrideGate, setOverrideGate] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resyncingRef = useRef(false);

  const inviteFromUrl =
    initialInviteToken && DOODLE_INVITE_TOKEN_PATTERN.test(initialInviteToken)
      ? initialInviteToken
      : null;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  // ---- Socket lifecycle: one socket per (code, attempt, profile) ----------
  useEffect(() => {
    if (!hydrated || !socketUrlConfigured) return;
    const seatTokenAtStart = readDoodleToken(code);
    const inviteTokenAtStart = inviteFromUrl ?? readDoodleInvite(code);
    const autoEligible = Boolean(seatTokenAtStart || inviteTokenAtStart);
    if (overrideGate && !manualJoin) return;
    if (!autoEligible && !manualJoin) return;
    if (!name) return;
    // A first-time invite visitor must finish the name/avatar gate before the
    // socket opens; typing a draft name alone is not consent to join.
    if (!manualJoin && !hasStoredName) return;

    let disposed = false;
    let joinedOnce = false;
    let fatalError = false;

    const socket = createDoodleSocket();
    socketRef.current = socket;

    const failJoin = (errorCode: string, message: string) => {
      fatalError = true;
      joinedOnce = false;
      if (
        errorCode === "RoomNotFound" ||
        errorCode === "Kicked" ||
        errorCode === "SeatExpired"
      ) {
        clearDoodleToken(code);
      }
      if (errorCode === "RoomNotFound" || errorCode === "Kicked") {
        if (readLastDoodleRoom() === code) clearLastDoodleRoom();
      }
      if (
        errorCode === "RoomNotFound" ||
        errorCode === "Closed" ||
        errorCode === "InvalidInvite" ||
        errorCode === "InviteRequired"
      ) {
        clearDoodleInvite(code);
      }
      setRoom(null);
      setStatus("failed");
      setFatal({
        code: errorCode,
        message,
        canChangeName: changeableName(errorCode),
        canRetry: false,
      });
    };

    const joinRoom = async () => {
      try {
        const seatToken = readDoodleToken(code);
        const inviteToken = inviteFromUrl ?? readDoodleInvite(code);
        const ack = await emitWithAck<DoodleAck<DoodleJoinAck>>(
          socket,
          "doodle:join",
          {
            code,
            name,
            avatar,
            seatToken,
            inviteToken,
          },
        );
        if (disposed) return;
        if (!ack.ok) {
          failJoin(ack.code, ack.error);
          return;
        }
        joinedOnce = true;
        setRoom(ack.room);
        setYou(ack.you);
        setMessages(ack.chat);
        setDrawing(ack.drawing);
        setFatal(null);
        setConnectionNotice(null);
        setStatus("connected");
        storeDoodleName(name);
        storeDoodleAvatar(avatar);
        storeDoodleToken(code, ack.you.token);
        storeLastDoodleRoom(code);
        const inviteForLink = ack.you.inviteToken ?? inviteToken;
        if (inviteForLink) storeDoodleInvite(code, inviteForLink);
      } catch (error) {
        if (disposed) return;
        failJoin(
          "Timeout",
          error instanceof Error
            ? error.message
            : "Could not join the room. Try again.",
        );
      }
    };

    const onConnect = () => {
      if (disposed) return;
      setLiveSocket(socket);
      setConnectionNotice(null);
      if (fatalError) return;
      if (joinedOnce) setStatus("reconnecting");
      void joinRoom();
    };

    const onDisconnect = (reason: string) => {
      if (disposed) return;
      setLiveSocket((current) => (current === socket ? null : current));
      if (fatalError) return;
      setStatus(joinedOnce ? "reconnecting" : "connecting");
      if (reason === "io server disconnect") {
        // The server closed this socket on purpose; Socket.IO will not retry
        // by itself, so reconnect explicitly.
        socket.connect();
      }
    };

    const onConnectError = (error: Error) => {
      if (disposed || fatalError) return;
      setConnectionNotice(
        error?.message
          ? `Waiting for the live server (${error.message})…`
          : "Waiting for the live server…",
      );
    };

    const onRoom = (next: DoodleRoomView) => {
      if (disposed) return;
      setRoom(next);
    };

    const onChat = (message: DoodleChatMessage) => {
      if (disposed) return;
      setMessages((previous) => {
        if (previous.some((entry) => entry.id === message.id)) return previous;
        const next = [...previous, message];
        return next.length > DOODLE_CHAT_HISTORY_LIMIT
          ? next.slice(next.length - DOODLE_CHAT_HISTORY_LIMIT)
          : next;
      });
    };

    // New match: the server clears the chat log so revealed words from the
    // previous match cannot linger in a rematch.
    const onChatReset = () => {
      if (disposed) return;
      setMessages([]);
    };

    const onDrawSync = (payload: DoodleDrawSyncBroadcast) => {
      if (disposed) return;
      setDrawing(payload.drawing);
    };

    const onDrawBegin = (payload: DoodleDrawBeginBroadcast) => {
      if (disposed) return;
      setDrawing((previous) => {
        if (!previous) return previous;
        if (previous.ops.some((op) => op.id === payload.strokeId)) return previous;
        const activeStroke: DoodleStrokeOp = {
          kind: "stroke",
          id: payload.strokeId,
          seq: payload.seq,
          playerId: payload.playerId,
          tool: payload.tool,
          color: payload.color,
          size: payload.size,
          points: [payload.point],
        };
        return { ...previous, activeStroke };
      });
    };

    const onDrawPoints = (payload: DoodleDrawPointsBroadcast) => {
      if (disposed) return;
      setDrawing((previous) => {
        if (!previous || previous.activeStroke?.id !== payload.strokeId) {
          return previous;
        }
        return {
          ...previous,
          activeStroke: {
            ...previous.activeStroke,
            points: [...previous.activeStroke.points, ...payload.points],
          },
        };
      });
    };

    const onDrawEnd = (payload: DoodleDrawEndBroadcast) => {
      if (disposed) return;
      setDrawing((previous) => {
        if (!previous) return previous;
        const revision = Math.max(previous.revision, payload.revision);
        const active = previous.activeStroke;
        if (!active || active.id !== payload.strokeId) {
          if (!active) return { ...previous, revision };
          return previous;
        }
        return {
          ...previous,
          revision,
          ops: [...previous.ops, active],
          activeStroke: null,
          canUndo: true,
          canRedo: false,
        };
      });
    };

    const onKicked = (payload: DoodleKickedPayload) => {
      if (disposed) return;
      fatalError = true;
      joinedOnce = false;
      clearDoodleToken(code);
      clearDoodleInvite(code);
      if (readLastDoodleRoom() === code) clearLastDoodleRoom();
      setRoom(null);
      setStatus("failed");
      setFatal({
        code: "Kicked",
        message: payload.reason || "You were removed from the room by the host.",
        canChangeName: false,
        canRetry: false,
      });
      socket.disconnect();
    };

    const onClosed = (payload: DoodleClosedPayload) => {
      if (disposed) return;
      fatalError = true;
      joinedOnce = false;
      clearDoodleToken(code);
      clearDoodleInvite(code);
      if (readLastDoodleRoom() === code) clearLastDoodleRoom();
      setRoom(null);
      setStatus("failed");
      setFatal({
        code: "Closed",
        message: payload.reason || "The host closed this room.",
        canChangeName: false,
        canRetry: false,
      });
      socket.disconnect();
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("doodle:room", onRoom);
    socket.on("doodle:chat", onChat);
    socket.on("doodle:chat-reset", onChatReset);
    socket.on("doodle:draw-sync", onDrawSync);
    socket.on("doodle:draw-begin", onDrawBegin);
    socket.on("doodle:draw-points", onDrawPoints);
    socket.on("doodle:draw-end", onDrawEnd);
    socket.on("doodle:kicked", onKicked);
    socket.on("doodle:closed", onClosed);
    socket.connect();

    return () => {
      disposed = true;
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [
    hydrated,
    socketUrlConfigured,
    code,
    inviteFromUrl,
    name,
    hasStoredName,
    avatar,
    manualJoin,
    overrideGate,
    attempt,
  ]);

  // ---- Derived join-gate state (all from client-available storage) ---------
  const storedSeat = hydrated ? readDoodleToken(code) : null;
  const storedInvite = hydrated ? readDoodleInvite(code) : null;
  const resolvedInvite = inviteFromUrl ?? storedInvite;
  const autoEligible = Boolean(storedSeat || resolvedInvite);
  const profileReady = manualJoin || hasStoredName;
  const showGate =
    hydrated &&
    !fatal &&
    !room &&
    (overrideGate || !autoEligible || !profileReady);
  const inviteLink = buildDoodleInviteLink(
    code,
    you?.inviteToken ?? resolvedInvite,
  );
  const playerId = you?.playerId ?? null;

  // ---- Commands ------------------------------------------------------------

  async function resyncDrawing() {
    const socket = socketRef.current;
    if (!socket || resyncingRef.current) return;
    resyncingRef.current = true;
    try {
      const ack = await emitWithAck<DoodleAck<DoodleJoinAck>>(
        socket,
        "doodle:join",
        {
          code,
          name: name || undefined,
          avatar,
          seatToken: readDoodleToken(code),
          inviteToken: resolvedInvite,
        },
      );
      if (ack.ok) {
        setRoom(ack.room);
        setYou(ack.you);
        setMessages(ack.chat);
        setDrawing(ack.drawing);
      }
    } catch {
      // The socket's reconnect loop will reclaim the seat and send a fresh
      // snapshot; nothing else is needed here.
    } finally {
      resyncingRef.current = false;
    }
  }

  function handleLocalStroke(op: DoodleStrokeOp) {
    setDrawing((previous) => {
      if (!previous) return previous;
      if (previous.ops.some((entry) => entry.id === op.id)) return previous;
      return {
        ...previous,
        ops: [...previous.ops, op],
        activeStroke: null,
        canUndo: true,
        canRedo: false,
      };
    });
  }

  function handleCanvasError(message: string) {
    toast.error(message, { id: "doodle-canvas-error" });
  }

  async function patchSettings(
    patch: Partial<DoodleSettings>,
  ): Promise<string | null> {
    const socket = socketRef.current;
    if (!socket) return "Not connected to the room.";
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:settings",
        patch,
      );
      if (!ack.ok) return ack.error;
      setRoom(ack.room);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Could not update settings.";
    }
  }

  async function toggleReady() {
    const socket = socketRef.current;
    if (!socket || !room || !you || pending) return;
    const self = room.players.find((player) => player.id === you.playerId);
    setPending("ready");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:ready",
        { ready: !self?.ready },
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update ready status.");
    } finally {
      setPending(null);
    }
  }

  async function startMatch() {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("start");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:start",
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the game.");
    } finally {
      setPending(null);
    }
  }

  async function selectWord(word: string) {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("word");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:word-select",
        { word },
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not pick that word.");
    } finally {
      setPending(null);
    }
  }

  async function rematch() {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("rematch");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:rematch",
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the rematch.");
    } finally {
      setPending(null);
    }
  }

  async function returnToLobby() {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("lobby");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:return-lobby",
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not return to the lobby.");
    } finally {
      setPending(null);
    }
  }

  async function performKick(playerIdToKick: string) {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("kick");
    try {
      const ack = await emitWithAck<DoodleAck<DoodleRoomAck>>(
        socket,
        "doodle:kick",
        { playerId: playerIdToKick },
      );
      if (!ack.ok) {
        toast.error(ack.error);
        return;
      }
      setRoom(ack.room);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove that player.");
    } finally {
      setPending(null);
    }
  }

  async function performClose() {
    const socket = socketRef.current;
    if (!socket || pending) return;
    setPending("close");
    try {
      const ack = await emitWithAck<DoodleAck>(socket, "doodle:close", {});
      if (!ack.ok) {
        toast.error(ack.error);
        setPending(null);
        return;
      }
      clearDoodleToken(code);
      clearDoodleInvite(code);
      if (readLastDoodleRoom() === code) clearLastDoodleRoom();
      socket.disconnect();
      router.push("/games/doodlerush");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not close the room.");
      setPending(null);
    }
  }

  async function performLeave() {
    const socket = socketRef.current;
    const wasLobby = room?.status === "lobby";
    setPending("leave");
    try {
      if (socket) {
        await emitWithAck<DoodleAck>(socket, "doodle:leave");
      }
    } catch {
      // Leaving is local intent too; disconnect even if the acknowledgement
      // timed out, and the server's empty-socket timer cleans up.
    }
    if (wasLobby) {
      clearDoodleToken(code);
      clearDoodleInvite(code);
      if (readLastDoodleRoom() === code) clearLastDoodleRoom();
    } else {
      // In a match the seat stays reserved for this browser, so remember the
      // room: the landing page's "last room" chip becomes a working rejoin.
      storeLastDoodleRoom(code);
    }
    socket?.disconnect();
    router.push("/games/doodlerush");
  }

  function handleCopyInvite() {
    if (!inviteLink) return;
    const markCopied = () => {
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2200);
    };
    const fallbackCopy = (): boolean => {
      try {
        const area = document.createElement("textarea");
        area.value = inviteLink;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        return ok;
      } catch {
        return false;
      }
    };
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clipboard?.writeText) {
      void clipboard
        .writeText(inviteLink)
        .then(() => {
          markCopied();
          toast.success("Invite link copied");
        })
        .catch(() => {
          if (fallbackCopy()) {
            markCopied();
            toast.success("Invite link copied");
          } else {
            toast.error("Could not copy automatically — select the link and copy it.");
          }
        });
      return;
    }
    if (fallbackCopy()) {
      markCopied();
      toast.success("Invite link copied");
    } else {
      toast.error("Could not copy automatically — select the link and copy it.");
    }
  }

  function toggleMute() {
    setMuted((previous) => {
      const next = !previous;
      storeDoodleMuted(next);
      toast.info(next ? "Notifications muted" : "Notifications on", {
        id: "doodle-mute",
      });
      return next;
    });
  }

  function handleGateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.length === 0) return;
    setOverrideGate(false);
    setManualJoin(true);
    setStatus("connecting");
    setConnectionNotice(null);
    setAttempt((value) => value + 1);
  }

  function handleConfirm() {
    const current = confirm;
    setConfirm(null);
    if (!current) return;
    if (current.kind === "kick") {
      void performKick(current.playerId);
    } else if (current.kind === "close") {
      void performClose();
    } else {
      void performLeave();
    }
  }

  // ---- Screens -------------------------------------------------------------

  if (!socketUrlConfigured) {
    return (
      <PageContainer className="page-enter">
        <div className="panel mx-auto max-w-lg rounded-2xl p-6 py-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive">
            <TriangleAlert className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-lg font-semibold tracking-tight">
            Live rooms are not configured
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Set <span className="font-mono">NEXT_PUBLIC_SOCKET_URL</span> to the
            realtime server (for example{" "}
            <span className="font-mono">http://localhost:3001</span>) and start{" "}
            <span className="font-mono">npm run socket</span>. DoodleRush is
            multiplayer-only, so there is no offline fallback.
          </p>
          <Button asChild variant="outline" className="mt-5 gap-1.5">
            <Link href="/games/doodlerush">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to DoodleRush
            </Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  if (fatal) {
    return (
      <PageContainer className="page-enter">
        <div className="panel mx-auto max-w-lg rounded-2xl p-6 py-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive">
            <ShieldAlert className="size-6" aria-hidden="true" />
          </span>
          <Badge
            variant="outline"
            className="mt-4 border-border bg-secondary/50 font-mono tracking-[0.18em]"
          >
            {code}
          </Badge>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">
            {fatalTitle(fatal.code)}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            {fatal.message}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {fatal.canChangeName ? (
              <Button
                type="button"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  setFatal(null);
                  setOverrideGate(true);
                  setManualJoin(false);
                  setStatus("connecting");
                  setConnectionNotice(null);
                }}
              >
                <UserRound className="size-4" aria-hidden="true" />
                Change name &amp; avatar
              </Button>
            ) : null}
            {fatal.canRetry ? (
              <Button
                type="button"
                className="gap-1.5"
                onClick={() => {
                  setFatal(null);
                  setOverrideGate(false);
                  setStatus("connecting");
                  setConnectionNotice(null);
                  setAttempt((value) => value + 1);
                }}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Try again
              </Button>
            ) : null}
            <Button asChild variant="outline" className="gap-1.5">
              <Link href="/games/doodlerush">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to DoodleRush
              </Link>
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (showGate) {
    const canAttempt = Boolean(storedSeat || resolvedInvite);
    return (
      <PageContainer className="page-enter">
        <div className="mx-auto max-w-xl">
          <div className="panel rounded-3xl p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="border-primary/25 bg-primary/[0.07] font-mono tracking-[0.18em] text-primary"
              >
                {code}
              </Badge>
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-dim">
                Private DoodleRush room
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-[-0.02em]">
              Take a seat at the drawing table
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Choose the name and avatar everyone will see. No account is
              needed — this browser remembers your seat so a refresh brings you
              straight back.
            </p>

            {!canAttempt ? (
              <NoticeCard
                tone="warning"
                title="This room is private"
                className="mt-5"
              >
                You need the full invitation link from the host (it ends with{" "}
                <span className="font-mono">?invite=…</span>). A room code on
                its own cannot open a new seat.
              </NoticeCard>
            ) : null}

            <form className="mt-5 flex flex-col gap-4" onSubmit={handleGateSubmit}>
              <div>
                <Label
                  htmlFor="doodle-room-name"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
                >
                  <UserRound className="size-3.5 text-primary" aria-hidden="true" />
                  Display name
                </Label>
                <Input
                  id="doodle-room-name"
                  value={nameDraft ?? storedName}
                  onChange={(event) => setNameDraft(event.target.value)}
                  maxLength={20}
                  placeholder="e.g. Ravi"
                  autoComplete="nickname"
                  className="mt-2 h-11 text-sm"
                />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Pick an avatar
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <DoodleAvatarBadge avatar={avatar} size="lg" />
                  <div className="min-w-0 flex-1">
                    <DoodleAvatarPicker
                      value={avatar}
                      onChange={(next) => setAvatarDraft(next)}
                    />
                  </div>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                <Button asChild variant="ghost" size="sm" className="gap-1.5">
                  <Link href="/games/doodlerush">
                    <ArrowLeft className="size-3.5" aria-hidden="true" />
                    Back
                  </Link>
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  className="gap-2"
                  disabled={name.length === 0 || !canAttempt}
                >
                  <DoorOpen className="size-4" aria-hidden="true" />
                  Join room
                </Button>
              </div>
              <p className="text-[11px] leading-relaxed text-dim">
                By joining you agree to keep chat friendly. The host can remove
                players who break the room&apos;s rules.
              </p>
            </form>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (!room || !you) {
    return (
      <PageContainer className="page-enter">
        <div className="mx-auto flex max-w-md flex-col items-center py-14 text-center">
          <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
          <h1 className="mt-4 text-lg font-semibold tracking-tight">
            {status === "reconnecting"
              ? "Reconnecting to the room…"
              : "Joining the room…"}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {connectionNotice ??
              `Opening room ${code}. Your seat and the canvas will be restored from the server.`}
          </p>
          <Button asChild variant="ghost" size="sm" className="mt-5 gap-1.5">
            <Link href="/games/doodlerush">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to DoodleRush
            </Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  const overlayPending = pending !== null ? pending : null;

  return (
    <>
      {room.status === "lobby" ? (
        <DoodleLobbyScreen
          socket={liveSocket}
          room={room}
          you={you}
          inviteLink={inviteLink}
          copied={copied}
          pending={overlayPending}
          onCopyInvite={handleCopyInvite}
          onPatchSettings={patchSettings}
          onToggleReady={() => void toggleReady()}
          onStart={() => void startMatch()}
          onRequestKick={(playerIdToKick) => {
            const target = room.players.find(
              (player) => player.id === playerIdToKick,
            );
            if (target) {
              setConfirm({
                kind: "kick",
                playerId: target.id,
                name: target.name,
              });
            }
          }}
          onRequestClose={() => setConfirm({ kind: "close" })}
          onRequestLeave={() => setConfirm({ kind: "leave" })}
        />
      ) : (
        <DoodleGameScreen
          socket={liveSocket}
          room={room}
          you={you}
          drawing={drawing}
          messages={messages}
          playerId={playerId}
          muted={muted}
          onToggleMute={toggleMute}
          onLocalStroke={handleLocalStroke}
          onResync={() => void resyncDrawing()}
          onError={handleCanvasError}
          onWordSelect={(word) => void selectWord(word)}
          onRematch={() => void rematch()}
          onReturnLobby={() => void returnToLobby()}
          onRequestLeave={() => setConfirm({ kind: "leave" })}
          actionPending={overlayPending}
        />
      )}

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === "kick"
                ? `Remove ${confirm.name}?`
                : confirm?.kind === "close"
                  ? "Close this room?"
                  : "Leave this room?"}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === "kick"
                ? "They are disconnected immediately and their seat token is blocked from rejoining this room. In a live match their turn is skipped and the match continues without them."
                : confirm?.kind === "close"
                  ? "Everyone is disconnected and the room is deleted for good. This cannot be undone."
                  : room.status === "lobby"
                    ? "Your seat is released. In the lobby you would need the invitation link again to come back."
                    : room.status === "playing"
                      ? "Your seat stays reserved for this browser, so you can rejoin from the landing page while the match is still running. Your turns will be skipped while you are away."
                      : "The match is already over. You can rejoin from the landing page while the room stays open."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending !== null}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                confirm?.kind === "leave" ? "default" : "destructive"
              }
              className="gap-1.5"
              disabled={pending !== null}
              onClick={handleConfirm}
            >
              {pending === "kick" ||
              pending === "close" ||
              pending === "leave" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {confirm?.kind === "kick"
                ? "Remove player"
                : confirm?.kind === "close"
                  ? "Close room"
                  : "Leave room"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

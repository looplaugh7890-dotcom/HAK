"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  DoorOpen,
  Flag,
  Loader2,
  Mic,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  TriangleAlert,
  Users,
  Wifi,
  X,
} from "lucide-react";
import {
  UnoBoard,
  type UnoBoardSeat,
} from "@/components/uno/UnoBoard";
import {
  UnoChatPanel,
  type UnoChatSendResult,
} from "@/components/uno/UnoChatPanel";
import {
  UNO_LEVEL_LABELS,
  UnoAvatar,
  UnoSeatCard,
} from "@/components/uno/UnoPlayers";
import { UnoPreview } from "@/components/uno/UnoPreview";
import { UnoResultCard } from "@/components/uno/UnoResultCard";
import { UnoTurnCard } from "@/components/uno/UnoTurnCard";
import {
  UnoVoicePanel,
} from "@/components/uno/UnoVoicePanel";
import { useUnoVoice } from "@/components/uno/useUnoVoice";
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
  clearLastUnoRoom,
  clearUnoToken,
  createUnoSocket,
  emitWithAck,
  readLastUnoRoom,
  readUnoToken,
  storeLastUnoRoom,
  storeUnoName,
  storeUnoToken,
  unoSocketUrl,
} from "@/lib/uno/client";
import {
  describeUnoResult,
  getPublicPlayableCardIds,
  isUnoFinished,
} from "@/lib/uno/engine";
import {
  UNO_CHAT_HISTORY_LIMIT,
  type PublicUnoRoom,
  type PublicUnoSeat,
  type UnoAck,
  type UnoChatMessage,
  type UnoJoinAck,
  type UnoVoiceListPayload,
  type UnoVoiceParticipant,
  type UnoYou,
} from "@/lib/uno/protocol";
import {
  UNO_BOT_LEVELS,
  UNO_MAX_PLAYERS,
  UNO_MIN_PLAYERS,
  type UnoBotLevel,
  type UnoColor,
} from "@/lib/uno/types";
import { useUnoName } from "@/stores/uno-store";
import { useUnoSounds } from "@/hooks/useUnoSounds";
import { cn } from "@/lib/utils";

/**
 * Live UNO room (D28).
 *
 * One socket for the whole visit: `uno:join` is emitted on every `connect`
 * (with the seat token from sessionStorage, so a refresh or reconnect reclaims
 * the same seat even after the host removed bots and shifted seat indices),
 * the server broadcasts a viewer-redacted `uno:room` to every member after
 * every change, and every command is an acknowledgement. The server owns the
 * game — this component never mutates a hand or table itself.
 *
 * Leaving via the button emits `uno:leave` (which frees the seat while the room
 * is waiting); unmounting only disconnects the socket so React StrictMode's
 * development remount does not give up a seat.
 */

type RoomStatus = "connecting" | "connected" | "reconnecting" | "failed";

interface FatalState {
  message: string;
  code: string | null;
}

const EMPTY_VOICE: UnoVoiceParticipant[] = [];

export function UnoRoomClient({ code }: { code: string }) {
  const router = useRouter();
  const storedName = useUnoName();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const name = (nameDraft ?? storedName).trim();

  const socketUrlConfigured = unoSocketUrl() !== null;

  const [status, setStatus] = useState<RoomStatus>("connecting");
  const [fatal, setFatal] = useState<FatalState | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [room, setRoom] = useState<PublicUnoRoom | null>(null);
  const [you, setYou] = useState<UnoYou | null>(null);
  const [messages, setMessages] = useState<UnoChatMessage[]>([]);
  const [voiceParticipants, setVoiceParticipants] =
    useState<UnoVoiceParticipant[]>(EMPTY_VOICE);
  const [chatError, setChatError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [botLevel, setBotLevel] = useState<UnoBotLevel>("medium");
  const [resignOpen, setResignOpen] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sound cues follow the authoritative room state (own, opponent and bot turns).
  useUnoSounds(
    room?.status === "playing" || room?.status === "finished"
      ? (room.state ?? null)
      : null,
  );

  // Socket lifecycle: created per (code, name, retry attempt).
  useEffect(() => {
    if (!name || !socketUrlConfigured) return;
    let disposed = false;
    let joinedOnce = false;
    let fatalError = false;

    const socket = createUnoSocket();
    socketRef.current = socket;

    const joinRoom = async () => {
      try {
        const token = readUnoToken(code);
        const ack = await emitWithAck<UnoAck<UnoJoinAck>>(
          socket,
          "uno:join",
          { code, name, token },
        );
        if (disposed) return;
        if (!ack.ok) {
          fatalError = true;
          if (ack.code === "NotFound") {
            clearUnoToken(code);
            if (readLastUnoRoom() === code) clearLastUnoRoom();
          }
          setFatal({ message: ack.error, code: ack.code });
          setStatus("failed");
          return;
        }
        joinedOnce = true;
        setRoom(ack.room);
        setYou(ack.you);
        setMessages(ack.messages);
        setChatError(null);
        setConnectionNotice(null);
        if (ack.you.token) {
          storeUnoToken(code, ack.you.token);
          storeLastUnoRoom(code);
        } else {
          // Joined as a spectator (or a stale token no longer matches): do not
          // keep a token that could confuse a later reclaim attempt.
          clearUnoToken(code);
        }
        setStatus("connected");
      } catch (error) {
        if (disposed) return;
        fatalError = true;
        setFatal({
          message:
            error instanceof Error
              ? error.message
              : "Could not join the room. Try again.",
          code: "Timeout",
        });
        setStatus("failed");
      }
    };

    const onConnect = () => {
      if (disposed) return;
      setLiveSocket(socket);
      setSelfId(socket.id ?? null);
      setConnectionNotice(null);
      if (fatalError) return;
      if (joinedOnce) setStatus("reconnecting");
      void joinRoom();
    };

    const onDisconnect = (reason: string) => {
      if (disposed) return;
      setLiveSocket(null);
      setSelfId(null);
      setVoiceParticipants(EMPTY_VOICE);
      if (fatalError) return;
      setStatus(joinedOnce ? "reconnecting" : "connecting");
      if (reason === "io server disconnect") {
        // The server closed this socket on purpose; Socket.IO will not
        // retry by itself, so reconnect explicitly.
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

    const onRoom = (next: PublicUnoRoom) => {
      if (disposed) return;
      setRoom(next);
    };

    const onChat = (message: UnoChatMessage) => {
      if (disposed) return;
      setChatError(null);
      setMessages((previous) => {
        if (previous.some((entry) => entry.id === message.id)) return previous;
        return [...previous, message].slice(-UNO_CHAT_HISTORY_LIMIT);
      });
    };

    const onChatError = (payload: { code: string; message: string }) => {
      if (disposed) return;
      setChatError(payload.message);
    };

    const onVoice = (payload: UnoVoiceListPayload) => {
      if (disposed) return;
      setVoiceParticipants(payload.participants);
    };

    const onServerError = (payload: { code: string; message: string }) => {
      if (disposed) return;
      toast.error(payload.message);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("uno:room", onRoom);
    socket.on("uno:chat", onChat);
    socket.on("uno:chat-error", onChatError);
    socket.on("uno:voice", onVoice);
    socket.on("uno:error", onServerError);
    socket.connect();

    return () => {
      disposed = true;
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [code, name, attempt, socketUrlConfigured]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const voice = useUnoVoice(liveSocket, selfId, voiceParticipants);

  const runCommand = useCallback(
    async (
      key: string,
      event: string,
      payload?: unknown,
    ): Promise<boolean> => {
      const current = socketRef.current;
      if (!current || !current.connected) {
        toast.error("You're reconnecting — try again in a moment.");
        return false;
      }
      setPending(key);
      try {
        const ack = await emitWithAck<UnoAck<{ room: PublicUnoRoom }>>(
          current,
          event,
          payload,
        );
        if (!ack.ok) {
          toast.error(ack.error);
          return false;
        }
        setRoom(ack.room);
        return true;
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "The server did not answer. Try again.",
        );
        return false;
      } finally {
        setPending((currentKey) => (currentKey === key ? null : currentKey));
      }
    },
    [],
  );

  const handlePlayCard = useCallback(
    (cardId: string) => {
      void runCommand(`play-${cardId}`, "uno:action", {
        action: { type: "play", cardId },
      });
    },
    [runCommand],
  );

  const handleChooseColor = useCallback(
    (color: UnoColor) => {
      void runCommand("choose-color", "uno:action", {
        action: { type: "choose-color", color },
      });
    },
    [runCommand],
  );

  const handleDraw = useCallback(() => {
    void runCommand("draw", "uno:action", { action: { type: "draw" } });
  }, [runCommand]);

  const handlePass = useCallback(() => {
    void runCommand("pass", "uno:action", { action: { type: "pass" } });
  }, [runCommand]);

  const handleCallUno = useCallback(() => {
    void runCommand("call-uno", "uno:action", { action: { type: "call-uno" } });
  }, [runCommand]);

  const handleStart = useCallback(() => {
    void runCommand("start", "uno:start");
  }, [runCommand]);

  const handleRematch = useCallback(() => {
    void runCommand("rematch", "uno:rematch");
  }, [runCommand]);

  const handleReopen = useCallback(() => {
    void runCommand("reopen", "uno:reopen");
  }, [runCommand]);

  const handleAddBot = useCallback(() => {
    void runCommand("add-bot", "uno:add-bot", { level: botLevel });
  }, [runCommand, botLevel]);

  const handleUpdateBot = useCallback(
    (seat: number, level: UnoBotLevel) => {
      void runCommand(`level-${seat}`, "uno:update-bot", { seat, level });
    },
    [runCommand],
  );

  const handleRemoveSeat = useCallback(
    (seat: number) => {
      void runCommand(`remove-${seat}`, "uno:remove-seat", { seat });
    },
    [runCommand],
  );

  const handleResign = useCallback(async () => {
    setResignOpen(false);
    await runCommand("resign", "uno:action", { action: { type: "resign" } });
  }, [runCommand]);

  const copyText = useCallback(
    async (text: string, target: "code" | "link") => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(target);
        if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = setTimeout(() => setCopied(null), 1600);
      } catch {
        toast.error("Couldn't copy automatically — select and copy it manually.");
      }
    },
    [],
  );

  const sendChat = useCallback(
    async (text: string): Promise<UnoChatSendResult> => {
      const current = socketRef.current;
      if (!current || !current.connected) {
        return {
          ok: false,
          error: "You're reconnecting — try again in a moment.",
        };
      }
      try {
        const ack = await emitWithAck<
          UnoAck<{ message: UnoChatMessage }>
        >(current, "uno:chat", { text });
        if (!ack.ok) return { ok: false, error: ack.error };
        setChatError(null);
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "Message not sent.",
        };
      }
    },
    [],
  );

  const roster = useMemo(() => room?.seats ?? [], [room]);
  const mySeatIndex = room?.yourSeat ?? null;
  const mySeat = useMemo(
    () =>
      mySeatIndex !== null
        ? (roster.find((seat) => seat.seat === mySeatIndex) ?? null)
        : null,
    [roster, mySeatIndex],
  );
  const isSpectator = mySeatIndex === null || !mySeat;
  const isHost = Boolean(mySeat?.isHost && !mySeat.isBot);
  const roomStatus = room?.status ?? "waiting";
  const gameState = room?.state ?? null;
  const connected = status === "connected";
  const finished = gameState ? isUnoFinished(gameState) : false;
  const isMyTurn = Boolean(
    connected &&
      roomStatus === "playing" &&
      gameState &&
      !finished &&
      !isSpectator &&
      gameState.yourIndex !== null &&
      gameState.turn === gameState.yourIndex,
  );

  const playableIds = useMemo(
    () => (isMyTurn && gameState ? getPublicPlayableCardIds(gameState) : []),
    [isMyTurn, gameState],
  );

  const canCallUno = Boolean(
    isMyTurn &&
      gameState &&
      (gameState.phase === "play" || gameState.phase === "drawn") &&
      gameState.yourHand.length === 2 &&
      !gameState.unoCalled,
  );
  const canDraw = Boolean(isMyTurn && gameState && gameState.phase === "play");
  const canPass = Boolean(
    isMyTurn &&
      gameState &&
      gameState.phase === "drawn" &&
      gameState.drawnCardId !== null,
  );

  const boardSeats = useMemo<UnoBoardSeat[]>(
    () =>
      roster.map((seat) => ({
        seat: seat.seat,
        name: seat.name,
        isBot: seat.isBot,
        isHost: seat.isHost,
        connected: seat.connected,
        botLevel: seat.botLevel,
      })),
    [roster],
  );

  /* ------------------------------ Handlers ------------------------------ */

  function handleNameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = (nameDraft ?? "").trim();
    if (!trimmed) {
      setNameError("Enter a display name first.");
      return;
    }
    if (trimmed.length > 20) {
      setNameError("Display names are limited to 20 characters.");
      return;
    }
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
      setNameError("That display name contains unsupported characters.");
      return;
    }
    setNameError(null);
    storeUnoName(trimmed);
    setStatus("connecting");
    setNameDraft(trimmed);
  }

  function handleRetry() {
    setFatal(null);
    setConnectionNotice(null);
    setStatus("connecting");
    setAttempt((value) => value + 1);
  }

  async function handleLeave() {
    if (leaving) return;
    setLeaving(true);
    const current = socketRef.current;
    if (current && current.connected) {
      try {
        await emitWithAck<UnoAck>(current, "uno:leave");
      } catch {
        // Leave locally even if the server did not answer in time.
      }
    }
    clearUnoToken(code);
    if (readLastUnoRoom() === code) clearLastUnoRoom();
    current?.disconnect();
    router.push("/uno/multiplayer");
  }

  /* ---------------------------- Fallback views -------------------------- */

  if (!socketUrlConfigured) {
    return (
      <PageContainer className="page-enter">
        <div className="panel mx-auto max-w-lg rounded-2xl p-6 py-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive">
            <TriangleAlert className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">
            Live rooms aren&apos;t configured
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Set <span className="font-mono">NEXT_PUBLIC_SOCKET_URL</span> to the
            game server and start <span className="font-mono">npm run socket</span>{" "}
            to join room{" "}
            <span className="font-mono font-semibold tracking-[0.16em] text-foreground">
              {code}
            </span>
            . You can still play a local table in the meantime.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button asChild className="gap-1.5">
              <Link href="/uno/play">
                <Play className="size-4" aria-hidden="true" />
                Local table
              </Link>
            </Button>
            <Button asChild variant="outline" className="gap-1.5">
              <Link href="/uno">UNO home</Link>
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (!name) {
    return (
      <PageContainer className="page-enter">
        <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-primary/25 bg-primary/[0.08] text-primary">
            <Users className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">
            Join room{" "}
            <span className="font-mono tracking-[0.18em]">{code}</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Pick a display name so the table knows who you are. No account
            needed.
          </p>
          <form
            className="panel mt-6 w-full rounded-2xl p-5 text-left"
            onSubmit={handleNameSubmit}
            noValidate
          >
            <Label
              htmlFor="uno-room-name"
              className="text-xs font-medium text-muted-foreground"
            >
              Display name
            </Label>
            <Input
              id="uno-room-name"
              value={nameDraft ?? ""}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (nameError) setNameError(null);
              }}
              maxLength={20}
              placeholder="e.g. Ravi"
              autoComplete="nickname"
              aria-invalid={nameError ? true : undefined}
              className="mt-1.5 h-10"
            />
            <p role="alert" className="mt-1.5 min-h-4 text-xs text-destructive">
              {nameError ?? ""}
            </p>
            <Button type="submit" className="mt-2 w-full gap-2" size="lg">
              Enter room
            </Button>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-dim">
              If all {UNO_MAX_PLAYERS} seats are filled or the game is already
              running you&apos;ll join as a spectator — text chat and voice
              still work.
            </p>
          </form>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="mt-4 gap-1.5 text-muted-foreground"
          >
            <Link href="/uno/multiplayer">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to multiplayer
            </Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  if (status === "failed") {
    return (
      <PageContainer className="page-enter">
        <div className="panel mx-auto max-w-lg rounded-2xl p-6 py-8 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive">
            <TriangleAlert className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">
            Couldn&apos;t join room{" "}
            <span className="font-mono tracking-[0.16em]">{code}</span>
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {fatal?.message ?? "The room is unavailable."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button type="button" className="gap-1.5" onClick={handleRetry}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Try again
            </Button>
            <Button asChild variant="outline" className="gap-1.5">
              <Link href="/uno/multiplayer">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to lobby
              </Link>
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (!room || !you) {
    return (
      <PageContainer className="page-enter">
        <div className="mx-auto flex max-w-md flex-col items-center py-14 text-center">
          <Loader2
            className="size-7 animate-spin text-primary"
            aria-hidden="true"
          />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">
            Connecting to room{" "}
            <span className="font-mono tracking-[0.16em]">{code}</span>
          </h1>
          <p className="mt-2 text-sm text-muted-foreground" role="status">
            {connectionNotice ?? "Opening a live connection…"}
          </p>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="mt-4 gap-1.5 text-muted-foreground"
          >
            <Link href="/uno/multiplayer">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to multiplayer
            </Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  /* ------------------------------ Room view ----------------------------- */

  const hostSeat = roster.find((seat) => seat.isHost);
  const hostName = hostSeat?.name ?? "the host";
  const seatsFilled = room.seats.length;
  const actor =
    gameState !== null
      ? gameState.phase === "choose-color" && gameState.pendingColor
        ? gameState.pendingColor.player
        : gameState.turn
      : null;
  const activeSeat =
    actor !== null
      ? (roster.find((seat) => seat.seat === actor) ?? null)
      : null;
  const activeName =
    activeSeat?.name ??
    (actor !== null ? `Player ${actor + 1}` : hostName);

  let waitingLabel: string | undefined;
  if (gameState && actor !== null) {
    if (isSpectator) {
      waitingLabel = "You're watching as a spectator.";
    } else if (activeSeat?.isBot) {
      waitingLabel = `${activeSeat.name} is thinking…`;
    } else if (activeSeat && !activeSeat.connected) {
      waitingLabel = `${activeSeat.name} is away — auto-playing…`;
    } else if (actor === mySeatIndex) {
      waitingLabel = "Your turn.";
    } else {
      waitingLabel = `${activeName}'s turn.`;
    }
  }

  const voiceBySeat = new Map<number, UnoVoiceParticipant>();
  for (const participant of voiceParticipants) {
    if (
      participant.seat !== null &&
      participant.seat >= 0 &&
      !voiceBySeat.has(participant.seat)
    ) {
      voiceBySeat.set(participant.seat, participant);
    }
  }

  const statusBadge =
    roomStatus === "waiting" ? (
      <Badge variant="outline" className="gap-1.5">
        <Users className="size-3" aria-hidden="true" />
        Waiting for players
      </Badge>
    ) : roomStatus === "playing" ? (
      <Badge
        variant="outline"
        className="gap-1.5 border-primary/30 bg-primary/[0.08] text-primary"
      >
        <Play className="size-3" aria-hidden="true" />
        In progress
      </Badge>
    ) : (
      <Badge
        variant="outline"
        className="gap-1.5 border-success/40 bg-success/10 text-success"
      >
        <Check className="size-3" aria-hidden="true" />
        Finished
      </Badge>
    );

  const connectionBadge =
    status === "connected" ? (
      <Badge
        variant="outline"
        className="gap-1.5 border-success/40 bg-success/10 text-success"
      >
        <Wifi className="size-3" aria-hidden="true" />
        Live
      </Badge>
    ) : status === "reconnecting" ? (
      <Badge variant="outline" className="gap-1.5 text-muted-foreground">
        <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
        Reconnecting…
      </Badge>
    ) : (
      <Badge variant="outline" className="gap-1.5 text-muted-foreground">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        Connecting…
      </Badge>
    );

  const startDisabled =
    !isHost || !connected || seatsFilled < UNO_MIN_PLAYERS || pending !== null;
  const canEditRoster = isHost && connected && roomStatus !== "playing";
  const canAddBot =
    canEditRoster && seatsFilled < UNO_MAX_PLAYERS && pending === null;

  const statusLine =
    roomStatus === "waiting"
      ? isSpectator
        ? "You're watching as a spectator — the seats are already claimed or the room is closed."
        : isHost
          ? seatsFilled < UNO_MIN_PLAYERS
            ? "Add a bot or share the room code so at least one more player can join."
            : `Share the code or add bots up to ${UNO_MAX_PLAYERS} seats, then start when ready.`
          : `Waiting for ${hostName} to start the game.`
      : null;

  const seatPanel = (
    <section className="panel rounded-xl p-3" aria-label="Seats">
      <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
          <Users className="size-4 text-primary" aria-hidden="true" />
          Table
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-dim">
          {seatsFilled}/{UNO_MAX_PLAYERS} seats
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {roster.map((seat: PublicUnoSeat) => {
          const isMe = !seat.isBot && seat.seat === mySeatIndex;
          const removing = pending === `remove-${seat.seat}`;
          const isActive = Boolean(
            roomStatus === "playing" &&
              gameState &&
              !finished &&
              actor === seat.seat,
          );
          const showGameMeta = roomStatus !== "waiting" && gameState !== null;
          const voiceParticipant = voiceBySeat.get(seat.seat);
          const isOut = Boolean(gameState && !gameState.active[seat.seat]);
          const cards = showGameMeta && gameState
            ? (gameState.handCounts[seat.seat] ?? 0)
            : undefined;
          const editableBot =
            isHost &&
            roomStatus !== "playing" &&
            seat.isBot &&
            seat.botLevel !== null;
          const canRemove =
            isHost &&
            roomStatus !== "playing" &&
            !isMe &&
            seat.seat !== mySeatIndex &&
            (seat.isBot || !seat.connected);
          return (
            <li key={seat.seat}>
              <UnoSeatCard
                seat={seat.seat}
                name={seat.name}
                isBot={seat.isBot}
                isActive={isActive}
                cards={cards}
                out={isOut}
                tags={
                  <>
                    {isMe ? (
                      <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        You
                      </span>
                    ) : null}
                    {seat.isHost ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-border bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        <Crown className="size-2.5" aria-hidden="true" />
                        Host
                      </span>
                    ) : null}
                    {!seat.isBot && !seat.connected ? (
                      <span className="rounded-full border border-border bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Away
                      </span>
                    ) : null}
                    {seat.isBot && seat.botLevel && !editableBot ? (
                      <span className="rounded-full border border-border bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {UNO_LEVEL_LABELS[seat.botLevel]}
                      </span>
                    ) : null}
                  </>
                }
                trailing={
                  <>
                    {voiceParticipant ? (
                      <span
                        className="grid size-6 place-items-center rounded-full border border-border bg-background/50 text-muted-foreground"
                        title={
                          voiceParticipant.muted
                            ? "On voice — muted"
                            : "On voice"
                        }
                        aria-label={
                          voiceParticipant.muted
                            ? `${seat.name} is on voice, muted`
                            : `${seat.name} is on voice`
                        }
                      >
                        {voiceParticipant.muted ? (
                          <MicOff className="size-3" aria-hidden="true" />
                        ) : (
                          <Mic
                            className="size-3 text-success"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    ) : null}
                    {editableBot ? (
                      <label className="sr-only" htmlFor={`uno-bot-level-${seat.seat}`}>
                        {seat.name} difficulty
                      </label>
                    ) : null}
                    {editableBot ? (
                      <select
                        id={`uno-bot-level-${seat.seat}`}
                        value={seat.botLevel ?? "medium"}
                        onChange={(event) =>
                          handleUpdateBot(
                            seat.seat,
                            event.target.value as UnoBotLevel,
                          )
                        }
                        disabled={pending !== null || !connected}
                        aria-label={`${seat.name} difficulty`}
                        className="h-7 rounded-md border border-border bg-background/70 px-1.5 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-55"
                      >
                        {UNO_BOT_LEVELS.map((level) => (
                          <option key={level} value={level}>
                            {UNO_LEVEL_LABELS[level]}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {canRemove ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveSeat(seat.seat)}
                        disabled={pending !== null || !connected}
                        aria-label={`Remove ${seat.name}`}
                        title="Remove seat"
                      >
                        {removing ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <X className="size-3.5" aria-hidden="true" />
                        )}
                      </Button>
                    ) : null}
                  </>
                }
              />
            </li>
          );
        })}
        {roomStatus !== "playing" && seatsFilled < UNO_MAX_PLAYERS ? (
          <li>
            <div
              className="flex items-center gap-2 rounded-[0.9rem] border border-dashed border-border bg-surface/30 px-2.5 py-2"
              data-uno-color={UNO_COLORS_FALLBACK[seatsFilled % 4]}
            >
              <UnoAvatar
                seat={seatsFilled}
                name={`Seat ${seatsFilled + 1}`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-muted-foreground">
                  Seat {seatsFilled + 1}
                </p>
                <p className="text-[11px] text-dim">
                  Open seat · share the code or add a bot
                </p>
              </div>
              {isHost ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs"
                  onClick={handleAddBot}
                  disabled={!canAddBot}
                  aria-label="Add bot to open seat"
                >
                  {pending === "add-bot" ? (
                    <Loader2
                      className="size-3 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Plus className="size-3" aria-hidden="true" />
                  )}
                  {pending === "add-bot" ? "Adding…" : "Add bot"}
                </Button>
              ) : (
                <span className="shrink-0 text-[11px] text-dim">
                  Waiting…
                </span>
              )}
            </div>
          </li>
        ) : null}
      </ul>

      {isHost && roomStatus !== "playing" ? (
        <div className="mt-2.5 border-t border-border/70 px-0.5 pt-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-dim">
            Next bot difficulty
          </p>
          <div
            role="group"
            aria-label="Next bot difficulty"
            className="mt-1.5 grid grid-cols-3 gap-1.5"
          >
            {UNO_BOT_LEVELS.map((level) => {
              const selected = botLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={selected}
                  disabled={pending !== null || !connected}
                  onClick={() => setBotLevel(level)}
                  className={cn(
                    "rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-55",
                    selected
                      ? "border-primary/50 bg-primary/[0.08] text-foreground"
                      : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50",
                  )}
                >
                  {UNO_LEVEL_LABELS[level]}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-dim">
            Used when you add a bot to the open seat. Change any seated
            bot&apos;s difficulty with its dropdown.
          </p>
        </div>
      ) : null}
      {statusLine ? (
        <p className="mt-2 px-0.5 text-[11px] leading-relaxed text-dim">
          {statusLine}
        </p>
      ) : null}
    </section>
  );

  const canResign = Boolean(
    roomStatus === "playing" &&
      gameState &&
      !finished &&
      !isSpectator &&
      connected,
  );

  const seatsForDisplay: UnoBoardSeat[] = boardSeats;

  return (
    <PageContainer
      size="wide"
      flushTop
      className="page-enter px-2.5 pb-4 sm:px-4 lg:px-8 lg:pb-4"
    >
      {/* Toolbar: room code, copy actions, status and leave. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 lg:py-3">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 text-muted-foreground lg:hidden"
          aria-label="Back to multiplayer"
        >
          <Link href="/uno/multiplayer">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="text-sm text-muted-foreground">Room</span>
          <span className="ml-1 font-mono text-xl font-semibold tracking-[0.22em] text-foreground">
            {code}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => void copyText(code, "code")}
            aria-label="Copy room code"
            title="Copy room code"
          >
            {copied === "code" ? (
              <Check className="size-4 text-success" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() =>
              void copyText(
                `${window.location.origin}/uno/room/${code}`,
                "link",
              )
            }
            aria-label="Copy invite link"
            title="Copy invite link"
          >
            {copied === "link" ? (
              <Check className="size-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {copied === "link" ? "Link copied" : "Copy link"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {statusBadge}
          {connectionBadge}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {canResign ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-muted-foreground hover:text-destructive"
              onClick={() => setResignOpen(true)}
              disabled={pending !== null}
            >
              <Flag className="size-3.5" aria-hidden="true" />
              Resign
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => void handleLeave()}
            disabled={leaving}
          >
            {leaving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <DoorOpen className="size-3.5" aria-hidden="true" />
            )}
            {leaving ? "Leaving…" : "Leave room"}
          </Button>
        </div>
      </div>

      {status !== "connected" ? (
        <NoticeCard
          tone="warning"
          title="Reconnecting"
          className="mb-4"
        >
          The connection dropped. Your seat is held for you — trying to rejoin
          the room…
        </NoticeCard>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Board column: changes with the room status. */}
        {roomStatus === "waiting" ? (
          <section className="flex min-w-0 flex-col">
            <div className="flex flex-col gap-3">
              <UnoPreview />
              <div className="panel rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold tracking-tight">
                      {isSpectator
                        ? "Watching the waiting room"
                        : isHost
                          ? "Get the table ready"
                          : `Waiting for ${hostName}`}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {seatsFilled}/{UNO_MAX_PLAYERS} seats filled.{" "}
                      {isSpectator
                        ? "You're watching as a spectator — the seats are already claimed or the room is closed."
                        : isHost
                          ? seatsFilled < UNO_MIN_PLAYERS
                            ? "Add a bot from the table panel or share the room code so someone can join."
                            : "Everyone here? Start when you're ready — you can still add more bots or players first."
                          : `The host can start once at least ${UNO_MIN_PLAYERS} seats are filled.`}
                    </p>
                  </div>
                  {isHost ? (
                    <Button
                      type="button"
                      size="lg"
                      className="shrink-0 gap-2"
                      onClick={handleStart}
                      disabled={startDisabled}
                    >
                      {pending === "start" ? (
                        <Loader2
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Play className="size-4" aria-hidden="true" />
                      )}
                      {pending === "start" ? "Starting…" : "Start game"}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {roomStatus === "playing" && gameState ? (
          <section className="flex min-w-0 flex-col">
            <UnoBoard
              state={gameState}
              seats={seatsForDisplay}
              interactive={isMyTurn && pending === null}
              busy={pending !== null}
              canCallUno={canCallUno}
              canDraw={canDraw}
              canPass={canPass}
              playableIds={playableIds}
              onPlayCard={handlePlayCard}
              onDraw={handleDraw}
              onPass={handlePass}
              onCallUno={handleCallUno}
              onChooseColor={handleChooseColor}
              waitingLabel={waitingLabel}
              note={
                isSpectator
                  ? "Spectators can watch the table and use table chat and voice."
                  : undefined
              }
            />
          </section>
        ) : null}

        {roomStatus === "finished" && gameState ? (
          <section className="flex min-w-0 flex-col">
            <UnoBoard
              state={gameState}
              seats={seatsForDisplay}
              interactive={false}
              busy={false}
              waitingLabel={waitingLabel}
            />
          </section>
        ) : null}

        {/* Rail: turn/result, seats, voice, chat. */}
        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {roomStatus === "playing" && gameState ? (
            <UnoTurnCard
              state={gameState}
              seats={seatsForDisplay}
              waitingLabel={waitingLabel}
              note={
                isSpectator
                  ? "Spectators can watch the table and use table chat and voice."
                  : undefined
              }
            />
          ) : null}
          {roomStatus === "finished" && gameState ? (
            <UnoResultCard
              state={gameState}
              seats={seatsForDisplay}
              description={`${describeUnoResult(
                {
                  winner: gameState.winner,
                  winReason: gameState.winReason,
                  players: gameState.players,
                },
                roster.map((seat) => seat.name),
              )} ${gameState.actionSeq} action${gameState.actionSeq === 1 ? "" : "s"} played.`}
              actions={
                isHost ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5"
                      onClick={handleRematch}
                      disabled={pending !== null || !connected}
                    >
                      {pending === "rematch" ? (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <RotateCcw
                          className="size-3.5"
                          aria-hidden="true"
                        />
                      )}
                      {pending === "rematch" ? "Starting…" : "Rematch"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={handleReopen}
                      disabled={pending !== null || !connected}
                    >
                      {pending === "reopen" ? (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <SlidersHorizontal
                          className="size-3.5"
                          aria-hidden="true"
                        />
                      )}
                      {pending === "reopen" ? "Reopening…" : "Change seats"}
                    </Button>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Waiting for {hostName} to start a rematch or reopen the
                    table.
                  </p>
                )
              }
            />
          ) : null}
          {seatPanel}
          <UnoVoicePanel
            voice={voice}
            participants={voiceParticipants}
            selfId={selfId}
          />
          <UnoChatPanel
            messages={messages}
            onSend={sendChat}
            disabled={!connected}
            error={chatError}
            selfSeat={isSpectator ? null : mySeatIndex}
            className={cn("min-h-72 flex-1 lg:min-h-56")}
          />
        </aside>
      </div>

      <Dialog open={resignOpen} onOpenChange={setResignOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Resign this round?</DialogTitle>
            <DialogDescription>
              {mySeat?.name ?? "You"} will leave the round — the hand returns to
              the draw pile and turns are skipped. If only one active player
              remains, they win as the last player standing. This cannot be
              undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setResignOpen(false)}
            >
              Keep playing
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleResign()}
              disabled={pending !== null}
            >
              Resign round
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

const UNO_COLORS_FALLBACK = ["red", "yellow", "green", "blue"] as const;

export default UnoRoomClient;

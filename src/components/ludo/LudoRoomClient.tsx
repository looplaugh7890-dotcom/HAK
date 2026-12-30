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
  Dices,
  DoorOpen,
  Loader2,
  Mic,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { ChatPanel, type ChatSendResult } from "@/components/ludo/ChatPanel";
import { DiceSkinPicker } from "@/components/ludo/DiceSkinPicker";
import { LudoBoard } from "@/components/ludo/LudoBoard";
import { LudoAvatar, LudoSeatCard } from "@/components/ludo/LudoPlayers";
import { LudoResultCard } from "@/components/ludo/LudoResultCard";
import { LudoTurnCard } from "@/components/ludo/LudoTurnCard";
import { VoicePanel } from "@/components/ludo/VoicePanel";
import { useLudoVoice } from "@/components/ludo/useLudoVoice";
import { PageContainer } from "@/components/layout/PageContainer";
import { NoticeCard } from "@/components/layout/States";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LUDO_COLOR_LABELS } from "@/lib/ludo/board";
import {
  clearLastLudoRoom,
  clearLudoToken,
  createLudoSocket,
  emitWithAck,
  ludoSocketUrl,
  readLastLudoRoom,
  readLudoToken,
  storeLastLudoRoom,
  storeLudoName,
  storeLudoToken,
} from "@/lib/ludo/client";
import {
  createLudoGame,
  getLegalMoves,
  playerFor,
  tokensHome,
} from "@/lib/ludo/engine";
import {
  LUDO_CHAT_HISTORY_LIMIT,
  type LudoAck,
  type LudoChatMessage,
  type LudoJoinAck,
  type LudoVoiceListPayload,
  type LudoVoiceParticipant,
  type LudoYou,
  type PublicLudoRoom,
  type PublicLudoSeat,
} from "@/lib/ludo/protocol";
import {
  LUDO_COLORS,
  type LudoColor,
  type LudoPlayer,
  type LudoState,
} from "@/lib/ludo/types";
import { useLudoName } from "@/stores/ludo-store";
import { useLudoSounds } from "@/hooks/useLudoSounds";
import { cn } from "@/lib/utils";

/**
 * Live Ludo room (D22).
 *
 * One socket for the whole visit: `ludo:join` is emitted on every `connect`
 * (with the seat token from sessionStorage, so a refresh or reconnect
 * reclaims the same seat), the server broadcasts `ludo:room` snapshots after
 * every action, and the dice/move commands are acknowledgements. The server
 * owns the game — this component never mutates a board itself.
 *
 * Leaving via the button emits `ludo:leave` (which frees the seat outside a
 * live game); unmounting only disconnects the socket so React StrictMode's
 * development remount does not give up a seat.
 */

type RoomStatus = "connecting" | "connected" | "reconnecting" | "failed";

interface FatalState {
  message: string;
  code: string | null;
}

const EMPTY_VOICE: LudoVoiceParticipant[] = [];

export function LudoRoomClient({ code }: { code: string }) {
  const router = useRouter();
  const storedName = useLudoName();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const name = (nameDraft ?? storedName).trim();

  const socketUrlConfigured = ludoSocketUrl() !== null;

  const [status, setStatus] = useState<RoomStatus>("connecting");
  const [fatal, setFatal] = useState<FatalState | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [room, setRoom] = useState<PublicLudoRoom | null>(null);
  const [you, setYou] = useState<LudoYou | null>(null);
  const [messages, setMessages] = useState<LudoChatMessage[]>([]);
  const [voiceParticipants, setVoiceParticipants] =
    useState<LudoVoiceParticipant[]>(EMPTY_VOICE);
  const [chatError, setChatError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sound cues follow the authoritative room state (own, opponent and bot turns).
  useLudoSounds(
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

    const socket = createLudoSocket();
    socketRef.current = socket;

    const joinRoom = async () => {
      try {
        const token = readLudoToken(code);
        const ack = await emitWithAck<LudoAck<LudoJoinAck>>(
          socket,
          "ludo:join",
          { code, name, token },
        );
        if (disposed) return;
        if (!ack.ok) {
          fatalError = true;
          if (ack.code === "NotFound") {
            clearLudoToken(code);
            if (readLastLudoRoom() === code) clearLastLudoRoom();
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
          storeLudoToken(code, ack.you.token);
          storeLastLudoRoom(code);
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

    const onRoom = (next: PublicLudoRoom) => {
      if (disposed) return;
      setRoom(next);
    };

    const onChat = (message: LudoChatMessage) => {
      if (disposed) return;
      setChatError(null);
      setMessages((previous) => {
        if (previous.some((entry) => entry.id === message.id)) return previous;
        return [...previous, message].slice(-LUDO_CHAT_HISTORY_LIMIT);
      });
    };

    const onChatError = (payload: { code: string; message: string }) => {
      if (disposed) return;
      setChatError(payload.message);
    };

    const onVoice = (payload: LudoVoiceListPayload) => {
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
    socket.on("ludo:room", onRoom);
    socket.on("ludo:chat", onChat);
    socket.on("ludo:chat-error", onChatError);
    socket.on("ludo:voice", onVoice);
    socket.on("ludo:error", onServerError);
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

  const voice = useLudoVoice(liveSocket, selfId, voiceParticipants);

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
        const ack = await emitWithAck<LudoAck<{ room: PublicLudoRoom }>>(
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

  const handleRoll = useCallback(() => {
    void runCommand("roll", "ludo:roll");
  }, [runCommand]);

  const handleMove = useCallback(
    (tokenIndex: number) => {
      void runCommand("move", "ludo:move", { tokenIndex });
    },
    [runCommand],
  );

  const handleStart = useCallback(() => {
    void runCommand("start", "ludo:start");
  }, [runCommand]);

  const handleRematch = useCallback(() => {
    void runCommand("rematch", "ludo:rematch");
  }, [runCommand]);

  const handleAddBot = useCallback(
    (color: LudoColor) => {
      void runCommand(`add-${color}`, "ludo:add-bot", { color });
    },
    [runCommand],
  );

  const handleRemoveBot = useCallback(
    (color: LudoColor) => {
      void runCommand(`remove-${color}`, "ludo:remove-bot", { color });
    },
    [runCommand],
  );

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
    async (text: string): Promise<ChatSendResult> => {
      const current = socketRef.current;
      if (!current || !current.connected) {
        return {
          ok: false,
          error: "You're reconnecting — try again in a moment.",
        };
      }
      try {
        const ack = await emitWithAck<LudoAck<{ message: LudoChatMessage }>>(
          current,
          "ludo:chat",
          { text },
        );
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

  const myColor = you?.color ?? null;
  const roster = useMemo(() => room?.seats ?? [], [room]);
  const mySeat = useMemo(
    () =>
      myColor
        ? (roster.find((seat) => seat.color === myColor) ?? null)
        : null,
    [roster, myColor],
  );
  const isSpectator = !you || you.spectator || myColor === null;
  const isHost = Boolean(mySeat?.isHost && !mySeat.isBot);
  const roomStatus = room?.status ?? "waiting";
  const gameState = room?.state ?? null;
  const connected = status === "connected";
  const myTurn = Boolean(
    connected &&
      roomStatus === "playing" &&
      gameState &&
      gameState.winner === null &&
      !isSpectator &&
      myColor !== null &&
      gameState.turn === myColor,
  );

  const legalMoves = useMemo(
    () => (myTurn && gameState ? getLegalMoves(gameState) : []),
    [myTurn, gameState],
  );

  // Waiting-room board preview: the seated colours are lit, the rest muted.
  const previewState = useMemo<LudoState | null>(() => {
    if (!room || room.status !== "waiting") return null;
    const seated = room.colors
      .map((color) => room.seats.find((seat) => seat.color === color))
      .filter((seat): seat is PublicLudoSeat => seat !== undefined);
    if (seated.length === 0) return null;
    const players: LudoPlayer[] = seated.map((seat) => ({
      color: seat.color,
      name: seat.name,
      isBot: seat.isBot,
    }));
    const used = new Set(players.map((player) => player.color));
    const fillerColor: LudoColor =
      LUDO_COLORS.find((color) => !used.has(color)) ?? "red";
    const withFiller: LudoPlayer[] =
      players.length >= 2
        ? players
        : [...players, { color: fillerColor, name: "", isBot: true }];
    const built = createLudoGame({ players: withFiller });
    return { ...built, players, turn: players[0].color };
  }, [room]);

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
    storeLudoName(trimmed);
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
        await emitWithAck<LudoAck>(current, "ludo:leave");
      } catch {
        // Leave locally even if the server did not answer in time.
      }
    }
    clearLudoToken(code);
    if (readLastLudoRoom() === code) clearLastLudoRoom();
    current?.disconnect();
    router.push("/ludo/multiplayer");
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
              <Link href="/ludo/play">
                <Play className="size-4" aria-hidden="true" />
                Local table
              </Link>
            </Button>
            <Button asChild variant="outline" className="gap-1.5">
              <Link href="/ludo">Ludo home</Link>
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
              htmlFor="ludo-room-name"
              className="text-xs font-medium text-muted-foreground"
            >
              Display name
            </Label>
            <Input
              id="ludo-room-name"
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
              If the room is full or already playing you&apos;ll join as a
              spectator — text chat and voice still work.
            </p>
          </form>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="mt-4 gap-1.5 text-muted-foreground"
          >
            <Link href="/ludo/multiplayer">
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
              <Link href="/ludo/multiplayer">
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
            <Link href="/ludo/multiplayer">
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
  const activePlayer = gameState ? playerFor(gameState, gameState.turn) : null;
  const activeSeat = gameState
    ? (roster.find((seat) => seat.color === gameState.turn) ?? null)
    : null;

  let waitingLabel: string | undefined;
  if (gameState && activePlayer) {
    if (isSpectator) {
      waitingLabel = "You're watching as a spectator.";
    } else if (activePlayer.isBot) {
      waitingLabel =
        gameState.phase === "roll"
          ? `${activePlayer.name} is rolling…`
          : `${activePlayer.name} is choosing a move…`;
    } else if (activeSeat && !activeSeat.connected) {
      waitingLabel =
        gameState.phase === "roll"
          ? `${activePlayer.name} is away — auto-rolling…`
          : `${activePlayer.name} is away — auto-moving…`;
    } else {
      waitingLabel = `${activePlayer.name}'s turn.`;
    }
  }

  const voiceByColor = new Map<LudoColor, LudoVoiceParticipant>();
  for (const participant of voiceParticipants) {
    if (participant.color && !voiceByColor.has(participant.color)) {
      voiceByColor.set(participant.color, participant);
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
    !isHost || !connected || seatsFilled < 2 || pending !== null;

  const seatPanel = (
    <section className="panel rounded-xl p-3" aria-label="Seats">
      <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
          <Users className="size-4 text-primary" aria-hidden="true" />
          Table
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-dim">
          {room.seats.length}/{room.maxPlayers} seats
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {room.colors.map((color) => {
          const seat =
            room.seats.find((candidate) => candidate.color === color) ?? null;
          const voiceParticipant = voiceByColor.get(color);

          if (!seat) {
            if (roomStatus !== "waiting") return null;
            const adding = pending === `add-${color}`;
            return (
              <li key={color}>
                <div
                  className="flex items-center gap-2 rounded-[0.9rem] border border-dashed border-border bg-surface/30 px-2.5 py-2"
                  data-ludo-color={color}
                >
                  <LudoAvatar color={color} name={LUDO_COLOR_LABELS[color]} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-muted-foreground">
                      {LUDO_COLOR_LABELS[color]}
                    </p>
                    <p className="text-[11px] text-dim">Open seat</p>
                  </div>
                  {isHost ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0 gap-1 px-2 text-xs"
                      onClick={() => handleAddBot(color)}
                      disabled={pending !== null || !connected}
                      aria-label={`Add bot on ${LUDO_COLOR_LABELS[color]}`}
                    >
                      {adding ? (
                        <Loader2
                          className="size-3 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Plus className="size-3" aria-hidden="true" />
                      )}
                      {adding ? "Adding…" : "Add bot"}
                    </Button>
                  ) : (
                    <span className="shrink-0 text-[11px] text-dim">
                      Waiting…
                    </span>
                  )}
                </div>
              </li>
            );
          }

          const isMe = !seat.isBot && seat.color === myColor;
          const removing = pending === `remove-${color}`;
          const isActive = Boolean(
            roomStatus === "playing" &&
              gameState &&
              gameState.winner === null &&
              gameState.turn === color,
          );
          const showGameMeta = roomStatus !== "waiting" && gameState !== null;

          return (
            <li key={color}>
              <LudoSeatCard
                color={color}
                name={seat.name}
                isBot={seat.isBot}
                isActive={isActive}
                tokensHome={
                  showGameMeta && gameState
                    ? tokensHome(gameState, color)
                    : undefined
                }
                captures={
                  showGameMeta && gameState
                    ? gameState.captures[color]
                    : undefined
                }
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
                    {isHost && seat.isBot && roomStatus !== "playing" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveBot(color)}
                        disabled={pending !== null || !connected}
                        aria-label={`Remove ${seat.name}`}
                        title="Remove bot"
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
      </ul>
      {roomStatus === "waiting" ? (
        <p className="mt-2 px-0.5 text-[11px] leading-relaxed text-dim">
          {isHost
            ? "Add bots to open seats, or share the room code with friends."
            : "Open seats fill as friends join with the code."}
        </p>
      ) : null}
    </section>
  );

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
          <Link href="/ludo/multiplayer">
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
              void copyText(`${window.location.origin}/ludo/room/${code}`, "link")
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-8 gap-1.5"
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
            <div
              className="board-fit flex flex-col gap-3"
              style={
                {
                  "--board-reserve": "16.5rem",
                  "--board-max": "46rem",
                } as React.CSSProperties
              }
            >
              {previewState ? <LudoBoard state={previewState} decorative /> : null}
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
                      {seatsFilled}/{room.maxPlayers} seats filled.{" "}
                      {isSpectator
                        ? "You're watching as a spectator — the seats are already claimed."
                        : isHost
                          ? seatsFilled < 2
                            ? "Add a bot from the table panel or share the room code so someone can join."
                            : "Everyone here? Start when you're ready."
                          : "The host can start once at least two seats are filled."}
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
            <div
              className="board-fit"
              style={
                {
                  "--board-reserve": "14.6rem",
                  "--board-max": "50rem",
                } as React.CSSProperties
              }
            >
              <LudoBoard
                state={gameState}
                legalMoves={myTurn ? legalMoves : []}
                interactive={myTurn && gameState.phase === "move"}
                onMove={myTurn ? handleMove : undefined}
                dice={{
                  canAct: myTurn,
                  busy: pending === "roll" || pending === "move",
                  onRoll: handleRoll,
                  waitingLabel,
                }}
              />
            </div>
          </section>
        ) : null}

        {roomStatus === "finished" && gameState ? (
          <section className="flex min-w-0 flex-col">
            <div
              className="board-fit"
              style={
                {
                  "--board-reserve": "14.6rem",
                  "--board-max": "50rem",
                } as React.CSSProperties
              }
            >
              <LudoBoard
                state={gameState}
                interactive={false}
                dice={{ canAct: false, onRoll: handleRoll }}
              />
            </div>
          </section>
        ) : null}

        {/* Rail: turn/result, seats, dice skin, voice, chat. */}
        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {roomStatus === "playing" && gameState ? (
            <LudoTurnCard
              state={gameState}
              legalMoves={myTurn ? legalMoves : []}
              canAct={myTurn}
              busy={pending === "roll" || pending === "move"}
              waitingLabel={waitingLabel}
              onMove={handleMove}
            />
          ) : null}
          {roomStatus === "finished" && gameState ? (
            <LudoResultCard
              state={gameState}
              description={`${gameState.rolls} rolls · ${gameState.moves} moves · first to bring all four tokens home.`}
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
                    <span className="text-[11px] text-dim">
                      Same seats, fresh board.
                    </span>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Waiting for {hostName} to start a rematch.
                  </p>
                )
              }
            />
          ) : null}
          {seatPanel}
          <section className="panel rounded-xl p-3" aria-label="Dice skin">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
              <Dices className="size-4 text-primary" aria-hidden="true" />
              Dice skin
            </h2>
            <DiceSkinPicker variant="compact" className="mt-2" />
          </section>
          <VoicePanel
            voice={voice}
            participants={voiceParticipants}
            selfId={selfId}
          />
          <ChatPanel
            messages={messages}
            onSend={sendChat}
            disabled={!connected}
            error={chatError}
            selfColor={myColor}
            className={cn("min-h-72 flex-1 lg:min-h-56")}
          />
        </aside>
      </div>
    </PageContainer>
  );
}

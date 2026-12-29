"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Copy,
  Flag,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  TriangleAlert,
  Users,
} from "lucide-react";
import { ChessboardPanel } from "@/components/chess/ChessboardPanel";
import { MoveList } from "@/components/chess/MoveList";
import { PlayerCard } from "@/components/chess/PlayerCard";
import { LiveEval } from "@/components/multiplayer/LiveEval";
import { RoomClock } from "@/components/multiplayer/RoomClock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useMultiplayerRoom } from "@/hooks/useMultiplayerRoom";
import {
  inviteKey,
  roomNameKey,
  roomTokenKey,
  type ConnectionStatus,
} from "@/lib/multiplayer/client";
import { displayNameSchema } from "@/lib/validation/multiplayer";
import { colorLabel, openSeatColor } from "@/lib/multiplayer/sides";
import type { MultiplayerStatus } from "@/models/MultiplayerGame";
import { getMaterialSummary } from "@/lib/chess/material";
import { analysisPgnHref } from "@/lib/analysis/links";
import { selectFen, selectStatus, useGame } from "@/stores/game-store";

/** Raw invite tokens are 32 bytes of hex, exactly as minted by the server. */
const TOKEN_PATTERN = /^[0-9a-f]{64}$/i;

/** `useSyncExternalStore` needs a stable subscribe; storage never notifies. */
const subscribeNever = () => () => {};

function readStoredToken(roomId: string): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(roomTokenKey(roomId));
}

function readStoredInvite(roomId: string): string | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(inviteKey(roomId));
  return raw ? `${window.location.origin}/multiplayer/join?token=${raw}` : null;
}

function readStoredName(roomId: string): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(roomNameKey(roomId));
}

const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  connecting: "Connecting…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
  failed: "Disconnected",
};

/**
 * The live game room (Phase 5, D12).
 *
 * Every position on this page comes from the server through
 * `useMultiplayerRoom`; the board is a view onto the store, which the hook
 * keeps equal to the authoritative state. Interaction is limited to the
 * player's own colour, their turn, and the final ply — anything else is
 * read-only, and the server re-checks each request anyway.
 */
export default function RoomPage() {
  const router = useRouter();
  const params = useParams<{ roomId: string }>();
  const searchParams = useSearchParams();
  const roomId = params.roomId;
  const rawQueryToken = searchParams.get("token");
  const queryToken =
    rawQueryToken && TOKEN_PATTERN.test(rawQueryToken)
      ? rawQueryToken.toLowerCase()
      : null;

  /*
   * The token decides which identity the socket connects with. A guest
   * always arrives with `?token=` in the URL (the join page puts it there),
   * so it is known during the very first render — the socket never races a
   * bare "unauthorized" attempt. The stored copy is only a fallback and is
   * read through `useSyncExternalStore`, which hydrates safely: the server
   * renders `null`, the client swaps in the stored value right after.
   */
  const storedToken = useSyncExternalStore(
    subscribeNever,
    () => readStoredToken(roomId),
    () => null,
  );
  const token = queryToken ?? storedToken;

  // Remember the token from the URL so a later visit without the query
  // string can still reconnect this guest (writing storage is not state).
  useEffect(() => {
    if (queryToken) sessionStorage.setItem(roomTokenKey(roomId), queryToken);
  }, [roomId, queryToken]);

  const room = useMultiplayerRoom(roomId, token);

  const state = room.state;
  const identity = room.identity;
  const myColor = identity?.color ?? null;

  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const fen = useGame(selectFen);
  const gameStatus = useGame(selectStatus);

  const material = useMemo(() => getMaterialSummary(fen), [fen]);
  const atHead = viewPly === plies.length;

  // Guests and spectators watch from White's side; seated players always
  // sit on their own side of the board.
  const whiteAtBottom = myColor !== "b";
  const orientation = whiteAtBottom ? "white" : "black";

  const active = state?.status === "active";
  const myTurn =
    active && myColor !== null && state.turn === myColor && atHead;

  // Invite link this browser created (raw token kept locally at creation).
  const inviteLink = useSyncExternalStore(
    subscribeNever,
    () => readStoredInvite(roomId),
    () => null,
  );

  // Guest: the name chosen on the join page, editable in the form below.
  const storedGuestName = useSyncExternalStore(
    subscribeNever,
    () => readStoredName(roomId),
    () => null,
  );
  const [guestNameEdit, setGuestNameEdit] = useState<string | null>(null);
  const guestName = guestNameEdit ?? storedGuestName ?? "";

  const joinEmittedRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [pgnCopied, setPgnCopied] = useState(false);
  const [chatText, setChatText] = useState("");
  const chatCardRef = useRef<HTMLDivElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // A guest arriving with a stored name takes the seat automatically —
  // joining itself is a socket event (`game:join`), never a REST call.
  const spectatorWaiting =
    identity?.spectator === true && state?.status === "waiting";
  const join = room.join;
  useEffect(() => {
    if (!spectatorWaiting || joinEmittedRef.current) return;
    const stored = sessionStorage.getItem(roomNameKey(roomId));
    if (!stored) return;
    joinEmittedRef.current = true;
    join(stored);
  }, [spectatorWaiting, roomId, join]);

  // Scroll only the chat log itself to the newest message — never the page.
  const messages = room.messages;
  useEffect(() => {
    const log = chatLogRef.current;
    if (log && messages.length > 0) log.scrollTop = log.scrollHeight;
  }, [messages]);

  if (room.fatal) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <Card className="mx-auto mt-10 max-w-md border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              This room is not available to you
            </CardTitle>
            <CardDescription>{room.fatal}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" className="w-full">
              <Link href="/multiplayer">Back to multiplayer</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <div
          className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-10 text-center"
          role="status"
        >
          <RefreshCw className="size-5 animate-spin text-primary" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            Connecting to the room…
          </p>
          <p className="text-xs text-muted-foreground/70">
            The realtime server loads the position from the database before
            the board appears.
          </p>
        </div>
      </div>
    );
  }

  const whiteName = state.players.white?.name ?? "Waiting for opponent";
  const blackName = state.players.black?.name ?? "Waiting for opponent";
  // Which seat the invite still fills: the host may have taken either colour.
  const openColor =
    state.status === "waiting"
      ? openSeatColor(state.players.white !== null, state.players.black !== null)
      : null;
  const openSeatLabel = openColor ? colorLabel(openColor) : null;
  const hostName =
    state.players.white?.name ?? state.players.black?.name ?? "Your host";
  const myColorLabel = myColor ? colorLabel(myColor) : null;
  const myTurnNow = state.turn;

  const card = (color: "w" | "b") => (
    <div className="flex items-center gap-2">
      <PlayerCard
        className="min-w-0 flex-1"
        name={color === "w" ? whiteName : blackName}
        color={color}
        active={active && myTurnNow === color}
        advantage={
          color === "w"
            ? material.advantage > 0
              ? material.display
              : undefined
            : material.advantage < 0
              ? `+${Math.abs(material.advantage)}`
              : undefined
        }
        captured={color === "w" ? material.capturedByWhite : material.capturedByBlack}
      />
      {/*
        Remount on every turn change (`startedAt` moves) so the clock
        starts from a fresh `now` instead of a stale anchor — no state
        write is needed inside the component's effect.
      */}
      <RoomClock
        key={`${color}-${state.clock.startedAt ?? "idle"}`}
        clock={state.clock}
        color={color}
      />
    </div>
  );

  const topCard = whiteAtBottom ? card("b") : card("w");
  const bottomCard = whiteAtBottom ? card("w") : card("b");

  const opponentColor = myColor === "w" ? "b" : myColor === "b" ? "w" : null;
  const opponentOffline =
    active && opponentColor !== null && !state.connected[opponentColor];

  const evalAvailable = state.liveEvaluationEnabled && myColor !== null;
  const evalConsent =
    myColor !== null && state.liveEvaluationConsent[myColor] === true;

  const resultText =
    state.result === "1-0"
      ? "White wins"
      : state.result === "0-1"
        ? "Black wins"
        : state.result === "1/2-1/2"
          ? "Draw"
          : "No result recorded";
  const resultReason =
    atHead && gameStatus.isGameOver ? gameStatus.reason : null;

  const submitJoin = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = displayNameSchema.safeParse(guestName);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Enter a display name.");
      return;
    }
    sessionStorage.setItem(roomNameKey(roomId), parsed.data);
    joinEmittedRef.current = true;
    room.join(parsed.data);
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copying failed — select the link and copy it manually.");
    }
  };

  // The server includes a real PGN (headers + legal movetext) in every state
  // snapshot, so anyone in the room — guest or spectator included — can copy
  // it without an account.
  const copyPgn = async () => {
    if (state.sans.length === 0) {
      toast.info("No moves to copy yet.");
      return;
    }
    try {
      await navigator.clipboard.writeText(state.pgn);
      setPgnCopied(true);
      toast.success("PGN copied to clipboard");
      window.setTimeout(() => setPgnCopied(false), 2000);
    } catch {
      toast.error("Copying failed — your browser blocked clipboard access.");
    }
  };

  const submitChat = (event: React.FormEvent) => {
    event.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    room.sendChat(text);
    setChatText("");
    chatInputRef.current?.focus();
  };

  // Header shortcut: bring the chat card into view and put the cursor in its
  // input, so nobody has to hunt for it below the board on a small screen.
  const openChat = () => {
    chatCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    chatInputRef.current?.focus({ preventScroll: true });
  };

  const canAnalyse = state.sans.length > 0;
  const openAnalysis = () => {
    if (!canAnalyse) {
      toast.info("No moves to analyse yet.");
      return;
    }
    // Small PGNs travel in the query string; long ones are handed over through
    // sessionStorage. Either way `/analysis?auto=1` starts Stockfish itself.
    router.push(analysisPgnHref(state.pgn));
  };

  const takeback = room.takeback;
  // Takeback math mirrors the server: 2 plies when it is your own turn
  // (your last move + the reply), 1 ply when your opponent is to move.
  const takebackPliesNeeded: number =
    myColor === null ? 0 : state.turn === myColor ? 2 : 1;
  const canRequestTakeback =
    active &&
    myColor !== null &&
    takeback === null &&
    state.sans.length >= takebackPliesNeeded;
  const opponentName = myColor === "w" ? blackName : whiteName;
  const takebackAsk =
    takeback?.plies === 2 ? "the last move and reply" : "their last move";

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-3">
      <header className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/multiplayer">
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Lobby
          </Link>
        </Button>
        <h1 className="text-sm font-medium text-muted-foreground">
          Room <span className="font-mono">{roomId.slice(0, 8)}</span>
        </h1>
        <StatusBadge status={state.status} result={state.result} />
        <span className="flex items-center gap-2">
          <Badge
            variant={room.status === "connected" ? "outline" : "secondary"}
            className={room.status === "failed" ? "border-destructive/50 text-destructive" : undefined}
          >
            {CONNECTION_LABEL[room.status]}
          </Badge>
          {room.status === "connected" ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={room.resync}
              aria-label="Re-sync the position from the server"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </span>
        {identity?.spectator ? (
          <Badge variant="secondary">
            <Users className="size-3" aria-hidden="true" />
            Watching
          </Badge>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={openChat}
            className="gap-1.5"
            aria-label="Jump to room chat"
            title="Room chat — message everyone in this room"
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            Chat
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={copyPgn}
            disabled={state.sans.length === 0}
            aria-label="Copy game as PGN"
            title={
              state.sans.length === 0
                ? "No moves to copy yet"
                : "Copy the full PGN with player names and result — no account needed"
            }
            className="gap-1.5"
          >
            {pgnCopied ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {pgnCopied ? "Copied" : "Copy PGN"}
          </Button>
        </div>
      </header>

      {room.status === "reconnecting" ? (
        <div
          className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
          role="status"
        >
          Connection lost — reconnecting. Your last confirmed position stays on
          the board until the server answers.
        </div>
      ) : null}

      {opponentOffline ? (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
          role="status"
        >
          <p>
            Your opponent appears to be disconnected — their clock keeps running
            while they are away.
          </p>
          {canAnalyse ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openAnalysis}
              className="gap-1.5 border-warning/40 bg-warning/10 text-warning hover:bg-warning/20 hover:text-warning"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              Analyse this game
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.status === "finished" ? (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3"
          role="status"
        >
          <div>
            <p className="text-sm font-medium">
              Game over — {resultText}
              {state.result ? (
                <span className="ml-2 font-mono text-muted-foreground">{state.result}</span>
              ) : null}
            </p>
            {resultReason ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{resultReason}.</p>
            ) : null}
          </div>
          {canAnalyse ? (
            <Button type="button" size="sm" onClick={openAnalysis} className="gap-1.5">
              <Sparkles className="size-3.5" aria-hidden="true" />
              Analyse this game
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.status === "aborted" ? (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3"
          role="status"
        >
          <div>
            <p className="text-sm font-medium text-destructive">Game aborted</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              This room ended before a result was recorded.
            </p>
          </div>
          {canAnalyse ? (
            <Button type="button" size="sm" onClick={openAnalysis} className="gap-1.5">
              <Sparkles className="size-3.5" aria-hidden="true" />
              Analyse this game
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <section className="min-w-0">
          {/* Chess.com-style fit: player cards and the board share one
              height budget, and each banner above adds its own height to
              the reserve so the room never scrolls on desktop. */}
          <div
            className="board-fit mx-auto w-full"
            style={
              {
                "--board-reserve": `calc(13.875rem + ${
                  room.status === "reconnecting" ? 88 : 0
                }px + ${opponentOffline ? 88 : 0}px + ${
                  state.status === "finished" || state.status === "aborted" ? 104 : 0
                }px)`,
              } as React.CSSProperties
            }
          >
            {topCard}

            <div className="my-2">
              <ChessboardPanel
                orientation={orientation}
                playerColor={myColor ?? undefined}
                allowMove={myTurn}
              />
            </div>

            {bottomCard}
          </div>
        </section>

        <aside
          className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(5rem-var(--focus-shift,0px))] lg:max-h-[var(--rail-max)] lg:self-start lg:overflow-y-auto"
          style={
            {
              "--rail-max": `calc(100dvh - ${
                144 +
                (room.status === "reconnecting" ? 88 : 0) +
                (opponentOffline ? 88 : 0) +
                (state.status === "finished" || state.status === "aborted" ? 104 : 0)
              }px + var(--focus-shift,0px))`,
            } as React.CSSProperties
          }
        >
          {state.status === "waiting" &&
          identity?.spectator &&
          openSeatLabel !== null ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">
                  Take the {openSeatLabel} seat
                </CardTitle>
                <CardDescription>
                  {hostName} is waiting as the opposite colour. Your name is
                  kept only in this browser.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={submitJoin} className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="guest-name">Display name</Label>
                    <Input
                      id="guest-name"
                      value={guestName}
                      onChange={(event) => setGuestNameEdit(event.target.value)}
                      placeholder="How you will appear at the board"
                      maxLength={32}
                      autoComplete="nickname"
                    />
                  </div>
                  <Button type="submit" className="w-full">
                    Join as {openSeatLabel}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {state.status === "waiting" && myColor !== null ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                  <Users className="size-4 text-primary" aria-hidden="true" />
                  Waiting for your opponent
                </CardTitle>
                <CardDescription>
                  You are playing {myColorLabel}. The clock starts the moment{" "}
                  {openSeatLabel ?? "your opponent"} joins.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {inviteLink ? (
                  <>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={inviteLink}
                        aria-label="Invite link"
                        onFocus={(event) => event.currentTarget.select()}
                        className="font-mono text-xs"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={copyInvite}
                        aria-label="Copy invite link"
                      >
                        {copied ? (
                          <Check className="size-4" aria-hidden="true" />
                        ) : (
                          <Copy className="size-4" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Send this link to your opponent — it takes the{" "}
                      {openSeatLabel} seat without an account.
                    </p>
                  </>
                ) : (
                  <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
                    This browser no longer holds the invite link: the database
                    stores only its SHA-256, so it cannot be shown again. Create
                    a new game from the lobby to get a fresh link.
                  </p>
                )}
              </CardContent>
            </Card>
          ) : null}

          {evalAvailable ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">
                  Live evaluation
                </CardTitle>
                <CardDescription>
                  Stockfish runs in your browser at depth 12 and never leaves
                  it. The host enabled it for this game.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-4">
                <Switch
                  id="eval-consent"
                  checked={evalConsent}
                  onCheckedChange={room.setEvalConsent}
                  aria-label="Show the live evaluation bar"
                />
                <Label htmlFor="eval-consent" className="text-sm">
                  {evalConsent ? "Bar visible" : "Show the bar"}
                </Label>
                {evalConsent ? (
                  <LiveEval
                    className="ml-auto"
                    fen={fen}
                    turn={state.turn}
                  />
                ) : null}
              </CardContent>
            </Card>
          ) : state.liveEvaluationEnabled ? (
            <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              Live evaluation is on for this game; spectators do not run an
              engine.
            </p>
          ) : null}

          {/* Chat sits above the move list so it is immediately visible on
              desktop and a single tap on the header "Chat" button on mobile. */}
          <div ref={chatCardRef} className="scroll-mt-24">
            <Card className="border-primary/25">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                  <MessageSquare className="size-4 text-primary" aria-hidden="true" />
                  Room chat
                </CardTitle>
                <CardDescription>
                  Plain-text messages for everyone in the room — guests and
                  spectators included. Kept in memory only, never saved.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div
                  ref={chatLogRef}
                  className="scrollbar-thin h-36 overflow-y-auto rounded-lg border border-border bg-surface"
                  role="log"
                  aria-label="Room chat messages"
                  aria-live="polite"
                >
                  {messages.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-muted-foreground">
                      No messages yet. Say hello.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border/60">
                      {messages.map((message) => (
                        <li
                          key={message.id}
                          className="px-2.5 py-1.5 text-sm leading-snug"
                        >
                          <span
                            className={
                              message.from.color === "w"
                                ? "mr-1.5 font-medium text-foreground"
                                : message.from.color === "b"
                                  ? "mr-1.5 font-medium text-primary"
                                  : "mr-1.5 font-medium text-muted-foreground"
                            }
                          >
                            {message.from.name}
                            {message.from.color === null ? " (spectator)" : ""}
                          </span>
                          <span className="break-words whitespace-pre-wrap">
                            {message.text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <form onSubmit={submitChat} className="flex items-center gap-2">
                  <Input
                    ref={chatInputRef}
                    value={chatText}
                    onChange={(event) => setChatText(event.target.value)}
                    placeholder={
                      room.status === "connected"
                        ? "Message the room…"
                        : "Reconnecting…"
                    }
                    aria-label="Chat message"
                    maxLength={280}
                    autoComplete="off"
                    disabled={room.status !== "connected"}
                  />
                  <Button
                    type="submit"
                    size="icon"
                    variant="outline"
                    disabled={
                      room.status !== "connected" || chatText.trim().length === 0
                    }
                    aria-label="Send chat message"
                  >
                    <Send className="size-4" aria-hidden="true" />
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-muted-foreground">Moves</h2>
            <span className="font-mono text-xs text-muted-foreground/70">
              {plies.length} ply
            </span>
          </div>
          <MoveList
            className="min-h-40 flex-1"
            emptyText={{
              title: state.status === "waiting" ? "No moves yet" : "Game record",
              hint:
                state.status === "waiting"
                  ? "Play starts once the guest joins."
                  : "Moves will appear here as they are played.",
            }}
          />

          {myColor !== null && active ? (
            <div className="space-y-2">
              {takeback ? (
                takeback.requester === myColor ? (
                  <div
                    className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
                    role="status"
                  >
                    <p className="text-foreground">
                      Takeback requested — waiting for {opponentName} to
                      answer.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={room.cancelTakeback}
                    >
                      Cancel request
                    </Button>
                  </div>
                ) : (
                  <div
                    className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
                    role="status"
                  >
                    <p className="text-foreground">
                      {opponentName} asks to take back {takebackAsk}.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        onClick={() => room.respondTakeback(true)}
                      >
                        Accept
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => room.respondTakeback(false)}
                      >
                        Decline
                      </Button>
                    </div>
                  </div>
                )
              ) : (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={room.requestTakeback}
                  disabled={!canRequestTakeback}
                  title={
                    canRequestTakeback
                      ? `Ask ${opponentName} to take back ${
                          takebackPliesNeeded === 2
                            ? "the last move and reply"
                            : "your last move"
                        }`
                      : "There are not enough moves to take back yet"
                  }
                >
                  <RotateCcw className="mr-2 size-4" aria-hidden="true" />
                  Request takeback
                </Button>
              )}

              {confirmResign ? (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => setConfirmResign(false)}
                  >
                    Keep playing
                  </Button>
                  <Button
                    variant="destructive"
                    className="flex-1"
                    onClick={() => {
                      setConfirmResign(false);
                      room.resign();
                    }}
                  >
                    Confirm resign
                  </Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setConfirmResign(true)}
                >
                  <Flag className="mr-2 size-4" aria-hidden="true" />
                  Resign
                </Button>
              )}
            </div>
          ) : null}

        </aside>
      </div>
    </div>
  );
}

function StatusBadge({
  status,
  result,
}: {
  status: MultiplayerStatus;
  result?: string;
}) {
  if (status === "waiting") {
    return <Badge variant="secondary">Waiting</Badge>;
  }
  if (status === "active") {
    return <Badge>Live</Badge>;
  }
  if (status === "aborted") {
    return <Badge variant="destructive">Aborted</Badge>;
  }
  return <Badge variant="outline">{result ?? "Finished"}</Badge>;
}

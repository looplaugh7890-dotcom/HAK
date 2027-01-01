"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  DoorOpen,
  Eye,
  Loader2,
  LogOut,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import { DoodleAvatarBadge } from "@/components/doodlerush/DoodleAvatar";
import { DoodleCanvas } from "@/components/doodlerush/DoodleCanvas";
import { DoodleChat } from "@/components/doodlerush/DoodleChat";
import { DoodleSettingsPanel } from "@/components/doodlerush/DoodleSettings";
import { PageContainer } from "@/components/layout/PageContainer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DOODLE_MAX_PLAYERS,
  DOODLE_MIN_PLAYERS,
  type DoodleChatMessage,
  type DoodleDrawingSnapshot,
  type DoodleGameView,
  type DoodlePlayerView,
  type DoodleRoomView,
  type DoodleSettings,
  type DoodleStrokeOp,
  type DoodleYou,
} from "@/lib/doodlerush/types";
import { cn } from "@/lib/utils";

/**
 * Presentational screens for a DoodleRush room (D29): the lobby and the live
 * game. All authority stays on the server; these components render the latest
 * per-viewer snapshot and call the command callbacks supplied by
 * `DoodleRoomClient`.
 */

/* -------------------------------------------------------------------------
 * Shared helpers
 * ------------------------------------------------------------------------- */

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/* -------------------------------------------------------------------------
 * Lobby
 * ------------------------------------------------------------------------- */

export interface DoodleLobbyScreenProps {
  socket: Socket | null;
  room: DoodleRoomView;
  you: DoodleYou;
  inviteLink: string | null;
  copied: boolean;
  pending: string | null;
  onCopyInvite: () => void;
  onPatchSettings: (patch: Partial<DoodleSettings>) => Promise<string | null>;
  onToggleReady: () => void;
  onStart: () => void;
  onRequestKick: (playerId: string) => void;
  onRequestClose: () => void;
  onRequestLeave: () => void;
}

function LobbyPlayerCard({
  player,
  self,
  hostViewer,
  pending,
  onRequestKick,
}: {
  player: DoodlePlayerView;
  self: boolean;
  hostViewer: boolean;
  pending: string | null;
  onRequestKick: (playerId: string) => void;
}) {
  const away = !player.connected && !player.left;
  return (
    <li
      className={cn(
        "doodle-seat-card",
        self && "is-self",
        player.isHost && "is-host",
        (away || player.left) && "is-away",
      )}
    >
      <DoodleAvatarBadge avatar={player.avatar} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="truncate text-sm font-semibold tracking-tight text-foreground">
            {player.name}
          </span>
          {self ? (
            <span className="rounded-full border border-primary/30 bg-primary/[0.1] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
              You
            </span>
          ) : null}
          {player.isHost ? (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-warning"
              title="Room host"
            >
              <Crown className="size-3" aria-hidden="true" />
              Host
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {player.left ? (
            <span className="text-destructive">Left the match</span>
          ) : away ? (
            <span className="inline-flex items-center gap-1 text-warning">
              <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
              Reconnecting…
            </span>
          ) : player.isHost ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <ShieldCheck className="size-3" aria-hidden="true" />
              Always ready
            </span>
          ) : player.ready ? (
            <span className="inline-flex items-center gap-1 text-success">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              Ready
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              Not ready yet
            </span>
          )}
        </p>
      </div>
      {hostViewer && !self ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-destructive"
          aria-label={`Remove ${player.name} from the room`}
          title={`Remove ${player.name}`}
          disabled={pending !== null}
          onClick={() => onRequestKick(player.id)}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
    </li>
  );
}

export function DoodleLobbyScreen({
  socket,
  room,
  you,
  inviteLink,
  copied,
  pending,
  onCopyInvite,
  onPatchSettings,
  onToggleReady,
  onStart,
  onRequestKick,
  onRequestClose,
  onRequestLeave,
}: DoodleLobbyScreenProps) {
  const self = room.players.find((player) => player.id === you.playerId) ?? null;
  const openSeats = Math.max(0, DOODLE_MAX_PLAYERS - room.players.length);
  const readyCount = room.players.filter((player) => player.ready).length;
  const canStart =
    room.players.length >= DOODLE_MIN_PLAYERS &&
    room.players.length <= DOODLE_MAX_PLAYERS;
  const busy = pending !== null || !socket;

  return (
    <PageContainer size="wide" className="page-enter">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 border-primary/25 bg-primary/[0.07] font-mono tracking-[0.18em] text-primary"
            >
              {room.code}
            </Badge>
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-dim">
              Private lobby
            </span>
          </div>
          <h1 className="mt-2 truncate text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            {room.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {room.players.length}/{DOODLE_MAX_PLAYERS} players ·{" "}
            {room.settings.rounds}{" "}
            {room.settings.rounds === 1 ? "round" : "rounds"} ·{" "}
            {room.settings.drawSeconds}s per turn
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={onRequestLeave}
          >
            <DoorOpen className="size-3.5" aria-hidden="true" />
            Leave room
          </Button>
          {room.youAreHost ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:text-destructive"
              onClick={onRequestClose}
            >
              <X className="size-3.5" aria-hidden="true" />
              Close room
            </Button>
          ) : null}
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* Invite link */}
          <section className="panel rounded-2xl p-5" aria-label="Invite players">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <UserPlus className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold tracking-tight">
                    Invite your crew
                  </h2>
                  <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
                    Every player needs this private link — the invitation token
                    in it is the key to the room. Up to{" "}
                    {DOODLE_MAX_PLAYERS} real players, no bots.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                <Users className="size-3" aria-hidden="true" />
                {room.players.length}/{DOODLE_MAX_PLAYERS} joined
              </span>
            </div>

            {inviteLink ? (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <label htmlFor="doodle-invite-link" className="sr-only">
                  Invitation link
                </label>
                <input
                  id="doodle-invite-link"
                  readOnly
                  value={inviteLink}
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background/60 px-3 font-mono text-xs text-muted-foreground outline-none focus:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/40"
                />
                <Button
                  type="button"
                  className="shrink-0 gap-2"
                  onClick={onCopyInvite}
                >
                  {copied ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4" aria-hidden="true" />
                  )}
                  {copied ? "Copied!" : "Copy invite link"}
                </Button>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-border bg-surface/40 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                The host has the copyable invite link for this room. Ask them to
                send it to you if more friends should join.
              </p>
            )}
          </section>

          {/* Start / ready */}
          <section
            className="panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5"
            aria-label="Match readiness"
          >
            <div className="min-w-0">
              {room.youAreHost ? (
                <>
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <Play className="size-4 text-primary" aria-hidden="true" />
                    Ready to start?
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {room.players.length < DOODLE_MIN_PLAYERS
                      ? `At least ${DOODLE_MIN_PLAYERS} players are needed. Share the invite link with a friend.`
                      : `${room.players.length} players are in the room and ${readyCount} marked ready. Starting shuffles the turn order and gives everyone one drawing turn per round.`}
                  </p>
                </>
              ) : (
                <>
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                    {self?.ready ? "You're ready!" : "Let the host know you're ready"}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {readyCount}/{room.players.length} players are ready. The
                    host starts the match once at least two players are here;
                    you can change your mind any time before then.
                  </p>
                </>
              )}
            </div>
            {room.youAreHost ? (
              <Button
                type="button"
                size="lg"
                className="min-w-36 gap-2"
                disabled={busy || !canStart}
                onClick={onStart}
              >
                {pending === "start" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="size-4" aria-hidden="true" />
                )}
                {pending === "start" ? "Starting…" : "Start game"}
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                variant={self?.ready ? "outline" : "default"}
                className="min-w-36 gap-2"
                disabled={busy}
                aria-pressed={Boolean(self?.ready)}
                onClick={onToggleReady}
              >
                {pending === "ready" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : self?.ready ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                )}
                {self?.ready ? "Ready — cancel" : "I'm ready"}
              </Button>
            )}
          </section>

          {/* Players */}
          <section className="panel rounded-2xl p-5" aria-label="Players">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <Users className="size-4 text-primary" aria-hidden="true" />
                Players in the room
              </h2>
              <span className="font-mono text-xs text-muted-foreground">
                {room.players.length} / {DOODLE_MAX_PLAYERS}
              </span>
            </div>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
              {room.players.map((player) => (
                <LobbyPlayerCard
                  key={player.id}
                  player={player}
                  self={player.id === you.playerId}
                  hostViewer={room.youAreHost}
                  pending={pending}
                  onRequestKick={onRequestKick}
                />
              ))}
              {Array.from({ length: openSeats }, (_, index) => (
                <li key={`open-${index}`} className="doodle-seat-card is-open">
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-full border border-dashed border-border text-dim"
                  >
                    <UserPlus className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-muted-foreground">
                      Open seat
                    </p>
                    <p className="text-[11px] text-dim">
                      Waiting for a friend with the invite link
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            {room.players.length >= DOODLE_MAX_PLAYERS ? (
              <p className="mt-3 text-xs text-muted-foreground">
                The room is full ({DOODLE_MAX_PLAYERS}/{DOODLE_MAX_PLAYERS}).
                Anyone else who opens the link is turned away until a seat
                opens.
              </p>
            ) : null}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <DoodleSettingsPanel
            settings={room.settings}
            editable={room.youAreHost && room.status === "lobby"}
            idPrefix="doodle-lobby"
            onPatch={onPatchSettings}
          />
          <section className="panel rounded-2xl p-4" aria-label="How a match runs">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              How a match runs
            </h2>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-muted-foreground">
              <li>
                Every player gets one drawing turn per round. Each new round
                starts one seat further around the table.
              </li>
              <li>
                The drawer picks from the offered words, then draws with brush,
                eraser, fill, undo, redo and clear while everyone else guesses.
              </li>
              <li>
                Correct guessers earn up to 1,000 points based on speed; the
                drawer earns 100 for every player who gets it right.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </PageContainer>
  );
}

/* -------------------------------------------------------------------------
 * Game screen
 * ------------------------------------------------------------------------- */

export interface DoodleGameScreenProps {
  socket: Socket | null;
  room: DoodleRoomView;
  you: DoodleYou;
  drawing: DoodleDrawingSnapshot | null;
  messages: DoodleChatMessage[];
  playerId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onLocalStroke: (op: DoodleStrokeOp) => void;
  onResync: () => void;
  onError: (message: string) => void;
  onWordSelect: (word: string) => void;
  onRematch: () => void;
  onReturnLobby: () => void;
  onRequestLeave: () => void;
  actionPending: string | null;
}

function Scoreboard({
  room,
  playerId,
}: {
  room: DoodleRoomView;
  playerId: string | null;
}) {
  const sorted = useMemo(
    () =>
      [...room.players].sort(
        (a, b) => b.score - a.score || a.name.localeCompare(b.name),
      ),
    [room.players],
  );
  return (
    <aside
      className="panel doodle-scoreboard rounded-2xl"
      aria-label="Scoreboard"
    >
      <header className="border-b border-border/70 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <Trophy className="size-4 text-primary" aria-hidden="true" />
          Scoreboard
        </h2>
        <p className="mt-0.5 font-mono text-[11px] tracking-[0.16em] text-dim">
          ROOM {room.code}
        </p>
      </header>
      <ol className="doodle-score-list">
        {sorted.map((player, index) => (
          <li
            key={player.id}
            className={cn(
              "doodle-score-row",
              player.id === playerId && "is-self",
              player.isDrawer && "is-drawer",
              player.left && "is-left",
            )}
          >
            <span className="w-5 shrink-0 text-center font-mono text-[11px] font-semibold text-dim">
              {index + 1}
            </span>
            <DoodleAvatarBadge avatar={player.avatar} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold leading-tight text-foreground">
                  {player.name}
                </span>
                {player.id === playerId ? (
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-primary">
                    You
                  </span>
                ) : null}
                {player.isHost ? (
                  <Crown
                    className="size-3 shrink-0 text-warning"
                    aria-label="Host"
                  />
                ) : null}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-medium">
                {player.left ? (
                  <span className="text-destructive">Left</span>
                ) : !player.connected ? (
                  <span className="text-warning">Away</span>
                ) : null}
                {player.isDrawer ? (
                  <span className="rounded-full bg-primary/15 px-1.5 py-px text-primary">
                    Drawing
                  </span>
                ) : player.guessedCorrectly ? (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-success/15 px-1.5 py-px text-success">
                    <CheckCircle2 className="size-2.5" aria-hidden="true" />
                    Guessed
                  </span>
                ) : null}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {player.score.toLocaleString("en-US")}
              </div>
              {player.turnPoints > 0 ? (
                <div className="font-mono text-[10px] font-semibold tabular-nums text-success">
                  +{player.turnPoints}
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function PatternDisplay({ tokens }: { tokens: Array<string | null> }) {
  const plain = tokens.map((token) => token ?? "_").join("");
  return (
    <span
      className="doodle-pattern"
      role="text"
      aria-label={`Word pattern: ${plain}`}
    >
      {tokens.map((token, index) => {
        if (token === null) {
          return (
            <span
              key={index}
              className="doodle-pattern-blank"
              aria-hidden="true"
            />
          );
        }
        if (/\s/.test(token)) {
          return (
            <span
              key={index}
              className="doodle-pattern-space"
              aria-hidden="true"
            />
          );
        }
        return (
          <span key={index} className="doodle-pattern-char" aria-hidden="true">
            {token}
          </span>
        );
      })}
    </span>
  );
}

function reasonLabel(reason: string): string {
  switch (reason) {
    case "all-guessed":
      return "Everyone guessed it!";
    case "timeout":
      return "Time's up!";
    case "drawer-left":
      return "The drawer left the match.";
    case "drawer-disconnected":
      return "The drawer lost connection.";
    case "match-ended":
      return "Not enough players remain — the match is ending.";
    default:
      return "Round over";
  }
}

function useServerNow(game: DoodleGameView | null): number {
  const [serverNow, setServerNow] = useState(0);
  const active = game !== null;
  useEffect(() => {
    if (!game) return;
    const offset = game.serverNow - Date.now();
    const update = () => setServerNow(Date.now() + offset);
    const kickoff = setTimeout(update, 0);
    const id = setInterval(update, 200);
    return () => {
      clearTimeout(kickoff);
      clearInterval(id);
    };
  }, [game]);
  return active && serverNow > 0 ? serverNow : (game?.serverNow ?? 0);
}

function FinalPanel({
  room,
  playerId,
  actionPending,
  offline,
  onRematch,
  onReturnLobby,
}: {
  room: DoodleRoomView;
  playerId: string | null;
  actionPending: string | null;
  offline: boolean;
  onRematch: () => void;
  onReturnLobby: () => void;
}) {
  const final = room.game?.finalResults ?? null;
  if (!final) return null;
  const activeCount = room.players.filter((player) => !player.left).length;
  const canRematch = activeCount >= DOODLE_MIN_PLAYERS;
  const isHost = room.youAreHost;
  const win = final.rankings[0] ?? null;
  return (
    <section
      className="panel doodle-final-panel rounded-2xl"
      aria-label="Final results"
    >
      <div className="doodle-final-hero">
        <span className="grid size-14 place-items-center rounded-2xl border border-warning/35 bg-warning/[0.1] text-warning shadow-[0_0_36px_-10px_color-mix(in_srgb,var(--warning)_70%,transparent)]">
          <Trophy className="size-7" aria-hidden="true" />
        </span>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-warning">
          Match finished
        </p>
        <h2 className="mt-1 text-balance text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
          {final.winnerName
            ? `${final.winnerName} wins with ${(win?.score ?? 0).toLocaleString("en-US")} points!`
            : "Match finished"}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {final.roundsPlayed}{" "}
          {final.roundsPlayed === 1 ? "round" : "rounds"} ·{" "}
          {final.totalTurnsCompleted} drawing turns completed
        </p>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <ol className="flex flex-col gap-1.5" aria-label="Final rankings">
          {final.rankings.map((entry) => (
            <li
              key={entry.playerId}
              className={cn(
                "doodle-rank-row",
                entry.rank === 1 && "is-winner",
                entry.playerId === playerId && "is-self",
              )}
            >
              <span className="w-6 shrink-0 text-center font-mono text-xs font-semibold text-dim">
                {entry.rank}
              </span>
              <DoodleAvatarBadge avatar={entry.avatar} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-foreground">
                    {entry.name}
                  </span>
                  {entry.playerId === playerId ? (
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                      You
                    </span>
                  ) : null}
                  {entry.rank === 1 ? (
                    <Crown className="size-3.5 text-warning" aria-hidden="true" />
                  ) : null}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {entry.correctGuesses} correct{" "}
                  {entry.correctGuesses === 1 ? "guess" : "guesses"} ·{" "}
                  {entry.drawerPoints.toLocaleString("en-US")} drawing points
                </p>
              </div>
              <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                {entry.score.toLocaleString("en-US")}
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-col gap-2.5">
          <div className="doodle-final-stat">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-primary/25 bg-primary/[0.08] text-primary">
              <Sparkles className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-dim">
                Best drawer
              </p>
              <p className="truncate text-sm font-semibold text-foreground">
                {final.bestDrawer
                  ? `${final.bestDrawer.name} · ${final.bestDrawer.points} pts`
                  : "No drawing points yet"}
              </p>
            </div>
          </div>
          <div className="doodle-final-stat">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-info/25 bg-info/[0.08] text-info">
              <Zap className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-dim">
                Fastest guess
              </p>
              <p className="truncate text-sm font-semibold text-foreground">
                {final.fastestGuess
                  ? `${final.fastestGuess.name} · ${(final.fastestGuess.ms / 1000).toFixed(1)}s`
                  : "Nobody guessed a word"}
              </p>
            </div>
          </div>
          <div className="mt-1 rounded-xl border border-border/70 bg-surface/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            A rematch keeps everyone here and shuffles the turn order again.
            Returning to the lobby keeps the room settings and opens seats for
            new invitees.
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
        {isHost ? (
          <>
            <p className="text-xs text-muted-foreground">
              {canRematch
                ? `${activeCount} players are still in the match.`
                : `At least ${DOODLE_MIN_PLAYERS} players are needed for a rematch — return to the lobby and invite someone.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                disabled={actionPending !== null || offline}
                onClick={onReturnLobby}
              >
                {actionPending === "lobby" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <DoorOpen className="size-4" aria-hidden="true" />
                )}
                Back to lobby
              </Button>
              <Button
                type="button"
                className="gap-2"
                disabled={actionPending !== null || offline || !canRematch}
                onClick={onRematch}
              >
                {actionPending === "rematch" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="size-4" aria-hidden="true" />
                )}
                Play again
              </Button>
            </div>
          </>
        ) : (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="size-3.5" aria-hidden="true" />
            Waiting for the host to start a rematch or take everyone back to the
            lobby. You can keep chatting while you wait.
          </p>
        )}
      </div>
    </section>
  );
}

export function DoodleGameScreen({
  socket,
  room,
  you,
  drawing,
  messages,
  playerId,
  muted,
  onToggleMute,
  onLocalStroke,
  onResync,
  onError,
  onWordSelect,
  onRematch,
  onReturnLobby,
  onRequestLeave,
  actionPending,
}: DoodleGameScreenProps) {
  const game = room.game;
  const serverNow = useServerNow(game);
  const notifyRef = useRef("");

  useEffect(() => {
    if (!game) return;
    const key = `${game.phase}:${game.turnNumber}:${game.drawerId ?? ""}:${game.round}`;
    if (notifyRef.current === key) return;
    notifyRef.current = key;
    if (muted) return;
    if (game.phase === "choosing" && game.drawerId === you.playerId) {
      toast.info("You're up — pick a word to draw.", { id: "doodle-turn" });
    } else if (game.phase === "drawing" && game.drawerId === you.playerId) {
      toast.info("Your turn to draw!", { id: "doodle-turn" });
    } else if (game.phase === "finished") {
      const winner = game.finalResults?.winnerName;
      toast.success(winner ? `${winner} wins the match!` : "Match finished!", {
        id: "doodle-turn",
      });
    }
  }, [game, you.playerId, muted]);

  if (!game) return null;

  const remainingMs =
    game.phaseEndsAt !== null ? Math.max(0, game.phaseEndsAt - serverNow) : 0;
  const timeLabel = formatCountdown(remainingMs);
  const lowTime = remainingMs > 0 && remainingMs <= 10_000;
  const isDrawer = game.drawerId === you.playerId;
  const self = room.players.find((player) => player.id === you.playerId) ?? null;
  const finished = game.phase === "finished";
  const overlay =
    game.phase === "choosing" ? (
      <div className="doodle-stage-card">
        {isDrawer ? (
          <>
            <p className="doodle-eyebrow">
              <Eye className="size-3.5" aria-hidden="true" />
              Only you can see these words
            </p>
            <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground">
              Choose a word to draw
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Your choice is secret from guessers until the turn ends. If time
              runs out the server picks one for you.
            </p>
            <div
              className="mt-4 grid gap-2 sm:grid-cols-3"
              role="group"
              aria-label="Word choices"
            >
              {(room.wordChoices ?? []).map((word) => (
                <button
                  key={word}
                  type="button"
                  className="doodle-word-choice"
                  disabled={actionPending !== null || !socket}
                  onClick={() => onWordSelect(word)}
                >
                  <span className="text-base font-semibold capitalize tracking-tight">
                    {word}
                  </span>
                  <span className="mt-0.5 text-[10.5px] text-muted-foreground">
                    {word.replace(/[^A-Za-z]/g, "").length} letters
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <Timer className="size-3.5" aria-hidden="true" />
              Auto-picks in {Math.max(1, Math.ceil(remainingMs / 1000))}s
            </p>
          </>
        ) : (
          <div className="text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full border border-primary/25 bg-primary/[0.08] text-primary">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            </span>
            <h3 className="mt-3 text-lg font-semibold tracking-tight text-foreground">
              {game.drawerName} is choosing a word…
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Get ready — the word choices are private to the drawer.
            </p>
            <p className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              <Timer className="size-3.5" aria-hidden="true" />
              Drawing starts in at most {Math.max(1, Math.ceil(remainingMs / 1000))}s
            </p>
          </div>
        )}
      </div>
    ) : game.phase === "turn-results" && game.results ? (
      <div className="doodle-stage-card doodle-results-card">
        <p className="doodle-eyebrow">
          <Sparkles className="size-3.5" aria-hidden="true" />
          {reasonLabel(game.results.reason)}
        </p>
        <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground sm:text-xl">
          The word was{" "}
          <span className="text-primary">
            {game.results.word ? `“${game.results.word}”` : "(none picked)"}
          </span>
        </h3>
        {game.results.category ? (
          <p className="mt-0.5 text-xs text-muted-foreground">
            Category: {game.results.category} · Drawn by {game.results.drawerName}
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">
            Drawn by {game.results.drawerName}
          </p>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="doodle-results-group">
            <p className="doodle-results-title text-success">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Correct guesses ({game.results.correct.length})
            </p>
            {game.results.correct.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Nobody cracked it this time.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {game.results.correct.map((entry) => (
                  <li key={entry.playerId} className="flex items-center gap-2 text-xs">
                    <DoodleAvatarBadge avatar={entry.avatar} size="xs" />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                      {entry.name}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {(entry.ms / 1000).toFixed(1)}s
                    </span>
                    <span className="w-12 text-right font-mono text-[11px] font-semibold text-success">
                      +{entry.points}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="doodle-results-group">
            <p className="doodle-results-title text-muted-foreground">
              <Target className="size-3.5" aria-hidden="true" />
              Still guessing ({game.results.failed.length})
            </p>
            {game.results.failed.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Everyone got there in the end.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {game.results.failed.map((entry) => (
                  <li key={entry.playerId} className="flex items-center gap-2 text-xs">
                    <DoodleAvatarBadge avatar={entry.avatar} size="xs" />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                      {entry.name}
                    </span>
                    <span className="font-mono text-[11px] text-dim">—</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
              Drawer bonus:{" "}
              <span className="font-semibold text-foreground">
                {game.results.drawerName}
              </span>{" "}
              earned{" "}
              <span className="font-mono font-semibold text-foreground">
                +{game.results.drawerPoints}
              </span>
            </p>
          </div>
        </div>

        <p className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <Timer className="size-3.5" aria-hidden="true" />
          {game.turnsCompleted >= game.totalTurnsPlanned
            ? "Tallying the final scores"
            : "Next turn starts"}{" "}
          in {Math.max(1, Math.ceil(remainingMs / 1000))}s
        </p>
      </div>
    ) : undefined;

  let prompt: React.ReactNode;
  if (game.phase === "choosing") {
    prompt = (
      <div className="min-w-0">
        <p className="doodle-eyebrow">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Round {game.round} of {game.totalRounds}
        </p>
        <p className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground sm:text-lg">
          {isDrawer
            ? "Pick a word to draw"
            : `${game.drawerName} is choosing a word…`}
        </p>
      </div>
    );
  } else if (game.phase === "drawing") {
    prompt = (
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="doodle-eyebrow">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Round {game.round} of {game.totalRounds}
          </p>
          {game.category ? (
            <span className="rounded-full border border-border/80 bg-secondary/60 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
              {game.category}
            </span>
          ) : null}
        </div>
        {isDrawer ? (
          <>
            <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              You&apos;re drawing — keep this word secret
            </p>
            <p className="truncate text-xl font-semibold tracking-tight text-primary sm:text-2xl">
              {room.secretWord}
            </p>
          </>
        ) : (
          <>
            <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
              {game.drawerName} is drawing — guess the word
              {game.hintsTotal > 0
                ? ` · ${game.hintsRevealed}/${game.hintsTotal} hint${game.hintsTotal === 1 ? "" : "s"} revealed`
                : ""}
            </p>
            {game.pattern ? <PatternDisplay tokens={game.pattern} /> : null}
          </>
        )}
      </div>
    );
  } else if (game.phase === "turn-results") {
    prompt = (
      <div className="min-w-0">
        <p className="doodle-eyebrow">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Round {game.round} of {game.totalRounds}
        </p>
        <p className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground sm:text-lg">
          Round over — {reasonLabel(game.results?.reason ?? "timeout")}
        </p>
      </div>
    );
  } else {
    prompt = null;
  }

  return (
    <PageContainer
      size="full"
      flushTop
      className="page-enter doodlerush-room px-2.5 pb-4 pt-2.5 sm:px-4 lg:px-6"
    >
      <div className="doodle-game-grid">
        <div className="doodle-score-col">
          <Scoreboard room={room} playerId={playerId} />
        </div>

        <div className="doodle-stage-col">
          <header className="panel doodle-game-top rounded-2xl">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-primary/25 bg-primary/[0.07] font-mono tracking-[0.18em] text-primary"
                >
                  {room.code}
                </Badge>
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-dim">
                  {finished
                    ? "Match finished"
                    : game.phase === "choosing" || game.phase === "drawing"
                      ? `Turn ${game.turnNumber} of ${game.totalTurnsPlanned}`
                      : "Turn results"}
                </span>
              </div>
              <h1 className="mt-1 truncate text-lg font-semibold tracking-[-0.02em] text-foreground sm:text-xl">
                {room.name}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {self && !self.connected ? (
                <span className="hidden items-center gap-1.5 rounded-full border border-warning/30 bg-warning/[0.08] px-2.5 py-1 text-[11px] font-medium text-warning sm:inline-flex">
                  <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                  Reconnecting…
                </span>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={onRequestLeave}
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Leave
              </Button>
            </div>
          </header>

          {finished ? (
            <FinalPanel
              room={room}
              playerId={playerId}
              actionPending={actionPending}
              offline={!socket}
              onRematch={onRematch}
              onReturnLobby={onReturnLobby}
            />
          ) : (
            <>
              <div className="panel doodle-prompt-bar rounded-2xl">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {prompt}
                </div>
                <div
                  className={cn(
                    "doodle-timer",
                    lowTime && "is-low",
                    game.phase === "turn-results" && "is-muted",
                  )}
                  aria-label={`${Math.ceil(remainingMs / 1000)} seconds remaining`}
                >
                  <Timer className="size-4" aria-hidden="true" />
                  <span className="font-mono text-lg font-semibold tabular-nums">
                    {timeLabel}
                  </span>
                </div>
              </div>

              <DoodleCanvas
                socket={socket}
                room={room}
                drawing={drawing}
                playerId={playerId}
                onLocalStroke={onLocalStroke}
                onResync={onResync}
                onError={onError}
                overlay={overlay}
              />
            </>
          )}
        </div>

        <DoodleChat
          socket={socket}
          room={room}
          messages={messages}
          playerId={playerId}
          muted={muted}
          onToggleMute={onToggleMute}
          className="doodle-chat-col"
        />
      </div>
    </PageContainer>
  );
}

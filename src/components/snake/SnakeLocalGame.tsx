"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Bot,
  Clock,
  Dices,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Spline,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { SnakeBoard } from "@/components/snake/SnakeBoard";
import { SnakeAvatar, SnakePlayers } from "@/components/snake/SnakePlayers";
import { SnakeResultCard } from "@/components/snake/SnakeResultCard";
import { SnakeTurnCard } from "@/components/snake/SnakeTurnCard";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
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
import {
  SNAKE_BOT_NAMES,
  SNAKE_COLOR_LABELS,
} from "@/lib/snake/board";
import {
  createSnakeGame,
  describeAction,
  playerFor,
  rollDice,
} from "@/lib/snake/engine";
import {
  SNAKE_BOT_PACES,
  SNAKE_BOT_PACE_MS,
  SNAKE_SEAT_COLORS,
  SNAKE_SEAT_COUNTS,
  type SnakeBotPace,
  type SnakeColor,
  type SnakePlayer,
  type SnakeSeatCount,
  type SnakeState,
} from "@/lib/snake/types";
import { useSnakeAnimator } from "@/hooks/useSnakeAnimator";
import { useSnakeSounds } from "@/hooks/useSnakeSounds";
import {
  useSnakeStats,
  recordLocalGame,
  type SnakeStats,
} from "@/stores/snake-store";
import { cn } from "@/lib/utils";

/**
 * Local Snakes & Ladders table: setup + hot-seat play against bots or friends.
 *
 * Everything here runs on the pure engine: a human roll calls `rollDice`, and
 * a small timer effect lets bot seats roll themselves after an honest,
 * visible pause. Snakes & Ladders has no decisions, so the only bot setting is
 * pace (how quickly they roll) - there is no fake difficulty knob. A finished
 * game is recorded once in the browser-local stats store; there is no server
 * and no fake data - the record only counts games actually finished on this
 * device.
 */

type SeatKind = "human" | "bot";

interface TableConfig {
  tableSize: SnakeSeatCount;
  seatKinds: Record<SnakeColor, SeatKind>;
  pace: SnakeBotPace;
}

const DEFAULT_CONFIG: TableConfig = {
  tableSize: 2,
  seatKinds: { red: "human", green: "bot", yellow: "bot", blue: "bot" },
  pace: "normal",
};

const PACE_LABELS: Record<SnakeBotPace, string> = {
  quick: "Quick",
  normal: "Normal",
  relaxed: "Relaxed",
};

const PACE_BLURBS: Record<SnakeBotPace, string> = {
  quick: "Bots roll after about half a second - keeps a fast table moving.",
  normal: "Bots roll after about a second - enough time to follow the action.",
  relaxed: "Bots roll after about a second and a half - a calmer pace.",
};

function buildPlayers(config: TableConfig): SnakePlayer[] {
  let humans = 0;
  return SNAKE_SEAT_COLORS[config.tableSize].map((color) => {
    const isBot = color !== "red" && config.seatKinds[color] === "bot";
    if (!isBot) humans += 1;
    const name = isBot
      ? SNAKE_BOT_NAMES[color]
      : color === "red"
        ? "You"
        : `Player ${humans}`;
    return { color, name, isBot };
  });
}

interface LogEntry {
  id: number;
  text: string;
}

type ConfirmKind = "restart" | "setup";

export function SnakeLocalGame() {
  const [config, setConfig] = useState<TableConfig>(DEFAULT_CONFIG);
  const [state, setState] = useState<SnakeState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const recordedRef = useRef(false);
  const logSeqRef = useRef(0);
  const stats = useSnakeStats();
  useSnakeSounds(state);
  const animator = useSnakeAnimator(state);

  const commit = useCallback((next: SnakeState) => {
    setState(next);
    const text = describeAction(next);
    if (text) {
      logSeqRef.current += 1;
      const entry: LogEntry = { id: logSeqRef.current, text };
      setLog((entries) => [...entries, entry].slice(-50));
    }
    if (next.winner !== null && !recordedRef.current) {
      recordedRef.current = true;
      const winner = next.players.find(
        (player) => player.color === next.winner,
      );
      recordLocalGame({
        passAndPlay: next.players.every((player) => !player.isBot),
        botWon: winner?.isBot ?? false,
      });
    }
  }, []);

  const startGame = useCallback(() => {
    const next = createSnakeGame({ players: buildPlayers(config) });
    recordedRef.current = false;
    logSeqRef.current = 0;
    setState(next);
    setLog([]);
  }, [config]);

  const leaveGame = useCallback(() => {
    setState(null);
    setLog([]);
  }, []);

  // Bot seats roll themselves after a short, visible pause once the previous
  // walk/portal animation has finished.
  useEffect(() => {
    if (!state || state.winner !== null || state.phase === "finished") return;
    const active = playerFor(state, state.turn);
    if (!active?.isBot) return;
    if (animator.busy) return;
    const timer = setTimeout(
      () => {
        try {
          commit(rollDice(state));
        } catch (error) {
          console.error("[snake] local bot roll failed", error);
        }
      },
      SNAKE_BOT_PACE_MS[config.pace],
    );
    return () => clearTimeout(timer);
  }, [state, config.pace, commit, animator.busy]);

  const handleRoll = useCallback(() => {
    if (!state) return;
    const active = playerFor(state, state.turn);
    if (
      !active ||
      active.isBot ||
      state.phase !== "roll" ||
      state.winner !== null ||
      animator.busy
    ) {
      return;
    }
    try {
      commit(rollDice(state));
    } catch (error) {
      console.error("[snake] local roll failed", error);
    }
  }, [state, commit, animator.busy]);

  const colors = SNAKE_SEAT_COLORS[config.tableSize];
  const previewPlayers = useMemo(() => buildPlayers(config), [config]);
  const previewState = useMemo(
    () => createSnakeGame({ players: previewPlayers }),
    [previewPlayers],
  );

  const anyBot = colors.some(
    (color) => color !== "red" && config.seatKinds[color] === "bot",
  );

  /* ----------------------------- Setup view ----------------------------- */

  if (!state) {
    const summaryNames = previewPlayers
      .map((player) => `${player.name} (${SNAKE_COLOR_LABELS[player.color]})`)
      .join(" · ");
    return (
      <PageContainer className="page-enter">
        <PageHeader
          title="Local table"
          description="Play Snakes & Ladders with friends on one device, or fill seats with bots."
          badge={
            <Badge
              variant="outline"
              className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
            >
              <Dices className="size-3" aria-hidden="true" />
              Pass &amp; play or vs bots
            </Badge>
          }
          actions={
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/snake-and-ladders/rules">
                <BookOpen className="size-3.5" aria-hidden="true" />
                Rules
              </Link>
            </Button>
          }
          className="mb-5"
        />

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            <section className="panel rounded-2xl p-5" aria-label="Table setup">
              <div className="space-y-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  Table size
                </h2>
                <div
                  role="group"
                  aria-label="Table size"
                  className="grid grid-cols-3 gap-2"
                >
                  {SNAKE_SEAT_COUNTS.map((count) => {
                    const selected = config.tableSize === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, tableSize: count }))
                        }
                        className={cn(
                          "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                          selected
                            ? "border-primary/50 bg-primary/[0.08] text-foreground shadow-[0_1px_0_0_rgb(255_255_255/0.05)_inset]"
                            : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50",
                        )}
                      >
                        <span className="text-sm font-semibold">
                          {count} players
                        </span>
                        <span className="flex items-center gap-1">
                          {SNAKE_SEAT_COLORS[count].map((color) => (
                            <span
                              key={color}
                              aria-hidden="true"
                              className="size-2 rounded-full"
                              data-snake-color={color}
                              style={{ backgroundColor: "var(--snake-fill)" }}
                            />
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 space-y-2">
                <h2 className="text-sm font-semibold tracking-tight">Seats</h2>
                <ul className="flex flex-col gap-2">
                  {colors.map((color) => {
                    const isRed = color === "red";
                    const kind: SeatKind = isRed
                      ? "human"
                      : config.seatKinds[color];
                    return (
                      <li
                        key={color}
                        className="snake-setup-seat flex items-center gap-2.5 rounded-xl border border-border/70 bg-surface/40 px-3 py-2"
                        data-snake-color={color}
                      >
                        <SnakeAvatar
                          color={color}
                          name={SNAKE_COLOR_LABELS[color]}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground">
                            {isRed ? "You" : SNAKE_COLOR_LABELS[color]}
                          </p>
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {isRed
                              ? "First seat · always you"
                              : kind === "bot"
                                ? `Bot seat · ${SNAKE_BOT_NAMES[color]}`
                                : "Human seat on this device"}
                          </p>
                        </div>
                        {isRed ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            <UserRound
                              className="size-3"
                              aria-hidden="true"
                            />
                            Human
                          </span>
                        ) : (
                          <div
                            role="group"
                            aria-label={`${SNAKE_COLOR_LABELS[color]} seat`}
                            className="inline-flex shrink-0 rounded-lg border border-border bg-background/50 p-0.5"
                          >
                            {(["human", "bot"] as const).map((option) => {
                              const selected = kind === option;
                              return (
                                <button
                                  key={option}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() =>
                                    setConfig((prev) => ({
                                      ...prev,
                                      seatKinds: {
                                        ...prev.seatKinds,
                                        [color]: option,
                                      },
                                    }))
                                  }
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                                    selected
                                      ? "bg-primary text-primary-foreground shadow-sm"
                                      : "text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  {option === "human" ? (
                                    <UserRound
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Bot
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {option === "human" ? "Human" : "Bot"}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="mt-5 space-y-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  Bot pace
                </h2>
                <div
                  role="group"
                  aria-label="Bot pace"
                  className="grid grid-cols-3 gap-2"
                >
                  {SNAKE_BOT_PACES.map((pace) => {
                    const selected = config.pace === pace;
                    return (
                      <button
                        key={pace}
                        type="button"
                        aria-pressed={selected}
                        disabled={!anyBot}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, pace }))
                        }
                        className={cn(
                          "rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45",
                          selected && anyBot
                            ? "border-primary/50 bg-primary/[0.08] text-foreground"
                            : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50 disabled:hover:bg-surface/40",
                        )}
                      >
                        {PACE_LABELS[pace]}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {anyBot
                    ? `${PACE_BLURBS[config.pace]} Bots have no decisions in Snakes & Ladders - the die moves them - so pace is the only bot setting.`
                    : "Pass-and-play has no bots at the table, so there is no bot pace to pick."}
                </p>
              </div>

              <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {previewPlayers.length} players:
                  </span>{" "}
                  {summaryNames}
                </p>
                <Button
                  type="button"
                  size="lg"
                  className="w-full shrink-0 gap-2 sm:w-auto"
                  onClick={startGame}
                >
                  <Play className="size-4" aria-hidden="true" />
                  Start game
                </Button>
              </div>
            </section>

            <LocalRecord stats={stats} />
          </div>

          <div className="min-w-0 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))]">
            <div className="mx-auto flex w-full max-w-lg flex-col gap-3">
              <SnakeBoard state={previewState} decorative />
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Table preview - tokens start in the tray, climb ladders and
                slide down snakes toward square 100. First to land exactly on
                100 wins.
              </p>
            </div>
          </div>
        </div>
      </PageContainer>
    );
  }

  /* ---------------------------- Playing view ---------------------------- */

  const activePlayer = playerFor(state, state.turn);
  const finished = state.winner !== null;
  const humanTurn = Boolean(
    !finished && activePlayer && !activePlayer.isBot,
  );
  const botThinking = Boolean(!finished && activePlayer?.isBot);
  const passAndPlay = state.players.every((player) => !player.isBot);
  const winnerPlayer = state.winner ? playerFor(state, state.winner) : null;
  const totalLadders = state.players.reduce(
    (sum, player) => sum + state.ladders[player.color],
    0,
  );
  const totalSnakes = state.players.reduce(
    (sum, player) => sum + state.snakes[player.color],
    0,
  );
  const canRoll = humanTurn && state.phase === "roll" && !animator.busy;

  let turnNote: string | undefined;
  if (humanTurn) {
    turnNote =
      state.sixStreak >= 2
        ? "Two 6s in a row already - roll another 6 and the whole turn is forfeited."
        : "Roll the die. A 6 earns another roll, ladders lift you, snakes drop you, and you need the exact number to land on 100.";
    if (passAndPlay && state.players.length > 1) {
      turnNote = `${turnNote} Pass the device to the next player after each turn.`;
    }
  } else if (botThinking && activePlayer) {
    turnNote = `${activePlayer.name} rolls automatically after a short pause.`;
  }

  const summary = passAndPlay
    ? `${state.players.length}-player pass and play - every seat is a human on this device.`
    : `${state.players.length} players · ${state.players.filter((player) => player.isBot).length} bot${state.players.filter((player) => player.isBot).length === 1 ? "" : "s"} on ${PACE_LABELS[config.pace].toLowerCase()} pace.`;

  let waitingLabel: string | undefined;
  if (botThinking && activePlayer) {
    waitingLabel = `${activePlayer.name} is rolling...`;
  } else if (humanTurn && animator.busy) {
    waitingLabel = "Watching the last move...";
  }

  return (
    <PageContainer
      size="wide"
      flushTop
      className="page-enter px-2.5 pb-4 sm:px-4 lg:px-8 lg:pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 lg:py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Spline className="size-4 text-primary" aria-hidden="true" />
            Local table
          </h1>
          <Badge variant="outline" className="gap-1">
            <Users className="size-3" aria-hidden="true" />
            {state.players.length} players
          </Badge>
          <Badge variant="outline" className="gap-1">
            {passAndPlay
              ? "Pass & play"
              : `Bots · ${PACE_LABELS[config.pace]}`}
          </Badge>
          {finished ? (
            <Badge
              variant="outline"
              className="gap-1 border-success/40 bg-success/10 text-success"
            >
              <Trophy className="size-3" aria-hidden="true" />
              Finished
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() =>
              state.winner === null ? setConfirm("restart") : startGame()
            }
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Restart
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() =>
              state.winner === null ? setConfirm("setup") : leaveGame()
            }
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            Change setup
          </Button>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground"
          >
            <Link href="/snake-and-ladders/rules">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Rules
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="flex min-w-0 flex-col">
          <div
            className="board-fit"
            style={
              {
                "--board-reserve": "14.6rem",
                "--board-max": "46rem",
              } as React.CSSProperties
            }
          >
            <SnakeBoard
              state={state}
              animator={animator}
              dice={{
                canRoll,
                onRoll: handleRoll,
                waitingLabel,
              }}
            />
          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {finished ? (
            <SnakeResultCard
              state={state}
              description={
                passAndPlay
                  ? `${winnerPlayer?.name ?? "The winner"} reached square 100 first in this pass-and-play game.`
                  : `${winnerPlayer?.name ?? "The winner"} reached square 100 first after ${state.rolls} rolls.`
              }
              actions={
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    onClick={startGame}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    Rematch
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={leaveGame}
                  >
                    <SlidersHorizontal
                      className="size-3.5"
                      aria-hidden="true"
                    />
                    Change setup
                  </Button>
                </>
              }
            />
          ) : (
            <SnakeTurnCard
              state={state}
              canRoll={canRoll}
              waitingLabel={waitingLabel}
              onRoll={handleRoll}
              note={turnNote}
            />
          )}

          <section className="panel rounded-xl p-3" aria-label="Players">
            <h2 className="text-sm font-semibold tracking-tight">Players</h2>
            <SnakePlayers
              state={state}
              layout="stack"
              className="mt-2"
              tags={{
                red: (
                  <span className="rounded-full border border-border bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    You
                  </span>
                ),
              }}
            />
          </section>

          <section className="panel rounded-xl p-3.5" aria-label="Table summary">
            <h2 className="text-sm font-semibold tracking-tight">Table</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {summary}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Rolls
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {state.rolls}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Actions
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {state.actions}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  <TrendingUp className="size-3" aria-hidden="true" />
                  Ladders
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalLadders}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  <TrendingDown className="size-3" aria-hidden="true" />
                  Snakes
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalSnakes}
                </dd>
              </div>
            </dl>
          </section>

          <section
            className="panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl"
            aria-label="Activity log"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
                <Clock className="size-4 text-primary" aria-hidden="true" />
                Activity
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-dim">
                {log.length}/50
              </span>
            </div>
            <ol
              className="scrollbar-thin flex max-h-72 min-h-32 flex-1 flex-col gap-1 overflow-y-auto px-3 py-2.5 lg:max-h-none"
              aria-live="polite"
            >
              {log.length === 0 ? (
                <li className="m-auto py-4 text-center text-xs text-muted-foreground">
                  The dice are waiting for the first roll.
                </li>
              ) : (
                [...log].reverse().map((entry, index) => (
                  <li
                    key={entry.id}
                    className={cn(
                      "rounded-lg px-2.5 py-1.5 text-xs leading-relaxed",
                      index === 0
                        ? "bg-primary/[0.07] text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {entry.text}
                  </li>
                ))
              )}
            </ol>
          </section>

          <p className="px-1 text-[11px] leading-relaxed text-dim">
            Tap the die in the top band to roll, then watch the token walk and
            ride any ladder or snake it lands on. Your local record is saved in
            this browser only.
          </p>
        </aside>
      </div>

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirm === "restart"
                ? "Restart this game?"
                : "Change table setup?"}
            </DialogTitle>
            <DialogDescription>
              {confirm === "restart"
                ? "The current game will be discarded and a fresh game with the same seats and bot pace will start."
                : "The current game will be discarded and you will return to the setup screen to choose seats again."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirm(null)}
            >
              Keep playing
            </Button>
            <Button
              type="button"
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                if (action === "restart") startGame();
                else if (action === "setup") leaveGame();
              }}
            >
              {confirm === "restart" ? "Restart game" : "Change setup"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function LocalRecord({ stats }: { stats: SnakeStats }) {
  const winPct =
    stats.totalGames > 0
      ? Math.round((stats.humanWins / stats.totalGames) * 100)
      : null;
  const items = [
    {
      label: "Local games",
      value: stats.totalGames,
      hint: "Finished on this device",
    },
    {
      label: "Human wins",
      value: stats.humanWins,
      hint: winPct === null ? "No games yet" : `${winPct}% of finished games`,
    },
    {
      label: "Bot wins",
      value: stats.botWins,
      hint: "Won by a bot seat",
    },
    {
      label: "Pass & play",
      value: stats.passAndPlay,
      hint: "No bots at the table",
    },
  ];
  return (
    <section
      className="panel rounded-2xl p-4"
      aria-label="Your local record"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">
          Your local record
        </h2>
        <span className="text-[11px] text-dim">
          Stored only in this browser
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5"
          >
            <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
              {item.label}
            </dt>
            <dd className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-foreground">
              {item.value}
            </dd>
            <dd className="text-[10.5px] leading-snug text-muted-foreground">
              {item.hint}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

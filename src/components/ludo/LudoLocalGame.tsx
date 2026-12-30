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
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { DiceSkinPicker } from "@/components/ludo/DiceSkinPicker";
import { LudoBoard } from "@/components/ludo/LudoBoard";
import { LudoAvatar, LudoPlayers } from "@/components/ludo/LudoPlayers";
import { LudoResultCard } from "@/components/ludo/LudoResultCard";
import { LudoTurnCard } from "@/components/ludo/LudoTurnCard";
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
import { LUDO_BOT_NAMES, LUDO_COLOR_LABELS } from "@/lib/ludo/board";
import { chooseBotMove } from "@/lib/ludo/bot";
import {
  applyMove,
  createLudoGame,
  describeAction,
  getLegalMoves,
  playerFor,
  rollDice,
  tokensHome,
  tryApplyMove,
} from "@/lib/ludo/engine";
import {
  LUDO_BOT_LEVELS,
  LUDO_SEAT_COLORS,
  LUDO_SEAT_COUNTS,
  type LudoBotLevel,
  type LudoColor,
  type LudoPlayer,
  type LudoSeatCount,
  type LudoState,
} from "@/lib/ludo/types";
import { useLudoSounds } from "@/hooks/useLudoSounds";
import { useLudoStats, recordLocalGame, type LudoStats } from "@/stores/ludo-store";
import { cn } from "@/lib/utils";

/**
 * Local Ludo table (D22): setup + hot-seat play against bots or friends.
 *
 * Everything here runs on the pure engine: human clicks call `rollDice` /
 * `tryApplyMove`, and a small timer effect lets bot seats play themselves
 * (roll, pause, choose a move with `chooseBotMove`). A finished game is
 * recorded once in the browser-local stats store; there is no server and no
 * fake data — the record only counts games actually finished on this device.
 */

type SeatKind = "human" | "bot";

interface TableConfig {
  tableSize: LudoSeatCount;
  seatKinds: Record<LudoColor, SeatKind>;
  level: LudoBotLevel;
}

const DEFAULT_CONFIG: TableConfig = {
  tableSize: 2,
  seatKinds: { red: "human", green: "bot", yellow: "bot", blue: "bot" },
  level: "medium",
};

const LEVEL_LABELS: Record<LudoBotLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

const LEVEL_BLURBS: Record<LudoBotLevel, string> = {
  easy:
    "Relaxed — mostly random, but still takes a capture or a finish when it sees one.",
  medium:
    "Balanced — weighs captures, safe squares, home-lane progress and exposure to capture.",
  hard:
    "Sharp — adds attack potential, one-roll danger checks and stronger risk penalties.",
};

const BOT_ROLL_DELAY_MS = 800;
const BOT_MOVE_DELAY_MS = 650;

function buildPlayers(config: TableConfig): LudoPlayer[] {
  let humans = 0;
  return LUDO_SEAT_COLORS[config.tableSize].map((color) => {
    const isBot = color !== "red" && config.seatKinds[color] === "bot";
    if (!isBot) humans += 1;
    const name = isBot
      ? LUDO_BOT_NAMES[color]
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

export function LudoLocalGame() {
  const [config, setConfig] = useState<TableConfig>(DEFAULT_CONFIG);
  const [state, setState] = useState<LudoState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const recordedRef = useRef(false);
  const logSeqRef = useRef(0);
  const stats = useLudoStats();
  useLudoSounds(state);

  const commit = useCallback(
    (next: LudoState) => {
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
          level: config.level,
        });
      }
    },
    [config.level],
  );

  const startGame = useCallback(() => {
    const next = createLudoGame({ players: buildPlayers(config) });
    recordedRef.current = false;
    logSeqRef.current = 0;
    setState(next);
    setLog([]);
  }, [config]);

  const leaveGame = useCallback(() => {
    setState(null);
    setLog([]);
  }, []);

  // Bot seats play themselves after a short, visible pause.
  useEffect(() => {
    if (!state || state.winner !== null || state.phase === "finished") return;
    const active = playerFor(state, state.turn);
    if (!active?.isBot) return;
    const phase = state.phase;
    const timer = setTimeout(
      () => {
        try {
          if (phase === "roll") commit(rollDice(state));
          else commit(applyMove(state, chooseBotMove(state, config.level)));
        } catch (error) {
          console.error("[ludo] local bot turn failed", error);
        }
      },
      phase === "roll" ? BOT_ROLL_DELAY_MS : BOT_MOVE_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [state, config.level, commit]);

  const legalMoves = useMemo(
    () => (state ? getLegalMoves(state) : []),
    [state],
  );

  const handleRoll = useCallback(() => {
    if (!state) return;
    const active = playerFor(state, state.turn);
    if (!active || active.isBot || state.phase !== "roll" || state.winner !== null) {
      return;
    }
    try {
      commit(rollDice(state));
    } catch (error) {
      console.error("[ludo] local roll failed", error);
    }
  }, [state, commit]);

  const handleMove = useCallback(
    (tokenIndex: number) => {
      if (!state) return;
      const active = playerFor(state, state.turn);
      if (!active || active.isBot || state.phase !== "move" || state.winner !== null) {
        return;
      }
      const next = tryApplyMove(state, tokenIndex);
      if (next) commit(next);
    },
    [state, commit],
  );

  const colors = LUDO_SEAT_COLORS[config.tableSize];
  const previewPlayers = useMemo(() => buildPlayers(config), [config]);
  const previewState = useMemo(
    () => createLudoGame({ players: previewPlayers }),
    [previewPlayers],
  );

  const anyBot = colors.some(
    (color) => color !== "red" && config.seatKinds[color] === "bot",
  );

  /* ----------------------------- Setup view ----------------------------- */

  if (!state) {
    const summaryNames = previewPlayers
      .map((player) => `${player.name} (${LUDO_COLOR_LABELS[player.color]})`)
      .join(" · ");
    return (
      <PageContainer className="page-enter">
        <PageHeader
          title="Local table"
          description="Play Ludo with friends on one device, or take on bots from easy to hard."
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
              <Link href="/ludo/rules">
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
                  {LUDO_SEAT_COUNTS.map((count) => {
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
                          {LUDO_SEAT_COLORS[count].map((color) => (
                            <span
                              key={color}
                              aria-hidden="true"
                              className="size-2 rounded-full"
                              style={{
                                backgroundColor: `var(--ludo-${color})`,
                              }}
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
                        className="ludo-seat"
                        data-ludo-color={color}
                      >
                        <LudoAvatar
                          color={color}
                          name={LUDO_COLOR_LABELS[color]}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground">
                            {isRed ? "You" : LUDO_COLOR_LABELS[color]}
                          </p>
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {isRed
                              ? "Red corner · always you"
                              : kind === "bot"
                                ? `Bot seat · ${LUDO_BOT_NAMES[color]}`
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
                            aria-label={`${LUDO_COLOR_LABELS[color]} seat`}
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
                  Bot difficulty
                </h2>
                <div
                  role="group"
                  aria-label="Bot difficulty"
                  className="grid grid-cols-3 gap-2"
                >
                  {LUDO_BOT_LEVELS.map((level) => {
                    const selected = config.level === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={selected}
                        disabled={!anyBot}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, level }))
                        }
                        className={cn(
                          "rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45",
                          selected && anyBot
                            ? "border-primary/50 bg-primary/[0.08] text-foreground"
                            : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50 disabled:hover:bg-surface/40",
                        )}
                      >
                        {LEVEL_LABELS[level]}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {anyBot
                    ? LEVEL_BLURBS[config.level]
                    : "Pass-and-play has no bots at the table, so there is no difficulty to pick."}
                </p>
              </div>

              <div className="mt-5 space-y-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  Dice skin
                </h2>
                <DiceSkinPicker />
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
              <LudoBoard state={previewState} decorative />
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Table preview — pieces in muted corners are not seated. Roll a
                6 to bring a token out, race around the ring and bring all four
                home first.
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
  const botThinking = Boolean(
    !finished && activePlayer?.isBot,
  );
  const passAndPlay = state.players.every((player) => !player.isBot);
  const winnerPlayer = state.winner ? playerFor(state, state.winner) : null;
  const totalCaptures = state.players.reduce(
    (sum, player) => sum + state.captures[player.color],
    0,
  );
  const totalHome = state.players.reduce(
    (sum, player) => sum + tokensHome(state, player.color),
    0,
  );
  const totalTokens = state.players.length * 4;

  let turnNote: string | undefined;
  if (humanTurn) {
    turnNote =
      state.phase === "roll"
        ? "Roll a 6 to bring a token out of the yard. A 6, a capture or reaching home earns another roll; three 6s in a row forfeit the turn."
        : "Every legal destination is marked with a dashed ring. Click a glowing token or pick a move chip.";
    if (passAndPlay && state.players.length > 1) {
      turnNote = `${turnNote} Pass the device to the next player after each turn.`;
    }
  } else if (botThinking && activePlayer) {
    turnNote = `${activePlayer.name} plays automatically after a short pause.`;
  }

  const summary = passAndPlay
    ? `${state.players.length}-player pass and play — every seat is a human on this device.`
    : `${state.players.length} players · ${state.players.filter((player) => player.isBot).length} bot${state.players.filter((player) => player.isBot).length === 1 ? "" : "s"} on ${LEVEL_LABELS[config.level]}.`;

  return (
    <PageContainer
      size="wide"
      flushTop
      className="page-enter px-2.5 pb-4 sm:px-4 lg:px-8 lg:pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 lg:py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight">Local table</h1>
          <Badge variant="outline" className="gap-1">
            <Users className="size-3" aria-hidden="true" />
            {state.players.length} players
          </Badge>
          <Badge variant="outline" className="gap-1">
            {passAndPlay ? "Pass & play" : `Bots · ${LEVEL_LABELS[config.level]}`}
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
            <Link href="/ludo/rules">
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
                "--board-max": "50rem",
              } as React.CSSProperties
            }
          >
            <LudoBoard
              state={state}
              legalMoves={humanTurn ? legalMoves : []}
              interactive={humanTurn && state.phase === "move"}
              onMove={humanTurn ? handleMove : undefined}
              dice={{
                canAct: !finished && humanTurn,
                onRoll: handleRoll,
                waitingLabel:
                  botThinking && activePlayer
                    ? `${activePlayer.name} is playing…`
                    : undefined,
              }}
            />
          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {finished ? (
            <LudoResultCard
              state={state}
              description={
                passAndPlay
                  ? `${winnerPlayer?.name ?? "The winner"} brought all four tokens home first in this pass-and-play game.`
                  : `${winnerPlayer?.name ?? "The winner"} brought all four tokens home first after ${state.rolls} rolls.`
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
            <LudoTurnCard
              state={state}
              legalMoves={humanTurn ? legalMoves : []}
              canAct={humanTurn}
              waitingLabel={
                botThinking && activePlayer
                  ? `${activePlayer.name} is playing…`
                  : undefined
              }
              onMove={handleMove}
              note={turnNote}
            />
          )}

          <section className="panel rounded-xl p-3" aria-label="Players">
            <h2 className="text-sm font-semibold tracking-tight">Players</h2>
            <LudoPlayers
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

          <section className="panel rounded-xl p-3" aria-label="Dice skin">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
              <Dices className="size-4 text-primary" aria-hidden="true" />
              Dice skin
            </h2>
            <DiceSkinPicker variant="compact" className="mt-2" />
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
                  Moves
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {state.moves}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Captures
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalCaptures}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Tokens home
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalHome}/{totalTokens}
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
            Tap the die on the active player&apos;s side of the board to roll,
            then click a glowing token or a move chip. Your local record is
            saved in this browser only.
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
                ? "The current game will be discarded and a fresh game with the same seats and difficulty will start."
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

function LocalRecord({ stats }: { stats: LudoStats }) {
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
      <div className="mt-3 flex flex-wrap gap-1.5">
        {LUDO_BOT_LEVELS.map((level) => {
          const entry = stats.byLevel[level];
          const losses = Math.max(0, entry.games - entry.humanWins);
          return (
            <span
              key={level}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/40 px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              <span className="font-medium text-foreground">
                {LEVEL_LABELS[level]}
              </span>
              <span className="font-mono tabular-nums">
                {entry.humanWins}W · {losses}L
              </span>
            </span>
          );
        })}
      </div>
    </section>
  );
}

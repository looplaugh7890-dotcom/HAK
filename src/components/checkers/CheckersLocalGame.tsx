"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Bot,
  Clock,
  Crown,
  Flag,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { CheckersBoard } from "@/components/checkers/CheckersBoard";
import {
  CheckersAvatar,
  CheckersPlayers,
  type CheckersPlayerMap,
} from "@/components/checkers/CheckersPlayers";
import { CheckersResultCard } from "@/components/checkers/CheckersResultCard";
import { CheckersTurnCard } from "@/components/checkers/CheckersTurnCard";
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
import { chooseBotMove } from "@/lib/checkers/bot";
import {
  createCheckersGame,
  describeCheckersMove,
  describeCheckersResult,
  getLegalMoves,
  kingCount,
  resignGame,
  tryApplyMove,
} from "@/lib/checkers/engine";
import {
  CHECKERS_BOT_LEVELS,
  CHECKERS_BOT_NAMES,
  CHECKERS_COLOR_LABELS,
  type CheckersBotLevel,
  type CheckersColor,
  type CheckersState,
} from "@/lib/checkers/types";
import { useCheckersSounds } from "@/hooks/useCheckersSounds";
import {
  recordLocalGame,
  useCheckersStats,
  type CheckersStats,
} from "@/stores/checkers-store";
import { cn } from "@/lib/utils";

/**
 * Local Checkers table (D27): setup + hot-seat play against a bot or a friend.
 *
 * Everything here runs on the pure engine: clicks call `tryApplyMove`, and a
 * small timer effect lets the bot seat play itself with `chooseBotMove` (the
 * same call the socket server uses). A finished game is recorded once in the
 * browser-local stats store; there is no server and no fake data — the record
 * only counts games actually finished on this device.
 */

type BlackSeatKind = "human" | "bot";

interface TableConfig {
  blackKind: BlackSeatKind;
  level: CheckersBotLevel;
}

const DEFAULT_CONFIG: TableConfig = {
  blackKind: "bot",
  level: "medium",
};

const LEVEL_LABELS: Record<CheckersBotLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

const LEVEL_BLURBS: Record<CheckersBotLevel, string> = {
  easy:
    "Relaxed — picks a random legal move. Mandatory captures and multi-jumps still apply.",
  medium:
    "Balanced — looks two plies ahead, weighing material, advancement and centre control.",
  hard:
    "Sharp — searches four plies with alpha-beta pruning and guards its back row.",
};

const BOT_DELAY_MS = 650;

interface LogEntry {
  id: number;
  text: string;
}

type ConfirmKind = "restart" | "setup" | "resign";

export function CheckersLocalGame() {
  const [config, setConfig] = useState<TableConfig>(DEFAULT_CONFIG);
  const [state, setState] = useState<CheckersState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const recordedRef = useRef(false);
  const logSeqRef = useRef(0);
  const lastLogTextRef = useRef<string | null>(null);
  const stats = useCheckersStats();
  useCheckersSounds(state);

  const passAndPlay = config.blackKind === "human";
  const blackBot = config.blackKind === "bot";

  const players = useMemo<Record<CheckersColor, { name: string; isBot: boolean }>>(
    () => ({
      red: { name: "You", isBot: false },
      black: blackBot
        ? { name: CHECKERS_BOT_NAMES.black, isBot: true }
        : { name: "Player 2", isBot: false },
    }),
    [blackBot],
  );

  const playerMap = useMemo<CheckersPlayerMap>(
    () => ({
      red: players.red,
      black: players.black,
    }),
    [players],
  );

  const names = useMemo(
    () => ({ red: players.red.name, black: players.black.name }),
    [players],
  );

  const appendLog = useCallback((text: string | null) => {
    if (!text || text === lastLogTextRef.current) return;
    lastLogTextRef.current = text;
    logSeqRef.current += 1;
    const entry: LogEntry = { id: logSeqRef.current, text };
    setLog((entries) => [...entries, entry].slice(-50));
  }, []);

  const commit = useCallback(
    (next: CheckersState, nextPassAndPlay: boolean, level: CheckersBotLevel) => {
      setState(next);
      appendLog(describeCheckersMove(next, names));
      const finished = next.winner !== null || next.drawReason !== null;
      if (finished && !recordedRef.current) {
        recordedRef.current = true;
        const result =
          next.drawReason !== null
            ? "draw"
            : next.winner === "red" || nextPassAndPlay
              ? "human"
              : "bot";
        recordLocalGame({
          passAndPlay: nextPassAndPlay,
          result,
          level,
        });
      }
    },
    [appendLog, names],
  );

  const startGame = useCallback(() => {
    const next = createCheckersGame();
    recordedRef.current = false;
    logSeqRef.current = 0;
    lastLogTextRef.current = null;
    setState(next);
    setLog([]);
  }, []);

  const leaveGame = useCallback(() => {
    setState(null);
    setLog([]);
  }, []);

  // The bot seat (Black) plays itself after a short, visible pause. During a
  // forced chain `state.turn` stays Black, so this timer runs again for the
  // next jump until the turn is complete.
  useEffect(() => {
    if (!state || !blackBot) return;
    if (state.winner !== null || state.drawReason !== null) return;
    if (state.turn !== "black") return;
    const timer = setTimeout(() => {
      try {
        const move = chooseBotMove(state, config.level);
        const next = tryApplyMove(state, move.from, move.to);
        if (next) commit(next, false, config.level);
      } catch (error) {
        console.error("[checkers] local bot turn failed", error);
      }
    }, BOT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state, blackBot, config.level, commit]);

  const legalMoves = useMemo(
    () => (state ? getLegalMoves(state) : []),
    [state],
  );

  const finished = Boolean(
    state && (state.winner !== null || state.drawReason !== null),
  );

  const humanTurn = Boolean(
    state && !finished && !(blackBot && state.turn === "black"),
  );

  const botThinking = Boolean(state && !finished && blackBot && state.turn === "black");

  const handleMove = useCallback(
    (from: number, to: number) => {
      if (!state || !humanTurn) return;
      const next = tryApplyMove(state, from, to);
      if (next) commit(next, passAndPlay, config.level);
    },
    [state, humanTurn, commit, passAndPlay, config.level],
  );

  const handleResign = useCallback(() => {
    if (!state || finished || !humanTurn) return;
    commit(resignGame(state, state.turn), passAndPlay, config.level);
  }, [state, finished, humanTurn, commit, passAndPlay, config.level]);

  const previewState = useMemo(() => createCheckersGame(), []);

  /* ----------------------------- Setup view ----------------------------- */

  if (!state) {
    const summary = blackBot
      ? `You (Red) vs ${CHECKERS_BOT_NAMES.black} (Black) on ${LEVEL_LABELS[config.level]}`
      : "You (Red) vs Player 2 (Black) — pass and play";
    return (
      <PageContainer className="page-enter">
        <PageHeader
          title="Local table"
          description="Play English draughts with a friend on one device, or take on bots from easy to hard."
          badge={
            <Badge
              variant="outline"
              className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
            >
              <Users className="size-3" aria-hidden="true" />
              Pass &amp; play or vs bots
            </Badge>
          }
          actions={
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/checkers/rules">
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
                <h2 className="text-sm font-semibold tracking-tight">Seats</h2>
                <ul className="flex flex-col gap-2">
                  <li
                    className="checkers-seat"
                    data-checkers-color="red"
                  >
                    <CheckersAvatar color="red" name="You" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        You
                      </p>
                      <p className="text-[11px] leading-snug text-muted-foreground">
                        Red · bottom rows · moves first
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      <UserRound className="size-3" aria-hidden="true" />
                      Human
                    </span>
                  </li>
                  <li
                    className="checkers-seat"
                    data-checkers-color="black"
                  >
                    <CheckersAvatar
                      color="black"
                      name={
                        blackBot
                          ? CHECKERS_BOT_NAMES.black
                          : CHECKERS_COLOR_LABELS.black
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        {blackBot ? CHECKERS_BOT_NAMES.black : "Player 2"}
                      </p>
                      <p className="text-[11px] leading-snug text-muted-foreground">
                        {blackBot
                          ? "Bot seat · top rows · moves second"
                          : "Human seat on this device · top rows"}
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label="Black seat"
                      className="inline-flex shrink-0 rounded-lg border border-border bg-background/50 p-0.5"
                    >
                      {(["human", "bot"] as const).map((option) => {
                        const selected = config.blackKind === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              setConfig((prev) => ({
                                ...prev,
                                blackKind: option,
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
                              <Bot className="size-3" aria-hidden="true" />
                            )}
                            {option === "human" ? "Human" : "Bot"}
                          </button>
                        );
                      })}
                    </div>
                  </li>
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
                  {CHECKERS_BOT_LEVELS.map((level) => {
                    const selected = config.level === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={selected}
                        disabled={!blackBot}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, level }))
                        }
                        className={cn(
                          "rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45",
                          selected && blackBot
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
                  {blackBot
                    ? LEVEL_BLURBS[config.level]
                    : "Pass-and-play has no bots at the table, so there is no difficulty to pick."}
                </p>
              </div>

              <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">Table:</span>{" "}
                  {summary}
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
              <CheckersBoard state={previewState} decorative />
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Table preview — Red sits at the bottom and moves first, Black
                at the top. Captures are mandatory and a jump chain must be
                played to the end.
              </p>
            </div>
          </div>
        </div>
      </PageContainer>
    );
  }

  /* ---------------------------- Playing view ---------------------------- */

  const redPieces = state.board.reduce(
    (count, piece) => count + (piece && piece.color === "red" ? 1 : 0),
    0,
  );
  const blackPieces = state.board.reduce(
    (count, piece) => count + (piece && piece.color === "black" ? 1 : 0),
    0,
  );
  const totalCaptures = state.captures.red + state.captures.black;
  const totalKings =
    kingCount(state.board, "red") + kingCount(state.board, "black");

  let turnNote: string | undefined;
  if (humanTurn) {
    turnNote = passAndPlay
      ? "Pass the device to the other player after each turn. Captures are mandatory; a multi-jump must be played to the end."
      : "Capture is mandatory when one is available. Kings move and capture in any diagonal direction.";
  } else if (botThinking) {
    turnNote = `${players.black.name} plays automatically after a short pause.`;
  }

  const summary = passAndPlay
    ? "2-player pass and play — both seats are human on this device."
    : `You (Red) vs ${players.black.name} (Black) on ${LEVEL_LABELS[config.level]}.`;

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
            2 players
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
          {humanTurn ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-muted-foreground hover:text-destructive"
              onClick={() => setConfirm("resign")}
            >
              <Flag className="size-3.5" aria-hidden="true" />
              Resign
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => (finished ? startGame() : setConfirm("restart"))}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Restart
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => (finished ? leaveGame() : setConfirm("setup"))}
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
            <Link href="/checkers/rules">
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
            <CheckersBoard
              state={state}
              legalMoves={humanTurn ? legalMoves : []}
              interactive={humanTurn}
              onMove={humanTurn ? handleMove : undefined}
            />
          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {finished ? (
            <CheckersResultCard
              state={state}
              players={playerMap}
              description={
                passAndPlay
                  ? `${describeCheckersResult(state, names)} Played on this device with both seats human.`
                  : `${describeCheckersResult(state, names)} Played against ${players.black.name} on ${LEVEL_LABELS[config.level]}.`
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
            <CheckersTurnCard
              state={state}
              players={playerMap}
              legalMoves={humanTurn ? legalMoves : []}
              canAct={humanTurn}
              waitingLabel={
                botThinking
                  ? `${players.black.name} is thinking…`
                  : undefined
              }
              onMove={handleMove}
              note={turnNote}
            />
          )}

          <section className="panel rounded-xl p-3" aria-label="Players">
            <h2 className="text-sm font-semibold tracking-tight">Players</h2>
            <CheckersPlayers
              state={state}
              players={playerMap}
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
                  Pieces
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {redPieces} · {blackPieces}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Kings
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalKings}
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
                  Red moves first. Make a move to start the log.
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
            Tap one of your pieces, then a marked landing square — or pick a
            move chip. Your local record is saved in this browser only.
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
                : confirm === "resign"
                  ? "Resign this game?"
                  : "Change table setup?"}
            </DialogTitle>
            <DialogDescription>
              {confirm === "restart"
                ? "The current game will be discarded and a fresh game with the same seats and difficulty will start."
                : confirm === "resign"
                  ? passAndPlay
                    ? `${players[state.turn].name} will resign and ${players[state.turn === "red" ? "black" : "red"].name} wins the game.`
                    : `You will resign and ${players.black.name} wins the game.`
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
              variant={confirm === "resign" ? "destructive" : "default"}
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                if (action === "restart") startGame();
                else if (action === "resign") handleResign();
                else if (action === "setup") leaveGame();
              }}
            >
              {confirm === "restart"
                ? "Restart game"
                : confirm === "resign"
                  ? "Resign game"
                  : "Change setup"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function LocalRecord({ stats }: { stats: CheckersStats }) {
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
      label: "Draws",
      value: stats.draws,
      hint: "40-move rule or repetition",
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
        {CHECKERS_BOT_LEVELS.map((level) => {
          const entry = stats.byLevel[level];
          const losses = Math.max(0, entry.games - entry.humanWins - entry.draws);
          return (
            <span
              key={level}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/40 px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              <span className="font-medium text-foreground">
                {LEVEL_LABELS[level]}
              </span>
              <span className="font-mono tabular-nums">
                {entry.humanWins}W · {entry.draws}D · {losses}L
              </span>
            </span>
          );
        })}
      </div>
      <p className="mt-2.5 text-[11px] leading-relaxed text-dim">
        Pass-and-play games: {stats.passAndPlay}.{" "}
        <Crown className="inline size-3 align-[-2px]" aria-hidden="true" /> A
        crowned man ends its turn at once.
      </p>
    </section>
  );
}

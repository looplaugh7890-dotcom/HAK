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
  Target,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { UnoBoard, type UnoBoardSeat } from "@/components/uno/UnoBoard";
import { UnoAvatar, UnoSeatCard } from "@/components/uno/UnoPlayers";
import { UnoPreview } from "@/components/uno/UnoPreview";
import { UnoResultCard } from "@/components/uno/UnoResultCard";
import { UnoTurnCard } from "@/components/uno/UnoTurnCard";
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
import { chooseBotAction } from "@/lib/uno/bot";
import {
  applyUnoAction,
  createUnoGame,
  describeUnoLastAction,
  describeUnoResult,
  getPublicPlayableCardIds,
  isUnoFinished,
  publicUnoState,
  tryApplyUnoAction,
} from "@/lib/uno/engine";
import {
  UNO_BOT_LEVELS,
  UNO_COLOR_LABELS,
  UNO_MAX_PLAYERS,
  UNO_MIN_PLAYERS,
  unoBotName,
  type PublicUnoState,
  type UnoAction,
  type UnoBotLevel,
  type UnoColor,
  type UnoState,
} from "@/lib/uno/types";
import { useUnoSounds } from "@/hooks/useUnoSounds";
import { recordUnoResult, useUnoStats, type UnoStats } from "@/stores/uno-store";
import { cn } from "@/lib/utils";

/**
 * Local UNO table (D28): setup + play against bots and/or humans on one
 * device.
 *
 * Everything runs on the pure engine: clicks call `tryApplyUnoAction`, and a
 * small timer effect lets bot seats (and only bot seats) act with
 * `chooseBotAction` after a short pause. When more than one human sits at the
 * table, a privacy gate hides the next human's hand until they tap "Show
 * hand", so pass-and-play stays fair. The game is recorded exactly once per
 * finished round in the browser-local stats store.
 */

type SeatKind = "human" | "bot";

interface TableConfig {
  players: number;
  /** Kinds for seats 1..players-1 (seat 0 is always the human "You"). */
  kinds: SeatKind[];
  level: UnoBotLevel;
}

const DEFAULT_CONFIG: TableConfig = {
  players: 4,
  kinds: ["bot", "bot", "bot"],
  level: "medium",
};

const LEVEL_BLURBS: Record<UnoBotLevel, string> = {
  easy: "Casual — plays a random legal card and sometimes forgets to call UNO.",
  medium:
    "Balanced — goes out when it can, saves Wild cards and leans into its strongest colour.",
  hard: "Sharp — tries every legal card and colour, then picks the best one-step line.",
};

const BOT_DELAY_MS = 650;
const PLAYER_OPTIONS = Array.from(
  { length: UNO_MAX_PLAYERS - UNO_MIN_PLAYERS + 1 },
  (_, index) => UNO_MIN_PLAYERS + index,
);

interface LogEntry {
  id: number;
  text: string;
}

type ConfirmKind = "restart" | "setup" | "resign";

function freshSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

function actorOfState(state: UnoState): number {
  if (state.phase === "choose-color" && state.pendingColor) {
    return state.pendingColor.player;
  }
  return state.turn;
}

function resizeConfig(config: TableConfig, players: number): TableConfig {
  const nextKinds: SeatKind[] = [];
  for (let seat = 1; seat < players; seat += 1) {
    nextKinds.push(config.kinds[seat - 1] ?? "bot");
  }
  return { ...config, players, kinds: nextKinds };
}

export function UnoLocalGame() {
  const [config, setConfig] = useState<TableConfig>(DEFAULT_CONFIG);
  const [state, setState] = useState<UnoState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [revealedActor, setRevealedActor] = useState<number | null>(0);
  const recordedRef = useRef(false);
  const logSeqRef = useRef(0);
  const lastLogTextRef = useRef<string | null>(null);
  const stats = useUnoStats();

  const names = useMemo(() => {
    const list = ["You"];
    for (let seat = 1; seat < config.players; seat += 1) {
      list.push(
        config.kinds[seat - 1] === "bot" ? unoBotName(seat) : `Player ${seat + 1}`,
      );
    }
    return list;
  }, [config.players, config.kinds]);

  const seats = useMemo<UnoBoardSeat[]>(
    () =>
      names.map((name, seat) => ({
        seat,
        name,
        isBot: seat > 0 && config.kinds[seat - 1] === "bot",
      })),
    [names, config.kinds],
  );

  const humanSeats = useMemo(() => {
    const list = [0];
    for (let seat = 1; seat < config.players; seat += 1) {
      if (config.kinds[seat - 1] === "human") list.push(seat);
    }
    return list;
  }, [config.players, config.kinds]);

  const humanSeatSet = useMemo(() => new Set(humanSeats), [humanSeats]);
  const humanCount = humanSeats.length;
  const hasMultipleHumans = humanCount > 1;
  const hasBots = config.kinds.some((kind) => kind === "bot");
  const passAndPlay = !hasBots;

  const appendLog = useCallback((text: string | null) => {
    if (!text || text === lastLogTextRef.current) return;
    lastLogTextRef.current = text;
    logSeqRef.current += 1;
    const entry: LogEntry = { id: logSeqRef.current, text };
    setLog((entries) => [...entries, entry].slice(-50));
  }, []);

  const commit = useCallback(
    (next: UnoState, level: UnoBotLevel, nextPassAndPlay: boolean) => {
      setState(next);
      appendLog(describeUnoLastAction(next.lastAction, names, next.turn));
      const nextActor = actorOfState(next);
      setRevealedActor((previous) => {
        if (!hasMultipleHumans) return 0;
        // Any change of actor hides the next hand — including cycling back
        // round to a human who showed their hand earlier in the round.
        return previous === nextActor ? previous : null;
      });
      if (isUnoFinished(next) && !recordedRef.current) {
        recordedRef.current = true;
        const humanWon = next.winner !== null && humanSeatSet.has(next.winner);
        recordUnoResult({ passAndPlay: nextPassAndPlay, humanWon, level });
      }
    },
    [appendLog, names, hasMultipleHumans, humanSeatSet],
  );

  const startGame = useCallback(() => {
    const next = createUnoGame({
      players: config.players,
      seed: freshSeed(),
    });
    const actor = actorOfState(next);
    const tableNames = ["You"];
    for (let seat = 1; seat < config.players; seat += 1) {
      tableNames.push(
        config.kinds[seat - 1] === "bot"
          ? unoBotName(seat)
          : `Player ${seat + 1}`,
      );
    }
    const tableHasMultipleHumans = config.kinds.includes("human");
    recordedRef.current = false;
    logSeqRef.current = 0;
    lastLogTextRef.current = null;
    setState(next);
    setRevealedActor(
      !tableHasMultipleHumans || actor === 0 ? 0 : null,
    );
    const firstText = describeUnoLastAction(
      next.lastAction,
      tableNames,
      next.turn,
    );
    if (firstText) {
      logSeqRef.current = 1;
      lastLogTextRef.current = firstText;
      setLog([{ id: 1, text: firstText }]);
    } else {
      setLog([]);
    }
  }, [config]);

  const leaveGame = useCallback(() => {
    setState(null);
    setLog([]);
    setRevealedActor(0);
  }, []);

  const finished = Boolean(state && isUnoFinished(state));
  const actor = state ? actorOfState(state) : null;
  const actorIsHuman = actor !== null && humanSeatSet.has(actor);
  const actorName = actor !== null ? (names[actor] ?? `Player ${actor + 1}`) : "";
  const gateNeeded = Boolean(
    state &&
      !finished &&
      actor !== null &&
      hasMultipleHumans &&
      actorIsHuman &&
      revealedActor !== actor,
  );

  const viewer = state
    ? hasMultipleHumans
      ? actorIsHuman && revealedActor === actor
        ? actor
        : (revealedActor ?? humanSeats[0] ?? 0)
      : 0
    : 0;

  const publicState = useMemo<PublicUnoState | null>(() => {
    if (!state) return null;
    return publicUnoState(state, viewer);
  }, [state, viewer]);

  const soundState = useMemo<PublicUnoState | null>(() => {
    if (!state) return null;
    return publicUnoState(state, 0);
  }, [state]);
  useUnoSounds(soundState);

  const humanTurn = Boolean(
    state &&
      !finished &&
      !gateNeeded &&
      actorIsHuman &&
      (hasMultipleHumans ? revealedActor === actor : actor === 0),
  );

  const botThinking = Boolean(
    state && !finished && actor !== null && !actorIsHuman,
  );

  // Bot seats act themselves after a short, visible pause. During a Wild
  // colour choice the pending player is the bot, so the timer runs again for
  // its `choose-color` action.
  useEffect(() => {
    if (!state || finished) return;
    const currentActor = actorOfState(state);
    const isBot =
      currentActor > 0 && config.kinds[currentActor - 1] === "bot";
    if (!isBot) return;
    const timer = setTimeout(() => {
      try {
        const action = chooseBotAction(state, config.level);
        const next = applyUnoAction(state, action);
        commit(next, config.level, passAndPlay);
      } catch (error) {
        console.error("[uno] local bot turn failed", error);
      }
    }, BOT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state, finished, config.kinds, config.level, passAndPlay, commit]);

  const applyAction = useCallback(
    (action: UnoAction) => {
      if (!state || finished) return;
      const next = tryApplyUnoAction(state, action);
      if (!next) return;
      commit(next, config.level, passAndPlay);
    },
    [state, finished, config.level, passAndPlay, commit],
  );

  const handlePlayCard = useCallback(
    (cardId: string) => {
      if (!state || !humanTurn || actor === null) return;
      applyAction({ type: "play", player: actor, cardId });
    },
    [state, humanTurn, actor, applyAction],
  );

  const handleDraw = useCallback(() => {
    if (!state || !humanTurn || actor === null) return;
    applyAction({ type: "draw", player: actor });
  }, [state, humanTurn, actor, applyAction]);

  const handlePass = useCallback(() => {
    if (!state || !humanTurn || actor === null) return;
    applyAction({ type: "pass", player: actor });
  }, [state, humanTurn, actor, applyAction]);

  const handleCallUno = useCallback(() => {
    if (!state || !humanTurn || actor === null) return;
    applyAction({ type: "call-uno", player: actor });
  }, [state, humanTurn, actor, applyAction]);

  const handleChooseColor = useCallback(
    (color: UnoColor) => {
      if (!state || !humanTurn || actor === null) return;
      applyAction({ type: "choose-color", player: actor, color });
    },
    [state, humanTurn, actor, applyAction],
  );

  const handleResign = useCallback(() => {
    if (!state || !humanTurn || actor === null) return;
    applyAction({ type: "resign", player: actor });
  }, [state, humanTurn, actor, applyAction]);

  const playableIds = useMemo(() => {
    if (!publicState || !humanTurn) return [];
    return getPublicPlayableCardIds(publicState);
  }, [publicState, humanTurn]);

  const canCallUno = Boolean(
    humanTurn &&
      publicState &&
      (publicState.phase === "play" || publicState.phase === "drawn") &&
      publicState.yourHand.length === 2 &&
      !publicState.unoCalled,
  );
  const canDraw = Boolean(humanTurn && publicState && publicState.phase === "play");
  const canPass = Boolean(
    humanTurn &&
      publicState &&
      publicState.phase === "drawn" &&
      publicState.drawnCardId !== null,
  );

  /* ----------------------------- Setup view ----------------------------- */

  if (!state) {
    const humanSeatsCount = humanSeats.length;
    const summary = passAndPlay
      ? `${config.players} players — pass and play (every seat is human)`
      : humanSeatsCount > 1
        ? `${config.players} players — ${humanSeatsCount} humans sharing this device, bots on ${LEVEL_LABELS[config.level]}`
        : `You vs ${config.players - 1} bot${config.players === 2 ? "" : "s"} on ${LEVEL_LABELS[config.level]}`;

    return (
      <PageContainer className="page-enter">
        <PageHeader
          title="Local table"
          description="Play UNO with 2–10 seats on one device — mix bots and friends, or pass and play."
          badge={
            <Badge
              variant="outline"
              className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
            >
              <Users className="size-3" aria-hidden="true" />
              2–10 seats · bots or pass &amp; play
            </Badge>
          }
          actions={
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/uno/rules">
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
                  Players
                </h2>
                <div
                  role="group"
                  aria-label="Number of players"
                  className="grid grid-cols-5 gap-1.5 sm:grid-cols-9"
                >
                  {PLAYER_OPTIONS.map((count) => {
                    const selected = config.players === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setConfig((prev) => resizeConfig(prev, count))
                        }
                        className={cn(
                          "rounded-lg border px-2 py-1.5 font-mono text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                          selected
                            ? "border-primary/50 bg-primary/[0.1] text-foreground"
                            : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50",
                        )}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] leading-relaxed text-dim">
                  Standard 108-card deck, 7 cards each. Seat 1 is you and moves
                  first.
                </p>
              </div>

              <div className="mt-5 space-y-2">
                <h2 className="text-sm font-semibold tracking-tight">Seats</h2>
                <ul className="flex flex-col gap-2">
                  <li>
                    <UnoSeatCard
                      seat={0}
                      name="You"
                      tags={
                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          <UserRound className="size-3" aria-hidden="true" />
                          Human
                        </span>
                      }
                    />
                  </li>
                  {Array.from(
                    { length: config.players - 1 },
                    (_, index) => index + 1,
                  ).map((seat) => {
                    const kind = config.kinds[seat - 1] ?? "bot";
                    const isBot = kind === "bot";
                    return (
                      <li key={seat}>
                        <UnoSeatCard
                          seat={seat}
                          name={isBot ? unoBotName(seat) : `Player ${seat + 1}`}
                          isBot={isBot}
                          tags={
                            <span className="text-[10px] text-dim">
                              Seat {seat + 1}
                            </span>
                          }
                          trailing={
                            <div
                              role="group"
                              aria-label={`Seat ${seat + 1}`}
                              className="inline-flex rounded-lg border border-border bg-background/50 p-0.5"
                            >
                              {(["human", "bot"] as const).map((option) => {
                                const selected = kind === option;
                                return (
                                  <button
                                    key={option}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() =>
                                      setConfig((prev) => {
                                        const kinds = [...prev.kinds];
                                        kinds[seat - 1] = option;
                                        return { ...prev, kinds };
                                      })
                                    }
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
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
                          }
                        />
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
                  {UNO_BOT_LEVELS.map((level) => {
                    const selected = config.level === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={selected}
                        disabled={!hasBots}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, level }))
                        }
                        className={cn(
                          "rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45",
                          selected && hasBots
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
                  {hasBots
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
                  onClick={() => startGame()}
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
              <UnoPreview />
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Table preview — match the top card by colour or number, call
                UNO before playing your second-to-last card, and empty your hand
                first.
              </p>
            </div>
          </div>
        </div>
      </PageContainer>
    );
  }

  /* ---------------------------- Playing view ---------------------------- */

  const summary = passAndPlay
    ? `${config.players}-player pass and play — every seat is human on this device.`
    : hasMultipleHumans
      ? `${config.players} players — ${humanCount} humans and ${config.players - humanCount} bot${config.players - humanCount === 1 ? "" : "s"} on ${LEVEL_LABELS[config.level]}.`
      : `You vs ${config.players - 1} bot${config.players === 2 ? "" : "s"} on ${LEVEL_LABELS[config.level]}.`;

  const totalCards = publicState ? publicState.handCounts.reduce((a, b) => a + b, 0) : 0;
  const activeCount = state.active.filter(Boolean).length;
  const actorLabel =
    actor !== null ? (names[actor] ?? `Player ${actor + 1}`) : "The bot";
  const timerNote = botThinking
    ? `${actorLabel} plays automatically after a short pause.`
    : passAndPlay
      ? "Pass the device after each turn. The next human's hand stays hidden until they tap Show hand."
      : humanTurn
        ? "Match the top card by colour or symbol, or draw. No stacking: Draw Two and Wild Draw Four answer with a draw and a lost turn."
        : undefined;

  let resignDescription: string;
  if (activeCount <= 2) {
    const otherSeat = state.active.findIndex(
      (isActive, seat) => isActive && seat !== actor,
    );
    resignDescription = `${actorName} will resign and ${otherSeat >= 0 ? (names[otherSeat] ?? `Player ${otherSeat + 1}`) : "the other player"} wins as the last active player.`;
  } else {
    resignDescription = `${actorName} will leave the round — their hand returns to the draw pile and their turns are skipped.`;
  }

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
            {config.players} players
          </Badge>
          <Badge variant="outline" className="gap-1">
            {passAndPlay
              ? "Pass & play"
              : hasBots
                ? `Bots · ${LEVEL_LABELS[config.level]}`
                : "Humans"}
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
            <Link href="/uno/rules">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Rules
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="flex min-w-0 flex-col">
          {gateNeeded && actor !== null ? (
            <div className="panel flex min-h-[24rem] flex-col items-center justify-center gap-4 rounded-2xl px-6 py-12 text-center">
              <UnoAvatar seat={actor} name={actorName} />
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                  Pass the device
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {actorName === "You" ? "Ready to play?" : `Pass to ${actorName}`}
                </h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {actorName === "You"
                    ? "Your hand is hidden until you tap Show hand — make sure the other players aren't peeking."
                    : `${actorName}'s hand stays hidden until they tap Show hand.`}
                </p>
              </div>
              <Button
                type="button"
                size="lg"
                className="gap-2"
                onClick={() => setRevealedActor(actor)}
              >
                <Target className="size-4" aria-hidden="true" />
                Show hand
              </Button>
              <p className="text-[11px] leading-relaxed text-dim">
                Round in progress · {state.players} players ·{" "}
                {state.activeColor
                  ? `${UNO_COLOR_LABELS[state.activeColor]} is active`
                  : "choosing a colour"}
              </p>
            </div>
          ) : publicState ? (
            <UnoBoard
              state={publicState}
              seats={seats}
              interactive={humanTurn}
              busy={false}
              canCallUno={canCallUno}
              canDraw={canDraw}
              canPass={canPass}
              playableIds={playableIds}
              onPlayCard={handlePlayCard}
              onDraw={handleDraw}
              onPass={handlePass}
              onCallUno={handleCallUno}
              onChooseColor={handleChooseColor}
              waitingLabel={
                botThinking ? `${actorLabel} is thinking…` : undefined
              }
              note={
                !hasMultipleHumans
                  ? "Your local record is saved in this browser only."
                  : passAndPlay
                    ? "Pass and play — the next human taps Show hand after every turn."
                    : "Shared table — pass the device after each human turn and tap Show hand."
              }
            />
          ) : null}
        </section>

        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          {finished && publicState ? (
            <UnoResultCard
              state={publicState}
              seats={seats}
              description={
                passAndPlay
                  ? `${describeUnoResult(state, names)} Played on this device with every seat human.`
                  : `${describeUnoResult(state, names)} Played on this device${hasBots ? ` on ${LEVEL_LABELS[config.level]}` : ""}.`
              }
              actions={
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => startGame()}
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
          ) : publicState ? (
            <UnoTurnCard
              state={publicState}
              seats={seats}
              waitingLabel={
                botThinking
                  ? `${actorLabel} is thinking…`
                  : gateNeeded && actor !== null
                    ? `Waiting for ${actorName} to show their hand.`
                    : undefined
              }
              note={timerNote}
            />
          ) : null}

          <section className="panel rounded-xl p-3" aria-label="Players">
            <h2 className="text-sm font-semibold tracking-tight">Players</h2>
            <ul className="mt-2 flex flex-col gap-2">
              {seats.map((seat) => {
                const isTurn = !finished && actor === seat.seat;
                const out = !state.active[seat.seat];
                const cards = state.hands[seat.seat]?.length ?? 0;
                return (
                  <li key={seat.seat}>
                    <UnoSeatCard
                      seat={seat.seat}
                      name={seat.name}
                      isBot={seat.isBot}
                      isActive={isTurn}
                      cards={cards}
                      out={out}
                      tags={
                        seat.seat === 0 ? (
                          <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            You
                          </span>
                        ) : undefined
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel rounded-xl p-3.5" aria-label="Table summary">
            <h2 className="text-sm font-semibold tracking-tight">Table</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {summary}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Direction
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {state.direction === 1 ? "Clockwise" : "Anti-clockwise"}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Draw pile
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {publicState?.drawPileCount ?? 0}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Cards in hands
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {totalCards}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-surface/40 px-2.5 py-2">
                <dt className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                  Active seats
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {activeCount}/{state.players}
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
                  Make a move to start the log.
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
            Tap a playable card or draw from the pile. Calling UNO is your job —
            forget it and you draw two. Your local record is saved in this
            browser only.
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
                ? "The current round will be discarded and a fresh deal with the same seats and difficulty will start."
                : confirm === "resign"
                  ? resignDescription
                  : "The current round will be discarded and you will return to the setup screen to choose seats again."}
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

const LEVEL_LABELS: Record<UnoBotLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

function LocalRecord({ stats }: { stats: UnoStats }) {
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
        {UNO_BOT_LEVELS.map((level) => {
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
      <p className="mt-2.5 text-[11px] leading-relaxed text-dim">
        <Crown className="inline size-3 align-[-2px]" aria-hidden="true" /> A
        game with no bots counts as pass and play; games with bots are broken
        down by difficulty.
      </p>
    </section>
  );
}

export default UnoLocalGame;

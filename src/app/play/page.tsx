"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Grid3x3,
  Swords,
  Volume2,
  VolumeX,
  FlipVertical2,
  Copy,
  Sparkles,
  Bot as BotIcon,
  Lightbulb,
  Loader2,
} from "lucide-react";
import { ChessboardPanel } from "@/components/chess/ChessboardPanel";
import { GameControls } from "@/components/chess/GameControls";
import { MoveList } from "@/components/chess/MoveList";
import { PlayerCard } from "@/components/chess/PlayerCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PageContainer } from "@/components/layout/PageContainer";
import { EvalBar } from "@/components/analysis/EvalBar";
import { getMaterialSummary } from "@/lib/chess/material";
import { getGameStatus, positionAfterHistory } from "@/lib/chess/game";
import { buildLocalPgn } from "@/lib/chess/localPgn";
import { analysisPgnHref } from "@/lib/analysis/links";
import { BotEngine, type BotHintResult } from "@/lib/engine/bot";
import { botDisplayName, type BotLevel } from "@/lib/engine/bot-levels";
import { useSettings } from "@/stores/settings-store";
import { selectFen, useGame } from "@/stores/game-store";
import { useBotStore } from "@/stores/bot-store";

type EngineStatus = "loading" | "ready" | "error";

interface EngineLoadState {
  /** `${level.key}#${attempt}` this load belongs to. */
  key: string;
  status: "ready" | "error";
  error?: string;
}

interface EvalSnapshot {
  /** Position this evaluation belongs to. */
  fen: string;
  cp?: number;
  mate?: number;
  depth?: number;
  searching: boolean;
}

interface PendingBotStart {
  level: BotLevel;
  playerColor: "w" | "b";
}

/**
 * Play Chess: a local board (or a game against a Stockfish bot) with a
 * height-aware layout. The board column is sized by `.board-fit` (square,
 * bounded by the viewport height and the column width), so the whole playing
 * surface fits a laptop screen without scrolling while still spanning the
 * column on mobile.
 */
export default function PlayPage() {
  const router = useRouter();
  const newGame = useGame((s) => s.newGame);
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const startFen = useGame((s) => s.startFen);
  const step = useGame((s) => s.step);
  const goTo = useGame((s) => s.goTo);
  const takeBack = useGame((s) => s.takeBack);
  const fen = useGame(selectFen);

  const orientation = useSettings((s) => s.boardOrientation);
  const setBoardOrientation = useSettings((s) => s.setBoardOrientation);
  const showCoordinates = useSettings((s) => s.showCoordinates);
  const setShowCoordinates = useSettings((s) => s.setShowCoordinates);
  const moveSounds = useSettings((s) => s.moveSounds);
  const setMoveSounds = useSettings((s) => s.setMoveSounds);
  const toggleOrientation = useSettings((s) => s.toggleOrientation);
  const evaluationBarEnabled = useSettings((s) => s.evaluationBarEnabled);

  const vsBot = useBotStore((s) => s.vsBot);
  const botLevelObj = useBotStore((s) => s.level);
  const playerColor = useBotStore((s) => s.playerColor);
  const botAttempt = useBotStore((s) => s.attempt);
  const startBotGame = useBotStore((s) => s.startBotGame);
  const stopBotGame = useBotStore((s) => s.stopBotGame);
  const retryBotEngine = useBotStore((s) => s.retryBotEngine);

  const [confirmNew, setConfirmNew] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [resigned, setResigned] = useState<"w" | "b" | null>(null);
  const [pendingBot, setPendingBot] = useState<PendingBotStart | null>(null);

  const [engineLoad, setEngineLoad] = useState<EngineLoadState | null>(null);
  const [hint, setHint] = useState<(BotHintResult & { fen: string }) | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [evalState, setEvalState] = useState<EvalSnapshot | null>(null);
  const [evalNonce, setEvalNonce] = useState(0);

  const engineRef = useRef<BotEngine | null>(null);
  const hintReqRef = useRef(0);

  const clearHint = useCallback(() => {
    hintReqRef.current += 1;
    setHint(null);
    setHintLoading(false);
  }, []);

  /* ------------------------------ position ------------------------------ */

  // Replay from the start so chess.js keeps full history for threefold
  // repetition and 50-move draws (a bare `new Chess(fen)` forgets them).
  const sansUpToView = useMemo(
    () => plies.slice(0, viewPly).map((ply) => ply.san),
    [plies, viewPly],
  );
  const position = useMemo(
    () => positionAfterHistory(startFen, sansUpToView),
    [startFen, sansUpToView],
  );
  const baseStatus = useMemo(() => getGameStatus(position), [position]);
  // A local resignation is an overlay on the board state: the game store is
  // never mutated, but the board locks, the result reads Resignation and the
  // "Analyse this game" link carries the resigned result into the PGN.
  const status = useMemo<ReturnType<typeof getGameStatus>>(() => {
    if (!resigned) return baseStatus;
    return {
      ...baseStatus,
      isGameOver: true,
      result: resigned === "w" ? "0-1" : "1-0",
      reason: "Resignation",
      checkSquare: null,
      matedColor: null,
    };
  }, [baseStatus, resigned]);
  const material = useMemo(() => getMaterialSummary(fen), [fen]);

  const atFinalPly = viewPly === plies.length;
  const turn = position.turn();
  const botColor: "w" | "b" = playerColor === "w" ? "b" : "w";

  const engineKey = `${botLevelObj.key}#${botAttempt}`;
  const engineStatus: EngineStatus = !vsBot
    ? "loading"
    : engineLoad?.key === engineKey
      ? engineLoad.status
      : "loading";
  const engineError =
    vsBot && engineLoad?.key === engineKey && engineLoad.status === "error"
      ? (engineLoad.error ?? "The Stockfish engine could not be started.")
      : null;

  const botThinking =
    vsBot &&
    engineStatus === "ready" &&
    atFinalPly &&
    !status.isGameOver &&
    !resigned &&
    turn === botColor;

  const activeHint = hint && hint.fen === fen ? hint : null;
  const showEvalBar = vsBot && evaluationBarEnabled;
  const evalForFen = evalState && evalState.fen === fen ? evalState : null;

  const hintRequestable =
    vsBot && atFinalPly && !status.isGameOver && turn === playerColor;

  /* --------------------------- engine lifecycle -------------------------- */

  useEffect(() => {
    if (!vsBot) return;
    let alive = true;
    const key = `${botLevelObj.key}#${botAttempt}`;
    BotEngine.create(botLevelObj)
      .then((engine) => {
        if (!alive) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
        setEngineLoad({ key, status: "ready" });
      })
      .catch((cause) => {
        if (!alive) return;
        setEngineLoad({
          key,
          status: "error",
          error: cause instanceof Error ? cause.message : String(cause),
        });
      });
    return () => {
      alive = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [vsBot, botLevelObj, botAttempt]);

  // Let the bot move when it is its turn at the live position.
  useEffect(() => {
    if (!vsBot || engineStatus !== "ready") return;
    const engine = engineRef.current;
    if (!engine) return;
    if (!atFinalPly || status.isGameOver || resigned) return;
    if (turn !== botColor) return;

    const key = engineKey;
    let cancelled = false;
    void (async () => {
      try {
        const move = await engine.bestMove(fen);
        if (cancelled) return;
        if (!move) {
          setEngineLoad({
            key,
            status: "error",
            error: "The bot could not find a legal move in this position.",
          });
          return;
        }
        const state = useGame.getState();
        // Only commit if the live position is still the one searched.
        if (state.viewPly !== state.plies.length) return;
        if (selectFen(state) !== fen) return;
        const committed = state.move(move.from, move.to, move.promotion);
        if (!committed) {
          setEngineLoad({
            key,
            status: "error",
            error: "The bot returned a move that could not be played.",
          });
        }
      } catch (cause) {
        if (cancelled) return;
        setEngineLoad({
          key,
          status: "error",
          error: cause instanceof Error ? cause.message : String(cause),
        });
      }
    })();
    return () => {
      cancelled = true;
      engine.stopBot();
    };
  }, [vsBot, engineStatus, engineKey, atFinalPly, status.isGameOver, resigned, turn, botColor, fen]);

  // Full-strength evaluation for the bar, keyed to the position on screen.
  useEffect(() => {
    if (!vsBot || !showEvalBar || engineStatus !== "ready") return;
    const engine = engineRef.current;
    if (!engine) return;
    let cancelled = false;
    void engine.evaluate(fen, (update) => {
      if (cancelled) return;
      setEvalState({ fen, ...update });
    });
    return () => {
      cancelled = true;
      engine.stopCoach();
    };
  }, [vsBot, showEvalBar, engineStatus, fen, evalNonce]);

  /* ------------------------------- actions ------------------------------- */

  const startNewGame = useCallback(
    (botConfig?: PendingBotStart) => {
      setResigned(null);
      setConfirmNew(false);
      setPendingBot(null);
      clearHint();
      if (botConfig) {
        startBotGame({ level: botConfig.level, playerColor: botConfig.playerColor });
        setBoardOrientation(botConfig.playerColor === "w" ? "white" : "black");
      } else if (vsBot) {
        startBotGame({ level: botLevelObj, playerColor });
      }
      newGame();
      toast.success(botConfig || vsBot ? "New bot game started" : "New game started");
    },
    [vsBot, botLevelObj, playerColor, startBotGame, setBoardOrientation, newGame, clearHint],
  );

  const handleNewGame = useCallback(() => {
    if (plies.length > 0) {
      setPendingBot(null);
      setConfirmNew(true);
      return;
    }
    startNewGame();
  }, [plies.length, startNewGame]);

  const handleStartBot = useCallback(
    (level: BotLevel, nextColor: "w" | "b") => {
      if (plies.length > 0) {
        setPendingBot({ level, playerColor: nextColor });
        setConfirmNew(true);
        return;
      }
      startNewGame({ level, playerColor: nextColor });
    },
    [plies.length, startNewGame],
  );

  const handleStopBot = useCallback(() => {
    clearHint();
    stopBotGame();
    toast.info("Bot stopped — continuing as a local game");
  }, [clearHint, stopBotGame]);

  const handleRetryEngine = useCallback(() => {
    clearHint();
    retryBotEngine();
  }, [clearHint, retryBotEngine]);

  const handleHint = useCallback(() => {
    if (!vsBot) return;
    if (activeHint) {
      clearHint();
      return;
    }
    const engine = engineRef.current;
    if (engineStatus === "loading") {
      toast.info("The Stockfish engine is still loading");
      return;
    }
    if (engineStatus === "error" || !engine) {
      toast.error("The Stockfish engine is not available");
      return;
    }
    if (!atFinalPly) {
      toast.info("Jump to the latest position to see a hint");
      return;
    }
    if (status.isGameOver || resigned) return;
    if (turn !== playerColor) {
      toast.info("Wait for the bot's move before asking for a hint");
      return;
    }
    if (hintLoading) return;

    const requestId = ++hintReqRef.current;
    const requestedFen = fen;
    setHintLoading(true);
    setHint(null);
    engine.stopCoach();
    void engine
      .hint(requestedFen)
      .then((result) => {
        if (requestId !== hintReqRef.current) return;
        if (!result) {
          toast.error("No hint was found for this position");
          return;
        }
        setHint({ fen: requestedFen, ...result });
      })
      .catch(() => {
        if (requestId === hintReqRef.current) {
          toast.error("The hint search failed");
        }
      })
      .finally(() => {
        if (requestId !== hintReqRef.current) return;
        setHintLoading(false);
        if (showEvalBar) setEvalNonce((value) => value + 1);
      });
  }, [
    vsBot,
    activeHint,
    clearHint,
    engineStatus,
    atFinalPly,
    status.isGameOver,
    resigned,
    turn,
    playerColor,
    hintLoading,
    fen,
    showEvalBar,
  ]);

  const handleBoardMove = useCallback(() => {
    clearHint();
  }, [clearHint]);

  const handleNavigate = useCallback(() => {
    clearHint();
  }, [clearHint]);

  const canTakeBack = useMemo(() => {
    if (viewPly !== plies.length || plies.length === 0) return false;
    if (resigned) return false;
    if (!vsBot) return !status.isGameOver;
    const playerHasMoved = playerColor === "w" ? plies.length >= 1 : plies.length >= 2;
    return playerHasMoved && engineStatus !== "error";
  }, [viewPly, plies.length, resigned, vsBot, status.isGameOver, playerColor, engineStatus]);

  const handleTakeBack = useCallback(() => {
    if (!canTakeBack) return;
    clearHint();
    if (!vsBot) {
      takeBack();
      return;
    }
    // Bot games undo the player's last move and the bot's reply (or just the
    // player's move while the bot is still thinking), so it is the player's
    // turn again in the resulting position.
    const count = turn === playerColor ? Math.min(2, plies.length) : 1;
    for (let i = 0; i < count; i += 1) useGame.getState().takeBack();
  }, [canTakeBack, clearHint, vsBot, turn, playerColor, plies.length, takeBack]);

  const handleConfirmResign = useCallback(() => {
    setConfirmResign(false);
    if (status.isGameOver || plies.length === 0) return;
    clearHint();
    setResigned(vsBot ? playerColor : turn);
  }, [status.isGameOver, plies.length, clearHint, vsBot, playerColor, turn]);

  // Starting a fresh game whenever the Play route mounts keeps revisits clean.
  useEffect(() => {
    newGame();
  }, [newGame]);

  // Keyboard shortcuts: F flips, arrows step, Home/End jump. Ignored while
  // typing in a field or when a modifier key is held.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (confirmNew || confirmResign) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      switch (event.key) {
        case "f":
        case "F":
          event.preventDefault();
          toggleOrientation();
          break;
        case "ArrowLeft":
          event.preventDefault();
          clearHint();
          step(-1);
          break;
        case "ArrowRight":
          event.preventDefault();
          clearHint();
          step(1);
          break;
        case "Home":
          event.preventDefault();
          clearHint();
          goTo(0);
          break;
        case "End":
          event.preventDefault();
          clearHint();
          goTo(plies.length);
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmNew, confirmResign, toggleOrientation, step, goTo, plies.length, clearHint]);

  /* ------------------------------ derived UI ----------------------------- */

  const showStatusLine = !atFinalPly || status.isGameOver;
  const canResign = atFinalPly && plies.length > 0 && !status.isGameOver;
  const showTakeBack =
    atFinalPly &&
    plies.length > 0 &&
    !resigned &&
    (vsBot || !status.isGameOver);
  const resignColor: "w" | "b" = vsBot ? playerColor : turn;

  const pgn = useMemo(() => {
    if (plies.length === 0) return "";
    try {
      const event = vsBot ? "Bot game" : "Local game";
      const white = vsBot
        ? playerColor === "w"
          ? "You"
          : botDisplayName(botLevelObj)
        : undefined;
      const black = vsBot
        ? playerColor === "b"
          ? "You"
          : botDisplayName(botLevelObj)
        : undefined;
      return buildLocalPgn(
        plies.map((ply) => ply.san),
        { startFen, result: status.result, event, white, black },
      );
    } catch {
      return "";
    }
  }, [plies, startFen, status.result, vsBot, playerColor, botLevelObj]);

  const copyPgn = useCallback(async () => {
    if (!pgn) {
      toast.info("No moves to copy yet");
      return;
    }
    try {
      await navigator.clipboard.writeText(pgn);
      toast.success("PGN copied to clipboard");
    } catch {
      toast.error("Could not copy the PGN");
    }
  }, [pgn]);

  const analyseGame = useCallback(() => {
    if (!pgn) {
      toast.error("Could not prepare this game for analysis");
      return;
    }
    router.push(analysisPgnHref(pgn));
  }, [pgn, router]);

  const copyFen = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(fen);
      toast.success("FEN copied to clipboard");
    } catch {
      toast.error("Could not copy the FEN");
    }
  }, [fen]);

  const whiteBottom = orientation === "white";
  const botName = botDisplayName(botLevelObj);
  const whiteName = vsBot ? (playerColor === "w" ? "You" : botName) : "White";
  const blackName = vsBot ? (playerColor === "b" ? "You" : botName) : "Black";
  const botPhase: "loading" | "error" | "thinking" | undefined = !vsBot
    ? undefined
    : engineStatus === "loading"
      ? "loading"
      : engineStatus === "error"
        ? "error"
        : botThinking
          ? "thinking"
          : undefined;

  const hintTooltip = activeHint
    ? "Hide the engine's suggestion"
    : engineStatus === "loading"
      ? "The Stockfish engine is still loading"
      : engineStatus === "error"
        ? "The Stockfish engine is unavailable"
        : !atFinalPly
          ? "Jump to the latest position to ask for a hint"
          : status.isGameOver
            ? "The game is over — analyse it to review your moves"
            : turn !== playerColor
              ? "Wait for the bot's move"
              : "Show Stockfish's best move on the board";

  const evalCaption =
    engineStatus === "loading"
      ? "loading…"
      : engineStatus === "error"
        ? "offline"
        : evalForFen?.depth
          ? `depth ${evalForFen.depth}`
          : evalForFen?.searching
            ? "searching…"
            : "eval";

  const whiteCard = (
    <PlayerCard
      name={whiteName}
      color="w"
      active={atFinalPly && !status.isGameOver && turn === "w"}
      advantage={material.advantage > 0 ? material.display : undefined}
      captured={material.capturedByWhite}
      trailing={
        vsBot && playerColor === "b" ? (
          <span className="shrink-0 font-mono text-[11px] text-dim">
            ~{botLevelObj.elo}
          </span>
        ) : undefined
      }
    />
  );
  const blackCard = (
    <PlayerCard
      name={blackName}
      color="b"
      active={atFinalPly && !status.isGameOver && turn === "b"}
      advantage={material.advantage < 0 ? `+${Math.abs(material.advantage)}` : undefined}
      captured={material.capturedByBlack}
      trailing={
        vsBot && playerColor === "w" ? (
          <span className="shrink-0 font-mono text-[11px] text-dim">
            ~{botLevelObj.elo}
          </span>
        ) : undefined
      }
    />
  );

  const toolbarButton = (
    label: string,
    onClick: () => void,
    active: boolean,
    icon: React.ReactNode,
  ) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onClick}
          aria-label={label}
          aria-pressed={active || undefined}
          className={active ? "border-primary/50 bg-primary/10 text-primary" : undefined}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <PageContainer size="wide" className="page-enter pt-4 pb-3 lg:pt-4 lg:pb-3">
      {/* Toolbar: mode + status on the left, board settings on the right. */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {vsBot ? (
            <Badge variant="outline" className="gap-1.5 text-muted-foreground">
              <BotIcon className="size-3.5" aria-hidden="true" />
              {botLevelObj.label} bot
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1.5 text-muted-foreground">
              <Swords className="size-3.5" aria-hidden="true" />
              Local game
            </Badge>
          )}
          <StatusChip
            status={status}
            turn={turn}
            atFinalPly={atFinalPly}
            vsBot={vsBot}
            playerColor={playerColor}
            botPhase={botPhase}
          />
          {activeHint ? (
            <Badge
              variant="outline"
              className="gap-1.5 border-warning/50 bg-warning/10 font-mono text-warning"
            >
              Best: {activeHint.san}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {vsBot ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={activeHint ? "default" : "outline"}
                  size="sm"
                  onClick={handleHint}
                  disabled={!hintRequestable || engineStatus !== "ready" || hintLoading}
                  aria-pressed={Boolean(activeHint)}
                  className="gap-1.5"
                >
                  {hintLoading ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Lightbulb className="size-3.5" aria-hidden="true" />
                  )}
                  {hintLoading ? "Hint…" : activeHint ? "Hide hint" : "Hint"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{hintTooltip}</TooltipContent>
            </Tooltip>
          ) : null}
          {toolbarButton(
            "Flip the board",
            toggleOrientation,
            false,
            <FlipVertical2 className="size-4" />,
          )}
          {toolbarButton(
            showCoordinates ? "Hide coordinates" : "Show coordinates",
            () => setShowCoordinates(!showCoordinates),
            showCoordinates,
            <Grid3x3 className="size-4" />,
          )}
          {toolbarButton(
            moveSounds ? "Mute move sounds" : "Enable move sounds",
            () => setMoveSounds(!moveSounds),
            moveSounds,
            moveSounds ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />,
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Board column: square, height-aware, never wider than its cell. */}
        <section className="flex min-w-0 flex-col">
          <div
            className="board-fit flex flex-col gap-1"
            style={
              {
                "--board-reserve": showStatusLine ? "14.5rem" : "12.875rem",
                "--board-siblings": showEvalBar ? "3.75rem" : "0px",
              } as React.CSSProperties
            }
          >
            {whiteBottom ? blackCard : whiteCard}
            <div className="flex min-w-0 gap-3">
              {showEvalBar ? (
                <EvalBar
                  cp={evalForFen?.cp}
                  mate={evalForFen?.mate}
                  live={engineStatus === "ready" && (!evalForFen || evalForFen.searching)}
                  caption={evalCaption}
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <ChessboardPanel
                  allowMove={
                    atFinalPly &&
                    !status.isGameOver &&
                    (!vsBot || engineStatus !== "error")
                  }
                  playerColor={vsBot ? playerColor : undefined}
                  arrows={
                    activeHint
                      ? [
                          {
                            startSquare: activeHint.from,
                            endSquare: activeHint.to,
                            color: "#e5b65c",
                          },
                        ]
                      : undefined
                  }
                  squareBadges={
                    activeHint
                      ? {
                          [activeHint.to]: {
                            symbol: activeHint.san,
                            label: `Hint: ${activeHint.san}`,
                            hint: `Stockfish suggests ${activeHint.san}`,
                            className: "border-amber-300 bg-amber-950 text-amber-100",
                          },
                        }
                      : undefined
                  }
                  onMoveMade={handleBoardMove}
                />
              </div>
            </div>
            {whiteBottom ? whiteCard : blackCard}
            {showStatusLine ? (
              <GameStatusBanner
                status={status}
                turn={turn}
                atFinalPly={atFinalPly}
                viewPly={viewPly}
                pliesTotal={plies.length}
                onAnalyse={analyseGame}
                vsBot={vsBot}
                playerColor={playerColor}
                botName={botName}
                className="px-1"
              />
            ) : null}
          </div>
        </section>

        {/* Side panel: move history on top, game controls underneath. */}
        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          <div className="panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
            <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
              <h2 className="text-sm font-semibold tracking-tight">Moves</h2>
              <div className="flex items-center gap-1">
                <span className="mr-1 font-mono text-xs tabular-nums text-dim">
                  {plies.length} ply
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 font-mono text-xs text-dim hover:text-foreground"
                  onClick={copyPgn}
                  disabled={plies.length === 0}
                  aria-label="Copy PGN"
                  title="Copy PGN of this game"
                >
                  <Copy className="size-3" aria-hidden="true" />
                  PGN
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 font-mono text-xs text-dim hover:text-foreground"
                  onClick={copyFen}
                  aria-label="Copy FEN"
                  title="Copy FEN of the position on screen"
                >
                  <Copy className="size-3" aria-hidden="true" />
                  FEN
                </Button>
              </div>
            </div>
            <MoveList className="min-h-40 flex-1 rounded-none border-0 bg-transparent" />
          </div>

          <GameControls
            className="panel rounded-xl p-3"
            onNewGame={handleNewGame}
            showTakeBack={showTakeBack}
            takeBackDisabled={!canTakeBack}
            onTakeBack={vsBot ? handleTakeBack : undefined}
            onResign={canResign ? () => setConfirmResign(true) : undefined}
            onNavigate={handleNavigate}
            onCopyPgn={copyPgn}
            bot={{
              vsBot,
              level: botLevelObj,
              playerColor,
              engineStatus: vsBot ? engineStatus : "ready",
              engineError,
              thinking: botThinking,
              hintActive: Boolean(activeHint),
              hintLoading,
              hintSan: activeHint?.san ?? null,
              onStart: handleStartBot,
              onStop: handleStopBot,
              onRetry: handleRetryEngine,
            }}
          />
        </aside>
      </div>

      <Dialog
        open={confirmNew}
        onOpenChange={(open) => {
          setConfirmNew(open);
          if (!open) setPendingBot(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {pendingBot || vsBot ? "Start a new bot game?" : "Start a new game?"}
            </DialogTitle>
            <DialogDescription>
              The current game has {plies.length} move{plies.length === 1 ? "" : "s"} and
              will be discarded.
              {pendingBot
                ? ` A new game against ${botDisplayName(pendingBot.level)} will start.`
                : vsBot
                  ? ` A new game against ${botDisplayName(botLevelObj)} will start.`
                  : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirmNew(false);
                setPendingBot(null);
              }}
            >
              Keep playing
            </Button>
            <Button
              type="button"
              onClick={() => {
                const config = pendingBot ?? undefined;
                startNewGame(config);
              }}
            >
              {pendingBot || vsBot ? "New bot game" : "New game"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmResign} onOpenChange={setConfirmResign}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Resign as {resignColor === "w" ? "White" : "Black"}?
            </DialogTitle>
            <DialogDescription>
              {vsBot
                ? `You resign as ${resignColor === "w" ? "White" : "Black"}, so ${botName} wins by resignation. The game ends immediately and you can analyse it right afterwards.`
                : `${resignColor === "w" ? "White" : "Black"} resigns, so ${resignColor === "w" ? "Black" : "White"} wins by resignation. The game ends immediately and you can analyse it right afterwards.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmResign(false)}
            >
              Keep playing
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmResign}
            >
              Resign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function StatusChip({
  status,
  turn,
  atFinalPly,
  vsBot,
  playerColor,
  botPhase,
}: {
  status: ReturnType<typeof getGameStatus>;
  turn: "w" | "b";
  atFinalPly: boolean;
  vsBot: boolean;
  playerColor: "w" | "b";
  botPhase?: "loading" | "error" | "thinking";
}) {
  if (atFinalPly && status.isGameOver) {
    const winnerColor: "w" | "b" | null =
      status.result === "1-0" ? "w" : status.result === "0-1" ? "b" : null;
    const label = vsBot
      ? winnerColor === null
        ? "Draw"
        : winnerColor === playerColor
          ? "You win"
          : "Bot wins"
      : winnerColor === "w"
        ? "White wins"
        : winnerColor === "b"
          ? "Black wins"
          : "Draw";
    return (
      <Badge
        variant="outline"
        className="gap-1.5 border-success/40 bg-success/10 font-medium text-success"
      >
        {label}
      </Badge>
    );
  }

  if (!atFinalPly) {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        Reviewing history
      </Badge>
    );
  }

  if (vsBot && botPhase === "loading") {
    return (
      <Badge variant="outline" className="gap-1.5 text-muted-foreground">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        Loading Stockfish…
      </Badge>
    );
  }

  if (vsBot && botPhase === "error") {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 border-destructive/40 bg-destructive/10 text-destructive"
      >
        Engine offline
      </Badge>
    );
  }

  if (vsBot && botPhase === "thinking") {
    return (
      <Badge variant="outline" className="gap-1.5 text-muted-foreground">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        Stockfish thinking…
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="gap-1.5 text-muted-foreground">
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${turn === "w" ? "bg-[#e6ebe2]" : "bg-[#20261f] ring-1 ring-border"}`}
      />
      {vsBot
        ? turn === playerColor
          ? "Your move"
          : `${turn === "w" ? "White" : "Black"} to move`
        : `${turn === "w" ? "White" : "Black"} to move`}
      {status.reason === "Check" ? (
        <span className="font-medium text-destructive">· Check</span>
      ) : null}
    </Badge>
  );
}

function GameStatusBanner({
  status,
  turn,
  atFinalPly,
  viewPly,
  pliesTotal,
  onAnalyse,
  vsBot,
  playerColor,
  botName,
  className,
}: {
  status: ReturnType<typeof getGameStatus>;
  turn: "w" | "b";
  atFinalPly: boolean;
  viewPly: number;
  pliesTotal: number;
  onAnalyse?: () => void;
  vsBot: boolean;
  playerColor: "w" | "b";
  botName: string;
  className?: string;
}) {
  if (atFinalPly && status.isGameOver) {
    const winnerColor: "w" | "b" | null =
      status.result === "1-0" ? "w" : status.result === "0-1" ? "b" : null;
    const winner = vsBot
      ? winnerColor === null
        ? "Draw"
        : winnerColor === playerColor
          ? "You win"
          : `${botName} wins`
      : winnerColor === "w"
        ? "White wins"
        : winnerColor === "b"
          ? "Black wins"
          : "Draw";

    return (
      <div
        role="status"
        className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground ${className ?? ""}`}
      >
        <p>
          <span className="font-medium text-foreground">{winner}</span>
          {" · "}
          {status.reason}
        </p>
        {onAnalyse ? (
          <Button
            type="button"
            size="sm"
            onClick={onAnalyse}
            className="gap-1.5"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            Analyse this game
          </Button>
        ) : null}
      </div>
    );
  }

  if (!atFinalPly) {
    return (
      <p role="status" className={`text-sm text-muted-foreground ${className ?? ""}`}>
        Viewing move {viewPly} of {pliesTotal} — jump to the latest position to
        resume play.
      </p>
    );
  }

  const toMove = vsBot
    ? turn === playerColor
      ? "Your move"
      : `${botName} is to move`
    : `${turn === "w" ? "White" : "Black"} to move`;

  return (
    <p role="status" className={`text-sm text-muted-foreground ${className ?? ""}`}>
      {toMove}
      {status.reason === "Check" ? (
        <span className="ml-1 font-medium text-destructive">— Check</span>
      ) : null}
    </p>
  );
}

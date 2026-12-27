"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Chess } from "chess.js";
import {
  Grid3x3,
  Swords,
  Volume2,
  VolumeX,
  FlipVertical2,
  Copy,
  Sparkles,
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
import { getMaterialSummary } from "@/lib/chess/material";
import { getGameStatus } from "@/lib/chess/game";
import { buildLocalPgn } from "@/lib/chess/localPgn";
import { analysisPgnHref } from "@/lib/analysis/links";
import { useSettings } from "@/stores/settings-store";
import { selectFen, useGame } from "@/stores/game-store";

/**
 * Play Chess: a local board with a height-aware layout. The board column is
 * sized by `.board-fit` (square, bounded by the viewport height and the
 * column width), so the whole playing surface fits a laptop screen without
 * scrolling while still spanning the column on mobile.
 */
export default function PlayPage() {
  const router = useRouter();
  const newGame = useGame((s) => s.newGame);
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const startFen = useGame((s) => s.startFen);
  const step = useGame((s) => s.step);
  const goTo = useGame((s) => s.goTo);
  const fen = useGame(selectFen);
  const orientation = useSettings((s) => s.boardOrientation);
  const showCoordinates = useSettings((s) => s.showCoordinates);
  const setShowCoordinates = useSettings((s) => s.setShowCoordinates);
  const moveSounds = useSettings((s) => s.moveSounds);
  const setMoveSounds = useSettings((s) => s.setMoveSounds);
  const toggleOrientation = useSettings((s) => s.toggleOrientation);

  const [confirmNew, setConfirmNew] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [resigned, setResigned] = useState<"w" | "b" | null>(null);

  // Starting a fresh game whenever the Play route mounts keeps revisits clean.
  useEffect(() => {
    newGame();
  }, [newGame]);

  // Keyboard shortcuts for the local board: F flips, ←/→ step through the
  // move history, Home/End jump to the start or the live position. Ignored
  // while typing in a field or when a modifier key is held.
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
          step(-1);
          break;
        case "ArrowRight":
          event.preventDefault();
          step(1);
          break;
        case "Home":
          event.preventDefault();
          goTo(0);
          break;
        case "End":
          event.preventDefault();
          goTo(plies.length);
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmNew, confirmResign, toggleOrientation, step, goTo, plies.length]);

  const position = useMemo(() => new Chess(fen), [fen]);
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
  // Mid-game the toolbar chip already says whose turn it is, so the line
  // under the board only appears for history review or a finished game —
  // and only then gives its height back to the board budget.
  const showStatusLine = !atFinalPly || status.isGameOver;

  const canResign = atFinalPly && plies.length > 0 && !status.isGameOver;

  // Build the PGN by replaying the recorded plies through chess.js so it is
  // real, valid PGN (headers and result included) — never assembled by string
  // guessing. This is also what the "Analyse this game" link carries.
  const pgn = useMemo(() => {
    if (plies.length === 0) return "";
    try {
      return buildLocalPgn(
        plies.map((ply) => ply.san),
        { startFen, result: status.result },
      );
    } catch {
      return "";
    }
  }, [plies, startFen, status.result]);

  const startNewGame = useCallback(() => {
    setResigned(null);
    newGame();
    toast.success("New game started");
  }, [newGame]);

  const handleNewGame = useCallback(() => {
    if (plies.length > 0) {
      setConfirmNew(true);
      return;
    }
    startNewGame();
  }, [plies.length, startNewGame]);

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

  const handleConfirmResign = useCallback(() => {
    setConfirmResign(false);
    if (status.isGameOver || plies.length === 0) return;
    setResigned(turn);
  }, [status.isGameOver, plies.length, turn]);

  // Copy the FEN of the position currently on screen (reviewing an earlier
  // plies copies that position, not the live one).
  const copyFen = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(fen);
      toast.success("FEN copied to clipboard");
    } catch {
      toast.error("Could not copy the FEN");
    }
  }, [fen]);

  const whiteBottom = orientation === "white";

  const whiteCard = (
    <PlayerCard
      name="White"
      color="w"
      active={atFinalPly && !status.isGameOver && turn === "w"}
      advantage={material.advantage > 0 ? material.display : undefined}
      captured={material.capturedByWhite}
    />
  );
  const blackCard = (
    <PlayerCard
      name="Black"
      color="b"
      active={atFinalPly && !status.isGameOver && turn === "b"}
      advantage={material.advantage < 0 ? `+${Math.abs(material.advantage)}` : undefined}
      captured={material.capturedByBlack}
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
          <Badge variant="outline" className="gap-1.5 text-muted-foreground">
            <Swords className="size-3.5" aria-hidden="true" />
            Local game
          </Badge>
          <StatusChip status={status} turn={turn} atFinalPly={atFinalPly} />
        </div>
        <div className="flex items-center gap-1.5">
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
              } as React.CSSProperties
            }
          >
            {whiteBottom ? blackCard : whiteCard}
            <ChessboardPanel allowMove={atFinalPly && !status.isGameOver} />
            {whiteBottom ? whiteCard : blackCard}
            {showStatusLine ? (
              <GameStatusBanner
                status={status}
                turn={turn}
                atFinalPly={atFinalPly}
                viewPly={viewPly}
                plies={plies.length}
                onAnalyse={analyseGame}
                className="px-1"
              />
            ) : null}
          </div>
        </section>

        {/* Side panel: move history on top, game controls underneath. */}
        {/* Capped (not fixed) so a short rail never forces the page to
            scroll: the board column sets the page height instead. */}
        <aside className="flex min-h-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-9.375rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface">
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
            onNewGame={handleNewGame}
            showTakeBack={canResign}
            onResign={canResign ? () => setConfirmResign(true) : undefined}
          />
        </aside>
      </div>

      <Dialog open={confirmNew} onOpenChange={setConfirmNew}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Start a new game?</DialogTitle>
            <DialogDescription>
              The current game has {plies.length} move{plies.length === 1 ? "" : "s"} and
              will be discarded.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmNew(false)}>
              Keep playing
            </Button>
            <Button
              type="button"
              onClick={() => {
                setConfirmNew(false);
                startNewGame();
              }}
            >
              New game
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmResign} onOpenChange={setConfirmResign}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Resign as {turn === "w" ? "White" : "Black"}?</DialogTitle>
            <DialogDescription>
              {turn === "w" ? "White" : "Black"} resigns, so{" "}
              {turn === "w" ? "Black" : "White"} wins by resignation. The game
              ends immediately and you can analyse it right afterwards.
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
}: {
  status: ReturnType<typeof getGameStatus>;
  turn: "w" | "b";
  atFinalPly: boolean;
}) {
  if (atFinalPly && status.isGameOver) {
    const label =
      status.result === "1-0"
        ? "White wins"
        : status.result === "0-1"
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

  return (
    <Badge variant="outline" className="gap-1.5 text-muted-foreground">
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${turn === "w" ? "bg-[#e6ebe2]" : "bg-[#20261f] ring-1 ring-border"}`}
      />
      {turn === "w" ? "White" : "Black"} to move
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
  plies,
  onAnalyse,
  className,
}: {
  status: ReturnType<typeof getGameStatus>;
  turn: "w" | "b";
  atFinalPly: boolean;
  viewPly: number;
  plies: number;
  onAnalyse?: () => void;
  className?: string;
}) {
  if (atFinalPly && status.isGameOver) {
    const winner =
      status.result === "1-0" ? "White wins" : status.result === "0-1" ? "Black wins" : "Draw";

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
        Viewing move {viewPly} of {plies} — jump to the latest position to resume play.
      </p>
    );
  }

  return (
    <p role="status" className={`text-sm text-muted-foreground ${className ?? ""}`}>
      {turn === "w" ? "White" : "Black"} to move
      {status.reason === "Check" ? (
        <span className="ml-1 font-medium text-destructive">— Check</span>
      ) : null}
    </p>
  );
}

"use client";

import { useCallback, useState } from "react";
import {
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  FlipVertical2,
  RotateCcw,
  Copy,
  Volume2,
  VolumeX,
  Plus,
  Flag,
} from "lucide-react";
import { Chess } from "chess.js";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useSettings } from "@/stores/settings-store";
import { useGame } from "@/stores/game-store";

export interface GameControlsProps {
  /** Shown as the primary action; defaults to "New game". */
  onNewGame?: () => void;
  /** Take back is only meaningful while actively playing. */
  showTakeBack?: boolean;
  /** When provided, shows a Resign action (local games only). */
  onResign?: () => void;
  /** Called before any history navigation, so analysis can drop a variation. */
  onNavigate?: () => void;
  className?: string;
}

function NavButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className="h-9 w-9"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function GameControls({
  onNewGame,
  showTakeBack = false,
  onResign,
  onNavigate,
  className,
}: GameControlsProps) {
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const goTo = useGame((s) => s.goTo);
  const step = useGame((s) => s.step);
  const takeBack = useGame((s) => s.takeBack);

  const orientation = useSettings((s) => s.boardOrientation);
  const toggleOrientation = useSettings((s) => s.toggleOrientation);
  const moveSounds = useSettings((s) => s.moveSounds);
  const setMoveSounds = useSettings((s) => s.setMoveSounds);

  const [copied, setCopied] = useState(false);

  const atStart = viewPly === 0;
  const atEnd = viewPly === plies.length;
  const navigate = useCallback(
    (action: () => void) => {
      onNavigate?.();
      action();
    },
    [onNavigate],
  );

  const copyPgn = useCallback(async () => {
    const chess = new Chess();
    try {
      for (const ply of plies) chess.move(ply.san);
      await navigator.clipboard.writeText(chess.pgn());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [plies]);

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {onNewGame ? (
        <Button type="button" onClick={onNewGame} size="sm" className="gap-1.5">
          <Plus className="size-3.5" />
          New game
        </Button>
      ) : null}

      {showTakeBack ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(takeBack)}
              disabled={viewPly === 0}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              Take back
            </Button>
          </TooltipTrigger>
          <TooltipContent>Remove the last move</TooltipContent>
        </Tooltip>
      ) : null}

      {onResign ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResign}
              disabled={viewPly === 0 || viewPly !== plies.length}
              className="gap-1.5"
            >
              <Flag className="size-3.5" />
              Resign
            </Button>
          </TooltipTrigger>
          <TooltipContent>Resign the current local game</TooltipContent>
        </Tooltip>
      ) : null}

      <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-1">
        <NavButton label="First position" onClick={() => navigate(() => goTo(0))} disabled={atStart}>
          <ChevronsLeft className="size-4" />
        </NavButton>
        <NavButton label="Previous move" onClick={() => navigate(() => step(-1))} disabled={atStart}>
          <ChevronLeft className="size-4" />
        </NavButton>
        <NavButton label="Next move" onClick={() => navigate(() => step(1))} disabled={atEnd}>
          <ChevronRight className="size-4" />
        </NavButton>
        <NavButton
          label="Latest position"
          onClick={() => navigate(() => goTo(plies.length))}
          disabled={atEnd}
        >
          <ChevronsRight className="size-4" />
        </NavButton>
      </div>

      <NavButton
        label={orientation === "white" ? "Flip to Black's view" : "Flip to White's view"}
        onClick={toggleOrientation}
      >
        <FlipVertical2 className="size-4" />
      </NavButton>

      <NavButton
        label={moveSounds ? "Mute move sounds" : "Enable move sounds"}
        onClick={() => setMoveSounds(!moveSounds)}
      >
        {moveSounds ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
      </NavButton>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={copyPgn}
            aria-label="Copy game as PGN"
            className="h-9 w-9"
            disabled={plies.length === 0}
          >
            <Copy className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied!" : "Copy PGN"}</TooltipContent>
      </Tooltip>
    </div>
  );
}

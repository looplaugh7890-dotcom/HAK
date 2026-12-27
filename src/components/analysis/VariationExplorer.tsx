"use client";

import {
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Loader2,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
} from "lucide-react";
import { formatEvalText } from "@/lib/analysis/coach";
import {
  formatVariationLine,
  type VariationEvalState,
  type VariationState,
} from "@/lib/analysis/variation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface VariationExplorerProps {
  variation: VariationState | null;
  basePly: number;
  /** FEN the variation starts from, when a game/position is loaded. */
  baseFen: string | null;
  /** FEN currently shown (base + viewed trial moves). */
  currentFen: string | null;
  /** False while a full-game run owns the engine. */
  canExplore: boolean;
  disabledReason?: string | null;
  evalState: VariationEvalState | null;
  evalDepthCap: number;
  onStep: (delta: number) => void;
  onGoTo: (viewIndex: number) => void;
  onDiscard: () => void;
  onPlayBest: () => void;
}

function plyLabel(ply: number): string {
  const moveNumber = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${moveNumber}.` : `${moveNumber}...`;
}

/**
 * Custom-move ("what if") explorer for the analysis board.
 *
 * The board is controlled by the workbench; this panel only renders the
 * variation line, its navigation and the real Stockfish evaluation of the
 * viewed variation position. Trial moves never change the analysed game.
 */
export function VariationExplorer({
  variation,
  basePly,
  baseFen,
  currentFen,
  canExplore,
  disabledReason,
  evalState,
  evalDepthCap,
  onStep,
  onGoTo,
  onDiscard,
  onPlayBest,
}: VariationExplorerProps) {
  const moves = variation?.moves ?? [];
  const viewIndex = variation?.viewIndex ?? 0;
  const evalMatches = Boolean(
    variation &&
      currentFen &&
      evalState &&
      evalState.fen === currentFen,
  );
  const searching = evalMatches && evalState?.status === "searching";
  const bestSan =
    evalMatches && evalState?.status === "done" ? evalState.bestSan ?? null : null;

  return (
    <Card className="shrink-0">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <GitBranch className="size-4 text-primary" aria-hidden="true" />
          Explore variations
          {variation ? (
            <span className="ml-auto rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
              trial line
            </span>
          ) : null}
        </CardTitle>
        <CardDescription>
          Drag a piece or click a move to test another idea. The analysed game
          is never changed.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {!canExplore ? (
          <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs leading-relaxed text-warning">
            {disabledReason ??
              "Custom moves are available once a game or position is loaded."}
          </p>
        ) : null}

        {!variation || !baseFen || !currentFen ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs leading-relaxed text-muted-foreground">
            {canExplore
              ? `No trial line yet. From the position after ${
                  basePly === 0 ? "the start" : `move ${plyLabel(basePly - 1)}`
                }, make any legal move on the board to branch off.`
              : "Load a game or position to explore variations."}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface-sunken p-1.5">
              <button
                type="button"
                onClick={() => onGoTo(0)}
                title={`Base position (game ply ${variation.basePly})`}
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-xs transition-colors",
                  viewIndex === 0
                    ? "bg-primary/20 text-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                Base
              </button>
              {moves.map((move, index) => {
                const ply = variation.basePly + index;
                const active = viewIndex === index + 1;
                return (
                  <button
                    key={`${index}-${move.san}`}
                    type="button"
                    onClick={() => onGoTo(index + 1)}
                    title={`${plyLabel(ply)} ${move.san}`}
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-xs transition-colors",
                      active
                        ? "bg-primary/20 text-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span className="text-dim">{plyLabel(ply)}</span> {move.san}
                  </button>
                );
              })}
            </div>

            <p
              className="truncate font-mono text-[11px] text-muted-foreground"
              title={formatVariationLine(variation.basePly, moves, 60)}
            >
              {formatVariationLine(variation.basePly, moves, 24)}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-7"
                onClick={() => onGoTo(0)}
                disabled={viewIndex === 0}
                aria-label="Jump to start of variation"
                title="Start of variation"
              >
                <SkipBack className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-7"
                onClick={() => onStep(-1)}
                disabled={viewIndex === 0}
                aria-label="Previous variation move"
                title="Previous variation move"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-7"
                onClick={() => onStep(1)}
                disabled={viewIndex >= moves.length}
                aria-label="Next variation move"
                title="Next variation move"
              >
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-7"
                onClick={() => onGoTo(moves.length)}
                disabled={viewIndex >= moves.length}
                aria-label="Jump to end of variation"
                title="End of variation"
              >
                <SkipForward className="size-3.5" aria-hidden="true" />
              </Button>
              <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                {viewIndex} / {moves.length}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDiscard}
                className="ml-auto h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Discard
              </Button>
            </div>

            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-sunken px-2.5 py-2">
              {!canExplore ? (
                <p className="text-xs text-muted-foreground">
                  {disabledReason ?? "The engine is busy."}
                </p>
              ) : searching ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                  <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                  Evaluating variation with Stockfish…
                </p>
              ) : evalMatches && evalState?.status === "error" ? (
                <p className="text-xs text-destructive">
                  Could not evaluate this variation: {evalState.error ?? "unknown engine error"}
                </p>
              ) : evalMatches && evalState?.status === "done" ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                    <span className="text-sm font-semibold text-foreground">
                      {formatEvalText(evalState.cp, evalState.mate)}
                    </span>
                    <span className="text-muted-foreground">
                      depth {evalState.depth ?? "–"}
                    </span>
                    {bestSan ? (
                      <span className="text-muted-foreground">
                        best <span className="text-foreground">{bestSan}</span>
                      </span>
                    ) : null}
                    <span className="text-[10px] text-dim">
                      cap {evalDepthCap}
                    </span>
                  </div>
                  {evalState.pv && evalState.pv.length > 0 ? (
                    <p
                      className="truncate font-mono text-xs text-muted-foreground"
                      title={evalState.pv.join(" ")}
                    >
                      <span className="text-dim">PV </span>
                      {evalState.pv.join(" ")}
                    </p>
                  ) : null}
                  {bestSan ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onPlayBest}
                      className="mt-0.5 self-start gap-1.5"
                    >
                      <Play className="size-3.5" aria-hidden="true" />
                      Play engine&apos;s choice: {bestSan}
                    </Button>
                  ) : null}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Waiting for the engine evaluation…
                </p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

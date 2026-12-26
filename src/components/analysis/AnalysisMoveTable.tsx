"use client";

import { useEffect, useMemo, useRef } from "react";
import { Swords } from "lucide-react";
import { CRITICAL_SWING_CP, type MoveClassification } from "@/lib/chess/classify";
import type { AnalysisRow } from "@/lib/analysis/rows";
import { ClassificationBadge } from "./ClassificationBadge";
import { cn } from "@/lib/utils";

export interface AnalysisMoveTableProps {
  /** SAN of every move in the game, used for plies not analysed yet. */
  sans: string[];
  /** Classified rows — fewer than `sans` while a run is still going. */
  rows: AnalysisRow[];
  /** Ply currently shown on the board (0 = start position). */
  selectedPly: number;
  onSelect: (ply: number) => void;
  /** True while the engine is still working, so pending rows read as pending. */
  analysing?: boolean;
  className?: string;
}

interface Cell {
  ply: number;
  san?: string;
  row?: AnalysisRow;
}

/**
 * The classified move table: one row per full move, each side showing the
 * move that was played, its classification and how much it cost.
 *
 * A ply the run has not reached yet is shown as the bare SAN with a tooltip
 * that says it has not been analysed — an unclassified move is never
 * presented as an ordinary one.
 */
export function AnalysisMoveTable({
  sans,
  rows,
  selectedPly,
  onSelect,
  analysing = false,
  className,
}: AnalysisMoveTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Keep the selected ply visible while stepping through the game.
  useEffect(() => {
    const node = containerRef.current?.querySelector<HTMLElement>("[data-active='true']");
    node?.scrollIntoView({ block: "nearest" });
  }, [selectedPly]);

  const moveCount = Math.ceil(sans.length / 2);
  const moveNumbers = Array.from({ length: moveCount }, (_, i) => i + 1);

  // Index the rows once: the table re-renders on every engine update, so a
  // linear scan per cell would make the run itself feel sluggish.
  const byPly = useMemo(() => {
    const map = new Map<number, AnalysisRow>();
    for (const row of rows) map.set(row.ply, row);
    return map;
  }, [rows]);

  const cellFor = (ply: number): Cell => {
    const row = byPly.get(ply);
    return { ply, san: row?.playedMove ?? sans[ply], row };
  };

  const analysed = rows.length;
  const total = sans.length;
  const progress = total > 0 ? Math.min(100, Math.round((analysed / total) * 100)) : 0;

  return (
    <div
      ref={containerRef}
      className={cn(
        "scrollbar-thin min-h-40 overflow-y-auto rounded-lg border border-border bg-surface",
        className,
      )}
      role="list"
      aria-label="Analysed moves"
    >
      {/* Sticky header: progress counter + column titles stay visible while
          stepping through long games. */}
      <div className="sticky top-0 z-10 border-b border-border bg-surface/95 backdrop-blur">
        <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5 pt-2">
          <span className="text-xs font-medium text-muted-foreground">
            Move list
          </span>
          <span
            className="font-mono text-xs tabular-nums text-muted-foreground"
            title="Plies graded by the engine out of all plies in the game"
          >
            {analysed} / {total} plies
          </span>
        </div>
        <div
          className="h-0.5 w-full bg-border"
          role="progressbar"
          aria-label="Analysis progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={analysed}
        >
          <div
            className={cn(
              "h-full bg-primary transition-[width] duration-300",
              analysing && "animate-pulse",
            )}
            style={{ width: `${progress}%` }}
          />
        </div>
        {total > 0 ? (
          <div className="grid grid-cols-[2.25rem_1fr_1fr] gap-1 px-1 py-1 text-xs font-medium uppercase tracking-wider text-muted-foreground/80">
            <span className="text-center">#</span>
            <span className="px-2">White</span>
            <span className="px-2">Black</span>
          </div>
        ) : null}
      </div>

      {total === 0 ? (
        <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1 px-4 text-center">
          <p className="text-sm text-muted-foreground">No moves to classify</p>
          <p className="text-xs text-muted-foreground/70">
            Classifications appear once a game has been analysed.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {moveNumbers.map((moveNumber) => {
            const whitePly = (moveNumber - 1) * 2;
            const blackPly = whitePly + 1;
            const inRow =
              selectedPly === whitePly + 1 || selectedPly === blackPly + 1;
            return (
              <div
                key={moveNumber}
                className={cn(
                  "grid grid-cols-[2.25rem_1fr_1fr] items-stretch gap-1 py-0.5",
                  inRow && "bg-primary/[0.06]",
                )}
              >
                <span
                  className={cn(
                    "flex items-center justify-center font-mono text-xs tabular-nums",
                    inRow
                      ? "font-medium text-foreground"
                      : "text-muted-foreground/70",
                  )}
                >
                  {moveNumber}.
                </span>
                <MoveCell
                  cell={cellFor(whitePly)}
                  side="White"
                  selectedPly={selectedPly}
                  onSelect={onSelect}
                  analysing={analysing}
                />
                <MoveCell
                  cell={cellFor(blackPly)}
                  side="Black"
                  selectedPly={selectedPly}
                  onSelect={onSelect}
                  analysing={analysing}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MoveCell({
  cell,
  side,
  selectedPly,
  onSelect,
  analysing,
}: {
  cell: Cell;
  side: "White" | "Black";
  selectedPly: number;
  onSelect: (ply: number) => void;
  analysing: boolean;
}) {
  // A ply beyond the move list (odd game length) does not exist at all.
  if (!cell.san) return <span className="opacity-0" aria-hidden="true">—</span>;

  const { row } = cell;
  const active = selectedPly === cell.ply + 1;
  const critical =
    row !== undefined && Math.abs(row.evalAfter - row.evalBefore) >= CRITICAL_SWING_CP;

  const title = row
    ? `${row.classification}: evaluation ${formatCp(row.evalBefore)} → ${formatCp(row.evalAfter)}${
        row.centipawnLoss > 0 ? `, lost ${row.centipawnLoss} cp` : ""
      }. Engine preferred ${row.bestMove}.`
    : analysing
      ? "Not analysed yet"
      : "This position has not been analysed";

  return (
    <button
      type="button"
      role="listitem"
      data-active={active}
      onClick={() => onSelect(cell.ply + 1)}
      title={title}
      aria-label={`${side} ${cell.san}${row ? `, ${row.classification}, evaluation ${formatEval(row)}` : ", not analysed yet"}`}
      className={cn(
        "flex w-full items-center gap-1.5 rounded px-2 py-1 text-left transition-colors",
        active
          ? "bg-primary/20 text-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      <span className="font-mono text-sm">{cell.san}</span>
      {critical ? (
        <span
          aria-label="Critical swing"
          title={`Evaluation moved by ${CRITICAL_SWING_CP} centipawns or more`}
          className="text-xs leading-none text-warning"
        >
          ◆
        </span>
      ) : null}
      {row ? (
        <ClassificationBadge compact classification={row.classification as MoveClassification} />
      ) : analysing ? (
        <span className="text-xs text-muted-foreground/60">…</span>
      ) : null}
      {row && row.centipawnLoss > 0 ? (
        <span
          className="ml-auto font-mono text-xs tabular-nums text-muted-foreground/80"
          title={`Lost ${row.centipawnLoss} centipawns`}
        >
          −{row.centipawnLoss}
        </span>
      ) : null}
      {row ? (
        <span
          className={cn(
            "font-mono text-xs tabular-nums",
            row.centipawnLoss > 0 ? "text-muted-foreground/70" : "ml-auto text-muted-foreground",
          )}
          title="Evaluation after this move (White's perspective)"
        >
          {formatEval(row)}
        </span>
      ) : null}
    </button>
  );
}

function formatCp(cp: number): string {
  const pawns = cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

/** Compact evaluation label after a move: mate-in-N, `#` (mate delivered) or pawns (White's view). */
function formatEval(row: AnalysisRow): string {
  if (row.evalAfterMate !== undefined) {
    if (row.evalAfterMate === 0) return "#";
    const n = Math.abs(row.evalAfterMate);
    return `${row.evalAfterMate > 0 ? "+" : "−"}M${n}`;
  }
  return formatCp(row.evalAfter);
}

/** Summary strip: how many of each label the run produced. */
export function ClassificationSummary({ rows }: { rows: AnalysisRow[] }) {
  const counts = new Map<MoveClassification, number>();
  for (const row of rows) {
    counts.set(row.classification, (counts.get(row.classification) ?? 0) + 1);
  }
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    return (
      <p className="text-xs text-muted-foreground/70">
        No classifications yet — start an analysis to fill this in.
      </p>
    );
  }

  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
      {entries.map(([label, count]) => (
        <li key={label} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ClassificationBadge compact classification={label} />
          <span className="font-mono tabular-nums">{count}</span>
        </li>
      ))}
      <li className="flex items-center gap-1.5 text-xs text-muted-foreground" title="Critical swings are plies where the evaluation moved by at least 150 centipawns.">
        <Swords className="size-3 text-warning" aria-hidden="true" />
        <span className="font-mono tabular-nums">
          {rows.filter((r) => Math.abs(r.evalAfter - r.evalBefore) >= CRITICAL_SWING_CP).length}
        </span>
      </li>
    </ul>
  );
}

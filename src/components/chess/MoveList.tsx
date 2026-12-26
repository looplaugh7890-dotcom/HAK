"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useGame } from "@/stores/game-store";

export interface MoveListProps {
  /**
   * Optional per-ply annotations supplied by the analysis engine. Keys are
   * 1-based ply indices. Absent entries render with no icon — we never invent
   * a classification for an un-analysed game.
   */
  annotations?: Record<number, { label: string; symbol: string; title: string }>;
  className?: string;
  /**
   * Copy for the empty state. Defaults to the live-play wording; replay of a
   * stored game passes its own so the hint never tells you to "make a move".
   */
  emptyText?: { title: string; hint: string };
}

/** Group a flat ply list into `[moveNumber, whitePly, blackPly]` rows. */
function buildRows(plies: Array<{ san: string }>) {
  const rows: Array<{ moveNumber: number; white?: number; black?: number }> = [];
  plies.forEach((ply, i) => {
    const moveNumber = Math.floor(i / 2) + 1;
    let row = rows[moveNumber - 1];
    if (!row) {
      row = { moveNumber };
      rows[moveNumber - 1] = row;
    }
    if (i % 2 === 0) row.white = i;
    else row.black = i;
  });
  return rows;
}

export function MoveList({ annotations, className, emptyText }: MoveListProps) {
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const goTo = useGame((s) => s.goTo);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = buildRows(plies);

  // Keep the active ply visible while stepping through a game.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>("[data-active='true']");
    node?.scrollIntoView({ block: "nearest" });
  }, [viewPly]);

  if (plies.length === 0) {
    return (
      <div
        className={cn(
          "flex h-full min-h-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border px-4 text-center",
          className,
        )}
      >
        <p className="text-sm text-muted-foreground">{emptyText?.title ?? "No moves yet"}</p>
        <p className="text-xs text-muted-foreground/70">
          {emptyText?.hint ?? "Make a move on the board to start the game record."}
        </p>
      </div>
    );
  }

  const cellFor = (index: number | undefined, side: "w" | "b") => {
    if (index === undefined) return <span className="opacity-0">—</span>;
    const annotation = annotations?.[index + 1];
    const active = viewPly === index + 1;

    return (
      <button
        type="button"
        data-active={active}
        onClick={() => goTo(index + 1)}
        className={cn(
          "flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-sm transition-colors",
          active
            ? "bg-primary/20 text-foreground"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
        aria-current={active}
      >
        <span className="font-mono tabular-nums">{plies[index].san}</span>
        {annotation ? (
          <span
            title={annotation.title}
            className="ml-auto text-[11px] leading-none"
            aria-label={annotation.label}
          >
            {annotation.symbol}
          </span>
        ) : null}
        <span className="sr-only">
          {side === "w" ? "White" : "Black"} move {index + 1}
        </span>
      </button>
    );
  };

  return (
    <div
      ref={listRef}
      className={cn(
        "scrollbar-thin h-full min-h-0 overflow-y-auto rounded-lg border border-border bg-surface",
        className,
      )}
      role="list"
      aria-label="Move list"
    >
      <div className="divide-y divide-border/60">
        {rows.map((row) => (
          <div
            key={row.moveNumber}
            className="grid grid-cols-[2.5rem_1fr_1fr] items-stretch gap-1 py-0.5"
          >
            <span className="flex items-center justify-center font-mono text-xs text-muted-foreground/70">
              {row.moveNumber}.
            </span>
            {cellFor(row.white, "w")}
            {cellFor(row.black, "b")}
          </div>
        ))}
      </div>
    </div>
  );
}

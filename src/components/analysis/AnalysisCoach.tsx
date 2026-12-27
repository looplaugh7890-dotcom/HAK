"use client";

import { GraduationCap, Lightbulb, Play } from "lucide-react";
import type { AnalysisRow } from "@/lib/analysis/rows";
import { coachForMove } from "@/lib/analysis/coach";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ClassificationBadge } from "./ClassificationBadge";

export interface AnalysisCoachProps {
  /** Classified row for the move currently shown on the board. */
  row: AnalysisRow | null;
  openingName?: string;
  /** Shown when there is no row to explain. */
  emptyMessage?: string;
  /** Try the engine's preferred move as a variation from the position before it. */
  onPlayBest?: () => void;
  canPlayBest?: boolean;
}

/**
 * Plain-language coaching for the selected move.
 *
 * Every sentence comes from `coachForMove`, which reads only the real
 * `AnalysisRow` fields (evaluations, played/best move, centipawn loss, MultiPV
 * margin, measured sacrifice, depth and PV). No tactic is ever invented.
 */
export function AnalysisCoach({
  row,
  openingName,
  emptyMessage,
  onPlayBest,
  canPlayBest = false,
}: AnalysisCoachProps) {
  const insight = row ? coachForMove(row, { openingName }) : null;

  return (
    <Card className="shrink-0">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <GraduationCap className="size-4 text-primary" aria-hidden="true" />
          Coach
        </CardTitle>
        <CardDescription>
          What the numbers say about the move on the board.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!row || !insight ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs leading-relaxed text-muted-foreground">
            {emptyMessage ??
              "Select an analysed move in the move list to see why it received its grade."}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <ClassificationBadge
                classification={row.classification}
                showLabel
              />
              <span className="font-mono text-xs font-medium text-foreground">
                {insight.moveLabel}
              </span>
              <span className="ml-auto text-xs font-medium text-muted-foreground">
                {insight.headline}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-foreground/90">
              {insight.summary}
            </p>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-border bg-surface-sunken p-2.5">
              {insight.points.map((point) => (
                <div key={point.label} className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {point.label}
                  </dt>
                  <dd className="truncate font-mono text-xs tabular-nums text-foreground" title={point.value}>
                    {point.value}
                  </dd>
                </div>
              ))}
            </dl>

            {insight.tip ? (
              <p className="flex gap-2 rounded-lg border border-info/30 bg-info/5 p-2.5 text-xs leading-relaxed text-muted-foreground">
                <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden="true" />
                <span>{insight.tip}</span>
              </p>
            ) : null}

            {onPlayBest && canPlayBest ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onPlayBest}
                className="self-start gap-1.5"
              >
                <Play className="size-3.5" aria-hidden="true" />
                Try {row.bestMove} instead
              </Button>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

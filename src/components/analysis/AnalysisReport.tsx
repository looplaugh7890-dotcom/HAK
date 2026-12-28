"use client";

import { Crosshair, Sparkles } from "lucide-react";
import {
  CLASSIFICATION_VERSION,
  type MoveClassification,
} from "@/lib/chess/classify";
import type { AnalysisRow } from "@/lib/analysis/rows";
import {
  buildClassificationReport,
  type ClassificationBreakdownRow,
} from "@/lib/analysis/report";
import { CLASSIFICATION_META, ClassificationBadge } from "./ClassificationBadge";
import { cn } from "@/lib/utils";

/** Short glyphs used in the report table (badge symbols, with fallbacks). */
const REPORT_GLYPH: Record<MoveClassification, string> = {
  brilliant: "!!",
  great: "!",
  best: "★",
  excellent: "✓",
  good: "✓",
  book: "B",
  forced: "→",
  inaccuracy: "?!",
  mistake: "?",
  blunder: "??",
};

export interface AnalysisReportProps {
  rows: AnalysisRow[];
  whiteAccuracy: number;
  blackAccuracy: number;
  /** Whether each side had at least one judged move (avoids a fake 0.0%). */
  judgedSides: { white: boolean; black: boolean };
  whiteName?: string;
  blackName?: string;
  result?: string | null;
  opening?: { eco?: string; name?: string };
  engine?: string | null;
  depth?: number | null;
  partial?: boolean;
  /** True when the source is one FEN position rather than a full game. */
  positionOnly?: boolean;
  classificationVersion?: number;
  criticalPositions: Array<{ ply: number; swing: number }>;
  sans: string[];
  rowByPly: Map<number, AnalysisRow>;
  onSelectPly: (ply: number) => void;
}

/**
 * The formatted end-of-analysis report: accuracy cards, every classification
 * count split by White / Black / Total, and the game's turning points.
 *
 * Every number is a direct tally of the real `AnalysisRow[]` — zero rows are
 * shown explicitly so the table always sums to the number of graded moves.
 */
export function AnalysisReport({
  rows,
  whiteAccuracy,
  blackAccuracy,
  judgedSides,
  whiteName,
  blackName,
  result,
  opening,
  engine,
  depth,
  partial = false,
  positionOnly = false,
  classificationVersion,
  criticalPositions,
  sans,
  rowByPly,
  onSelectPly,
}: AnalysisReportProps) {
  const report = buildClassificationReport(rows);
  const criticalMoments = criticalPositions.slice(0, 5);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        {/* ------------------------ overview (left) -------------------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          {/* accuracy cards */}
          <div className="grid grid-cols-2 gap-2">
            <AccuracyCard
              label="White"
              name={whiteName}
              accuracy={whiteAccuracy}
              judged={judgedSides.white}
              tone="white"
            />
            <AccuracyCard
              label="Black"
              name={blackName}
              accuracy={blackAccuracy}
              judged={judgedSides.black}
              tone="black"
            />
          </div>

          {/* meta / facts */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            {result ? (
              <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                {result}
              </span>
            ) : null}
            {opening?.name ? (
              <span className="truncate">
                {opening.eco ? `${opening.eco} · ` : ""}
                {opening.name}
              </span>
            ) : (
              <span>Opening not identified</span>
            )}
            {depth != null ? <span className="font-mono">· depth {depth}</span> : null}
            {engine ? <span className="truncate font-mono">· {engine}</span> : null}
          </div>

          {/* summary stat tiles */}
          <div className="grid grid-cols-3 gap-1.5">
            <StatTile
              label="Moves graded"
              value={String(report.totalMoves)}
              sub={`${report.whiteMoves}W · ${report.blackMoves}B`}
            />
            <StatTile
              label="Critical"
              value={String(report.criticalCount)}
              sub="≥ 1.50 swing"
              icon={<Crosshair className="size-3 text-warning" aria-hidden="true" />}
            />
            <StatTile
              label="Biggest swing"
              value={
                report.biggestSwing
                  ? `${report.biggestSwing.swingCp > 0 ? "+" : ""}${(report.biggestSwing.swingCp / 100).toFixed(2)}`
                  : "–"
              }
              sub={
                report.biggestSwing && sans[report.biggestSwing.ply]
                  ? `${Math.floor(report.biggestSwing.ply / 2) + 1}${
                      report.biggestSwing.ply % 2 === 0 ? "." : "…"
                    } ${sans[report.biggestSwing.ply]}`
                  : "no rows yet"
              }
              onClick={
                report.biggestSwing
                  ? () => onSelectPly(report.biggestSwing!.ply + 1)
                  : undefined
              }
            />
          </div>

          {typeof classificationVersion === "number" &&
          classificationVersion < CLASSIFICATION_VERSION ? (
            <p className="rounded-md border border-info/40 bg-info/10 px-2.5 py-1.5 text-xs text-info">
              Saved with classification rules v{classificationVersion} — the
              current rules are v{CLASSIFICATION_VERSION}. Re-run the analysis to
              re-grade these moves.
            </p>
          ) : null}

          {partial ? (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-xs text-warning">
              Partial run: only the positions actually searched are counted.
            </p>
          ) : null}
        </div>

        {/* --------------------- breakdown (right) --------------------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="overflow-hidden rounded-lg border border-border bg-surface-sunken">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium">
                    Move grade
                  </th>
                  <th scope="col" className="w-11 px-1 py-1.5 text-center font-medium">
                    White
                  </th>
                  <th scope="col" className="w-11 px-1 py-1.5 text-center font-medium">
                    Black
                  </th>
                  <th scope="col" className="w-12 px-2 py-1.5 text-right font-medium">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <ReportRow
                    key={row.classification}
                    row={row}
                    muted={row.total === 0}
                  />
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-surface text-xs font-medium text-foreground">
                  <th scope="row" className="px-2.5 py-1.5 text-left">
                    Total moves
                  </th>
                  <td className="px-1 py-1.5 text-center font-mono tabular-nums">
                    {report.whiteMoves}
                  </td>
                  <td className="px-1 py-1.5 text-center font-mono tabular-nums">
                    {report.blackMoves}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                    {report.totalMoves}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {report.totalMoves === 0 ? (
            <p className="text-xs text-muted-foreground/80">
              {positionOnly
                ? "A single position has no played moves to grade — the evaluation, best move and line above still describe it."
                : "Counts appear here as soon as the first move is graded."}
            </p>
          ) : null}

          {/* turning points */}
          {criticalMoments.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                <Sparkles className="size-3 text-warning" aria-hidden="true" />
                Turning points
                <span className="font-mono tabular-nums text-dim">
                  {criticalPositions.length}
                </span>
              </p>
              <ul className="flex flex-col gap-0.5">
                {criticalMoments.map((moment) => {
                  const row = rowByPly.get(moment.ply);
                  return (
                    <li key={moment.ply}>
                      <button
                        type="button"
                        onClick={() => onSelectPly(moment.ply + 1)}
                        title={`Evaluation moved ${(moment.swing / 100).toFixed(2)} pawns for ${moment.swing > 0 ? "White" : "Black"}`}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-accent"
                      >
                        <span className="w-10 shrink-0 font-mono text-muted-foreground">
                          {Math.floor(moment.ply / 2) + 1}
                          {moment.ply % 2 === 0 ? "." : "…"}
                        </span>
                        <span className="font-mono font-medium text-foreground">
                          {sans[moment.ply] ?? `ply ${moment.ply}`}
                        </span>
                        {row ? (
                          <ClassificationBadge
                            compact
                            classification={row.classification}
                          />
                        ) : null}
                        <span className="ml-auto font-mono tabular-nums text-muted-foreground">
                          {moment.swing > 0 ? "+" : ""}
                          {(moment.swing / 100).toFixed(2)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {criticalPositions.length > criticalMoments.length ? (
                <p className="px-2 text-[11px] text-dim">
                  …and {criticalPositions.length - criticalMoments.length} more
                  highlighted in the move list.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AccuracyCard({
  label,
  name,
  accuracy,
  judged,
  tone,
}: {
  label: string;
  name?: string;
  accuracy: number;
  judged: boolean;
  tone: "white" | "black";
}) {
  const pct = judged ? Math.max(0, Math.min(100, accuracy)) : 0;
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-surface-raised p-2.5">
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            "size-2.5 shrink-0 rounded-full border",
            tone === "white"
              ? "border-border bg-[#e9edf0]"
              : "border-border bg-[#20261f]",
          )}
        />
        <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
      </div>
      {name ? (
        <p className="mt-0.5 truncate text-xs font-medium text-foreground" title={name}>
          {name}
        </p>
      ) : null}
      <p className="mt-1 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
        {judged ? accuracy.toFixed(1) : "–"}
        <span className="ml-0.5 text-xs font-normal text-muted-foreground">%</span>
      </p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">accuracy</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            tone === "white" ? "bg-primary" : "bg-info",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  sub,
  icon,
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  icon?: React.ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 font-mono text-lg font-semibold leading-none tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 truncate text-[10px] text-muted-foreground" title={sub}>
        {sub}
      </p>
    </>
  );
  const className =
    "rounded-lg border border-border bg-surface-sunken p-2 text-left";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(className, "transition-colors hover:border-primary/40 hover:bg-accent")}
    >
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

function ReportRow({
  row,
  muted,
}: {
  row: ClassificationBreakdownRow;
  muted: boolean;
}) {
  const meta = CLASSIFICATION_META[row.classification];
  return (
    <tr
      className={cn(
        "border-b border-border/40 last:border-0",
        muted && "opacity-45",
      )}
    >
      <th scope="row" className="px-2.5 py-1 text-left font-normal">
        <span className="flex items-center gap-2">
          <span
            title={meta.hint}
            className={cn(
              "inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded border px-1 text-[10px] font-bold leading-none",
              meta.className,
            )}
          >
            {REPORT_GLYPH[row.classification]}
          </span>
          <span className="text-xs font-medium text-foreground">
            {meta.label}
          </span>
        </span>
      </th>
      <td className="px-1 py-1 text-center font-mono text-xs tabular-nums text-muted-foreground">
        {row.white}
      </td>
      <td className="px-1 py-1 text-center font-mono text-xs tabular-nums text-muted-foreground">
        {row.black}
      </td>
      <td className="px-2 py-1 text-right font-mono text-xs font-medium tabular-nums text-foreground">
        {row.total}
      </td>
    </tr>
  );
}

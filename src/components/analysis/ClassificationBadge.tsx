"use client";

import type { MoveClassification } from "@/lib/chess/classify";
import { cn } from "@/lib/utils";

/**
 * How each classification reads on screen.
 *
 * Symbols follow ordinary chess annotation (`??`, `?!`, `!`, `!!`) so they
 * are recognisable without a legend, and every badge carries its full label
 * as a tooltip and screen-reader text. Colours come from the design tokens
 * (`--info`, `--success`, `--primary`, …) so light and dark themes stay
 * coherent — no hardcoded hexes. Brilliant and Great are only ever granted
 * with real MultiPV evidence; see `docs/CLASSIFICATION.md`.
 */
export interface ClassificationMeta {
  label: string;
  symbol: string;
  hint: string;
  /** Text, background and border colour as one Tailwind class list (report/tables). */
  className: string;
  /**
   * Opaque, high-contrast colours for the pointer pinned to a board square.
   * The translucent report tokens wash out over busy pieces and light squares,
   * so the on-board badge uses solid dark fills with bright text instead.
   */
  boardClassName: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    label: "Brilliant",
    symbol: "!!",
    hint: "The engine's uniquely best move backed by a real, sound material sacrifice.",
    className: "border-info/40 bg-info/10 text-info",
    boardClassName: "border-sky-400 bg-sky-950 text-sky-100",
  },
  great: {
    label: "Great",
    symbol: "!",
    hint: "A uniquely best find: a smaller sacrifice or a rescue from a worse position.",
    className: "border-success/40 bg-success/10 text-success",
    boardClassName: "border-emerald-400 bg-emerald-950 text-emerald-100",
  },
  best: {
    label: "Best",
    symbol: "★",
    hint: "The engine's first choice in this position.",
    className: "border-primary/40 bg-primary/10 text-primary",
    boardClassName: "border-lime-400 bg-lime-950 text-lime-100",
  },
  excellent: {
    label: "Excellent",
    symbol: "!",
    hint: "Gives away at most 2 win-probability points — essentially as good as best.",
    className: "border-accent-2/40 bg-accent-2/10 text-accent-2",
    boardClassName: "border-teal-400 bg-teal-950 text-teal-100",
  },
  good: {
    label: "Good",
    symbol: "",
    hint: "Gives away at most 5 win-probability points — a solid, playable move.",
    className: "border-border bg-muted/50 text-muted-foreground",
    boardClassName: "border-slate-400 bg-slate-900 text-slate-100",
  },
  book: {
    label: "Book",
    symbol: "",
    hint: "Follows the identified opening's curated move sequence.",
    className: "border-book/40 bg-book/10 text-book",
    boardClassName: "border-violet-400 bg-violet-950 text-violet-100",
  },
  forced: {
    label: "Forced",
    symbol: "",
    hint: "The only legal move in the position — nothing to choose.",
    className: "border-border bg-muted/50 text-dim",
    boardClassName: "border-zinc-400 bg-zinc-900 text-zinc-100",
  },
  inaccuracy: {
    label: "Inaccuracy",
    symbol: "?!",
    hint: "Gives away 5–10 win-probability points.",
    className: "border-warning/40 bg-warning/10 text-warning",
    boardClassName: "border-amber-400 bg-amber-950 text-amber-100",
  },
  mistake: {
    label: "Mistake",
    symbol: "?",
    hint: "Gives away 10–20 win-probability points.",
    className: "border-destructive/35 bg-destructive/10 text-destructive/90",
    boardClassName: "border-orange-400 bg-orange-950 text-orange-100",
  },
  blunder: {
    label: "Blunder",
    symbol: "??",
    hint: "Gives away more than 20 win-probability points — a decisive error.",
    className: "border-destructive/60 bg-destructive/20 text-destructive",
    boardClassName: "border-rose-400 bg-rose-950 text-rose-100",
  },
};

export interface ClassificationBadgeProps {
  classification: MoveClassification;
  /** Render the label text next to the symbol (used in summaries). */
  showLabel?: boolean;
  /** Tighter padding for dense move tables — symbol only. */
  compact?: boolean;
  className?: string;
}

/**
 * A compact badge for one move classification.
 *
 * The symbol is always present; the full label is available as a tooltip
 * and to screen readers, so the badge stays small in dense move tables
 * without ever being ambiguous.
 */
export function ClassificationBadge({
  classification,
  showLabel = false,
  compact = false,
  className,
}: ClassificationBadgeProps) {
  const meta = CLASSIFICATION_META[classification];
  return (
    <span
      title={meta.hint}
      aria-label={`${meta.label}: ${meta.hint}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded border font-medium leading-none",
        compact ? "px-1 py-0.5 text-xs" : "px-1.5 py-0.5 text-xs",
        meta.className,
        className,
      )}
    >
      {meta.symbol && <span className="font-semibold">{meta.symbol}</span>}
      {(showLabel || !meta.symbol) && <span>{meta.label}</span>}
    </span>
  );
}

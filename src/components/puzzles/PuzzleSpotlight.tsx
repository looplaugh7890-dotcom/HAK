import Link from "next/link";
import { ArrowRight, Puzzle, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PUZZLES } from "@/lib/puzzles/data";
import { DIFFICULTY_BANDS, DIFFICULTY_ORDER, ratingRangeLabel } from "@/lib/puzzles/logic";
import { cn } from "@/lib/utils";

const DOT_TONE: Record<string, string> = {
  easy: "bg-success",
  medium: "bg-warning",
  hard: "bg-destructive",
};

/**
 * Dashboard entry point for puzzle training. Counts come straight from the
 * shipped puzzle set; there are no simulated or per-user numbers here.
 */
export function PuzzleSpotlight() {
  const counts = DIFFICULTY_ORDER.map((key) => ({
    key,
    band: DIFFICULTY_BANDS[key],
    total: PUZZLES.filter((puzzle) => puzzle.difficulty === key).length,
  }));

  return (
    <section aria-label="Puzzle training" className="mb-8">
      <div className="panel relative overflow-hidden rounded-3xl p-5 lg:p-7">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-primary/[0.08] blur-3xl"
        />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
          <div>
            <Badge
              variant="outline"
              className="gap-1.5 border-primary/30 bg-primary/10 text-primary"
            >
              <Sparkles className="size-3" aria-hidden="true" />
              Puzzle training
            </Badge>
            <h2 className="mt-3 text-balance text-2xl font-semibold tracking-[-0.025em] lg:text-[1.75rem]">
              Sharpen your calculation.
            </h2>
            <p className="mt-2 max-w-lg text-pretty text-sm leading-relaxed text-muted-foreground">
              {PUZZLES.length} engine-checked mate puzzles across three rating
              bands. Every position is legal and every line is forced — find
              the mate, or reveal the idea and try again.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button asChild size="lg">
                <Link href="/puzzles">
                  <Puzzle className="size-4" aria-hidden="true" />
                  Train puzzles
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              <span className="text-xs text-muted-foreground">
                Progress is tracked in this browser.
              </span>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            {counts.map(({ key, band, total }) => (
              <Link
                key={key}
                href="/puzzles"
                className="group flex flex-col rounded-xl border border-border/80 bg-surface-sunken/70 p-3.5 transition-colors hover:border-primary/45 hover:bg-secondary/45"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight text-foreground">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 rounded-full",
                        DOT_TONE[key] ?? "bg-primary",
                      )}
                    />
                    {band.label}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-dim">
                    {total} puzzles
                  </span>
                </span>
                <span className="mt-2.5 font-mono text-xl font-semibold leading-none tabular-nums text-foreground">
                  {ratingRangeLabel(key)}
                </span>
                <span className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                  {band.blurb}
                </span>
                <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-primary opacity-80 transition-opacity group-hover:opacity-100">
                  Start
                  <ArrowRight
                    className="size-3 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

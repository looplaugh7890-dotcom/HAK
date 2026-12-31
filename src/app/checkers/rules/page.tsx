import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CircleDot,
  Crown,
  Play,
  Route,
  Shield,
  Sparkles,
  Target,
} from "lucide-react";
import { CheckersBoard } from "@/components/checkers/CheckersBoard";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { createCheckersGame } from "@/lib/checkers/engine";
import type { CheckersColor } from "@/lib/checkers/types";

export const metadata: Metadata = {
  title: "Checkers · Rules",
  description:
    "The complete house rules for HAK Checkers (English draughts): movement, mandatory captures, multi-jumps, kings, promotion and draws.",
};

const RULES: Array<{
  title: string;
  icon: typeof Target;
  body: string[];
}> = [
  {
    title: "Objective & setup",
    icon: Crown,
    body: [
      "Checkers is played on the 32 dark squares of an 8×8 board. Each side starts with 12 pieces: Red fills the three rows nearest Red (rows 5–7), Black fills the three rows nearest Black (rows 0–2).",
      "Red moves first. Win by capturing every opposing piece or by leaving your opponent with no legal move. A player may also resign a live game.",
    ],
  },
  {
    title: "Moving",
    icon: Route,
    body: [
      "A man moves one square diagonally forward — Red upward toward row 0, Black downward toward row 7. Men may never move backward.",
      "Only dark squares (where row + column is odd) are playable. If you have a legal move you must play one; a turn cannot be passed.",
    ],
  },
  {
    title: "Captures are mandatory",
    icon: Target,
    body: [
      "A capture is a jump over an adjacent enemy piece onto the empty square directly beyond it, along the same diagonal. Men capture forwards and backwards.",
      "If any capture is available, you must take one — a quiet move is not legal while a jump exists. If several captures exist you may choose any of them.",
    ],
  },
  {
    title: "Chained multi-jumps",
    icon: Sparkles,
    body: [
      "If the piece that just jumped can jump again from its landing square, it must continue jumping. The chain continues until no further jump is available for that piece.",
      "The turn does not end and the opponent does not move until the chain is finished. Captured pieces are removed as the chain progresses and are never jumped twice.",
    ],
  },
  {
    title: "Kings & promotion",
    icon: Crown,
    body: [
      "A man that reaches the far row (row 0 for Red, row 7 for Black) is crowned a king immediately. Promotion ends the turn and any chain at once — the new king does not jump again in the same turn.",
      "A king moves and captures one square diagonally in any direction. Kings are marked with a crown on the board and in the seat cards.",
    ],
  },
  {
    title: "Draws",
    icon: Shield,
    body: [
      "Forty-move rule: if both players make 40 consecutive moves (80 half-moves) without a capture or a man moving, the game is drawn. Quiet king moves count toward this limit; a man move or any capture resets it.",
      "Threefold repetition: if the same position with the same side to move appears for the third time, the game is drawn. Drawn games are recorded as draws and never as a win or a loss.",
    ],
  },
];

const LEGEND: Array<{ color: CheckersColor; label: string; text: string }> = [
  {
    color: "red",
    label: "Red",
    text: "Bottom three rows, moves up the board, and moves first.",
  },
  {
    color: "black",
    label: "Black",
    text: "Top three rows, moves down the board, and moves second.",
  },
];

export default function CheckersRulesPage() {
  const demoState = createCheckersGame();

  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="Checkers rules"
        description="English draughts, exactly as the table enforces it — no house-rule guesswork."
        badge={
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
          >
            <BookOpen className="size-3" aria-hidden="true" />
            House rules
          </Badge>
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/checkers">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Checkers home
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-1.5">
              <Link href="/checkers/play">
                <Play className="size-3.5" aria-hidden="true" />
                Play now
              </Link>
            </Button>
          </>
        }
        className="mb-6"
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {RULES.map((rule, index) => {
            const Icon = rule.icon;
            return (
              <section
                key={rule.title}
                className="panel rounded-2xl p-5"
                aria-label={rule.title}
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                      Step {index + 1}
                    </p>
                    <h2 className="mt-0.5 text-base font-semibold tracking-tight text-foreground">
                      {rule.title}
                    </h2>
                  </div>
                </div>
                <div className="mt-3 space-y-2 sm:pl-12">
                  {rule.body.map((paragraph) => (
                    <p
                      key={paragraph}
                      className="text-sm leading-relaxed text-muted-foreground"
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            );
          })}

          <section className="panel rounded-2xl p-5" aria-label="Board key">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <CircleDot className="size-4 text-primary" aria-hidden="true" />
              Board key
            </h2>
            <ul className="mt-3 grid gap-2">
              {LEGEND.map((entry) => (
                <li
                  key={entry.color}
                  className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5"
                  data-checkers-color={entry.color}
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-white/70 bg-[var(--checkers-fill)] shadow-[0_2px_8px_-2px_var(--checkers-deep)]"
                  />
                  <span className="text-sm leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {entry.label}:
                    </span>{" "}
                    {entry.text}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Legal sources
                </span>{" "}
                — on your turn, every piece that can move glows with a dashed
                ring, and the squares it can move to are marked.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Capture targets
                </span>{" "}
                — landing squares for jumps use a distinct warning-coloured
                mark so a forced capture is never mistaken for a quiet move.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                <span className="font-semibold text-foreground">
                  Last move &amp; kings
                </span>{" "}
                — the most recent move is tinted on the board, captured squares
                fade to a marker, and kings carry a crown. Every legal move is
                also listed as a button in the turn card for keyboard and
                screen-reader play.
              </p>
            </div>
          </section>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:self-start">
          <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
            <div className="panel rounded-2xl p-4">
              <CheckersBoard state={demoState} decorative />
              <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
                The starting position: Red fills the bottom three rows and
                moves first, Black fills the top three rows.
              </p>
            </div>
            <div className="panel rounded-2xl p-4">
              <h2 className="text-sm font-semibold tracking-tight">
                Ready to jump?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                The local table works offline with bots or pass-and-play. Live
                rooms add friends, chat and voice.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm" className="gap-1.5">
                  <Link href="/checkers/play">
                    <Play className="size-3.5" aria-hidden="true" />
                    Local table
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="gap-1.5">
                  <Link href="/checkers/multiplayer">Multiplayer</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </PageContainer>
  );
}

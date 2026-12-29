import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CircleDot,
  Crown,
  Dices,
  Play,
  Shield,
  Sparkles,
  Target,
} from "lucide-react";
import { LudoBoard } from "@/components/ludo/LudoBoard";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { createLudoGame } from "@/lib/ludo/engine";
import type { LudoColor, LudoPlayer } from "@/lib/ludo/types";

export const metadata: Metadata = {
  title: "Ludo · Rules",
  description:
    "The complete house rules for HAK Ludo: leaving the yard, movement, captures, safe squares, home lanes, extra rolls and three sixes.",
};

const RULES: Array<{
  title: string;
  icon: typeof Target;
  body: string[];
}> = [
  {
    title: "Objective",
    icon: Crown,
    body: [
      "Each player starts with four tokens in their coloured yard. Be the first to bring all four tokens around the board and into your home triangle to win.",
      "Games support 2, 3 or 4 players. With two players, Red and Yellow take the diagonal corners so both race the same distance.",
    ],
  },
  {
    title: "Leaving the yard",
    icon: Play,
    body: [
      "You need to roll a 6 to bring a token out. It lands on your coloured start square and you may move again with the same 6.",
      "If you roll a 6 and have no legal move — every token is already home, or moving would overshoot — you keep the turn and roll again (unless it is your third consecutive 6).",
    ],
  },
  {
    title: "Moving",
    icon: Dices,
    body: [
      "Move one token exactly the number rolled, clockwise around the 52-cell ring. When a token reaches the last ring cell before its start square it joins its own coloured home lane toward the centre.",
      "Tokens may share a square. Own tokens stack freely, and stacking never blocks an opponent — Ludo here has no blocking.",
      "You must move if you can. If no legal move exists after a roll of 1–5, your turn passes to the next player.",
    ],
  },
  {
    title: "Capturing & safe squares",
    icon: Target,
    body: [
      "Landing on an opponent's token on an ordinary ring square sends every opponent token on that square back to its yard. Your token takes the square, and you earn another roll.",
      "Eight ring squares are safe: the four coloured start squares and the four star squares. No token can be captured on a safe square or inside a private home lane.",
    ],
  },
  {
    title: "Home lane & exact roll",
    icon: Sparkles,
    body: [
      "After the ring, a token travels up its own five-cell home lane. It needs the exact number to reach home and cannot overshoot.",
      "Entering the home lane does not grant an extra roll on its own. Sending a token home does grant another roll.",
    ],
  },
  {
    title: "Extra rolls & three sixes",
    icon: Shield,
    body: [
      "You earn another roll after a 6, after a capture and after sending a token home. Rolling a 6, then a 6, then a 6 forfeits the rest of your turn — the third 6 is never played and play passes on.",
      "Turns pass clockwise: Red → Green → Yellow → Blue (skipping colours that are not seated at your table size).",
    ],
  },
];

const DEMO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "Red", isBot: false },
  { color: "green", name: "Green", isBot: false },
  { color: "yellow", name: "Yellow", isBot: false },
  { color: "blue", name: "Blue", isBot: false },
];

const LEGEND: Array<{ color: LudoColor; label: string; text: string }> = [
  { color: "red", label: "Red", text: "Starts top-left, moves right along the top ring row." },
  { color: "green", label: "Green", text: "Starts top-right, moves down the right ring column." },
  { color: "yellow", label: "Yellow", text: "Starts bottom-right, moves left along the bottom ring row." },
  { color: "blue", label: "Blue", text: "Starts bottom-left, moves up the left ring column." },
];

export default function LudoRulesPage() {
  const demoState = createLudoGame({ players: DEMO_PLAYERS });

  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="Ludo rules"
        description="Everything the table enforces — no house-rule guesswork."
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
              <Link href="/ludo">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Ludo home
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-1.5">
              <Link href="/ludo/play">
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
                <div className="mt-3 space-y-2 pl-0 sm:pl-12">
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
                  data-ludo-color={entry.color}
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-white/70 bg-[var(--ludo-fill)] shadow-[0_2px_8px_-2px_var(--ludo-deep)]"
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
                  Start arrows
                </span>{" "}
                — a coloured arrow on each start square shows the direction of
                travel around the ring.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Stars (★)
                </span>{" "}
                — the four star squares plus the four start squares are the
                safe squares where no capture is possible.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                <span className="font-semibold text-foreground">
                  Dashed rings
                </span>{" "}
                — when it is your turn to move, every legal destination is
                marked with a dashed ring, and your movable tokens glow. Stacked
                tokens fan out so you can see each one.
              </p>
            </div>
          </section>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:self-start">
          <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
            <div className="panel rounded-2xl p-4">
              <LudoBoard state={demoState} decorative />
              <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
                A fresh four-player table: tokens sit in their yards, the four
                coloured home lanes meet in the centre, and star squares mark
                the safe cells.
              </p>
            </div>
            <div className="panel rounded-2xl p-4">
              <h2 className="text-sm font-semibold tracking-tight">
                Ready to roll?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                The local table works offline with bots or pass-and-play. Live
                rooms add friends, chat and voice.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm" className="gap-1.5">
                  <Link href="/ludo/play">
                    <Play className="size-3.5" aria-hidden="true" />
                    Local table
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="gap-1.5">
                  <Link href="/ludo/multiplayer">Multiplayer</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </PageContainer>
  );
}

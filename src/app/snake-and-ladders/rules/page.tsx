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
  Spline,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { SnakeBoard } from "@/components/snake/SnakeBoard";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  SNAKE_LADDERS,
  SNAKE_SNAKES,
  SNAKE_VIEWBOX_HEIGHT,
  SNAKE_VIEWBOX_WIDTH,
} from "@/lib/snake/board";
import { createSnakeGame } from "@/lib/snake/engine";
import {
  SNAKE_SEAT_COLORS,
  type SnakePlayer,
  type SnakeSeatCount,
} from "@/lib/snake/types";

export const metadata: Metadata = {
  title: "Snakes & Ladders · Rules",
  description:
    "The complete house rules for HAK Snakes & Ladders: the board, rolling and moving, extra rolls, three sixes, ladders, snakes and the exact roll to win.",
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
      "Each player has one token. Be the first to reach square 100 at the top-left of the board - you need the exact roll to land on it.",
      "Games support 2, 3 or 4 players. Seats take colours in turn order: Red and Blue at two players; Red, Green and Blue at three; Red, Green, Yellow and Blue at four.",
    ],
  },
  {
    title: "The board",
    icon: CircleDot,
    body: [
      "The board is a 10 x 10 serpentine grid numbered 1 to 100. Square 1 sits bottom-left, rows zig-zag left to right and right to left, and square 100 sits top-left.",
      "Every token starts off the board in the Start tray (position 0). Your first roll of any value moves your token onto the matching square along the path from 1 upward - there is no need to roll a 6 to enter.",
    ],
  },
  {
    title: "Rolling and moving",
    icon: Dices,
    body: [
      "On your turn you roll one die and your token moves forward that many squares along the serpentine path. The move resolves as a single turn: walk, then any portal on the square you landed on.",
      "Rolling a 6 earns another roll after the move. If you roll a 6 that overshoots 100 you still stay put and still roll again. Three 6s in a row forfeit the rest of your turn - the third 6 is never played and play passes to the next seat.",
      "The in-game server rolls the die for live rooms, so no client can choose its own number. In local play the browser rolls the same way.",
    ],
  },
  {
    title: "Ladders",
    icon: TrendingUp,
    body: [
      "Landing on the foot of a ladder lifts your token straight to the top square of that ladder. Climbing a ladder does not grant an extra roll on its own - only a 6 does.",
      "A portal is resolved once: you finish on the ladder's top square even if that square is the start of another portal.",
    ],
  },
  {
    title: "Snakes",
    icon: TrendingDown,
    body: [
      "Landing on the head of a snake drops your token down to its tail square. The head is drawn on the higher square, so the snake's eyes show you exactly where it bites.",
      "Like ladders, a snake is resolved once and does not grant or take away an extra roll. Only rolling a 6 gives another roll.",
    ],
  },
  {
    title: "Finishing and winning",
    icon: Sparkles,
    body: [
      "You need the exact number to reach 100. If your roll would take you past 100, the move is skipped and your token stays where it is.",
      "The first player to land on square 100 (by exact roll, or by a ladder whose top is 100) wins immediately. The game ends at once - there is no second place to play for.",
      "Final standings rank the winner first, then the furthest square, most ladders climbed and fewest snakes slid down.",
    ],
  },
  {
    title: "Bots, rooms and fairness",
    icon: Shield,
    body: [
      "Snakes & Ladders has no decisions - the die moves you - so bots have no difficulty levels. Local setup offers only an honest bot pace (quick, normal or relaxed) that changes how long a bot waits before rolling.",
      "Live rooms are private by 5-character code. Open seats fill first, later visitors watch as spectators, and the host can add or remove bots while waiting. Bots and disconnected players are rolled automatically so a table never stalls.",
    ],
  },
];

const DEMO_PLAYERS: SnakePlayer[] = [
  { color: "red", name: "Red", isBot: false },
  { color: "green", name: "Green", isBot: false },
  { color: "yellow", name: "Yellow", isBot: false },
  { color: "blue", name: "Blue", isBot: false },
];

const SEAT_LEGEND: Array<{ count: SnakeSeatCount; colors: string }> = [
  { count: 2, colors: "Red, Blue" },
  { count: 3, colors: "Red, Green, Blue" },
  { count: 4, colors: "Red, Green, Yellow, Blue" },
];

export default function SnakeAndLaddersRulesPage() {
  const demoState = {
    ...createSnakeGame({ players: DEMO_PLAYERS }),
    positions: { red: 28, green: 47, yellow: 64, blue: 87 },
    dice: 4,
  };

  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="Snakes & Ladders rules"
        description="Everything the table enforces - no house-rule guesswork."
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
              <Link href="/snake-and-ladders">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Snakes &amp; Ladders home
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-1.5">
              <Link href="/snake-and-ladders/play">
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

          <section
            className="panel rounded-2xl p-5"
            aria-label="Portal squares"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <Spline className="size-4 text-primary" aria-hidden="true" />
              Portal squares
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              This table runs the classic portal set: nine ladders and ten
              snakes. The board draws the same geometry the movement animation
              follows.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-dim">
                  <TrendingUp className="size-3.5 text-primary" aria-hidden="true" />
                  Ladders ({SNAKE_LADDERS.length})
                </h3>
                <ul className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-1 xl:grid-cols-2">
                  {SNAKE_LADDERS.map(([from, to]) => (
                    <li
                      key={`ladder-${from}`}
                      className="flex items-center justify-between rounded-lg border border-border/70 bg-surface/40 px-2.5 py-1.5 font-mono text-xs tabular-nums text-muted-foreground"
                    >
                      <span>{from}</span>
                      <span className="text-primary" aria-hidden="true">
                        ↑
                      </span>
                      <span className="font-semibold text-foreground">{to}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-dim">
                  <TrendingDown
                    className="size-3.5 text-destructive"
                    aria-hidden="true"
                  />
                  Snakes ({SNAKE_SNAKES.length})
                </h3>
                <ul className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-1 xl:grid-cols-2">
                  {SNAKE_SNAKES.map(([from, to]) => (
                    <li
                      key={`snake-${from}`}
                      className="flex items-center justify-between rounded-lg border border-border/70 bg-surface/40 px-2.5 py-1.5 font-mono text-xs tabular-nums text-muted-foreground"
                    >
                      <span>{from}</span>
                      <span className="text-destructive" aria-hidden="true">
                        ↓
                      </span>
                      <span className="font-semibold text-foreground">{to}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section className="panel rounded-2xl p-5" aria-label="Board key">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <CircleDot className="size-4 text-primary" aria-hidden="true" />
              Board key
            </h2>
            <ul className="mt-3 grid gap-2">
              {SEAT_LEGEND.map((entry) => (
                <li
                  key={entry.count}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-sm text-muted-foreground"
                >
                  <span className="inline-flex items-center gap-1">
                    {SNAKE_SEAT_COLORS[entry.count].map((color) => (
                      <span
                        key={color}
                        aria-hidden="true"
                        className="size-3.5 rounded-full border border-white/70"
                        data-snake-color={color}
                        style={{
                          backgroundColor: "var(--snake-fill)",
                          boxShadow: "0 1px 5px -1px var(--snake-deep)",
                        }}
                      />
                    ))}
                  </span>
                  <span>
                    <span className="font-semibold text-foreground">
                      {entry.count} players:
                    </span>{" "}
                    {entry.colors}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">Start tray</span>{" "}
                - dark strip under the board where every token waits at
                position 0 until its first roll.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Square 100
                </span>{" "}
                - the crown square at top-left. Land on it with an exact roll
                to win; a ladder ending at 100 wins too.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                <span className="font-semibold text-foreground">
                  Animation
                </span>{" "}
                - tokens hop square by square, glide along the ladder or snake
                curve, and stack neatly when two tokens share a square. The 3D
                die in the top band tumbles to the exact face rolled.
              </p>
            </div>
            <p className="mt-3 text-[11px] text-dim">
              Drawn in a {SNAKE_VIEWBOX_WIDTH} x {SNAKE_VIEWBOX_HEIGHT} viewBox
              (10 x 10 board plus the Start tray).
            </p>
          </section>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:self-start">
          <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
            <div className="panel rounded-2xl p-4">
              <SnakeBoard state={demoState} decorative />
              <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
                Tokens resting on portal squares: Red on 28, Green on 47,
                Yellow on 64 and Blue on 87.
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
                  <Link href="/snake-and-ladders/play">
                    <Play className="size-3.5" aria-hidden="true" />
                    Local table
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="gap-1.5">
                  <Link href="/snake-and-ladders/multiplayer">Multiplayer</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </PageContainer>
  );
}

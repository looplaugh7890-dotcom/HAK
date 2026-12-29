"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Bot,
  Dices,
  Medal,
  MessageCircle,
  Play,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Users,
} from "lucide-react";
import { LudoBoard } from "@/components/ludo/LudoBoard";
import { PageContainer } from "@/components/layout/PageContainer";
import { SectionHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { readLastLudoRoom } from "@/lib/ludo/client";
import { createLudoGame } from "@/lib/ludo/engine";
import type { LudoBotLevel, LudoPlayer } from "@/lib/ludo/types";
import { useLudoStats } from "@/stores/ludo-store";
import { cn } from "@/lib/utils";

/** Ludo overview page (D22): hero, local record, ways to play and rules. */

const subscribeNever = () => () => {};

const DEMO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "green", name: "Jade Bot", isBot: true },
  { color: "yellow", name: "Amber Bot", isBot: true },
  { color: "blue", name: "Cobalt Bot", isBot: true },
];

const LEVEL_LABELS: Record<LudoBotLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

const LEVEL_ORDER: LudoBotLevel[] = ["easy", "medium", "hard"];

const WAYS_TO_PLAY = [
  {
    href: "/ludo/play",
    icon: Users,
    eyebrow: "On this device",
    title: "Local table",
    text: "Pass and play with 2–4 friends, or fill seats with bots on easy, medium or hard. No connection needed.",
    action: "Set the table",
  },
  {
    href: "/ludo/multiplayer",
    icon: Dices,
    eyebrow: "Private rooms",
    title: "Live multiplayer",
    text: "Create a room, share a 5-character code or invite link, and add bots to any open seat while you wait.",
    action: "Open lobby",
  },
  {
    href: "/ludo/rules",
    icon: BookOpen,
    eyebrow: "House rules",
    title: "How Ludo works",
    text: "The exact rules this table enforces — leaving the yard, captures, safe squares, home lane and extra rolls.",
    action: "Read the rules",
  },
] as const;

const HIGHLIGHTS = [
  {
    icon: MessageCircle,
    title: "Table chat",
    text: "Players and spectators can talk between turns; the last 50 messages stay while the room lives.",
  },
  {
    icon: AudioLines,
    title: "Voice chat",
    text: "Peer-to-peer WebRTC audio in live rooms. Your microphone stays off until you press Join voice.",
  },
  {
    icon: Bot,
    title: "Three bot levels",
    text: "Bots roll and move on their own, and step in for a disconnected player so a table never stalls.",
  },
  {
    icon: Shield,
    title: "No account needed",
    text: "Live rooms are ephemeral and in-memory. Your seat is held by a token in this tab — no sign-up, no saved chat.",
  },
] as const;

const RULES_SUMMARY = [
  "Roll a 6 to bring a token out of the yard onto your start square.",
  "Move clockwise around the ring, then up your own coloured home lane.",
  "Land on an opponent to send their token back to the yard — except on safe squares.",
  "You need the exact number to reach home. A 6, a capture or reaching home earns another roll.",
  "Three 6s in a row forfeits the rest of your turn. First to bring all four tokens home wins.",
] as const;

export function LudoOverview() {
  const demoState = useMemo(
    () => createLudoGame({ players: DEMO_PLAYERS }),
    [],
  );
  const stats = useLudoStats();
  const lastRoom = useSyncExternalStore(
    subscribeNever,
    readLastLudoRoom,
    () => null,
  );

  const localGames = stats.totalGames;
  const botGames = LEVEL_ORDER.reduce(
    (sum, level) => sum + stats.byLevel[level].games,
    0,
  );

  return (
    <PageContainer className="page-enter">
      {/* Hero */}
      <section className="panel relative mb-6 overflow-hidden rounded-3xl px-5 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-28 size-96 rounded-full bg-[var(--ludo-green)]/10 blur-3xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/3 size-80 rounded-full bg-[var(--ludo-yellow)]/10 blur-3xl"
        />

        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.82fr)] lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
              >
                <Dices className="size-3" aria-hidden="true" />
                HAK Ludo
              </Badge>
              <Badge variant="outline" className="gap-1.5">
                <Sparkles className="size-3" aria-hidden="true" />
                2–4 players · bots · live rooms
              </Badge>
            </div>

            <h1 className="mt-4 text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.03em] text-foreground sm:text-4xl lg:text-[2.65rem]">
              Roll, race and bring them all home.
            </h1>
            <p className="mt-3 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              Classic Ludo with the rules you grew up with — four tokens, the
              ring, capture, safe stars and a sprint up the home lane. Play
              with friends on one device, challenge three bot levels, or open
              a private live room with text and voice chat.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button asChild size="lg" className="gap-2">
                <Link href="/ludo/play">
                  <Play className="size-4" aria-hidden="true" />
                  Play local table
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="gap-2"
              >
                <Link href="/ludo/multiplayer">
                  <Users className="size-4" aria-hidden="true" />
                  Live multiplayer
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="ghost"
                className="gap-1.5 text-muted-foreground"
              >
                <Link href="/ludo/rules">
                  <BookOpen className="size-4" aria-hidden="true" />
                  Rules
                </Link>
              </Button>
            </div>

            {lastRoom ? (
              <p className="mt-4 text-xs text-muted-foreground">
                Your last room on this browser:{" "}
                <Link
                  href={`/ludo/room/${lastRoom}`}
                  className="font-mono font-semibold tracking-[0.16em] text-foreground underline decoration-border underline-offset-4 hover:decoration-primary"
                >
                  {lastRoom}
                </Link>
              </p>
            ) : null}
          </div>

          <div className="relative mx-auto w-full max-w-[22rem] sm:max-w-[24rem] lg:max-w-none">
            <LudoBoard state={demoState} decorative />
          </div>
        </div>
      </section>

      {/* Local record */}
      <section className="mb-8" aria-label="Your local record">
        <SectionHeader
          title="Your local record"
          description="Finished local games on this browser — nothing is uploaded."
          actions={
            <span className="hidden text-[11px] text-dim sm:inline">
              Saved in localStorage
            </span>
          }
          className="mb-3"
        />
        {localGames === 0 ? (
          <div className="panel flex flex-col items-start gap-3 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-border/70 bg-secondary/60 text-primary">
                <Trophy className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold tracking-tight text-foreground">
                  No local games finished yet
                </p>
                <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-muted-foreground">
                  Once you finish a game at the local table — against bots or
                  in pass-and-play — your wins, losses and per-difficulty
                  record show up here.
                </p>
              </div>
            </div>
            <Button asChild size="sm" variant="outline" className="shrink-0 gap-1.5">
              <Link href="/ludo/play">
                Start a game
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              icon={Trophy}
              label="Local games"
              value={localGames}
              hint="Finished on this browser"
            />
            <StatTile
              icon={Medal}
              label="Human wins"
              value={stats.humanWins}
              hint={`${Math.round((stats.humanWins / localGames) * 100)}% of local games`}
            />
            <StatTile
              icon={Bot}
              label="Bot wins"
              value={stats.botWins}
              hint={`${botGames} game${botGames === 1 ? "" : "s"} against bots`}
            />
            <StatTile
              icon={Users}
              label="Pass & play"
              value={stats.passAndPlay}
              hint="Games with no bots at the table"
            />
            <div className="panel rounded-2xl p-4 sm:col-span-2 lg:col-span-4">
              <h3 className="text-sm font-semibold tracking-tight">
                Against bots by difficulty
              </h3>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {LEVEL_ORDER.map((level) => {
                  const entry = stats.byLevel[level];
                  const losses = Math.max(0, entry.games - entry.humanWins);
                  const rate =
                    entry.games > 0
                      ? Math.round((entry.humanWins / entry.games) * 100)
                      : null;
                  return (
                    <div
                      key={level}
                      className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {LEVEL_LABELS[level]}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {entry.games} played
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                        {entry.humanWins}W · {losses}L
                      </p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {rate === null ? "No games yet" : `${rate}% human win rate`}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Ways to play */}
      <section className="mb-8" aria-label="Ways to play">
        <SectionHeader
          title="Ways to play"
          description="Three doors into the same rules engine."
          className="mb-3"
        />
        <div className="grid gap-4 md:grid-cols-3">
          {WAYS_TO_PLAY.map((way) => {
            const Icon = way.icon;
            return (
              <Link
                key={way.href}
                href={way.href}
                className="group panel panel-hover flex flex-col rounded-2xl p-5 outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="grid size-10 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                    {way.eyebrow}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
                  {way.title}
                </h3>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">
                  {way.text}
                </p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  {way.action}
                  <ArrowRight
                    className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Highlights */}
      <section className="mb-8" aria-label="Table features">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="panel rounded-xl p-4">
                <span className="grid size-8 place-items-center rounded-lg border border-border bg-secondary/60 text-primary">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <h3 className="mt-2.5 text-sm font-semibold tracking-tight">
                  {item.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Rules summary */}
      <section className="panel rounded-2xl p-5 sm:p-6" aria-label="Rules summary">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <Target className="size-4 text-primary" aria-hidden="true" />
              The rules in five lines
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              The same rules power local play, bots and live rooms.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/ludo/rules">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Full rules
            </Link>
          </Button>
        </div>
        <ol className="mt-4 grid gap-2 sm:grid-cols-2">
          {RULES_SUMMARY.map((rule, index) => (
            <li
              key={rule}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-sm leading-relaxed text-muted-foreground",
                index === RULES_SUMMARY.length - 1 && "sm:col-span-2",
              )}
            >
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-primary/30 bg-primary/10 font-mono text-[10.5px] font-semibold text-primary">
                {index + 1}
              </span>
              <span>{rule}</span>
            </li>
          ))}
        </ol>
      </section>
    </PageContainer>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Trophy;
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <div className="panel rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dim">
          {label}
        </span>
        <Icon className="size-4 text-primary" aria-hidden="true" />
      </div>
      <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

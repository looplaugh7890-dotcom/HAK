"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  Bot,
  CircleDot,
  Dices,
  Layers,
  MessageCircle,
  Paintbrush,
  Sparkles,
  Spline,
  Swords,
  Trophy,
} from "lucide-react";
import { CheckersBoard } from "@/components/checkers/CheckersBoard";
import { LudoBoard } from "@/components/ludo/LudoBoard";
import { SnakeBoard } from "@/components/snake/SnakeBoard";
import { UnoPreview } from "@/components/uno/UnoPreview";
import { DoodlePreview } from "@/components/doodlerush/DoodlePreview";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { readLastDoodleRoom } from "@/lib/doodlerush/client";
import { readLastCheckersRoom } from "@/lib/checkers/client";
import { createCheckersGame } from "@/lib/checkers/engine";
import { readLastLudoRoom } from "@/lib/ludo/client";
import { createLudoGame } from "@/lib/ludo/engine";
import { createSnakeGame } from "@/lib/snake/engine";
import { readLastSnakeRoom } from "@/lib/snake/client";
import { readLastUnoRoom } from "@/lib/uno/client";
import type { LudoPlayer } from "@/lib/ludo/types";
import type { SnakePlayer } from "@/lib/snake/types";

/**
 * Entry splash (D22/D27/D28/D29/D30): pick a game. Six cards — Chess keeps its
 * existing dashboard at `/dashboard`, Ludo opens its own shell at `/ludo`,
 * Checkers at `/checkers`, UNO at `/uno`, DoodleRush at `/games/doodlerush`
 * and Snakes & Ladders at `/snake-and-ladders`. Board visuals are the real
 * renderers with a fresh or preview position, so the splash and the tables
 * agree on every line and piece.
 */

const subscribeNever = () => () => {};

const CHESS_FEATURES = [
  "Stockfish analysis",
  "Rated puzzles",
  "Live multiplayer",
] as const;

const LUDO_FEATURES = [
  "2–4 players + bots",
  "Pass & play",
  "Live rooms & voice",
] as const;

const CHECKERS_FEATURES = [
  "Mandatory captures",
  "3 bot levels",
  "Live rooms & voice",
] as const;

const UNO_FEATURES = [
  "2–10 players + bots",
  "UNO call rule",
  "Live rooms & voice",
] as const;

const DOODLE_FEATURES = [
  "2–10 real players",
  "Live drawing canvas",
  "Private invite rooms",
] as const;

const SNAKE_FEATURES = [
  "2–4 players + bots",
  "Animated dice & portals",
  "Live rooms & voice",
] as const;

const DEMO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "Red", isBot: false },
  { color: "green", name: "Green", isBot: false },
  { color: "yellow", name: "Yellow", isBot: false },
  { color: "blue", name: "Blue", isBot: false },
];

const DEMO_SNAKE_PLAYERS: SnakePlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "green", name: "Mamba Bot", isBot: true },
  { color: "yellow", name: "Cobra Bot", isBot: true },
  { color: "blue", name: "Viper Bot", isBot: true },
];

export function GamePicker() {
  const ludoDemo = useMemo(
    () => createLudoGame({ players: DEMO_PLAYERS }),
    [],
  );
  const snakeDemo = useMemo(() => {
    const base = createSnakeGame({ players: DEMO_SNAKE_PLAYERS });
    return {
      ...base,
      positions: { red: 28, green: 47, yellow: 64, blue: 87 },
      dice: 4,
    };
  }, []);
  const checkersDemo = useMemo(() => createCheckersGame(), []);
  const lastLudoRoom = useSyncExternalStore(
    subscribeNever,
    readLastLudoRoom,
    () => null,
  );
  const lastCheckersRoom = useSyncExternalStore(
    subscribeNever,
    readLastCheckersRoom,
    () => null,
  );
  const lastUnoRoom = useSyncExternalStore(
    subscribeNever,
    readLastUnoRoom,
    () => null,
  );
  const lastDoodleRoom = useSyncExternalStore(
    subscribeNever,
    readLastDoodleRoom,
    () => null,
  );
  const lastSnakeRoom = useSyncExternalStore(
    subscribeNever,
    readLastSnakeRoom,
    () => null,
  );

  return (
    <main className="splash-wash relative flex min-h-dvh flex-col overflow-hidden">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:linear-gradient(to_right,var(--foreground)_1px,transparent_1px),linear-gradient(to_bottom,var(--foreground)_1px,transparent_1px)] [background-size:44px_44px]"
      />

      <header className="relative mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-5 lg:px-8 lg:py-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-label="HAK — Horse and King home"
        >
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--primary)_26%,transparent),color-mix(in_srgb,var(--primary)_6%,transparent))] text-lg leading-none text-primary shadow-[0_1px_0_0_rgb(255_255_255/0.12)_inset,0_10px_22px_-12px_color-mix(in_srgb,var(--primary)_75%,transparent)]"
          >
            <span className="-mt-0.5">♞</span>
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-[15px] font-semibold leading-tight tracking-[0.04em] text-foreground">
              HAK
            </span>
            <span className="text-[10px] font-medium uppercase leading-tight tracking-[0.16em] text-dim">
              Horse and King
            </span>
          </span>
        </Link>
        <ThemeToggle />
      </header>

      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 pb-10 pt-4 lg:px-8 lg:pb-14">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/[0.07] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
            <Sparkles className="size-3" aria-hidden="true" />
            Six games, one home
          </span>
          <h1 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.08]">
            Choose your table.
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
            Sharpen your chess with Stockfish and mate puzzles, roll the dice
            for a full Ludo night, jump your way across a Checkers board, call
            UNO with up to ten seats, climb ladders and dodge snakes, or open a
            private DoodleRush room and race to guess each other&apos;s
            drawings. Pick a game to begin.
          </p>
        </div>

        <div className="mx-auto mt-8 grid w-full max-w-6xl gap-4 sm:mt-10 sm:grid-cols-2 xl:grid-cols-3 xl:gap-5">
          {/* Chess card */}
          <Link
            href="/dashboard"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play Chess — open the chess dashboard"
          >
            <span
              aria-hidden="true"
              className="hero-checker pointer-events-none absolute inset-y-0 right-0 w-[62%] opacity-60 transition-opacity duration-300 group-hover:opacity-80"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-6 -top-10 select-none text-[13rem] leading-none text-primary/[0.07] transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1"
            >
              ♞
            </span>

            <div className="relative flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                <Swords className="size-4" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                Chess
              </span>
            </div>

            <div className="relative mt-6 max-w-[16rem]">
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                Horse &amp; King Chess
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                The complete chess workspace: real Stockfish analysis, bot
                games, rated puzzles and private live rooms.
              </p>
            </div>

            <div className="relative mt-auto pt-6">
              <ul className="flex flex-wrap gap-1.5">
                {CHESS_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open Chess
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>

          {/* Ludo card */}
          <Link
            href="/ludo"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play Ludo — open the Ludo dashboard"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-16 -top-20 size-72 rounded-full bg-[var(--ludo-green)]/10 blur-3xl"
            />

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <Dices className="size-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  Ludo
                </span>
              </div>
              <span className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                New
              </span>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col gap-5">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                  HAK Ludo
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Classic race-to-home Ludo with the rules you know — easy to
                  hard bots, four-player pass and play, private rooms with
                  text and voice chat.
                </p>
              </div>
              <div className="pointer-events-none mx-auto w-36 shrink-0 self-center sm:w-40">
                <LudoBoard state={ludoDemo} decorative />
              </div>
            </div>

            <div className="relative mt-auto pt-5">
              <ul className="flex flex-wrap gap-1.5">
                {LUDO_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open Ludo
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>

          {/* Checkers card */}
          <Link
            href="/checkers"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play Checkers — open the Checkers dashboard"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[var(--checkers-red)]/10 blur-3xl"
            />

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <CircleDot className="size-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  Checkers
                </span>
              </div>
              <span className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                New
              </span>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col gap-5">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                  HAK Checkers
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  English draughts with every rule enforced — mandatory
                  captures, chained multi-jumps and kings, plus pass and play,
                  bots and private live rooms.
                </p>
              </div>
              <div className="pointer-events-none mx-auto w-36 shrink-0 self-center sm:w-40">
                <CheckersBoard state={checkersDemo} decorative />
              </div>
            </div>

            <div className="relative mt-auto pt-5">
              <ul className="flex flex-wrap gap-1.5">
                {CHECKERS_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open Checkers
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>

          {/* UNO card */}
          <Link
            href="/uno"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play UNO — open the UNO dashboard"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[var(--uno-blue)]/10 blur-3xl"
            />

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <Layers className="size-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  UNO
                </span>
              </div>
              <span className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                New
              </span>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col gap-5">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                  HAK UNO
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  The classic 108-card game with Skip, Reverse, Draw Two and
                  the UNO call — 2–10 seats with bots, pass and play, and
                  private live rooms.
                </p>
              </div>
              <div className="pointer-events-none mx-auto w-40 shrink-0 self-center sm:w-44">
                <UnoPreview />
              </div>
            </div>

            <div className="relative mt-auto pt-5">
              <ul className="flex flex-wrap gap-1.5">
                {UNO_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open UNO
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>

          {/* DoodleRush card */}
          <Link
            href="/games/doodlerush"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play DoodleRush — open the DoodleRush lobby"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[var(--doodle-coral)]/10 blur-3xl"
            />

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <Paintbrush className="size-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  DoodleRush
                </span>
              </div>
              <span className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                New
              </span>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col gap-5">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                  DoodleRush
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Real-time draw and guess for 2–10 real people in a private
                  room — a shared canvas, private words, progressive hints and
                  server-scored turns. No bots, ever.
                </p>
              </div>
              <div className="pointer-events-none mx-auto w-48 shrink-0 self-center sm:w-52">
                <DoodlePreview />
              </div>
            </div>

            <div className="relative mt-auto pt-5">
              <ul className="flex flex-wrap gap-1.5">
                {DOODLE_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open DoodleRush
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>

          {/* Snakes & Ladders card */}
          <Link
            href="/snake-and-ladders"
            className="group panel panel-hover relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl p-6 outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-7"
            aria-label="Play Snakes and Ladders — open the Snakes and Ladders dashboard"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[var(--ludo-green)]/12 blur-3xl"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -left-16 size-64 rounded-full bg-[var(--ludo-yellow)]/10 blur-3xl"
            />

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <Spline className="size-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  Snakes &amp; Ladders
                </span>
              </div>
              <span className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                New
              </span>
            </div>

            <div className="relative mt-4 flex flex-1 flex-col gap-5">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[1.7rem]">
                  HAK Snakes &amp; Ladders
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  The classic race to 100 with animated dice, ladder climbs and
                  snake slides — 2–4 seats, bots, local pass and play, and
                  private live rooms with text and voice chat.
                </p>
              </div>
              <div className="pointer-events-none mx-auto w-36 shrink-0 self-center sm:w-40">
                <SnakeBoard state={snakeDemo} decorative />
              </div>
            </div>

            <div className="relative mt-auto pt-5">
              <ul className="flex flex-wrap gap-1.5">
                {SNAKE_FEATURES.map((feature) => (
                  <li
                    key={feature}
                    className="rounded-full border border-border/80 bg-background/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {feature}
                  </li>
                ))}
              </ul>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open Snakes &amp; Ladders
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>
        </div>

        <div className="mx-auto mt-7 flex w-full max-w-5xl flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Bot className="size-3.5 text-primary" aria-hidden="true" />
            Play vs bots
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Trophy className="size-3.5 text-primary" aria-hidden="true" />
            Progress saved locally
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MessageCircle className="size-3.5 text-primary" aria-hidden="true" />
            <AudioLines className="size-3.5 text-primary" aria-hidden="true" />
            Live rooms with chat &amp; voice
          </span>
        </div>

        {lastLudoRoom ||
        lastCheckersRoom ||
        lastUnoRoom ||
        lastDoodleRoom ||
        lastSnakeRoom ? (
          <div className="mx-auto mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {lastLudoRoom ? (
              <Link
                href={`/ludo/room/${lastLudoRoom}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                Return to your last Ludo room
                <span className="font-mono font-semibold tracking-[0.18em] text-foreground">
                  {lastLudoRoom}
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            {lastCheckersRoom ? (
              <Link
                href={`/checkers/room/${lastCheckersRoom}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                Return to your last Checkers room
                <span className="font-mono font-semibold tracking-[0.18em] text-foreground">
                  {lastCheckersRoom}
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            {lastUnoRoom ? (
              <Link
                href={`/uno/room/${lastUnoRoom}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                Return to your last UNO room
                <span className="font-mono font-semibold tracking-[0.18em] text-foreground">
                  {lastUnoRoom}
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            {lastDoodleRoom ? (
              <Link
                href={`/games/doodlerush/room/${lastDoodleRoom}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                Return to your last DoodleRush room
                <span className="font-mono font-semibold tracking-[0.18em] text-foreground">
                  {lastDoodleRoom}
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            {lastSnakeRoom ? (
              <Link
                href={`/snake-and-ladders/room/${lastSnakeRoom}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                Return to your last Snakes &amp; Ladders room
                <span className="font-mono font-semibold tracking-[0.18em] text-foreground">
                  {lastSnakeRoom}
                </span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer className="relative mx-auto w-full max-w-6xl px-5 pb-6 text-center text-[11px] text-dim lg:px-8">
        HAK — Horse and King · Chess, Ludo, Checkers, UNO, DoodleRush and
        Snakes &amp; Ladders, built for focus.
      </footer>
    </main>
  );
}

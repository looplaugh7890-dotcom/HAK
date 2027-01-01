import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Brush,
  Clock,
  Crown,
  Eye,
  Lightbulb,
  Lock,
  MessageCircle,
  PaintBucket,
  Play,
  Repeat,
  ShieldCheck,
  Target,
  Trophy,
  Users,
  Wifi,
  Zap,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DoodlePreview } from "@/components/doodlerush/DoodlePreview";

export const metadata: Metadata = {
  title: "DoodleRush — Rules",
  description:
    "The complete house rules for DoodleRush: rooms and invite links, choosing and drawing, guessing, hints, scoring, rounds, reconnects and fair play.",
};

const RULES: Array<{
  title: string;
  icon: typeof Target;
  body: string[];
}> = [
  {
    title: "Rooms & seating",
    icon: Users,
    body: [
      "DoodleRush is multiplayer-only: every player is a real person in the room. There are no bots, no AI opponents and no single-player mode.",
      "A room holds 2 to 10 players including the host. At least 2 players are needed to start; an 11th player is turned away even with a valid link.",
      "Each room has a 6-character code and a private invitation link ending in ?invite=… with a secure random token. New seats need the full link; the host can copy it from the lobby and the server stores only a hash of the token.",
      "The host chooses the settings in the lobby, can mark players ready, remove a player, start the match and close the room. If the host disconnects for 30 seconds, another player is promoted.",
    ],
  },
  {
    title: "Lobby settings",
    icon: Brush,
    body: [
      "Rounds: 1 to 5 (default 3). Every player draws exactly once per round.",
      "Drawing time: 30, 45, 60, 80, 100 or 120 seconds (default 80).",
      "Word choices: 2, 3 or 4 private words offered to the drawer each turn (default 3).",
      "Hints: 0 to 3 letters revealed progressively while the turn is being drawn (default 2). Difficulty (Easy, Medium, Hard, Mixed) and category (Animals, Food, Objects, Technology, Sports, Movies & entertainment, Places, Nature, Professions, Everyday activities or Mixed) shape the word pool.",
      "Optional custom words are trimmed, validated, de-duplicated and never shown back to the room — only the host's draft and a live count are visible.",
    ],
  },
  {
    title: "Choosing a word",
    icon: Eye,
    body: [
      "At the start of a turn the drawer is offered the private word choices and has 15 seconds to pick one. If time runs out the server picks automatically.",
      "Only the drawer sees the choices. Guessers see who is choosing and how long is left — never the words.",
      "Once a word is picked, drawing begins and the drawer sees the secret word (and category) for the whole turn. Guessers never receive the word itself while the turn is live; they only receive the category and a masked letter pattern.",
    ],
  },
  {
    title: "Drawing canvas",
    icon: PaintBucket,
    body: [
      "The drawer draws with a brush or eraser, a 13-colour palette plus a custom colour picker, and a brush-size slider. Mouse, touch and stylus all draw with pressure-free rounded strokes.",
      "The Fill tool floods the whole canvas with the selected colour. Undo, redo and clear step through the server's operation history; Clear always asks for confirmation first.",
      "Strokes travel as raw normalized points in sequence-numbered batches over Socket.IO. The server validates each point, assigns an operation sequence, relays strokes to everyone else and keeps the canonical history for late joiners and reconnects.",
      "Only the current drawer can change the canvas. Tools stay locked for everyone else until their turn.",
    ],
  },
  {
    title: "Guessing & chat",
    icon: MessageCircle,
    body: [
      "While someone is drawing, guessers type into the guessing box and press Enter. Guess matching is case-insensitive, ignores accents, punctuation and spacing, and accepts a curated set of aliases — but only an exact word or alias counts, never a broad partial match.",
      "A wrong guess is posted to the room as a guess message. A correct guess posts a safe “guessed the word!” notice with the points earned — it never repeats the secret word or the raw entry.",
      "Once a player guesses correctly they are locked out of guessing and chat for the rest of that turn so nobody can spoil the answer. The drawer can chat too, but messages containing the secret word or an alias are rejected.",
      "At every other moment the same box sends ordinary room chat. Messages are length-limited, rate-limited (one chat per second, one guess per 0.3 seconds) and can be reported to the room moderator log for the host to review. Turn notifications can be muted with the bell button.",
    ],
  },
  {
    title: "Scoring",
    icon: Target,
    body: [
      "Scores are calculated on the server only. Clients send guesses, never points.",
      "A correct guesser earns max(50, round(1000 × remaining time ÷ drawing duration)) points — the faster the guess, the higher the score, with a 50-point floor.",
      "The drawer earns 100 points for every player who guesses the word correctly during their turn.",
      "The scoreboard updates the moment a guess is accepted, and the turn's +points are shown next to each player's total.",
    ],
  },
  {
    title: "Turns, rounds & hints",
    icon: Repeat,
    body: [
      "Turn order is shuffled at the start of the match. Every player draws once per round.",
      "Each new round rotates the starting seat one position (A B C D, then B C D A, then C D A B…), so different players open each round.",
      "Hints reveal letters progressively as the drawing timer elapses. The server reveals one hidden letter per hint slot, never the whole word and never a letter that has not been earned yet.",
      "A turn ends early as soon as every eligible guesser has guessed correctly, or when the drawing timer reaches zero. The results card then shows the word, the correct guesses with times and points, the drawer's bonus and who is still guessing.",
    ],
  },
  {
    title: "Finishing & rematch",
    icon: Crown,
    body: [
      "After the final turn of the final round the match finishes with a ranked leaderboard: total score, correct guesses, drawer points, best drawer and fastest guess. Ties break on correct guesses, then drawer points, then name.",
      "The host can start a rematch (same players, fresh turn order and scores) or return the room to the lobby to change settings and invite more players.",
      "Players can leave at any time. Leaving mid-match reserves your seat for your browser token so you can rejoin while the match is running; your turns are skipped while you are gone.",
    ],
  },
  {
    title: "Connection, secrecy & fair play",
    icon: Wifi,
    body: [
      "Refreshing the page or losing connection reclaims your seat with a secret token kept in this tab — no account is required.",
      "If the drawer disconnects for more than 12 seconds their turn is skipped so the match keeps moving. If a player explicitly leaves, the match continues with the remaining players, and if fewer than two remain it ends.",
      "The server validates every payload, enforces the thresholds above and sends each viewer a tailored room snapshot so secret words, choices and unrevealed hint letters never reach the wrong client.",
      "Rooms live in server memory and are deleted a few minutes after the last player leaves. Finished matches may be saved as anonymous history when a database is configured; chat is never saved.",
    ],
  },
];

const QUICK_FACTS = [
  { icon: Users, label: "Players", value: "2–10 humans" },
  { icon: Clock, label: "Draw time", value: "30–120s" },
  { icon: Lightbulb, label: "Hints", value: "0–3 letters" },
  { icon: Zap, label: "Guess points", value: "50–1,000" },
] as const;

export default function DoodleRushRulesPage() {
  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="DoodleRush rules"
        description="Everything this table enforces: private invite rooms, private word choices, synchronised drawing, exact-match guessing, server scoring, rotation and reconnects."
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
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/games/doodlerush">
              <Play className="size-3.5" aria-hidden="true" />
              Open lobby
            </Link>
          </Button>
        }
        className="mb-5"
      />

      <section className="panel relative mb-6 overflow-hidden rounded-3xl px-5 py-6 sm:px-7">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[var(--doodle-sky)]/10 blur-3xl"
        />
        <div className="relative grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)] md:items-center">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              The short version
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground">
              One player draws. Everyone else races to guess.
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
              DoodleRush is a party drawing game for two to ten real people in
              a private room. The server keeps the secret word, the clock and
              the points; your browser only sends intent. Draw fast, guess
              faster, and rotate the spotlight every round.
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {QUICK_FACTS.map((fact) => {
                const Icon = fact.icon;
                return (
                  <div
                    key={fact.label}
                    className="rounded-xl border border-border/70 bg-surface/50 px-3 py-2.5"
                  >
                    <dt className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-dim">
                      <Icon className="size-3.5 text-primary" aria-hidden="true" />
                      {fact.label}
                    </dt>
                    <dd className="mt-0.5 text-sm font-semibold text-foreground">
                      {fact.value}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <div className="mx-auto w-full max-w-[19rem]">
            <DoodlePreview />
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {RULES.map((rule) => {
          const Icon = rule.icon;
          return (
            <section key={rule.title} className="panel rounded-2xl p-5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <h2 className="text-base font-semibold tracking-tight">
                  {rule.title}
                </h2>
              </div>
              <ul className="mt-3 space-y-2">
                {rule.body.map((paragraph) => (
                  <li
                    key={paragraph}
                    className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-primary/60"
                    />
                    <span>{paragraph}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-surface/40 px-4 py-3.5">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 text-primary" aria-hidden="true" />
          Ready to play? Create a room and share the private invite link.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <Link href="/games/doodlerush">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to DoodleRush
            </Link>
          </Button>
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/games/doodlerush">
              <Trophy className="size-3.5" aria-hidden="true" />
              Create a room
            </Link>
          </Button>
        </div>
      </div>
    </PageContainer>
  );
}

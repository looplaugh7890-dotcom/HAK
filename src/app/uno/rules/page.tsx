import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CircleDot,
  Crown,
  Layers,
  Palette,
  Play,
  Repeat,
  Target,
  Zap,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { UnoCard } from "@/components/uno/UnoCard";
import { UnoPreview } from "@/components/uno/UnoPreview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { UnoCard as UnoCardData, UnoColor, UnoRank } from "@/lib/uno/types";

export const metadata: Metadata = {
  title: "UNO · Rules",
  description:
    "The complete house rules for HAK UNO: matching, action cards, Wild colour choice, drawing, calling UNO, winning and resigning.",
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
      "UNO is played with the classic 108-card deck: for each colour — red, yellow, green and blue — one 0, two each of 1–9, two Skip, two Reverse and two Draw Two, plus four Wild and four Wild Draw Four cards.",
      "Two to ten players take a seat and are dealt 7 cards each. Seat 1 moves first, and the top card of the remaining draw pile is turned face up to start the discard pile. Match that card's colour, number or symbol, or play a Wild.",
      "The first face-up card follows its own rule: a Wild lets seat 1 choose the colour before playing; a Skip skips seat 1; a Reverse flips the direction and the next active seat starts; a Draw Two makes seat 1 draw 2 and lose the turn; a Wild Draw Four is shuffled back and a new card is drawn.",
    ],
  },
  {
    title: "On your turn",
    icon: Target,
    body: [
      "Play one card from your hand that matches the top discard by colour or symbol, or matches the current active colour after a Wild. Numbers match numbers, and action cards match the same action or simply the active colour.",
      "If you cannot play, draw one card from the draw pile. If the drawn card is playable you may play it immediately or keep it and pass; if it is not playable your turn ends once you pass.",
      "There is no stacking: Draw Two and Wild Draw Four cannot be answered with another draw card. The targeted player simply draws, misses their turn and play moves on.",
    ],
  },
  {
    title: "Action cards",
    icon: Zap,
    body: [
      "Skip: the next active player loses their turn and play continues in the same direction.",
      "Reverse: the direction of play flips from clockwise to counter-clockwise or back. With only two active players, Reverse acts as Skip so the same player goes again.",
      "Draw Two: the next active player draws 2 cards and is skipped. Play then continues from the player after them.",
      "Wild: choose any of the four colours when you play it. If it is your last card, the round ends immediately — no colour choice is needed.",
      "Wild Draw Four: choose a colour, and the next active player draws 4 and is skipped. It is legal only when your hand contains no card of the current active colour (Wilds always count as playable).",
    ],
  },
  {
    title: "Drawing & the draw pile",
    icon: Layers,
    body: [
      "Drawing takes the top card from the face-down draw pile. When the draw pile runs out, the discard pile (except its top card) is reshuffled to rebuild it.",
      "A drawn playable card may be played from the drawn state or passed. A player who has already drawn or called UNO cannot draw a second time in the same turn.",
    ],
  },
  {
    title: "Calling UNO",
    icon: Palette,
    body: [
      "While you hold exactly two cards — before playing one — call UNO. Playing your second-to-last card while the call is active leaves you safe with one card.",
      "If you play your second-to-last card without calling UNO first, you immediately draw 2 penalty cards. The call resets whenever your turn ends, so you must remember it again each time you are down to two cards.",
      "Bots follow the same rule: easy bots sometimes forget to call, while medium and hard bots call on time.",
    ],
  },
  {
    title: "Winning & resigning",
    icon: Crown,
    body: [
      "The first player to empty their hand wins the round. There are no drawn games — a round always ends with a winner.",
      "Any active player may resign. Their hand returns to the draw pile, they are marked out and their turns are skipped. If only one active player remains, that player wins as the last player standing.",
      "In live rooms the host can start a rematch with the same seats or reopen the table to change seats and bot difficulty.",
    ],
  },
];

interface CardSample {
  label: string;
  card: UnoCardData;
  text: string;
}

function sampleCard(
  color: UnoColor | "wild",
  rank: UnoRank,
  id: string,
): UnoCardData {
  return { id, color, rank };
}

const CARD_KEY: CardSample[] = [
  {
    label: "Number card",
    card: sampleCard("red", "7", "sample-red-7"),
    text: "Matches the active colour or the same number.",
  },
  {
    label: "Skip",
    card: sampleCard("blue", "skip", "sample-blue-skip"),
    text: "The next active player loses their turn.",
  },
  {
    label: "Reverse",
    card: sampleCard("green", "reverse", "sample-green-reverse"),
    text: "Flips direction; acts as Skip with two active players.",
  },
  {
    label: "Draw Two",
    card: sampleCard("yellow", "draw_two", "sample-yellow-draw-two"),
    text: "Next player draws 2 and is skipped. No stacking.",
  },
  {
    label: "Wild",
    card: sampleCard("wild", "wild", "sample-wild"),
    text: "Choose any colour. Unrestricted.",
  },
  {
    label: "Wild Draw Four",
    card: sampleCard("wild", "wild_draw_four", "sample-wild-draw-four"),
    text: "Choose a colour; next player draws 4 and is skipped. Only legal with no card of the active colour.",
  },
];

export default function UnoRulesPage() {
  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="UNO rules"
        description="Classic UNO, exactly as the table enforces it — no house-rule guesswork."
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
              <Link href="/uno">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                UNO home
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-1.5">
              <Link href="/uno/play">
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

          <section className="panel rounded-2xl p-5" aria-label="Card key">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <CircleDot className="size-4 text-primary" aria-hidden="true" />
              Card key
            </h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {CARD_KEY.map((entry) => (
                <li
                  key={entry.label}
                  className="flex items-start gap-3 rounded-xl border border-border/70 bg-surface/40 px-3 py-3"
                >
                  <UnoCard card={entry.card} size="sm" decorative />
                  <span className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                    <span className="block text-sm font-semibold text-foreground">
                      {entry.label}
                    </span>
                    {entry.text}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                  <Repeat className="size-3.5 text-primary" aria-hidden="true" />
                  Playable cards
                </span>{" "}
                — on your turn, every legal card glows with a gold ring; the
                rest dim so you can see why they are blocked.
              </p>
              <p className="rounded-xl border border-border/70 bg-surface/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Active colour
                </span>{" "}
                — the discard ring and felt chip always show which colour is in
                play, including after a Wild.
              </p>
            </div>
          </section>
        </div>

        <aside className="min-w-0 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:self-start">
          <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
            <div className="panel rounded-2xl p-4">
              <UnoPreview />
              <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
                A real four-player deal from the preview seed: the top card,
                the active colour and your opening hand.
              </p>
            </div>
            <div className="panel rounded-2xl p-4">
              <h2 className="text-sm font-semibold tracking-tight">
                Ready to call UNO?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                The local table works offline with 2–10 seats, bots or
                pass-and-play. Live rooms add friends, chat and voice.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm" className="gap-1.5">
                  <Link href="/uno/play">
                    <Play className="size-3.5" aria-hidden="true" />
                    Local table
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="gap-1.5">
                  <Link href="/uno/multiplayer">Multiplayer</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </PageContainer>
  );
}

"use client";

import type { ReactNode } from "react";
import { Bot, Crown, Palette, Sparkles, Zap } from "lucide-react";
import {
  UnoAvatar,
  unoSeatColor,
} from "@/components/uno/UnoPlayers";
import type { UnoBoardSeat } from "@/components/uno/UnoBoard";
import {
  describeUnoLastAction,
  describeUnoResult,
  isUnoFinished,
} from "@/lib/uno/engine";
import { UNO_COLOR_LABELS } from "@/lib/uno/types";
import type { PublicUnoState } from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * Status + activity card for a UNO table (D28).
 *
 * Keeps the felt clean and readable on phones: it names whose turn it is,
 * explains the current phase in plain language and shows the ticker line for
 * the latest action (from the pure engine's `describeUnoLastAction`). The
 * actual play controls live on the board itself.
 */

export interface UnoTurnCardProps {
  state: PublicUnoState;
  seats: readonly UnoBoardSeat[];
  /** Overrides the default waiting copy (e.g. bot thinking, player away). */
  waitingLabel?: string;
  note?: ReactNode;
  className?: string;
}

export function UnoTurnCard({
  state,
  seats,
  waitingLabel,
  note,
  className,
}: UnoTurnCardProps) {
  const names = seats.map((seat) => seat.name);
  const finished = isUnoFinished(state);
  const viewer = state.yourIndex;
  const choosing = state.phase === "choose-color" && state.pendingColor !== null;
  const actor =
    choosing && state.pendingColor ? state.pendingColor.player : state.turn;
  const actorSeat = seats.find((seat) => seat.seat === actor) ?? null;
  const actorName =
    actorSeat?.name ?? (actor === viewer ? "You" : `Player ${actor + 1}`);
  const viewerIsActor = viewer !== null && viewer === actor;

  const title = finished
    ? "Game over"
    : viewerIsActor
      ? choosing
        ? "Choose a colour"
        : "Your turn"
      : `${actorName}'s turn`;

  let hint: string;
  if (finished) {
    hint = describeUnoResult(
      {
        winner: state.winner,
        winReason: state.winReason,
        players: state.players,
      },
      names,
    );
  } else if (choosing) {
    hint = viewerIsActor
      ? "Pick the colour that continues play for your Wild card."
      : (waitingLabel ?? `${actorName} is choosing a colour…`);
  } else if (viewer === null) {
    hint =
      waitingLabel ??
      "You're watching as a spectator — the hands are hidden.";
  } else if (viewerIsActor) {
    if (state.phase === "drawn") {
      hint =
        "You drew a playable card — play it now, or pass. You cannot draw again this turn.";
    } else if (state.unoCalled) {
      hint =
        "UNO called — play your second-to-last card to stay safe.";
    } else if (state.yourHand.length === 2) {
      hint =
        "One card left after this play — call UNO first or draw two!";
    } else {
      hint = "Play a matching card, or draw from the pile.";
    }
  } else if (waitingLabel) {
    hint = waitingLabel;
  } else if (actorSeat?.isBot) {
    hint = `${actorName} is thinking…`;
  } else {
    hint = `${actorName} is choosing a move…`;
  }

  const ticker = describeUnoLastAction(
    state.lastAction,
    names,
    state.turn,
  );
  const activeColor = state.activeColor;
  const seatColor = unoSeatColor(actor);

  return (
    <section
      className={cn("panel flex flex-col gap-2.5 rounded-2xl p-3", className)}
      data-uno-color={seatColor ?? undefined}
      aria-label="Turn status"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <UnoAvatar seat={actor} name={actorName} size="sm" />
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {!finished && actorSeat?.isBot ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Bot className="size-3" aria-hidden="true" />
            Bot
          </span>
        ) : null}
        {!finished && choosing ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-warning">
            <Palette className="size-3" aria-hidden="true" />
            Choosing colour
          </span>
        ) : null}
        {!finished && viewerIsActor && state.unoCalled ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-warning">
            <Zap className="size-3" aria-hidden="true" />
            UNO called
          </span>
        ) : null}
        {activeColor ? (
          <span
            className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border bg-background/40 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground"
            data-uno-color={activeColor}
          >
            <span className="uno-color-dot" aria-hidden="true" />
            {UNO_COLOR_LABELS[activeColor]}
          </span>
        ) : null}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
        {hint}
      </p>

      {ticker ? (
        <p
          className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-dim"
          aria-live="polite"
        >
          <Sparkles
            className="mt-0.5 size-3.5 shrink-0 text-primary/80"
            aria-hidden="true"
          />
          <span>{ticker}</span>
        </p>
      ) : null}

      {finished && state.winner !== null ? (
        <p className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-foreground/90">
          <Crown className="size-3.5 text-primary" aria-hidden="true" />
          {names[state.winner] ?? `Player ${state.winner + 1}`} takes the round.
        </p>
      ) : null}

      {note ? (
        <p className="text-[11px] leading-relaxed text-dim">{note}</p>
      ) : null}
    </section>
  );
}

export default UnoTurnCard;

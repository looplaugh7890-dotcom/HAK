"use client";

import type { ReactNode } from "react";
import { Bot, Dices, Loader2, Sparkles } from "lucide-react";
import { SnakeAvatar } from "@/components/snake/SnakePlayers";
import { Button } from "@/components/ui/button";
import { describeAction, playerFor } from "@/lib/snake/engine";
import type { SnakeState } from "@/lib/snake/types";
import { cn } from "@/lib/utils";

/**
 * Turn controls for a Snakes & Ladders table.
 *
 * Shows whose turn it is, the roll button (when this browser may act), the
 * extra-roll / three-sixes status and a live ticker line describing the
 * latest action. Both the local table and live rooms feed it the same props;
 * it sits under the board on phones and at the top of the side rail on
 * desktop. The die itself lives in the board's top band and animates there.
 */

export interface SnakeTurnCardProps {
  state: SnakeState;
  /** True when this browser may roll for the side to move. */
  canRoll: boolean;
  /** Disables the roll button while a roll command is in flight. */
  busy?: boolean;
  /** Shown instead of the default hint when `canRoll` is false. */
  waitingLabel?: string;
  note?: ReactNode;
  onRoll: () => void;
  className?: string;
}

export function SnakeTurnCard({
  state,
  canRoll,
  busy = false,
  waitingLabel,
  note,
  onRoll,
  className,
}: SnakeTurnCardProps) {
  const finished = state.winner !== null || state.phase === "finished";
  const active = playerFor(state, state.turn);
  const description = describeAction(state);
  const activeName = active?.name ?? "Player";

  const title = finished
    ? "Game over"
    : activeName === "You"
      ? "Your turn"
      : `${activeName}'s turn`;

  let hint: string;
  if (finished) {
    hint = state.winner
      ? `${playerFor(state, state.winner)?.name ?? "The winner"} reached 100 first. Start a rematch to play again.`
      : "The game is over.";
  } else if (canRoll) {
    if (busy) {
      hint = "Rolling the die…";
    } else if (state.sixStreak >= 2) {
      hint = "Two 6s in a row — one more 6 forfeits the whole turn.";
    } else if (state.sixStreak === 1) {
      hint = "You rolled a 6, so roll again. Three 6s in a row forfeits the turn.";
    } else if (state.dice === null) {
      hint = "Roll the die to start walking from the Start tray. A 6 earns another roll.";
    } else {
      hint = "Roll the die. Sixes grant an extra roll, and you need the exact number to land on 100.";
    }
  } else {
    hint = waitingLabel ?? "Waiting for the roll…";
  }

  return (
    <section
      className={cn(
        "panel flex flex-col gap-2.5 rounded-2xl p-3",
        className,
      )}
      data-snake-color={state.turn}
      aria-label="Turn controls"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {active ? (
          <SnakeAvatar color={active.color} name={active.name} size="sm" />
        ) : null}
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {active?.isBot && !finished ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Bot className="size-3" aria-hidden="true" />
            Bot
          </span>
        ) : null}
        {!finished && state.sixStreak > 0 ? (
          <span className="ml-auto rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-primary">
            {state.sixStreak === 1 ? "6 streak ×1" : "6 streak ×2"}
          </span>
        ) : null}
      </div>

      {canRoll && !finished ? (
        <Button
          type="button"
          size="lg"
          className="w-full gap-2"
          onClick={onRoll}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Dices className="size-4" aria-hidden="true" />
          )}
          {busy ? "Rolling…" : "Roll the die"}
        </Button>
      ) : null}

      <p className="text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
        {hint}
      </p>

      {description ? (
        <p
          className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-dim"
          aria-live="polite"
        >
          <Sparkles
            className="mt-0.5 size-3.5 shrink-0 text-primary/80"
            aria-hidden="true"
          />
          <span>{description}</span>
        </p>
      ) : null}

      {note ? (
        <p className="text-[11px] leading-relaxed text-dim">{note}</p>
      ) : null}
    </section>
  );
}

"use client";

import type { ReactNode } from "react";
import { Bot, Sparkles } from "lucide-react";
import { Dice } from "@/components/ludo/Dice";
import { LudoAvatar } from "@/components/ludo/LudoPlayers";
import { describeAction, playerFor } from "@/lib/ludo/engine";
import { rollPresentation } from "@/lib/ludo/roll";
import type { LudoMove, LudoState } from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

/**
 * Turn controls for a Ludo table (D22, D23, D25): the whose-turn line, the
 * always-visible result of the latest roll (including no-move and forfeit
 * rolls, with a die that animates here when it cannot animate on the board
 * dock), the legal-move chips for the current roll and the live ticker line
 * describing the latest action. Both the local game and live rooms feed it
 * the same props; it sits directly under the board on phones and at the top
 * of the side rail on desktop so the board can use the full height.
 */

export interface LudoTurnCardProps {
  state: LudoState;
  /** Legal moves for the side to move (empty outside the move phase). */
  legalMoves: LudoMove[];
  /** True when this browser may act for the side to move. */
  canAct: boolean;
  /** Disables the move chips while a command is in flight. */
  busy?: boolean;
  /** Shown instead of the default hint when `canAct` is false. */
  waitingLabel?: string;
  note?: ReactNode;
  onMove: (tokenIndex: number) => void;
  className?: string;
}

function chipLabel(state: LudoState, move: LudoMove): string {
  const token = `Token ${move.tokenIndex + 1}`;
  if (move.finishes) return `${token} · Home`;
  if (move.enters) return `${token} · Out of yard`;
  if (move.captures.length > 0) return `${token} · Capture`;
  return `${token} · +${state.dice ?? 0}`;
}

function chipDescription(state: LudoState, move: LudoMove): string {
  const token = `token ${move.tokenIndex + 1}`;
  if (move.finishes) return `Move ${token} home`;
  if (move.enters) return `Bring ${token} out of the yard to its start square`;
  const dice = state.dice ?? 0;
  const base = `Move ${token} ${dice} step${dice === 1 ? "" : "s"}`;
  if (move.captures.length > 0) {
    const count = move.captures.length;
    return `${base} and capture ${count} opponent token${count === 1 ? "" : "s"}`;
  }
  return base;
}

export function LudoTurnCard({
  state,
  legalMoves,
  canAct,
  busy = false,
  waitingLabel,
  note,
  onMove,
  className,
}: LudoTurnCardProps) {
  const active = playerFor(state, state.turn);
  const finished = state.winner !== null || state.phase === "finished";
  const showMoves =
    canAct && state.phase === "move" && legalMoves.length > 0;
  const description = describeAction(state);
  const roll = rollPresentation(state);
  const roller = roll ? playerFor(state, roll.color) : null;
  const rollerName =
    roller?.name ??
    (roll ? roll.color.charAt(0).toUpperCase() + roll.color.slice(1) : "");
  const rollWho = rollerName === "You" ? "You" : rollerName;

  const title = finished
    ? "Game over"
    : active
      ? active.name === "You"
        ? "Your turn"
        : `${active.name}'s turn`
      : "Turn";

  let hint: string;
  if (finished) {
    hint = "The game is over.";
  } else if (state.phase === "roll") {
    if (roll?.rollAgain) {
      hint = canAct
        ? "No move for that roll — tap the die to roll again."
        : (waitingLabel ?? `${active?.name ?? "Player"} rolls again…`);
    } else {
      hint = canAct
        ? "Tap the die on your side of the board to roll."
        : (waitingLabel ?? "Waiting for the roll…");
    }
  } else if (state.phase === "move") {
    hint = canAct
      ? "Tap a glowing token on the board or pick a move chip."
      : (waitingLabel ?? `${active?.name ?? "Player"} is choosing a move…`);
  } else {
    hint = waitingLabel ?? "Waiting for the turn…";
  }

  return (
    <section
      className={cn(
        "panel flex flex-col gap-2.5 rounded-2xl p-3",
        className,
      )}
      data-ludo-color={state.turn}
      aria-label="Turn controls"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {active ? (
          <LudoAvatar color={active.color} name={active.name} size="sm" />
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
      </div>

      {roll ? (
        <div
          className="ludo-roll-result"
          data-ludo-color={roll.color}
          data-outcome={roll.outcome}
        >
          <Dice
            value={roll.value}
            size="sm"
            color={roll.color}
            rollKey={roll.shownInDock ? undefined : state.rolls}
            label={`Rolled ${roll.value}`}
            className="ludo-roll-die"
          />
          <div className="ludo-roll-copy">
            <p className="ludo-roll-line">
              <span className="ludo-roll-who">{rollWho} rolled</span>
              <span className="ludo-roll-value">{roll.value}</span>
            </p>
            <p className="ludo-roll-note">{roll.note}</p>
          </div>
        </div>
      ) : null}

      <p className="text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
        {hint}
      </p>

      {showMoves ? (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Legal moves"
        >
          {legalMoves.map((move) => {
            const descriptionText = chipDescription(state, move);
            return (
              <button
                key={move.tokenIndex}
                type="button"
                onClick={() => onMove(move.tokenIndex)}
                disabled={busy}
                title={descriptionText}
                aria-label={descriptionText}
                className="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium text-foreground transition-[filter,transform] duration-150 hover:brightness-110 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50"
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--ludo-fill) 48%, var(--border))",
                  backgroundColor:
                    "color-mix(in srgb, var(--ludo-fill) 12%, transparent)",
                }}
              >
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full bg-[var(--ludo-fill)]"
                />
                {chipLabel(state, move)}
              </button>
            );
          })}
        </div>
      ) : null}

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

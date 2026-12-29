"use client";

import type { ReactNode } from "react";
import { Bot, Sparkles } from "lucide-react";
import { LudoAvatar } from "@/components/ludo/LudoPlayers";
import { describeAction, playerFor } from "@/lib/ludo/engine";
import type { LudoMove, LudoState } from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

/**
 * Turn controls for a Ludo table (D22, D23): the whose-turn line, the
 * legal-move chips for the current roll and the live ticker line describing
 * the latest action. The die itself now lives on the active team's side of
 * the board (see `LudoBoard`), so this card no longer holds a second one.
 * Horizontal by design so it sits directly under the board on every
 * breakpoint. Both the local game and live rooms feed it the same props.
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
    hint = canAct
      ? "Tap the die on your side of the board to roll."
      : (waitingLabel ?? "Waiting for the roll…");
  } else {
    hint = canAct
      ? `Rolled a ${state.dice ?? 0} — choose a glowing token or a move chip.`
      : (waitingLabel ?? `${active?.name ?? "Player"} is choosing a move…`);
  }

  return (
    <section
      className={cn(
        "panel flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl p-3.5 sm:p-4",
        className,
      )}
      data-ludo-color={state.turn}
      aria-label="Turn controls"
    >
      <div className="min-w-0 flex-1 basis-52">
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
          {state.phase === "move" && state.dice !== null && !finished ? (
            <span className="rounded-full border border-border bg-background/50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-foreground">
              Rolled {state.dice}
            </span>
          ) : null}
        </div>

        <p className="mt-1 text-sm text-muted-foreground">{hint}</p>

        {description ? (
          <p
            className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-dim"
            aria-live="polite"
          >
            <Sparkles
              className="mt-0.5 size-3.5 shrink-0 text-primary/80"
              aria-hidden="true"
            />
            <span>{description}</span>
          </p>
        ) : null}

        {showMoves ? (
          <div
            className="mt-2.5 flex flex-wrap gap-1.5"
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
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium text-foreground transition-[filter,transform] duration-150 hover:brightness-110 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50"
                  style={{
                    borderColor:
                      "color-mix(in srgb, var(--ludo-fill) 48%, var(--border))",
                    backgroundColor:
                      "color-mix(in srgb, var(--ludo-fill) 12%, transparent)",
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full bg-[var(--ludo-fill)]"
                  />
                  {chipLabel(state, move)}
                </button>
              );
            })}
          </div>
        ) : null}

        {note ? (
          <p className="mt-2 text-[11px] leading-relaxed text-dim">{note}</p>
        ) : null}
      </div>
    </section>
  );
}

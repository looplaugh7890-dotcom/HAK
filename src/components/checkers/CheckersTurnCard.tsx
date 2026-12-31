"use client";

import type { ReactNode } from "react";
import { Bot, Crown, Sparkles } from "lucide-react";
import {
  CheckersAvatar,
  resolveCheckersPlayers,
  type CheckersPlayerMap,
} from "@/components/checkers/CheckersPlayers";
import {
  describeCheckersMove,
  isGameOverState,
  squareName,
} from "@/lib/checkers/engine";
import type { CheckersMove, CheckersState } from "@/lib/checkers/types";
import { cn } from "@/lib/utils";

/**
 * Turn controls for a Checkers table (D27): whose turn it is, the forced
 * capture / chain prompt, a chip for every legal move (so the whole game is
 * playable from the keyboard) and the live ticker line describing the latest
 * action. Both the local game and live rooms feed it the same props; it sits
 * directly under the board on phones and at the top of the side rail on
 * desktop so the board can use the full height.
 */

export interface CheckersTurnCardProps {
  state: CheckersState;
  players?: CheckersPlayerMap;
  /** Legal moves for the side to move (empty outside that side's turn). */
  legalMoves: CheckersMove[];
  /** True when this browser may act for the side to move. */
  canAct: boolean;
  /** Disables the move chips while a command is in flight. */
  busy?: boolean;
  /** Shown instead of the default hint when `canAct` is false. */
  waitingLabel?: string;
  note?: ReactNode;
  onMove: (from: number, to: number) => void;
  className?: string;
}

function moveAriaLabel(move: CheckersMove): string {
  let label = `Move ${squareName(move.from)} to ${squareName(move.to)}`;
  if (move.isCapture) {
    label += `, capturing ${move.captures.map((square) => squareName(square)).join(" and ")}`;
  }
  if (move.isPromotion) label += ", promotes to king";
  return label;
}

export function CheckersTurnCard({
  state,
  players,
  legalMoves,
  canAct,
  busy = false,
  waitingLabel,
  note,
  onMove,
  className,
}: CheckersTurnCardProps) {
  const resolved = resolveCheckersPlayers(players);
  const names = { red: resolved.red.name, black: resolved.black.name };
  const active = resolved[state.turn];
  const finished = isGameOverState(state);
  const showMoves = canAct && !finished && legalMoves.length > 0;
  const description = describeCheckersMove(state, names);

  const title = finished
    ? "Game over"
    : active.name === "You"
      ? "Your turn"
      : `${active.name}'s turn`;

  let hint: string;
  if (finished) {
    hint = "The game is over.";
  } else if (state.chain) {
    const square = squareName(state.chain.square);
    hint = canAct
      ? `Keep jumping from ${square} — the capture chain must continue.`
      : (waitingLabel ?? `${active.name} must continue the jump from ${square}.`);
  } else if (canAct) {
    const captureMandatory = legalMoves.some((move) => move.isCapture);
    hint = captureMandatory
      ? "Capture is mandatory — tap one of your pieces, then a marked landing square."
      : "Tap one of your movable pieces, then a highlighted square.";
  } else {
    hint = waitingLabel ?? `${active.name} is choosing a move…`;
  }

  return (
    <section
      className={cn("panel flex flex-col gap-2.5 rounded-2xl p-3", className)}
      data-checkers-color={state.turn}
      aria-label="Turn controls"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CheckersAvatar color={state.turn} name={active.name} size="sm" />
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {active.isBot && !finished ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Bot className="size-3" aria-hidden="true" />
            Bot
          </span>
        ) : null}
        {state.chain && !finished ? (
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-warning">
            Multi-jump
          </span>
        ) : null}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
        {hint}
      </p>

      {showMoves ? (
        <div
          className="scrollbar-thin flex max-h-36 flex-wrap gap-2 overflow-y-auto pr-0.5"
          role="group"
          aria-label="Legal moves"
        >
          {legalMoves.map((move) => {
            const label = moveAriaLabel(move);
            return (
              <button
                key={`${move.from}-${move.to}`}
                type="button"
                onClick={() => onMove(move.from, move.to)}
                disabled={busy}
                title={label}
                aria-label={label}
                className="inline-flex min-h-9 touch-manipulation items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium text-foreground transition-[filter,transform] duration-150 hover:brightness-110 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50"
                style={{
                  borderColor: move.isCapture
                    ? "color-mix(in srgb, var(--checkers-fill) 66%, var(--border))"
                    : "color-mix(in srgb, var(--checkers-fill) 40%, var(--border))",
                  backgroundColor: move.isCapture
                    ? "color-mix(in srgb, var(--checkers-fill) 20%, transparent)"
                    : "color-mix(in srgb, var(--checkers-fill) 10%, transparent)",
                }}
              >
                <span
                  aria-hidden="true"
                  className="checkers-chip-dot size-2.5 shrink-0 rounded-full bg-[var(--checkers-fill)]"
                />
                <span className="font-mono text-xs tabular-nums tracking-tight">
                  {squareName(move.from)}→{squareName(move.to)}
                </span>
                {move.isCapture ? (
                  <span
                    aria-hidden="true"
                    className="font-mono text-[11px] font-bold"
                  >
                    ×{move.captures.length}
                  </span>
                ) : null}
                {move.isPromotion ? (
                  <Crown
                    className="size-3 text-warning"
                    strokeWidth={2.4}
                    aria-hidden="true"
                  />
                ) : null}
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

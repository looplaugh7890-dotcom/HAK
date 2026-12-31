"use client";

import type { CSSProperties, ReactNode } from "react";
import {
  ArrowRight,
  Layers,
  RotateCcw,
  RotateCw,
  Sparkles,
  Zap,
} from "lucide-react";
import { UnoHand } from "@/components/uno/UnoHand";
import { UnoCard } from "@/components/uno/UnoCard";
import { UnoAvatar, unoSeatColor } from "@/components/uno/UnoPlayers";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  describeUnoLastAction,
  describeUnoResult,
  isUnoFinished,
  unoCardLabel,
} from "@/lib/uno/engine";
import {
  UNO_COLORS,
  UNO_COLOR_LABELS,
  type PublicUnoState,
  type UnoBotLevel,
  type UnoColor,
} from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * The UNO table (D28).
 *
 * Renders one viewer's redacted snapshot as a poker-style oval table: the
 * viewer sits at the bottom (their hand is the dock below the felt), every
 * other seat is placed around the rim by its relative seat offset, and the
 * whole ring mirrors when the direction of play reverses. A spectator has no
 * anchor seat, so every player appears around the table.
 *
 * On the felt sit the draw pile, the discard pile and its active-colour ring.
 * Below the table are the meta chips, the latest action pill, the live status
 * line, the viewer's fanned hand and the turn action buttons. When the viewer
 * has played a Wild and the engine is waiting for a colour, the colour picker
 * dialog opens automatically.
 *
 * Both the local table and live rooms feed the same component, so the table
 * behaves identically offline and online. Callers own the commands: this
 * component never mutates state.
 */

export interface UnoBoardSeat {
  seat: number;
  name: string;
  isBot: boolean;
  isHost?: boolean;
  connected?: boolean;
  botLevel?: UnoBotLevel | null;
}

export interface UnoBoardProps {
  state: PublicUnoState;
  /** All occupied seats in seat order (humans and bots). */
  seats: readonly UnoBoardSeat[];
  /** True when this viewer may act right now (not a spectator, not busy, their turn). */
  interactive?: boolean;
  /** A command is in flight; disables hand, pile and actions. */
  busy?: boolean;
  canCallUno?: boolean;
  canDraw?: boolean;
  canPass?: boolean;
  /** Legal card ids from `getPublicPlayableCardIds`. */
  playableIds?: readonly string[];
  onPlayCard?: (cardId: string) => void;
  onDraw?: () => void;
  onPass?: () => void;
  onCallUno?: () => void;
  onChooseColor?: (color: UnoColor) => void;
  /** Replaces the default hand block (e.g. a privacy gate). */
  handSlot?: ReactNode;
  /** Custom status copy while waiting for another player. */
  waitingLabel?: string;
  note?: ReactNode;
  className?: string;
}

/** Maximum number of face-down cards drawn in an opponent's mini fan. */
const MAX_SEAT_FAN = 5;

export function UnoBoard({
  state,
  seats,
  interactive = false,
  busy = false,
  canCallUno = false,
  canDraw = false,
  canPass = false,
  playableIds = [],
  onPlayCard,
  onDraw,
  onPass,
  onCallUno,
  onChooseColor,
  handSlot,
  waitingLabel,
  note,
  className,
}: UnoBoardProps) {
  const viewer = state.yourIndex;
  const finished = isUnoFinished(state);
  const choosing = state.phase === "choose-color" && state.pendingColor !== null;
  const actor =
    choosing && state.pendingColor ? state.pendingColor.player : state.turn;
  const seatByIndex = new Map(seats.map((seat) => [seat.seat, seat]));
  const names = Array.from(
    { length: state.players },
    (_, index) => seatByIndex.get(index)?.name ?? `Player ${index + 1}`,
  );
  const actorSeat = seatByIndex.get(actor) ?? null;
  const actorName = actorSeat?.name ?? names[actor] ?? `Player ${actor + 1}`;
  const actorIsMe = viewer !== null && actor === viewer;
  const mySeat = viewer !== null ? (seatByIndex.get(viewer) ?? null) : null;
  const myName = mySeat?.name ?? "You";
  const myColorChoice =
    interactive &&
    !finished &&
    choosing &&
    viewer !== null &&
    state.pendingColor?.player === viewer;
  const activeColor = state.activeColor;
  const playable = new Set(playableIds);
  const drawEnabled =
    interactive &&
    !busy &&
    !finished &&
    !choosing &&
    canDraw &&
    state.phase === "play" &&
    onDraw !== undefined;
  const clockwise = state.direction === 1;

  const crowded = state.players >= 7;
  const roomier = state.players >= 8;
  const xRadius = roomier ? 40.5 : 38.5;
  const yRadius = roomier ? 34.5 : 36.5;
  const stepDeg = 360 / Math.max(1, state.players);
  const anchorSeat = viewer ?? 0;
  const opponents = seats
    .filter((seat) => (viewer === null ? true : seat.seat !== viewer))
    .map((seat) => {
      const raw =
        (((seat.seat - anchorSeat) % state.players) + state.players) %
        state.players;
      const angleDeg = 90 + state.direction * raw * stepDeg;
      const angle = (angleDeg * Math.PI) / 180;
      return {
        seat,
        x: 50 + xRadius * Math.cos(angle),
        y: 50 + yRadius * Math.sin(angle),
      };
    });

  let statusText: string;
  if (finished) {
    statusText =
      state.winner !== null
        ? describeUnoResult(
            {
              winner: state.winner,
              winReason: state.winReason,
              players: state.players,
            },
            names,
          )
        : "The game is over.";
  } else if (choosing) {
    if (myColorChoice) {
      statusText = "Choose a colour for your Wild card.";
    } else if (actorIsMe) {
      statusText = "Your Wild card needs a colour.";
    } else {
      statusText = `${actorName} is choosing a colour…`;
    }
  } else if (interactive) {
    if (state.phase === "drawn") {
      statusText = "You drew a playable card — play it now, or pass.";
    } else if (playable.size === 0) {
      statusText = "No playable cards — draw from the pile.";
    } else if (state.unoCalled) {
      statusText =
        "UNO called — play your second-to-last card to stay safe.";
    } else if (state.yourHand.length === 2) {
      statusText =
        "One card left after this one — call UNO first or draw two!";
    } else {
      statusText = "Play a matching card, or draw from the pile.";
    }
  } else if (viewer === null) {
    statusText =
      waitingLabel ?? "You're watching as a spectator — the hands are hidden.";
  } else if (actorIsMe) {
    statusText = busy ? "Sending your move…" : "Your turn.";
  } else {
    statusText =
      waitingLabel ??
      (choosing
        ? `${actorName} is choosing a colour…`
        : `${actorName}'s turn.`);
  }

  const discardLabel = state.topCard
    ? unoCardLabel(state.topCard)
    : "empty discard pile";
  const ticker = describeUnoLastAction(state.lastAction, names, state.turn);

  return (
    <div className={cn("uno-board", className)}>
      <div className={cn("uno-table", crowded && "is-crowded")}>
        <div className="uno-table-felt" aria-hidden="true" />

        {opponents.length > 0 ? (
          <div
            className="uno-table-seats"
            role="list"
            aria-label={viewer === null ? "Players" : "Other players"}
          >
            {opponents.map(({ seat, x, y }) => {
              const isActive = !finished && seat.seat === actor;
              const out = !state.active[seat.seat];
              const count = state.handCounts[seat.seat] ?? 0;
              const away = seat.connected === false && !seat.isBot;
              const fanCount = Math.min(count, MAX_SEAT_FAN);
              const seatStyle = {
                left: `${x.toFixed(2)}%`,
                top: `${y.toFixed(2)}%`,
              } as CSSProperties;
              return (
                <div
                  key={seat.seat}
                  role="listitem"
                  className={cn(
                    "uno-table-seat",
                    isActive && "is-active",
                    out && "is-out",
                    away && !out && "is-away",
                  )}
                  style={seatStyle}
                  data-uno-color={unoSeatColor(seat.seat) ?? UNO_COLORS[0]}
                  aria-current={isActive ? "true" : undefined}
                  aria-label={`${seat.name}: ${
                    out
                      ? "out of the round"
                      : `${count} card${count === 1 ? "" : "s"}`
                  }${seat.isBot ? ", bot" : ""}${isActive ? ", their turn" : ""}${
                    count === 1 && !out ? ", UNO" : ""
                  }${away && !out ? ", away" : ""}`}
                >
                  <div className="uno-table-seat-head">
                    <UnoAvatar seat={seat.seat} name={seat.name} size="sm" />
                    <div className="uno-table-seat-text">
                      <p className="uno-table-seat-name" aria-hidden="true">
                        {seat.name}
                      </p>
                      <p className="uno-table-seat-meta" aria-hidden="true">
                        <span>
                          {out
                            ? "Out"
                            : `${count} card${count === 1 ? "" : "s"}`}
                        </span>
                        {seat.isBot ? (
                          <span className="uno-table-seat-bot">
                            <span className="uno-table-seat-sep">·</span>
                            <span>Bot</span>
                          </span>
                        ) : null}
                      </p>
                    </div>
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="uno-table-seat-turn"
                      />
                    ) : null}
                  </div>

                  {!out && fanCount > 0 ? (
                    <div className="uno-table-seat-fan" aria-hidden="true">
                      {Array.from({ length: fanCount }, (_, index) => (
                        <UnoCard
                          key={index}
                          card={null}
                          size="xs"
                          decorative
                          className="uno-seat-back"
                          style={
                            {
                              "--fan-i": index - (fanCount - 1) / 2,
                            } as CSSProperties
                          }
                        />
                      ))}
                    </div>
                  ) : null}

                  {(out || away || (count === 1 && !out)) && (
                    <div className="uno-table-seat-flags" aria-hidden="true">
                      {out ? (
                        <span className="uno-seat-flag">Out</span>
                      ) : null}
                      {count === 1 && !out ? (
                        <span className="uno-seat-flag is-uno">UNO</span>
                      ) : null}
                      {away && !out ? (
                        <span className="uno-seat-flag is-away">Away</span>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="uno-table-center">
          <div className="uno-pile-wrap">
            {drawEnabled ? (
              <button
                type="button"
                className="uno-draw-pile is-clickable"
                onClick={onDraw}
                disabled={busy}
                aria-label={`Draw a card — ${state.drawPileCount} card${
                  state.drawPileCount === 1 ? "" : "s"
                } left in the draw pile`}
                title="Draw a card"
              >
                <span className="uno-draw-stack">
                  <UnoCard card={null} />
                </span>
                <span className="uno-pile-count" aria-hidden="true">
                  {state.drawPileCount}
                </span>
              </button>
            ) : (
              <div
                className="uno-draw-pile"
                role="img"
                aria-label={`Draw pile: ${state.drawPileCount} card${
                  state.drawPileCount === 1 ? "" : "s"
                }`}
              >
                <span className="uno-draw-stack">
                  <UnoCard card={null} decorative />
                </span>
                <span className="uno-pile-count" aria-hidden="true">
                  {state.drawPileCount}
                </span>
              </div>
            )}
            <span className="uno-pile-caption" aria-hidden="true">
              Draw
            </span>
          </div>

          <div className="uno-pile-wrap">
            <div className="uno-discard-pile">
              <span
                className={cn("uno-discard-ring", !activeColor && "is-none")}
                data-uno-color={activeColor ?? undefined}
              >
                {state.topCard ? (
                  <UnoCard card={state.topCard} size="lg" />
                ) : (
                  <span className="uno-discard-empty" aria-hidden="true" />
                )}
              </span>
              <span className="sr-only">
                Top discard: {discardLabel}
                {activeColor
                  ? `, active colour ${UNO_COLOR_LABELS[activeColor]}`
                  : ""}
                .
              </span>
            </div>
            <span className="uno-pile-caption" aria-hidden="true">
              Discard
            </span>
          </div>
        </div>
      </div>

      <div className="uno-table-meta">
        <span className="uno-felt-chip">
          {clockwise ? (
            <RotateCw className="size-3" aria-hidden="true" />
          ) : (
            <RotateCcw className="size-3" aria-hidden="true" />
          )}
          {clockwise ? "Clockwise" : "Counter-clockwise"}
        </span>
        <span
          className="uno-felt-chip"
          data-uno-color={activeColor ?? undefined}
          aria-label={
            activeColor
              ? `Active colour: ${UNO_COLOR_LABELS[activeColor]}`
              : "Active colour: being chosen"
          }
        >
          <span className="uno-color-dot" aria-hidden="true" />
          {activeColor
            ? `${UNO_COLOR_LABELS[activeColor]}`
            : "Choosing colour"}
        </span>
        <span className="uno-felt-chip">
          {state.players} player{state.players === 1 ? "" : "s"}
        </span>
      </div>

      {ticker && !finished ? (
        <p className="uno-last-action">
          <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{ticker}</span>
        </p>
      ) : null}

      <p
        className="uno-table-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusText}
      </p>

      {handSlot ?? (
        <div className="uno-hand-wrap">
          <div className="uno-hand-head">
            <div className="uno-hand-identity">
              {viewer !== null ? (
                <UnoAvatar seat={viewer} name={myName} size="sm" />
              ) : null}
              <div className="min-w-0">
                <p className="uno-hand-title">
                  {viewer !== null ? "Your hand" : "Spectator"}
                </p>
                <p className="uno-hand-sub">
                  {viewer === null
                    ? "Hands are hidden"
                    : `${state.yourHand.length} card${
                        state.yourHand.length === 1 ? "" : "s"
                      }${myName !== "You" ? ` · ${myName}` : ""}`}
                </p>
              </div>
            </div>
            <div className="uno-hand-flags">
              {viewer !== null && actorIsMe && !finished ? (
                <span className="uno-hand-turn">
                  <span className="uno-color-dot" aria-hidden="true" />
                  Your turn
                </span>
              ) : null}
              {viewer !== null &&
              actorIsMe &&
              state.unoCalled &&
              !finished ? (
                <span className="uno-called-badge">
                  <Zap className="size-3" aria-hidden="true" />
                  UNO called
                </span>
              ) : null}
            </div>
          </div>

          {viewer === null ? (
            <p className="uno-hand-empty">
              You&apos;re watching as a spectator — hands are hidden, but table
              chat and voice are open to you.
            </p>
          ) : state.yourHand.length === 0 ? (
            <p className="uno-hand-empty">
              {finished
                ? state.winner === viewer
                  ? "Your hand is empty — you won the round!"
                  : "Your hand is empty."
                : "No cards in hand."}
            </p>
          ) : (
            <UnoHand
              cards={state.yourHand}
              playableIds={interactive && !busy ? playableIds : []}
              disabled={!interactive || busy}
              onPlay={onPlayCard}
            />
          )}
        </div>
      )}

      {interactive && !finished ? (
        <div className="uno-actions" role="group" aria-label="Turn actions">
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-1.5 px-4"
            onClick={onDraw}
            disabled={!drawEnabled || busy}
          >
            <Layers className="size-4" aria-hidden="true" />
            Draw card
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-1.5 px-4"
            onClick={onPass}
            disabled={!canPass || busy || !onPass || choosing}
          >
            <ArrowRight className="size-4" aria-hidden="true" />
            Pass
          </Button>
          <Button
            type="button"
            variant={canCallUno ? "default" : "outline"}
            className={cn(
              "h-10 gap-1.5 px-4",
              canCallUno && "uno-call-button",
            )}
            onClick={onCallUno}
            disabled={!canCallUno || busy || !onCallUno}
            title={
              canCallUno
                ? "Call UNO before playing your second-to-last card"
                : "Call UNO when you hold exactly two cards"
            }
          >
            <Zap className="size-4" aria-hidden="true" />
            Call UNO
          </Button>
        </div>
      ) : null}

      {note ? (
        <p className="px-1 text-center text-[11px] leading-relaxed text-dim">
          {note}
        </p>
      ) : null}

      <Dialog
        open={myColorChoice}
        onOpenChange={() => {
          // A Wild colour choice is mandatory; the dialog closes when the
          // engine has the answer.
        }}
      >
        <DialogContent className="max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Choose a colour</DialogTitle>
            <DialogDescription>
              Pick the colour that continues play. Your Wild card resolves as
              soon as you choose.
            </DialogDescription>
          </DialogHeader>
          <div
            className="uno-color-picker"
            role="group"
            aria-label="Wild colour"
          >
            {UNO_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="uno-color-choice"
                data-uno-color={color}
                onClick={() => onChooseColor?.(color)}
                disabled={busy || !onChooseColor}
                aria-label={`Choose ${UNO_COLOR_LABELS[color]}`}
              >
                <span className="uno-color-choice-dot" aria-hidden="true" />
                {UNO_COLOR_LABELS[color]}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default UnoBoard;

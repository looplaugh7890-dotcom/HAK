"use client";

import type { CSSProperties } from "react";
import { UnoCard } from "@/components/uno/UnoCard";
import { unoCardLabel } from "@/lib/uno/engine";
import type { UnoCard as UnoCardData } from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * The viewer's hand: a fanned arc of card buttons (D28).
 *
 * Only cards in `playableIds` can be activated; the rest stay visible but
 * dimmed so the player can see why they cannot be played. The server (or the
 * pure engine locally) is still the final authority — this is presentation.
 *
 * The layout is a fan: each card is rotated and dropped slightly by its
 * distance from the centre, and neighbours overlap via a negative margin
 * measured in container-query units so the hand scales with its panel. A
 * large hand (more than 11 cards) becomes horizontally scrollable instead of
 * squeezing every card into an unreadable sliver.
 */

export interface UnoHandProps {
  cards: readonly UnoCardData[];
  /** Card ids that may legally be played right now. */
  playableIds?: readonly string[];
  /** Disable every card (command in flight / not your turn). */
  disabled?: boolean;
  onPlay?: (cardId: string) => void;
  emptyLabel?: string;
  className?: string;
}

export function UnoHand({
  cards,
  playableIds = [],
  disabled = false,
  onPlay,
  emptyLabel = "No cards in hand.",
  className,
}: UnoHandProps) {
  if (cards.length === 0) {
    return (
      <p
        className={cn(
          "uno-hand-empty",
          className,
        )}
      >
        {emptyLabel}
      </p>
    );
  }

  const playable = new Set(playableIds);
  const anyPlayable = playable.size > 0 && !disabled && Boolean(onPlay);
  const count = cards.length;
  const middle = (count - 1) / 2;
  const step = count > 1 ? Math.min(4.2, 28 / count) : 0;
  const overlap =
    count <= 5
      ? 2.4
      : Math.min(6, Math.max(2.4, (count * 12 - 96) / (count - 1)));
  const crowded = count > 11;

  return (
    <div
      className={cn("uno-hand", crowded && "is-crowded", className)}
      style={{ "--uno-fan-overlap": overlap } as CSSProperties}
      role="group"
      aria-label={`Your hand, ${count} card${count === 1 ? "" : "s"}`}
    >
      {cards.map((card, index) => {
        const canPlay = anyPlayable && playable.has(card.id);
        const label = unoCardLabel(card);
        const offset = index - middle;
        const rotation = offset * step;
        const lift = Math.min(14, Math.abs(offset) * 2.6);
        const style = {
          "--fan-rot": rotation.toFixed(2),
          "--fan-lift": lift.toFixed(2),
          "--fan-z": index + 1,
        } as CSSProperties;
        return (
          <button
            key={card.id}
            type="button"
            className={cn("uno-hand-card", canPlay && "is-playable")}
            style={style}
            disabled={!canPlay}
            onClick={() => {
              if (canPlay && onPlay) onPlay(card.id);
            }}
            aria-label={
              canPlay ? `Play ${label}` : `${label} (cannot be played now)`
            }
            title={canPlay ? `Play ${label}` : label}
          >
            <UnoCard
              card={card}
              playable={canPlay}
              dimmed={anyPlayable && !canPlay}
            />
          </button>
        );
      })}
    </div>
  );
}

export default UnoHand;

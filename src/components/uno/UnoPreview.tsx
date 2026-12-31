"use client";

import { useMemo, type CSSProperties } from "react";
import { UnoCard } from "@/components/uno/UnoCard";
import { unoSeatColor } from "@/components/uno/UnoPlayers";
import { createUnoGame, publicUnoState } from "@/lib/uno/engine";
import { UNO_DEFAULT_SEED, UNO_COLORS, unoBotName } from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * Decorative UNO table illustration (D28).
 *
 * Drawn from the real engine with the deterministic preview seed: four
 * players, a real deal, the real top card and the real active colour. Used on
 * the splash, the UNO overview, the local setup screen and the rules page, so
 * every illustration agrees with the table.
 */

const PREVIEW_PLAYERS = 4;

export function UnoPreview({
  className,
  showHand = true,
}: {
  className?: string;
  showHand?: boolean;
}) {
  const preview = useMemo(() => {
    const state = createUnoGame({
      players: PREVIEW_PLAYERS,
      seed: UNO_DEFAULT_SEED,
    });
    return publicUnoState(state, 0);
  }, []);

  const names = useMemo(
    () =>
      Array.from({ length: PREVIEW_PLAYERS }, (_, seat) =>
        seat === 0 ? "You" : unoBotName(seat),
      ),
    [],
  );

  const hand = preview.yourHand.slice(0, 5);
  const opponents = Array.from({ length: PREVIEW_PLAYERS - 1 }, (_, i) => i + 1);
  const activeColor = preview.activeColor;

  return (
    <div className={cn("uno-preview", className)} aria-hidden="true">
      <div className="uno-preview-rail">
        {opponents.map((seat) => {
          const isTurn = preview.turn === seat;
          return (
            <span
              key={seat}
              className={cn("uno-preview-seat", isTurn && "is-turn")}
              data-uno-color={unoSeatColor(seat) ?? UNO_COLORS[seat % 4]}
            >
              <span className="uno-preview-seat-dot" />
              <span className="uno-preview-seat-name">{names[seat]}</span>
              <span className="uno-preview-seat-count">
                {preview.handCounts[seat]}
              </span>
            </span>
          );
        })}
      </div>

      <div className="uno-preview-table">
        <span className="uno-preview-pile">
          <span className="uno-preview-pile-shadow" />
          <UnoCard card={null} decorative />
        </span>
        <span
          className={cn(
            "uno-preview-discard",
            activeColor ? "" : "is-none",
          )}
          data-uno-color={activeColor ?? undefined}
        >
          {preview.topCard ? (
            <UnoCard card={preview.topCard} decorative />
          ) : (
            <span className="uno-preview-discard-empty" />
          )}
        </span>
      </div>

      {showHand ? (
        <div className="uno-preview-hand">
          {hand.map((card, index) => {
            const center = (hand.length - 1) / 2;
            const offset = index - center;
            const style = {
              transform: `rotate(${offset * 4.5}deg) translateY(${Math.abs(offset) * 1.8}cqw)`,
            } as CSSProperties;
            return (
              <span key={card.id} className="uno-preview-hand-card" style={style}>
                <UnoCard card={card} decorative />
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default UnoPreview;

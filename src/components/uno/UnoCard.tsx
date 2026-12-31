"use client";

import type { CSSProperties } from "react";
import { Ban, Repeat } from "lucide-react";
import { unoCardLabel } from "@/lib/uno/engine";
import type { UnoCard as UnoCardData, UnoRank } from "@/lib/uno/types";
import { cn } from "@/lib/utils";

/**
 * One UNO card (D28).
 *
 * The outer `.uno-card` is an inline-size container, so every piece of card
 * artwork (corner indices, centre glyph, white oval, colours) scales in `cqw`
 * units from the card's own width. One component therefore renders the same
 * crisp card at every size: tiny seat chips, the fanned preview hand, the
 * board piles and the full-size local hand.
 *
 * Omitting `card` (or passing `null`) draws the classic face-down back.
 */

export type UnoCardSize = "xs" | "sm" | "md" | "lg";

export interface UnoCardProps {
  /** The card to show, or null/undefined for a face-down back. */
  card?: UnoCardData | null;
  size?: UnoCardSize;
  /** Highlight the card as a legal play (gold glow). */
  playable?: boolean;
  /** Lift the card as the current selection. */
  selected?: boolean;
  /** Fade the card when it cannot be played right now. */
  dimmed?: boolean;
  /** Static illustration: hidden from assistive tech. */
  decorative?: boolean;
  className?: string;
  /** Inline CSS variables for layout (e.g. fan rotation on seat backs). */
  style?: CSSProperties;
}

function cornerText(rank: UnoRank): string {
  switch (rank) {
    case "skip":
      return "\u2298";
    case "reverse":
      return "\u21c4";
    case "draw_two":
      return "+2";
    case "wild":
      return "W";
    case "wild_draw_four":
      return "+4";
    default:
      return rank;
  }
}

function CentreGlyph({ rank }: { rank: UnoRank }) {
  switch (rank) {
    case "skip":
      return <Ban className="uno-card-icon" strokeWidth={2.8} aria-hidden="true" />;
    case "reverse":
      return (
        <Repeat className="uno-card-icon" strokeWidth={2.8} aria-hidden="true" />
      );
    case "draw_two":
      return <span className="uno-card-glyph">+2</span>;
    case "wild":
      return <span className="uno-card-glyph">W</span>;
    case "wild_draw_four":
      return <span className="uno-card-glyph">+4</span>;
    default:
      return <span className="uno-card-glyph">{rank}</span>;
  }
}

export function UnoCard({
  card,
  size = "md",
  playable = false,
  selected = false,
  dimmed = false,
  decorative = false,
  className,
  style,
}: UnoCardProps) {
  if (!card) {
    return (
      <span
        style={style}
        className={cn("uno-card is-back", `uno-card-${size}`, className)}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : "Face-down UNO card"}
        aria-hidden={decorative ? true : undefined}
      >
        <span className="uno-card-face">
          <span className="uno-card-back">
            <span className="uno-card-back-oval" aria-hidden="true" />
            <span className="uno-card-back-logo" aria-hidden="true">
              UNO
            </span>
          </span>
        </span>
      </span>
    );
  }

  const label = cornerText(card.rank);
  const isWild = card.color === "wild";
  return (
    <span
      style={style}
      className={cn(
        "uno-card",
        `uno-card-${size}`,
        isWild && "is-wild",
        playable && "is-playable",
        selected && "is-selected",
        dimmed && "is-dimmed",
        className,
      )}
      data-uno-color={isWild ? undefined : card.color}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : unoCardLabel(card)}
      aria-hidden={decorative ? true : undefined}
    >
      <span className="uno-card-face">
        <span className="uno-card-panel">
          <span className="uno-card-corner uno-card-corner-tl" aria-hidden="true">
            {label}
          </span>
          <span className="uno-card-corner uno-card-corner-br" aria-hidden="true">
            {label}
          </span>
          <span className="uno-card-oval" aria-hidden="true" />
          <span className="uno-card-center" aria-hidden="true">
            <CentreGlyph rank={card.rank} />
          </span>
        </span>
      </span>
    </span>
  );
}

export default UnoCard;

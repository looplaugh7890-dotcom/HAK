"use client";

import { useMemo } from "react";
import type { Square } from "chess.js";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { buildPieceSet } from "@/lib/chess/piece-sets";
import { useSettings } from "@/stores/settings-store";
import { useGame, type PromotionPiece } from "@/stores/game-store";

const CHOICES: Array<{ piece: PromotionPiece; label: string }> = [
  { piece: "q", label: "Queen" },
  { piece: "r", label: "Rook" },
  { piece: "b", label: "Bishop" },
  { piece: "n", label: "Knight" },
];

export interface PromotionDialogProps {
  /**
   * Controlled mode (analysis variation explorer): the parent owns the
   * pending move and receives the chosen piece. Omit these props to use the
   * shared game store as before.
   */
  pending?: { from: Square; to: Square } | null;
  side?: "w" | "b";
  onChoose?: (piece: PromotionPiece) => void;
  onCancel?: () => void;
}

/**
 * Pawn promotion chooser.
 *
 * In the shared-store mode the pending move is held in the game store until
 * the player picks a piece; the board position is not mutated until then, so
 * cancelling leaves the game exactly as it was. Controlled mode uses the
 * caller's pending move instead.
 */
export function PromotionDialog(props: PromotionDialogProps = {}) {
  const storePending = useGame((s) => s.pendingPromotion);
  const storeMove = useGame((s) => s.move);
  const storeCancel = useGame((s) => s.cancelPromotion);
  const pieceSet = useSettings((s) => s.pieceSet);

  const storeSide = useGame((s) => {
    const fen = s.viewPly === 0 ? s.startFen : s.plies[s.viewPly - 1].fen;
    return fen.split(" ")[1] === "b" ? "b" : "w";
  });

  const controlled = props.onChoose !== undefined;
  const pending = controlled ? (props.pending ?? null) : storePending;
  const side = controlled ? (props.side ?? "w") : storeSide;

  const pieces = useMemo(() => buildPieceSet(pieceSet), [pieceSet]);

  if (!pending) return null;

  const choose = (piece: PromotionPiece) => {
    if (controlled) props.onChoose?.(piece);
    else storeMove(pending.from, pending.to, piece);
  };
  const cancel = () => {
    if (controlled) props.onCancel?.();
    else storeCancel();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && cancel()}>
      <DialogContent className="max-w-[18.5rem] gap-3 p-4" aria-describedby={undefined}>
        <DialogTitle className="text-sm font-medium">Promote pawn to</DialogTitle>

        <div className="grid grid-cols-4 gap-2">
          {CHOICES.map(({ piece, label }) => {
            const PieceComponent = pieces[`${side}${piece.toUpperCase()}`];
            return (
              <button
                key={piece}
                type="button"
                onClick={() => choose(piece)}
                aria-label={`Promote to ${label}`}
                className="flex aspect-square flex-col items-center justify-center rounded-md border border-border bg-surface-raised p-1.5 transition-colors hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="aspect-square w-full">
                  {PieceComponent ? (
                    <PieceComponent svgStyle={{ width: "100%", height: "100%" }} />
                  ) : null}
                </span>
                <span className="mt-1 text-[10px] text-muted-foreground">{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={cancel}
          className="w-full rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          Cancel
        </button>
      </DialogContent>
    </Dialog>
  );
}

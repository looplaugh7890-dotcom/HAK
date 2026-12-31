"use client";

import { useMemo, useState } from "react";
import { Crown } from "lucide-react";
import {
  getLegalMoves,
  squareName,
  squareToRowCol,
} from "@/lib/checkers/engine";
import {
  CHECKERS_BOARD_CELLS,
  CHECKERS_COLOR_LABELS,
  type CheckersMove,
  type CheckersState,
} from "@/lib/checkers/types";
import { cn } from "@/lib/utils";

/**
 * The Checkers board (D27).
 *
 * An 8 × 8 grid of accessible square buttons inside a wooden frame. Dark
 * squares (row + col odd) carry the pieces; red sits at the bottom (rows 5–7)
 * and moves up, black sits at the top (rows 0–2) and moves down. Red and
 * black pieces are glossy discs with an inlaid ring; kings carry a crown.
 *
 * Selection is intentionally local: tap one of your movable pieces (or the
 * piece mid-chain, which is always selected) and the legal destinations light
 * up. Capture destinations get a distinct target mark, and every legal move
 * is also listed as a chip in the turn card for keyboard and screen-reader
 * play. `decorative` draws the same board as a static illustration.
 */

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

export interface CheckersBoardProps {
  state: CheckersState;
  /** Legal moves for the side to move; computed from `state` when omitted. */
  legalMoves?: CheckersMove[];
  /** Enables selection and hints. Defaults to true. */
  interactive?: boolean;
  /** Called with the selected source and destination squares. */
  onMove?: (from: number, to: number) => void;
  /** Static illustration: not interactive, hidden from assistive tech. */
  decorative?: boolean;
  className?: string;
}

export function CheckersBoard({
  state,
  legalMoves,
  interactive = true,
  onMove,
  decorative = false,
  className,
}: CheckersBoardProps) {
  const [selection, setSelection] = useState<{
    state: CheckersState;
    square: number;
  } | null>(null);

  const moves = useMemo(() => {
    if (decorative) return [];
    if (legalMoves) return legalMoves;
    return interactive ? getLegalMoves(state) : [];
  }, [decorative, legalMoves, interactive, state]);

  const movesByFrom = useMemo(() => {
    const map = new Map<number, CheckersMove[]>();
    for (const move of moves) {
      const list = map.get(move.from);
      if (list) list.push(move);
      else map.set(move.from, [move]);
    }
    return map;
  }, [moves]);

  const targetsByTo = useMemo(() => {
    const map = new Map<number, CheckersMove[]>();
    for (const move of moves) {
      const list = map.get(move.to);
      if (list) list.push(move);
      else map.set(move.to, [move]);
    }
    return map;
  }, [moves]);

  const chainSource =
    state.chain && state.chain.color === state.turn ? state.chain.square : null;

  const selectedSquare =
    chainSource ??
    (selection &&
    selection.state === state &&
    movesByFrom.has(selection.square)
      ? selection.square
      : null);

  const selectedMoves = useMemo(
    () => (selectedSquare !== null ? (movesByFrom.get(selectedSquare) ?? []) : []),
    [movesByFrom, selectedSquare],
  );

  const selectedTargets = useMemo(
    () => new Set(selectedMoves.map((move) => move.to)),
    [selectedMoves],
  );

  const active = interactive && !decorative;
  const canClick = active && onMove !== undefined;

  const lastMove = state.lastMove;
  const lastPath = useMemo(
    () => new Set(lastMove?.path ?? []),
    [lastMove],
  );
  const lastCaptures = useMemo(
    () => new Set(lastMove?.captures ?? []),
    [lastMove],
  );

  function handleSquareClick(square: number) {
    if (!canClick || !onMove) return;
    if (selectedSquare !== null) {
      const move = selectedMoves.find((candidate) => candidate.to === square);
      if (move) {
        if (chainSource !== square) setSelection(null);
        onMove(move.from, move.to);
        return;
      }
    }
    if (movesByFrom.has(square)) {
      if (chainSource === square) return;
      if (selectedSquare === square) setSelection(null);
      else setSelection({ state, square });
      return;
    }
    if (selectedSquare !== null && chainSource === null) setSelection(null);
  }

  function describeSquare(square: number): string {
    const piece = state.board[square];
    const parts = [squareName(square)];
    if (piece) {
      parts.push(
        `${CHECKERS_COLOR_LABELS[piece.color]} ${piece.king ? "king" : "man"}`,
      );
    } else {
      parts.push("empty");
    }
    if (active) {
      if (selectedSquare === square) {
        parts.push("selected");
      } else if (movesByFrom.has(square) && chainSource !== square) {
        parts.push("selectable");
      }
      if (selectedTargets.has(square)) {
        const move = selectedMoves.find((candidate) => candidate.to === square);
        if (move) {
          if (move.isCapture) {
            parts.push(
              `capture ${move.captures.map((captured) => squareName(captured)).join(" and ")}`,
            );
          } else {
            parts.push("move here");
          }
          if (move.isPromotion) parts.push("promotes to king");
        }
      } else if (selectedSquare === null && targetsByTo.has(square)) {
        const first = targetsByTo.get(square)?.[0];
        if (first) {
          parts.push(first.isCapture ? "capture destination" : "move destination");
        }
      }
    }
    return parts.join(", ");
  }

  return (
    <div
      className={cn(
        "checkers-board-frame",
        decorative && "is-decorative",
        className,
      )}
    >
      <div
        className="checkers-board"
        data-checkers-color={state.turn}
        role={decorative ? undefined : "group"}
        aria-label={decorative ? undefined : "Checkers board"}
        aria-hidden={decorative ? true : undefined}
      >
        {Array.from({ length: CHECKERS_BOARD_CELLS }, (_, square) => {
          const { row, col } = squareToRowCol(square);
          const playable = (row + col) % 2 === 1;
          const piece = state.board[square];
          const isSource = movesByFrom.has(square) && active;
          const isSelected = selectedSquare === square;
          const isTarget = targetsByTo.has(square) && active;
          const isActiveTarget = selectedTargets.has(square) && active;
          const targetMoves = targetsByTo.get(square);
          const isCaptureTarget =
            isTarget && (targetMoves?.some((move) => move.isCapture) ?? false);
          const isLastFrom = lastMove?.from === square;
          const isLastTo = lastMove?.to === square;
          const isLastPath = lastPath.has(square);
          const isLastCaptured = lastCaptures.has(square);
          const isMoved =
            piece !== undefined &&
            piece !== null &&
            lastMove !== null &&
            isLastTo &&
            lastMove.color === piece.color;
          const isClickable =
            canClick && (isSource || (selectedSquare !== null && isActiveTarget));

          const squareClass = cn(
            "checkers-square",
            playable ? "is-dark" : "is-light",
            piece && "has-piece",
            isSource && "is-source",
            isSelected && "is-selected",
            isTarget && "is-target",
            isCaptureTarget && "is-capture-target",
            isActiveTarget && "is-active-target",
            isSelected &&
              selectedMoves.some((move) => move.isCapture) &&
              "is-capture-source",
            isLastFrom && "is-last-from",
            isLastPath && "is-last-path",
            isLastTo && "is-last-to",
            isLastCaptured && "is-last-captured",
          );

          const pieceNode = piece ? (
            <span
              key={`piece-${square}-${piece.color}-${piece.king ? "king" : "man"}`}
              className={cn(
                "checkers-piece",
                piece.king && "is-king",
                isMoved && "is-moved",
              )}
              data-checkers-color={piece.color}
            >
              {piece.king ? (
                <Crown
                  className="checkers-piece-crown"
                  strokeWidth={2.4}
                  aria-hidden="true"
                />
              ) : (
                <span className="checkers-piece-dimple" aria-hidden="true" />
              )}
            </span>
          ) : null;

          // Light squares are never playable in English draughts.
          if (!playable) {
            return (
              <div
                key={square}
                className={squareClass}
                data-square={square}
                data-row={row}
                data-col={col}
                data-file={FILES[col]}
                aria-hidden={decorative ? true : undefined}
              />
            );
          }

          if (decorative) {
            return (
              <div
                key={square}
                className={squareClass}
                data-square={square}
                data-row={row}
                data-col={col}
                data-file={FILES[col]}
                aria-hidden="true"
              >
                {pieceNode}
              </div>
            );
          }

          const label = describeSquare(square);
          return (
            <button
              key={square}
              type="button"
              className={squareClass}
              data-square={square}
              data-row={row}
              data-col={col}
              data-file={FILES[col]}
              data-piece={piece ? `${piece.color}-${piece.king ? "king" : "man"}` : undefined}
              disabled={!isClickable}
              aria-label={label}
              aria-pressed={isSelected ? true : undefined}
              title={isClickable ? label : undefined}
              onClick={() => handleSquareClick(square)}
            >
              {pieceNode}
            </button>
          );
        })}
      </div>
    </div>
  );
}

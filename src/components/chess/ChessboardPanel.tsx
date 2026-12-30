"use client";

import { useCallback, useMemo, useState } from "react";
import { Chessboard as ChessboardLib, type Arrow, type ChessboardOptions } from "react-chessboard";
import { Chess, type Move, type Square } from "chess.js";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/utils";
import { buildPieceSet } from "@/lib/chess/piece-sets";
import {
  checkedKingSquare,
  legalDestinations,
  needsPromotion,
} from "@/lib/chess/game";
import { useBoardTheme } from "@/hooks/useBoardTheme";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import { useSettings } from "@/stores/settings-store";
import {
  selectFen,
  selectLastMove,
  selectStatus,
  useGame,
  type PromotionPiece,
} from "@/stores/game-store";
import { PromotionDialog } from "./PromotionDialog";

/** One classification pointer pinned to the top of a square. */
export interface BoardBadge {
  symbol: string;
  label: string;
  hint?: string;
  /** Colour classes matching the classification badge tokens. */
  className: string;
}

export interface ChessboardPanelProps {
  /** When false the board is a read-only viewer (replay / analysis). */
  allowMove?: boolean;
  /**
   * Forces the board's orientation instead of following the saved preference.
   * Multiplayer uses it so each player always sits on their own side.
   */
  orientation?: "white" | "black";
  /**
   * Restricts interaction to one colour (multiplayer: you may only move your
   * own pieces, regardless of whose turn the position says it is).
   */
  playerColor?: "w" | "b";
  /** Engine or user arrows to render. */
  arrows?: Arrow[];
  /** Extra square tints (e.g. critical positions during review). */
  extraSquareStyles?: Record<string, React.CSSProperties>;
  /** Fired after a legal move is committed. */
  onMoveMade?: (move: Move) => void;
  /** Allow right-click / modifier arrow drawing on this board. */
  allowArrows?: boolean;
  /**
   * Controlled position (analysis custom-move explorer). When present the
   * board renders this FEN instead of the shared game store and keeps its own
   * selection/promotion state.
   */
  fenOverride?: string;
  /** Last-move highlight while `fenOverride` is in use. */
  lastMoveOverride?: { from: Square; to: Square } | null;
  /**
   * Controlled move handler. Return the committed chess.js move to accept it,
   * or null to reject (the board then plays the illegal-move sound).
   */
  onPositionMove?: (
    from: Square,
    to: Square,
    promotion?: PromotionPiece,
  ) => Move | null;
  /** Classification pointers drawn above squares (e.g. a blunder marker). */
  squareBadges?: Partial<Record<string, BoardBadge>>;
  className?: string;
}

/**
 * Legal-move indicators, sized for playability (lichess-style):
 *
 * - quiet moves get a large dot (~30% of the square) with a light halo so it
 *   reads on both light and dark squares of any theme;
 * - captures get a ring around the whole square instead of a dot.
 *
 * Both ride on the independent `backgroundImage` channel so the square's
 * `backgroundColor` (last move, selection, check) still shows underneath.
 */
const DOT_STYLE: React.CSSProperties = {
  backgroundImage:
    "radial-gradient(circle, rgba(15,18,20,0.35) 27%, rgba(241,243,239,0.32) 31%, transparent 35%)",
  backgroundSize: "56% 56%",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
};

const RING_STYLE: React.CSSProperties = {
  backgroundImage:
    "radial-gradient(circle, transparent 80%, rgba(15,18,20,0.42) 83%, rgba(241,243,239,0.32) 89%, transparent 92%)",
  backgroundSize: "100% 100%",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
};

/** Grid cell for a square under the chosen orientation (1-based). */
function squareToGrid(
  square: string,
  orientation: "white" | "black",
): { row: number; col: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  if (orientation === "white") {
    return { row: 9 - rank, col: file + 1 };
  }
  return { row: rank, col: 8 - file };
}

/**
 * The chessboard panel: interaction, highlighting and theming on top of
 * react-chessboard. All legality comes from chess.js via the game store (or a
 * caller-supplied controlled handler in analysis variation mode) — this
 * component never decides on its own whether a move is valid.
 */
export function ChessboardPanel({
  allowMove = true,
  orientation: orientationOverride,
  playerColor,
  arrows,
  extraSquareStyles,
  onMoveMade,
  allowArrows = true,
  fenOverride,
  lastMoveOverride,
  onPositionMove,
  squareBadges,
  className,
}: ChessboardPanelProps) {
  const { ref } = useBoardTheme<HTMLDivElement>();

  const controlled = fenOverride !== undefined;

  const settingsOrientation = useSettings((s) => s.boardOrientation);
  const orientation = orientationOverride ?? settingsOrientation;
  const showCoordinates = useSettings((s) => s.showCoordinates);
  const pieceSet = useSettings((s) => s.pieceSet);

  const storeFen = useGame(selectFen);
  const fen = fenOverride ?? storeFen;
  const storeSelected = useGame((s) => s.selected);
  const storeTargets = useGame((s) => s.targets);
  const storePendingPromotion = useGame((s) => s.pendingPromotion);
  const selectSquare = useGame((s) => s.select);
  const beginPromotion = useGame((s) => s.beginPromotion);
  const commitMove = useGame((s) => s.move);

  // Controlled-mode interaction is tagged with the FEN it belongs to, so a new
  // position (stepping moves, branching, resetting a variation) reads as "no
  // selection / no pending promotion" without an effect writing state.
  const [localInteraction, setLocalInteraction] = useState<{
    fen: string;
    selected: Square | null;
    pending: { from: Square; to: Square } | null;
  }>({ fen, selected: null, pending: null });
  const localSelected =
    localInteraction.fen === fen ? localInteraction.selected : null;
  const localPending =
    localInteraction.fen === fen ? localInteraction.pending : null;
  const setLocalSelected = useCallback(
    (selected: Square | null) => {
      setLocalInteraction((prev) => ({
        fen,
        selected,
        pending: prev.fen === fen ? prev.pending : null,
      }));
    },
    [fen],
  );
  const setLocalPending = useCallback(
    (pending: { from: Square; to: Square } | null) => {
      setLocalInteraction((prev) => ({
        fen,
        selected: prev.fen === fen ? prev.selected : null,
        pending,
      }));
    },
    [fen],
  );

  const playSound = useMoveSound();

  const storeLastMove = useGame(useShallow(selectLastMove));
  const storeStatus = useGame(useShallow(selectStatus));
  const lastMove = controlled ? (lastMoveOverride ?? null) : storeLastMove;

  const pieces = useMemo(() => buildPieceSet(pieceSet), [pieceSet]);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn();
  // The store status carries full move history (threefold repetition, 50-move
  // draw) that a position-only Chess instance cannot see; combine both.
  const gameOver = controlled ? chess.isGameOver() : storeStatus.isGameOver || chess.isGameOver();
  const checkSquare = controlled
    ? chess.isCheck()
      ? checkedKingSquare(chess)
      : null
    : storeStatus.checkSquare;

  const selected = controlled ? localSelected : storeSelected;
  const targets = useMemo(() => {
    if (!controlled) return storeTargets;
    if (!localSelected) return [];
    return legalDestinations(chess, localSelected);
  }, [controlled, storeTargets, localSelected, chess]);

  /**
   * Squares where the side to move can capture. Derived from chess.js (the
   * same legality source as `targets`), so the ring only ever marks real
   * captures — including en passant, where the target square is empty.
   */
  const captureTargets = useMemo(() => {
    const squares = new Set<string>();
    for (const move of chess.moves({ verbose: true })) {
      if (move.captured || move.flags.includes("e")) squares.add(move.to);
    }
    return squares;
  }, [chess]);

  /**
   * Layered square highlights.
   *
   * `backgroundColor` can only hold one value so the layers are prioritised
   * (check > last move > selection); the legal-move dot rides on the
   * independent `backgroundImage` channel so both can show at once.
   */
  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = { ...(extraSquareStyles ?? {}) };

    if (lastMove) {
      for (const square of [lastMove.from, lastMove.to]) {
        styles[square] = {
          ...styles[square],
          backgroundColor: "var(--board-last-move)",
        };
      }
    }

    if (checkSquare) {
      styles[checkSquare] = {
        ...styles[checkSquare],
        backgroundColor: "var(--board-check)",
      };
    }

    if (selected) {
      styles[selected] = {
        ...styles[selected],
        backgroundColor: "var(--board-selected)",
      };
    }

    for (const square of targets) {
      styles[square] = {
        ...styles[square],
        ...(captureTargets.has(square) ? RING_STYLE : DOT_STYLE),
      };
    }

    return styles;
  }, [extraSquareStyles, lastMove, checkSquare, selected, targets, captureTargets]);

  const commitControlled = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece): boolean => {
      if (!onPositionMove) return false;
      const move = onPositionMove(from, to, promotion);
      if (!move) {
        playSound("illegal");
        return false;
      }
      setLocalSelected(null);
      setLocalPending(null);
      playSound(classifySound(move));
      onMoveMade?.(move);
      return true;
    },
    [onPositionMove, playSound, onMoveMade, setLocalSelected, setLocalPending],
  );

  const handlePieceDrop = useCallback(
    ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
      if (!allowMove || !targetSquare || gameOver) {
        if (allowMove && gameOver) playSound("illegal");
        return false;
      }

      // Only the player's own colour may be moved (multiplayer seats).
      if (playerColor && turn !== playerColor) {
        playSound("illegal");
        return false;
      }

      const from = sourceSquare as Square;
      const to = targetSquare as Square;

      // Promotion needs a choice from the player: park the move and open the
      // dialog rather than guessing a piece.
      if (needsPromotion(chess, from, to)) {
        if (controlled) setLocalPending({ from, to });
        else beginPromotion(from, to);
        return false;
      }

      if (controlled) {
        return commitControlled(from, to);
      }

      const move = commitMove(from, to);
      if (!move) {
        playSound("illegal");
        return false;
      }

      playSound(classifySound(move));
      onMoveMade?.(move);
      return true;
    },
    [
      allowMove,
      playerColor,
      turn,
      chess,
      gameOver,
      controlled,
      beginPromotion,
      commitMove,
      commitControlled,
      playSound,
      onMoveMade,
      setLocalPending,
    ],
  );

  const handleSquareClick = useCallback(
    ({ square }: { square: string }) => {
      if (!allowMove || gameOver) return;
      if (playerColor && turn !== playerColor) return;
      if (!controlled) {
        selectSquare(square as Square);
        return;
      }
      if (!onPositionMove) return;

      const sq = square as Square;
      if (localSelected && localSelected !== sq) {
        if (targets.includes(sq)) {
          if (needsPromotion(chess, localSelected, sq)) {
            setLocalPending({ from: localSelected, to: sq });
            return;
          }
          commitControlled(localSelected, sq);
          return;
        }
      }
      if (localSelected === sq) {
        setLocalSelected(null);
        return;
      }
      const dests = legalDestinations(chess, sq);
      setLocalSelected(dests.length > 0 ? sq : null);
    },
    [
      allowMove,
      playerColor,
      turn,
      gameOver,
      controlled,
      selectSquare,
      onPositionMove,
      localSelected,
      targets,
      chess,
      commitControlled,
      setLocalSelected,
      setLocalPending,
    ],
  );

  const completeLocalPromotion = useCallback(
    (piece: PromotionPiece) => {
      if (!localPending) return;
      commitControlled(localPending.from, localPending.to, piece);
    },
    [localPending, commitControlled],
  );

  const options = useMemo<ChessboardOptions>(
    () => ({
      id: "chessverse-board",
      position: fen,
      boardOrientation: orientation,
      pieces,
      showNotation: showCoordinates,
      animationDurationInMs: 180,
      allowDragging: allowMove && !gameOver,
      canDragPiece: ({ piece }) =>
        allowMove &&
        !gameOver &&
        piece.pieceType[0] === turn &&
        (!playerColor || piece.pieceType[0] === playerColor),
      onPieceDrop: handlePieceDrop,
      onSquareClick: handleSquareClick,
      squareStyles,
      darkSquareStyle: { backgroundColor: "var(--board-dark)" },
      lightSquareStyle: { backgroundColor: "var(--board-light)" },
      boardStyle: {
        display: "grid",
        gridTemplateColumns: "repeat(8, 1fr)",
        overflow: "hidden",
        width: "100%",
        height: "100%",
        position: "relative",
      },
      allowDrawingArrows: allowArrows,
      arrows: arrows ?? [],
      arrowOptions: {
        colors: { default: "#82b879", shift: "#e5b65c", ctrl: "#7eb6d9", alt: "#b6d6a6", meta: "#b6d6a6" },
        color: "#82b879",
        secondaryColor: "#e5b65c",
        tertiaryColor: "#7eb6d9",
        arrowLengthReducerDenominator: 4.2,
        sameTargetArrowLengthReducerDenominator: 1,
        arrowWidthDenominator: 7,
        activeArrowWidthMultiplier: 0.9,
        opacity: 0.85,
        activeOpacity: 1,
        arrowStartOffset: 0.15,
      },
    }),
    [
      fen,
      orientation,
      pieces,
      showCoordinates,
      allowMove,
      playerColor,
      gameOver,
      turn,
      handlePieceDrop,
      handleSquareClick,
      squareStyles,
      allowArrows,
      arrows,
    ],
  );

  const badgeEntries = useMemo(
    () =>
      squareBadges
        ? Object.entries(squareBadges).flatMap(([square, badge]) => {
            if (!badge) return [];
            const cell = squareToGrid(square, orientation);
            return cell ? [{ square, badge, ...cell }] : [];
          })
        : [],
    [squareBadges, orientation],
  );

  return (
    <div ref={ref} className={cn("relative w-full", className)}>
      <div
        className="relative aspect-square w-full overflow-hidden rounded-xl border border-[var(--board-border)] shadow-[0_1px_0_0_rgb(255_255_255/0.06)_inset,0_24px_60px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgb(255_255_255/0.03)]"
        style={{ backgroundColor: "var(--board-light)" }}
      >
        <ChessboardLib options={options} />
        {badgeEntries.length > 0 ? (
          <div
            className="pointer-events-none absolute inset-0 z-20 grid grid-cols-8 grid-rows-8"
            aria-hidden="true"
          >
            {badgeEntries.map(({ square, badge, row, col }) => (
              <div
                key={square}
                style={{ gridRow: row, gridColumn: col }}
                className="relative"
              >
                <span
                  title={badge.hint ?? badge.label}
                  className={cn(
                    "absolute left-1/2 top-0.5 z-20 inline-flex min-w-5 -translate-x-1/2 items-center justify-center rounded-full border px-1 py-0.5 text-[10px] font-bold leading-none shadow-[0_2px_6px_rgba(0,0,0,0.45)] backdrop-blur-sm sm:min-w-6 sm:px-1.5 sm:text-[11px]",
                    badge.className,
                  )}
                >
                  {badge.symbol || badge.label}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {controlled ? (
        <PromotionDialog
          pending={localPending}
          side={turn}
          onChoose={completeLocalPromotion}
          onCancel={() => setLocalPending(null)}
        />
      ) : (
        <PromotionDialog pending={storePendingPromotion} />
      )}
    </div>
  );
}

/** Choose the most significant sound for a completed move. */
function classifySound(move: Move): SoundKind {
  const after = new Chess(move.after);
  if (move.isPromotion()) return "promote";
  if (after.isCheckmate() || after.isCheck()) return "check";
  if (move.isCapture()) return "capture";
  if (move.isKingsideCastle() || move.isQueensideCastle()) return "castle";
  return "move";
}

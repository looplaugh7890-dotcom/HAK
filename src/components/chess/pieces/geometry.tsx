import type { JSX } from "react";

/**
 * Original ChessVerse piece artwork.
 *
 * All geometry below is authored for this project on a 45x45 grid (the
 * conventional chess SVG canvas). We deliberately do NOT ship the widely used
 * Cburnett SVG set: it is CC BY-SA / GFDL licensed, which would impose
 * share-alike obligations on the rest of the application.
 *
 * Each shape is a set of primitives rather than one opaque path so the
 * silhouettes stay readable at 24px and can be re-skinned per piece set.
 */

export type PieceCode = "P" | "N" | "B" | "R" | "Q" | "K";
export type PiecePieceType = `w${PieceCode}` | `b${PieceCode}`;

/** Shared pedestal used by every piece for visual coherence. */
function Base() {
  return (
    <>
      <rect x="10.6" y="33.4" width="23.8" height="5.9" rx="2.3" />
      <rect x="13.2" y="30.9" width="18.6" height="3.2" rx="1.5" />
    </>
  );
}

function Pawn() {
  return (
    <>
      <circle cx="22.5" cy="14.4" r="5.5" />
      <path d="M18.5 19.4c-1.4 1.4-2 3.2-1.8 5 .3 2.8 2.8 4 3.6 6.2.5 1.4.3 2.2.4 3h6.2c.1-.8-.1-1.6.4-3 .8-2.2 3.3-3.4 3.6-6.2.2-1.8-.4-3.6-1.8-5z" />
      <Base />
    </>
  );
}

function Rook() {
  return (
    <>
      <path d="M11.4 9.4h5.1v4.4h3.3V9.4h5.4v4.4h3.3V9.4h5.1v9.9H11.4z" />
      <path d="M14.6 20.6h15.8l-1.5 5.6H16.1z" />
      <path d="M15.9 27.6h13.2l-1 3.3H16.9z" />
      <Base />
    </>
  );
}

function Knight() {
  return (
    <>
      <path d="M13.6 33.6c0-5 2.2-8.2 4.6-11.2 2-2.5 3.2-4.2 3-6l-3.6-1.8 1.8-4c2 2 4.8 3.2 7.4 3.2 4.4 0 7.6 3.4 7.6 8 0 4.6-2.2 8.4-4.2 11.8z" />
      {/* mane accent keeps the silhouette legible on dark squares */}
      <path
        d="M20.6 17.2c1.9 1.7 4.4 2.6 7 2.6"
        fill="none"
        strokeWidth={1.1}
        strokeLinecap="round"
      />
      <circle cx="24.6" cy="18.6" r="1.15" className="piece-detail" />
      <Base />
    </>
  );
}

function Bishop() {
  return (
    <>
      <circle cx="22.5" cy="8.7" r="2.7" />
      <path d="M22.5 11.6c5.1 3 8.9 8 8.9 13 0 4.2-4 7.2-8.9 7.2s-8.9-3-8.9-7.2c0-5 3.8-10 8.9-13z" />
      <path
        d="M22.5 16.4l4.2 6.4"
        fill="none"
        strokeWidth={1.2}
        strokeLinecap="round"
      />
      <rect x="16.2" y="30.4" width="12.6" height="3.2" rx="1.4" />
      <Base />
    </>
  );
}

function Queen() {
  return (
    <>
      <path d="M9.8 17.6 13 24.5l3.2-13.1 3.2 13.1 3.1-15.3 3.1 15.3 3.2-13.1 3.2 13.1 3.2-6.9-1.8 11.8H11.6z" />
      <circle cx="9.8" cy="17.6" r="2.2" />
      <circle cx="16.2" cy="11.4" r="2.2" />
      <circle cx="22.5" cy="9.2" r="2.5" />
      <circle cx="28.8" cy="11.4" r="2.2" />
      <circle cx="35.2" cy="17.6" r="2.2" />
      <path d="M12.8 29.4h19.4l-1.2 4.2H14z" />
      <Base />
    </>
  );
}

function King() {
  return (
    <>
      <path d="M21.1 4.6h2.8v2.9h2.8v2.9h-2.8v3.7h-2.8V10.4h-2.8V7.5h2.8z" />
      <path d="M22.5 14.2c5.9 0 10.7 4.2 10.7 9.4 0 3.8-2.6 6.6-5.6 8.2H17.4c-3-1.6-5.6-4.4-5.6-8.2 0-5.2 4.8-9.4 10.7-9.4z" />
      <rect x="15.2" y="30.4" width="14.6" height="3.2" rx="1.4" />
      <Base />
    </>
  );
}

const SHAPES: Record<PieceCode, () => JSX.Element> = {
  P: Pawn,
  N: Knight,
  B: Bishop,
  R: Rook,
  Q: Queen,
  K: King,
};

export interface PieceRenderContext {
  fill: string;
  stroke: string;
  strokeWidth: number;
  detail?: string;
}

/**
 * Render a single piece as an SVG element compatible with react-chessboard's
 * `pieces` option.
 */
export function renderPiece(
  type: PiecePieceType,
  ctx: PieceRenderContext,
): (props?: { svgStyle?: React.CSSProperties }) => JSX.Element {
  const code = type[1] as PieceCode;
  const Shape = SHAPES[code];

  return function Piece({ svgStyle } = {}) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        version="1.1"
        viewBox="0 0 45 45"
        width="100%"
        height="100%"
        style={svgStyle}
        aria-hidden="true"
      >
        <g
          fill={ctx.fill}
          stroke={ctx.stroke}
          strokeWidth={ctx.strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="piece-body"
        >
          <Shape />
        </g>
        <style>{`.piece-body .piece-detail{fill:${ctx.detail ?? ctx.stroke};stroke:none}`}</style>
      </svg>
    );
  };
}

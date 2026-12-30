import type { JSX } from "react";

/**
 * Original ChessVerse piece artwork.
 *
 * All geometry below is authored for this project on a 45x45 grid (the
 * conventional chess SVG canvas). We deliberately do NOT ship the widely used
 * Cburnett SVG set: it is CC BY-SA / GFDL licensed, which would impose
 * share-alike obligations on the rest of the application.
 *
 * Four original silhouette families make the sets look genuinely different:
 * `classic` (balanced house shapes), `staunton` (warm carved-wood profile),
 * `neo` (bold flat silhouettes in the chess.com mould) and `tournament`
 * (crisp outlined pieces in the lichess mould). Palette treatments in
 * `piece-sets.ts` combine with these families into the selectable sets.
 */

export type PieceCode = "P" | "N" | "B" | "R" | "Q" | "K";
export type PiecePieceType = `w${PieceCode}` | `b${PieceCode}`;
export type PieceFamily = "classic" | "staunton" | "neo" | "tournament";

type ShapeMap = Record<PieceCode, () => JSX.Element>;

/* ----------------------------- Classic family ---------------------------- */

/** Shared pedestal used by every classic piece for visual coherence. */
function ClassicBase() {
  return (
    <>
      <rect x="10.6" y="33.4" width="23.8" height="5.9" rx="2.3" />
      <rect x="13.2" y="30.9" width="18.6" height="3.2" rx="1.5" />
    </>
  );
}

function ClassicPawn() {
  return (
    <>
      <circle cx="22.5" cy="14.4" r="5.5" />
      <path d="M18.5 19.4c-1.4 1.4-2 3.2-1.8 5 .3 2.8 2.8 4 3.6 6.2.5 1.4.3 2.2.4 3h6.2c.1-.8-.1-1.6.4-3 .8-2.2 3.3-3.4 3.6-6.2.2-1.8-.4-3.6-1.8-5z" />
      <ClassicBase />
    </>
  );
}

function ClassicRook() {
  return (
    <>
      <path d="M11.4 9.4h5.1v4.4h3.3V9.4h5.4v4.4h3.3V9.4h5.1v9.9H11.4z" />
      <path d="M14.6 20.6h15.8l-1.5 5.6H16.1z" />
      <path d="M15.9 27.6h13.2l-1 3.3H16.9z" />
      <ClassicBase />
    </>
  );
}

function ClassicKnight() {
  return (
    <>
      <path d="M13.6 33.6c0-5 2.2-8.2 4.6-11.2 2-2.5 3.2-4.2 3-6l-3.6-1.8 1.8-4c2 2 4.8 3.2 7.4 3.2 4.4 0 7.6 3.4 7.6 8 0 4.6-2.2 8.4-4.2 11.8z" />
      <path
        d="M20.6 17.2c1.9 1.7 4.4 2.6 7 2.6"
        fill="none"
        strokeWidth={1.1}
        strokeLinecap="round"
      />
      <circle cx="24.6" cy="18.6" r="1.15" className="piece-detail" />
      <ClassicBase />
    </>
  );
}

function ClassicBishop() {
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
      <ClassicBase />
    </>
  );
}

function ClassicQueen() {
  return (
    <>
      <path d="M9.8 17.6 13 24.5l3.2-13.1 3.2 13.1 3.1-15.3 3.1 15.3 3.2-13.1 3.2 13.1 3.2-6.9-1.8 11.8H11.6z" />
      <circle cx="9.8" cy="17.6" r="2.2" />
      <circle cx="16.2" cy="11.4" r="2.2" />
      <circle cx="22.5" cy="9.2" r="2.5" />
      <circle cx="28.8" cy="11.4" r="2.2" />
      <circle cx="35.2" cy="17.6" r="2.2" />
      <path d="M12.8 29.4h19.4l-1.2 4.2H14z" />
      <ClassicBase />
    </>
  );
}

function ClassicKing() {
  return (
    <>
      <path d="M21.1 4.6h2.8v2.9h2.8v2.9h-2.8v3.7h-2.8V10.4h-2.8V7.5h2.8z" />
      <path d="M22.5 14.2c5.9 0 10.7 4.2 10.7 9.4 0 3.8-2.6 6.6-5.6 8.2H17.4c-3-1.6-5.6-4.4-5.6-8.2 0-5.2 4.8-9.4 10.7-9.4z" />
      <rect x="15.2" y="30.4" width="14.6" height="3.2" rx="1.4" />
      <ClassicBase />
    </>
  );
}

/* ---------------------------- Staunton family ---------------------------- */

function StauntonBase() {
  return (
    <>
      <path d="M10.2 37.8h24.6l-1.1 2.2H11.3z" />
      <rect x="11.6" y="33.2" width="21.8" height="4.8" rx="2.1" />
      <rect x="13.6" y="30.2" width="17.8" height="3.2" rx="1.3" />
    </>
  );
}

function StauntonPawn() {
  return (
    <>
      <circle cx="22.5" cy="13.6" r="5.5" />
      <rect x="16.6" y="18.6" width="11.8" height="2.8" rx="1.4" />
      <path d="M18.2 21.4h8.6c-.7 2.8-1.5 5.2-1.1 8 .3 2 1.4 3.3 2.5 4.4H16.8c1.1-1.1 2.2-2.4 2.5-4.4.4-2.8-.4-5.2-1.1-8z" />
      <StauntonBase />
    </>
  );
}

function StauntonRook() {
  return (
    <>
      <path d="M11.2 9.2h4.8v4h3.2v-4h6.6v4h3.2v-4h4.8v9.4l-2.4 1.8H13.6l-2.4-1.8z" />
      <path d="M14 20.4h17l-1.8 9.4H15.8z" />
      <rect x="13.4" y="29.4" width="18.2" height="2.8" rx="1.2" />
      <StauntonBase />
    </>
  );
}

function StauntonKnight() {
  return (
    <>
      <path d="M13.4 33.6c-.2-4.8 1.6-8.6 4.6-11.4 2-1.8 3.6-4 4.2-6.4l-3.8-1.4 2.4-4.6c2.2 1.9 4.6 3 7.2 3.4 4.6.7 7.8 4 8 8.4.2 4.6-2 9-5.2 12.4z" />
      <path
        d="M22.6 17.4c1.6 1.8 3.8 2.8 6.2 3"
        fill="none"
        strokeWidth={1.1}
        strokeLinecap="round"
      />
      <circle cx="25.4" cy="19" r="1.1" className="piece-detail" />
      <StauntonBase />
    </>
  );
}

function StauntonBishop() {
  return (
    <>
      <circle cx="22.5" cy="8.2" r="2.6" />
      <path d="M22.5 11.2c5 2.8 8.2 7.6 8.2 12.4 0 3.8-2.4 6.6-4.8 8.2H19.1c-2.4-1.6-4.8-4.4-4.8-8.2 0-4.8 3.2-9.6 8.2-12.4z" />
      <path
        d="M22.5 16.8 27 23.6"
        fill="none"
        strokeWidth={1.2}
        strokeLinecap="round"
      />
      <rect x="15" y="29.4" width="15" height="2.8" rx="1.2" />
      <StauntonBase />
    </>
  );
}

function StauntonQueen() {
  return (
    <>
      <path d="M10 16.4 12.9 25l3.1-13 3.2 12.6L22.5 9l3.3 15.6 3.2-12.6 3.1 13 2.9-8.6-1.8 13.4H11.8z" />
      <circle cx="10" cy="14.8" r="2.1" />
      <circle cx="16" cy="10.4" r="2.1" />
      <circle cx="22.5" cy="7.4" r="2.3" />
      <circle cx="29" cy="10.4" r="2.1" />
      <circle cx="35" cy="14.8" r="2.1" />
      <rect x="11.6" y="28.8" width="21.8" height="2.4" rx="1.1" />
      <StauntonBase />
    </>
  );
}

function StauntonKing() {
  return (
    <>
      <path d="M21.2 4.2h2.6V7h2.8v2.6h-2.8v3.8h-2.6V9.6h-2.8V7h2.8z" />
      <path d="M22.5 13.2c5.8 0 10.4 4 10.4 8.8 0 3.8-2.8 6.6-5.8 8.2H18c-3-1.6-5.8-4.4-5.8-8.2 0-4.8 4.6-8.8 10.3-8.8z" />
      <path
        d="M17.4 24.2h10.2"
        fill="none"
        strokeWidth={1}
        strokeLinecap="round"
      />
      <rect x="15" y="29.8" width="15" height="2.8" rx="1.2" />
      <StauntonBase />
    </>
  );
}

/* ------------------------------ Neo family ------------------------------- */

function NeoBase() {
  return <rect x="9.8" y="32.8" width="25.4" height="6.6" rx="3.2" />;
}

function NeoPawn() {
  return (
    <>
      <circle cx="22.5" cy="12.8" r="6.4" />
      <path d="M16.4 20.8h12.2c-.8 2.8-2 5.2-1.6 8l1.6 4.8H16.4l1.6-4.8c.4-2.8-.8-5.2-1.6-8z" />
      <NeoBase />
    </>
  );
}

function NeoRook() {
  return (
    <>
      <path d="M10.8 9h5.4v4.2h3.2V9h6.2v4.2h3.2V9h5.4v10.6l-3 2.2v11.4H13.8V21.8l-3-2.2z" />
      <NeoBase />
    </>
  );
}

function NeoKnight() {
  return (
    <>
      <path d="M13.2 33.2c.2-4.8 2.2-8.6 5.2-11.8 2.2-2.4 3.8-4.8 3.6-7.4l-4-1.4 2.6-5c2.6 1.9 5.4 2.9 8.2 3.2 4.6.5 7.6 3.6 7.6 8 0 5-2.2 9.4-4.8 14.4z" />
      <path d="M21.4 18.4c1.8 1.6 4 2.6 6.4 2.8" className="piece-line" />
      <circle cx="25.8" cy="18.4" r="1.15" className="piece-detail" />
      <NeoBase />
    </>
  );
}

function NeoBishop() {
  return (
    <>
      <circle cx="22.5" cy="8.4" r="2.8" />
      <path d="M22.5 11.6c5.4 2.6 8.8 7.6 8.8 12.6 0 4-3.2 7-6 8.6H19.7c-2.8-1.6-6-4.6-6-8.6 0-5 3.4-10 8.8-12.6z" />
      <path d="M22.5 17.4 26.6 24" className="piece-line" />
      <NeoBase />
    </>
  );
}

function NeoQueen() {
  return (
    <>
      <path d="M9.5 14 13.5 22 16.5 9.5 19.2 23 22.5 7 25.8 23 28.5 9.5 31.5 22 35.5 14 32.6 28H12.4z" />
      <circle cx="9.5" cy="12.2" r="2.3" />
      <circle cx="16.5" cy="7.8" r="2.3" />
      <circle cx="22.5" cy="5.4" r="2.5" />
      <circle cx="28.5" cy="7.8" r="2.3" />
      <circle cx="35.5" cy="12.2" r="2.3" />
      <NeoBase />
    </>
  );
}

function NeoKing() {
  return (
    <>
      <path d="M20.8 4.2h3.4v3.1h3.2v3.4h-3.2v3.5h-3.4V10.7h-3.2V7.3h3.2z" />
      <path d="M22.5 13.8c6 0 11 4.2 11 9.4 0 4-3 7.2-6 9H17.5c-3-1.8-6-5-6-9 0-5.2 5-9.4 11-9.4z" />
      <NeoBase />
    </>
  );
}

/* --------------------------- Tournament family --------------------------- */

function TournamentBase() {
  return (
    <>
      <path d="M10.4 37.4h24.2l-.8 2H11.2z" />
      <rect x="11.4" y="33.4" width="22.2" height="4.2" rx="1.6" />
      <rect x="13.8" y="30.8" width="17.4" height="2.8" rx="1" />
    </>
  );
}

function TournamentPawn() {
  return (
    <>
      <circle cx="22.5" cy="13.4" r="4.9" />
      <path d="M18.4 18.6h8.2c-.5 1.8-1 3.6-.8 5.6.2 2 1.2 3.6 2.4 4.8H16.8c1.2-1.2 2.2-2.8 2.4-4.8.2-2-.3-3.8-.8-5.6z" />
      <path d="M17.2 24.2h10.6" className="piece-line" />
      <TournamentBase />
    </>
  );
}

function TournamentRook() {
  return (
    <>
      <path d="M11.4 9.6h4.4v3.8h4.2V9.6h4.8v3.8h4.2V9.6h4.4v9.2l-2.6 1.8v10.2H14V20.6l-2.6-1.8z" />
      <path d="M14 24.6h17" className="piece-line" />
      <TournamentBase />
    </>
  );
}

function TournamentKnight() {
  return (
    <>
      <path d="M13.6 33.4c-.2-4.8 1.6-8.8 4.8-11.6 2-1.8 3.4-3.8 4-6.2l-3.8-1.6 2.4-4.6c2.2 1.9 4.6 3 7.2 3.2 4.4.5 7.4 3.6 7.6 8 .2 4.8-2 9.2-5.2 12.8z" />
      <path d="M21.8 18.2c1.8 1.8 4.2 2.8 6.8 3" className="piece-line" />
      <circle cx="25.2" cy="18.8" r="1.05" className="piece-detail" />
      <path d="M27.8 24.2c.8.5 1.8.7 2.8.6" className="piece-line" />
      <TournamentBase />
    </>
  );
}

function TournamentBishop() {
  return (
    <>
      <circle cx="22.5" cy="8.4" r="2.4" />
      <path d="M22.5 11.2c4.8 2.8 8 7.6 8 12.2 0 3.8-2.4 6.4-4.8 8H19.3c-2.4-1.6-4.8-4.2-4.8-8 0-4.6 3.2-9.4 8-12.2z" />
      <path d="M22.5 16.6 26.8 23" className="piece-line" />
      <rect x="15.2" y="29.8" width="14.6" height="2.6" rx="1" />
      <TournamentBase />
    </>
  );
}

function TournamentQueen() {
  return (
    <>
      <path d="M10.2 16.4 13 25.2l3-12.4 3.2 12.4L22.5 9.4l3.3 15.8 3.2-12.4 3 12.4 2.8-8.8-1.6 13H11.8z" />
      <circle cx="10.2" cy="14.8" r="2.1" />
      <circle cx="16" cy="10.2" r="2.1" />
      <circle cx="22.5" cy="6.8" r="2.3" />
      <circle cx="29" cy="10.2" r="2.1" />
      <circle cx="34.8" cy="14.8" r="2.1" />
      <path d="M12.6 27.4h19.8" className="piece-line" />
      <TournamentBase />
    </>
  );
}

function TournamentKing() {
  return (
    <>
      <path d="M21.3 4.4h2.4v2.8h2.8v2.4h-2.8v3.6h-2.4V9.6h-2.8V7.2h2.8z" />
      <path d="M22.5 13.2c5.6 0 10.2 4 10.2 8.8 0 3.8-2.8 6.6-5.8 8.2H18.1c-3-1.6-5.8-4.4-5.8-8.2 0-4.8 4.6-8.8 10.2-8.8z" />
      <path d="M17 23.4h11" className="piece-line" />
      <rect x="15" y="30.2" width="15" height="2.6" rx="1" />
      <TournamentBase />
    </>
  );
}

/* ------------------------------ Family maps ------------------------------ */

const FAMILIES: Record<PieceFamily, ShapeMap> = {
  classic: {
    P: ClassicPawn,
    N: ClassicKnight,
    B: ClassicBishop,
    R: ClassicRook,
    Q: ClassicQueen,
    K: ClassicKing,
  },
  staunton: {
    P: StauntonPawn,
    N: StauntonKnight,
    B: StauntonBishop,
    R: StauntonRook,
    Q: StauntonQueen,
    K: StauntonKing,
  },
  neo: {
    P: NeoPawn,
    N: NeoKnight,
    B: NeoBishop,
    R: NeoRook,
    Q: NeoQueen,
    K: NeoKing,
  },
  tournament: {
    P: TournamentPawn,
    N: TournamentKnight,
    B: TournamentBishop,
    R: TournamentRook,
    Q: TournamentQueen,
    K: TournamentKing,
  },
};

export interface PieceRenderContext {
  fill: string;
  stroke: string;
  strokeWidth: number;
  /** Detail colour for eyes/inner lines (defaults to the stroke colour). */
  detail?: string;
  /** Stroke width for detail lines drawn inside the silhouette. */
  lineWidth?: number;
}

/**
 * Render a single piece as an SVG element compatible with react-chessboard's
 * `pieces` option.
 */
export function renderPiece(
  type: PiecePieceType,
  ctx: PieceRenderContext,
  family: PieceFamily = "classic",
): (props?: { svgStyle?: React.CSSProperties }) => JSX.Element {
  const code = type[1] as PieceCode;
  const Shape = FAMILIES[family][code];
  const detail = ctx.detail ?? ctx.stroke;
  const lineWidth = ctx.lineWidth ?? ctx.strokeWidth;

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
        <style>{`.piece-body .piece-detail{fill:${detail};stroke:none}.piece-body .piece-line{fill:none;stroke:${detail};stroke-width:${lineWidth};stroke-linecap:round;stroke-linejoin:round}`}</style>
      </svg>
    );
  };
}

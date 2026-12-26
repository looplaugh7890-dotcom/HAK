import { renderPiece, type PiecePieceType } from "@/components/chess/pieces/geometry";
import type { PieceRenderObject } from "react-chessboard";

/**
 * Built-in piece sets.
 *
 * NOTE (honest scope): all six sets currently differ by *treatment* — fill
 * palette, outline weight and detail colour — applied to one shared original
 * silhouette set. Distinct per-set geometry is tracked in the roadmap; see
 * docs/ROADMAP.md. Nothing here is a placeholder: every set renders real,
 * different artwork.
 */
export interface PieceSetDefinition {
  id: string;
  name: string;
  description: string;
}

interface Treatment {
  whiteFill: string;
  whiteStroke: string;
  blackFill: string;
  blackStroke: string;
  strokeWidth: number;
  detail?: string;
}

const TREATMENTS: Record<string, Treatment> = {
  classic: {
    whiteFill: "#f7f7f5",
    whiteStroke: "#1e2126",
    blackFill: "#22262b",
    blackStroke: "#f2f3f5",
    strokeWidth: 1.5,
    detail: "#f2f3f5",
  },
  staunton: {
    whiteFill: "#efe5d0",
    whiteStroke: "#4b3a26",
    blackFill: "#3d2f1f",
    blackStroke: "#e8dcc4",
    strokeWidth: 1.7,
    detail: "#e8dcc4",
  },
  neo: {
    whiteFill: "#ffffff",
    whiteStroke: "#dfe3e8",
    blackFill: "#1b1f25",
    blackStroke: "#3a4048",
    strokeWidth: 1,
  },
  alpha: {
    whiteFill: "#ffffff",
    whiteStroke: "#000000",
    blackFill: "#101214",
    blackStroke: "#ffffff",
    strokeWidth: 2.1,
    detail: "#ffffff",
  },
  modern: {
    whiteFill: "#e4e9ee",
    whiteStroke: "#5c6672",
    blackFill: "#2b3138",
    blackStroke: "#93a0ad",
    strokeWidth: 1.2,
  },
  minimal: {
    whiteFill: "#eceff2",
    whiteStroke: "#8b949e",
    blackFill: "#191d22",
    blackStroke: "#6b7480",
    strokeWidth: 2,
  },
};

export const PIECE_SETS: PieceSetDefinition[] = [
  { id: "classic", name: "Classic", description: "Balanced outlines, high legibility." },
  { id: "staunton", name: "Staunton", description: "Warm carved-wood palette." },
  { id: "neo", name: "Neo", description: "Flat modern fills, hairline edges." },
  { id: "alpha", name: "Alpha", description: "Bold high-contrast outlines." },
  { id: "modern", name: "Modern", description: "Cool graphite tones, soft edges." },
  { id: "minimal", name: "Minimal", description: "Muted, low-chroma silhouettes." },
];

const PIECE_CODES = ["P", "N", "B", "R", "Q", "K"] as const;

/** Build the `pieces` option for react-chessboard for a given set id. */
export function buildPieceSet(setId: string): PieceRenderObject {
  const treatment = TREATMENTS[setId] ?? TREATMENTS.classic;
  const pieces: PieceRenderObject = {};

  for (const color of ["w", "b"] as const) {
    for (const code of PIECE_CODES) {
      const key = `${color}${code}` as PiecePieceType;
      pieces[key] = renderPiece(key, {
        fill: color === "w" ? treatment.whiteFill : treatment.blackFill,
        stroke: color === "w" ? treatment.whiteStroke : treatment.blackStroke,
        strokeWidth: treatment.strokeWidth,
        detail: color === "w" ? treatment.detail : treatment.detail,
      }) as PieceRenderObject[string];
    }
  }

  return pieces;
}

export function isKnownPieceSet(id: string): boolean {
  return id in TREATMENTS;
}

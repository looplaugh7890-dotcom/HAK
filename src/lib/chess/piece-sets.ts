import {
  renderPiece,
  type PieceFamily,
  type PiecePieceType,
} from "@/components/chess/pieces/geometry";
import type { PieceRenderObject } from "react-chessboard";

/**
 * Built-in piece sets.
 *
 * Every set is original geometry authored for this project (see
 * `components/chess/pieces/geometry.tsx`). Four distinct silhouette families
 * — classic, carved Staunton, bold flat Neo and crisp outlined Tournament —
 * are combined with palettes, so sets differ in shape as well as colour.
 * No third-party (e.g. CC BY-SA Cburnett) artwork is bundled.
 */
export interface PieceSetDefinition {
  id: string;
  name: string;
  description: string;
}

interface PieceTreatment {
  family: PieceFamily;
  whiteFill: string;
  whiteStroke: string;
  blackFill: string;
  blackStroke: string;
  whiteDetail?: string;
  blackDetail?: string;
  strokeWidth: number;
  lineWidth?: number;
}

interface PieceSetEntry extends PieceSetDefinition {
  treatment: PieceTreatment;
}

const PIECE_SET_ENTRIES: readonly PieceSetEntry[] = [
  {
    id: "classic",
    name: "Classic",
    description: "Balanced outlines, high legibility.",
    treatment: {
      family: "classic",
      whiteFill: "#f7f7f5",
      whiteStroke: "#1e2126",
      blackFill: "#22262b",
      blackStroke: "#f2f3f5",
      whiteDetail: "#1e2126",
      blackDetail: "#f2f3f5",
      strokeWidth: 1.5,
    },
  },
  {
    id: "staunton",
    name: "Staunton",
    description: "Carved wooden tournament profile.",
    treatment: {
      family: "staunton",
      whiteFill: "#f4e6c8",
      whiteStroke: "#5b3a1e",
      blackFill: "#4a2c16",
      blackStroke: "#e8d0a6",
      whiteDetail: "#5b3a1e",
      blackDetail: "#e8d0a6",
      strokeWidth: 1.5,
    },
  },
  {
    id: "neo",
    name: "Neo",
    description: "Bold flat silhouettes, app-board style.",
    treatment: {
      family: "neo",
      whiteFill: "#ffffff",
      whiteStroke: "#1f2226",
      blackFill: "#2b2e34",
      blackStroke: "#101215",
      whiteDetail: "#1f2226",
      blackDetail: "#f4f5f6",
      strokeWidth: 1.2,
      lineWidth: 1.3,
    },
  },
  {
    id: "tournament",
    name: "Tournament",
    description: "Crisp outlined pieces with fine detail.",
    treatment: {
      family: "tournament",
      whiteFill: "#fdfdfb",
      whiteStroke: "#1a1c1f",
      blackFill: "#1d1f22",
      blackStroke: "#f1efe9",
      whiteDetail: "#1a1c1f",
      blackDetail: "#f1efe9",
      strokeWidth: 1.35,
      lineWidth: 1.1,
    },
  },
  {
    id: "alpha",
    name: "Alpha",
    description: "Bold high-contrast outlines.",
    treatment: {
      family: "classic",
      whiteFill: "#ffffff",
      whiteStroke: "#000000",
      blackFill: "#101214",
      blackStroke: "#ffffff",
      whiteDetail: "#000000",
      blackDetail: "#ffffff",
      strokeWidth: 2.1,
    },
  },
  {
    id: "modern",
    name: "Modern",
    description: "Cool graphite tones, soft edges.",
    treatment: {
      family: "classic",
      whiteFill: "#e4e9ee",
      whiteStroke: "#5c6672",
      blackFill: "#2b3138",
      blackStroke: "#93a0ad",
      whiteDetail: "#5c6672",
      blackDetail: "#93a0ad",
      strokeWidth: 1.2,
    },
  },
  {
    id: "minimal",
    name: "Minimal",
    description: "Muted, low-chroma silhouettes.",
    treatment: {
      family: "classic",
      whiteFill: "#eceff2",
      whiteStroke: "#8b949e",
      blackFill: "#191d22",
      blackStroke: "#6b7480",
      whiteDetail: "#8b949e",
      blackDetail: "#6b7480",
      strokeWidth: 2,
    },
  },
  {
    id: "royal",
    name: "Royal",
    description: "Cream and gilded violet.",
    treatment: {
      family: "classic",
      whiteFill: "#fbf1dc",
      whiteStroke: "#6f4b17",
      blackFill: "#3b2459",
      blackStroke: "#e6c77a",
      whiteDetail: "#6f4b17",
      blackDetail: "#f0d491",
      strokeWidth: 1.7,
    },
  },
];

export const PIECE_SETS: PieceSetDefinition[] = PIECE_SET_ENTRIES.map(
  ({ id, name, description }) => ({ id, name, description }),
);

const TREATMENTS: Record<string, PieceTreatment> = Object.fromEntries(
  PIECE_SET_ENTRIES.map((entry) => [entry.id, entry.treatment]),
);

const PIECE_CODES = ["P", "N", "B", "R", "Q", "K"] as const;

/** Build the `pieces` option for react-chessboard for a given set id. */
export function buildPieceSet(setId: string): PieceRenderObject {
  const treatment = TREATMENTS[setId] ?? TREATMENTS.classic;
  const pieces: PieceRenderObject = {};

  for (const color of ["w", "b"] as const) {
    for (const code of PIECE_CODES) {
      const key = `${color}${code}` as PiecePieceType;
      pieces[key] = renderPiece(
        key,
        {
          fill: color === "w" ? treatment.whiteFill : treatment.blackFill,
          stroke: color === "w" ? treatment.whiteStroke : treatment.blackStroke,
          strokeWidth: treatment.strokeWidth,
          detail: color === "w" ? treatment.whiteDetail : treatment.blackDetail,
          lineWidth: treatment.lineWidth,
        },
        treatment.family,
      ) as PieceRenderObject[string];
    }
  }

  return pieces;
}

export function isKnownPieceSet(id: string): boolean {
  return id in TREATMENTS;
}

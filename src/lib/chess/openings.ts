/**
 * Opening identification by longest SAN-prefix match against a curated book.
 *
 * This is a deliberately small, hand-checked table covering the openings that
 * account for the vast majority of real games. It is not a replacement for a
 * full ECO database: when nothing matches we honestly return `undefined`
 * rather than inventing an opening name.
 */
export interface OpeningEntry {
  eco: string;
  name: string;
  variation?: string;
  /** SAN move sequence from the initial position. */
  moves: string[];
}

export const OPENING_BOOK: OpeningEntry[] = [
  // --- Open games (1. e4 e5) ------------------------------------------------
  { eco: "C60", name: "Ruy Lopez", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5"] },
  { eco: "C67", name: "Ruy Lopez", variation: "Berlin Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6"] },
  { eco: "C68", name: "Ruy Lopez", variation: "Morphy Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"] },
  { eco: "C62", name: "Ruy Lopez", variation: "Steinitz Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "d6"] },
  { eco: "C65", name: "Ruy Lopez", variation: "Berlin Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O"] },
  { eco: "C50", name: "Italian Game", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4"] },
  { eco: "C53", name: "Italian Game", variation: "Giuoco Piano", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3"] },
  { eco: "C54", name: "Italian Game", variation: "Giuoco Pianissimo", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3"] },
  { eco: "C44", name: "Scotch Game", moves: ["e4", "e5", "Nf3", "Nc6", "d4"] },
  { eco: "C42", name: "Petrov Defence", moves: ["e4", "e5", "Nf3", "Nf6"] },
  { eco: "C41", name: "Philidor Defence", moves: ["e4", "e5", "Nf3", "d6"] },
  { eco: "C46", name: "Four Knights Game", moves: ["e4", "e5", "Nf3", "Nc6", "Nc3"] },
  { eco: "C47", name: "Four Knights Game", variation: "Spanish Variation", moves: ["e4", "e5", "Nf3", "Nc6", "Nc3", "Nf6", "Bb5"] },
  { eco: "C30", name: "King's Gambit", moves: ["e4", "e5", "f4"] },
  { eco: "C33", name: "King's Gambit Accepted", moves: ["e4", "e5", "f4", "exf4"] },
  { eco: "C23", name: "Bishop's Opening", moves: ["e4", "e5", "Bc4"] },
  { eco: "C25", name: "Vienna Game", moves: ["e4", "e5", "Nc3"] },
  { eco: "C27", name: "Vienna Game", variation: "Frankenstein-Dracula", moves: ["e4", "e5", "Nc3", "Nf6", "Bc4", "Nxe4"] },
  { eco: "C20", name: "King's Pawn Game", moves: ["e4", "e5"] },
  { eco: "C21", name: "Center Game", moves: ["e4", "e5", "d4"] },
  { eco: "B10", name: "Caro-Kann Defence", moves: ["e4", "c6"] },
  { eco: "B12", name: "Caro-Kann Defence", variation: "Advance Variation", moves: ["e4", "c6", "d4", "d5", "e5"] },
  { eco: "B18", name: "Caro-Kann Defence", variation: "Classical Variation", moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4"] },

  // --- Sicilian (1. e4 c5) --------------------------------------------------
  { eco: "B20", name: "Sicilian Defence", moves: ["e4", "c5"] },
  { eco: "B22", name: "Sicilian Defence", variation: "Alapin Variation", moves: ["e4", "c5", "c3"] },
  { eco: "B23", name: "Sicilian Defence", variation: "Closed Variation", moves: ["e4", "c5", "Nc3"] },
  { eco: "B30", name: "Sicilian Defence", variation: "Rossolimo Variation", moves: ["e4", "c5", "Nf3", "Nc6", "Bb5"] },
  { eco: "B40", name: "Sicilian Defence", variation: "Kan Variation", moves: ["e4", "c5", "Nf3", "e6"] },
  { eco: "B50", name: "Sicilian Defence", moves: ["e4", "c5", "Nf3", "d6"] },
  { eco: "B52", name: "Sicilian Defence", variation: "Canal-Sokolsky Attack", moves: ["e4", "c5", "Nf3", "d6", "Bc4"] },
  { eco: "B70", name: "Sicilian Defence", variation: "Dragon Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6"] },
  { eco: "B90", name: "Sicilian Defence", variation: "Najdorf Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"] },
  { eco: "B92", name: "Sicilian Defence", variation: "Najdorf, Opocensky Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be2"] },
  { eco: "B21", name: "Sicilian Defence", variation: "Smith-Morra Gambit", moves: ["e4", "c5", "d4", "cxd4", "c3"] },
  { eco: "B23", name: "Sicilian Defence", variation: "Closed Variation", moves: ["e4", "c5", "Nc3", "Nc6"] },
  { eco: "B40", name: "Sicilian Defence", variation: "French Variation", moves: ["e4", "c5", "Nf3", "e6", "d4", "cxd4", "Nxd4"] },
  { eco: "B35", name: "Sicilian Defence", variation: "Accelerated Dragon", moves: ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4", "g6"] },
  { eco: "B42", name: "Sicilian Defence", variation: "Kan Variation", moves: ["e4", "c5", "Nf3", "e6", "d4", "cxd4", "Nxd4", "a6"] },

  // --- Semi-open games ------------------------------------------------------
  { eco: "C00", name: "French Defence", moves: ["e4", "e6"] },
  { eco: "C02", name: "French Defence", variation: "Advance Variation", moves: ["e4", "e6", "d4", "d5", "e5"] },
  { eco: "C06", name: "French Defence", variation: "Tarrasch Variation", moves: ["e4", "e6", "d4", "d5", "Nd2"] },
  { eco: "C18", name: "French Defence", variation: "Winawer Variation", moves: ["e4", "e6", "d4", "d5", "Nc3", "Bb4"] },
  { eco: "C11", name: "French Defence", variation: "Classical Variation", moves: ["e4", "e6", "d4", "d5", "Nc3", "Nf6"] },
  { eco: "C01", name: "French Defence", variation: "Exchange Variation", moves: ["e4", "e6", "d4", "d5", "exd5"] },
  { eco: "B01", name: "Scandinavian Defence", moves: ["e4", "d5"] },
  { eco: "B01", name: "Scandinavian Defence", variation: "Modern Variation", moves: ["e4", "d5", "exd5", "Qxd5"] },
  { eco: "B07", name: "Pirc Defence", moves: ["e4", "d6", "d4", "Nf6"] },
  { eco: "B06", name: "Modern Defence", moves: ["e4", "g6", "d4", "Bg7"] },
  { eco: "B02", name: "Alekhine Defence", moves: ["e4", "Nf6"] },
  { eco: "B03", name: "Alekhine Defence", variation: "Four Pawns Attack", moves: ["e4", "Nf6", "d4", "d5", "e5", "Nf6"] },
  { eco: "B05", name: "Alekhine Defence", variation: "Classical Variation", moves: ["e4", "Nf6", "d4", "d5", "Nc3"] },

  // --- Closed games (1. d4) -------------------------------------------------
  { eco: "D06", name: "Queen's Gambit", moves: ["d4", "d5", "c4"] },
  { eco: "D07", name: "Queen's Gambit", variation: "Chigorin Defence", moves: ["d4", "d5", "c4", "Nc6"] },
  { eco: "D10", name: "Slav Defence", moves: ["d4", "d5", "c4", "c6"] },
  { eco: "D11", name: "Slav Defence", variation: "Modern Slav", moves: ["d4", "d5", "c4", "c6", "Nf3"] },
  { eco: "D30", name: "Queen's Gambit Declined", moves: ["d4", "d5", "c4", "e6"] },
  { eco: "D35", name: "Queen's Gambit Declined", variation: "Exchange Variation", moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "cxd5"] },
  { eco: "D37", name: "Queen's Gambit Declined", variation: "Harmony Variation", moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Nf3"] },
  { eco: "D32", name: "Tarrasch Defence", moves: ["d4", "d5", "c4", "e6", "Nc3", "c5"] },
  { eco: "D20", name: "Queen's Gambit Accepted", moves: ["d4", "d5", "c4", "dxc4"] },
  { eco: "D85", name: "Gruenfeld Defence", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "d5"] },
  { eco: "E60", name: "King's Indian Defence", moves: ["d4", "Nf6", "c4", "g6"] },
  { eco: "E90", name: "King's Indian Defence", variation: "Classical Variation", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6"] },
  { eco: "E97", name: "King's Indian Defence", variation: "Classical, Orthodox", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be2", "e5"] },
  { eco: "E32", name: "Nimzo-Indian Defence", moves: ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"] },
  { eco: "E35", name: "Nimzo-Indian Defence", variation: "Normal Variation", moves: ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4", "Qc2"] },
  { eco: "E00", name: "Queen's Pawn Game", moves: ["d4", "Nf6", "c4", "e6"] },
  { eco: "E15", name: "Queen's Indian Defence", moves: ["d4", "Nf6", "c4", "e6", "Nf3", "b6"] },
  { eco: "E12", name: "Queen's Indian Defence", variation: "Peterson Variation", moves: ["d4", "Nf6", "c4", "e6", "Nf3", "b6", "Nc3"] },
  { eco: "A80", name: "Dutch Defence", moves: ["d4", "f5"] },
  { eco: "A81", name: "Dutch Defence", variation: "Blackburne Attack", moves: ["d4", "f5", "g3"] },
  { eco: "A45", name: "Queen's Pawn Game", moves: ["d4", "Nf6"] },
  { eco: "A40", name: "Queen's Pawn Game", moves: ["d4"] },

  // --- Flank openings -------------------------------------------------------
  { eco: "A10", name: "English Opening", moves: ["c4"] },
  { eco: "A13", name: "English Opening", variation: "Agincourt Variation", moves: ["c4", "e6"] },
  { eco: "A20", name: "English Opening", variation: "King's English Variation", moves: ["c4", "e5"] },
  { eco: "A46", name: "London System", moves: ["d4", "Nf6", "Nf3", "e6", "Bf4"] },
  { eco: "A04", name: "Réti Opening", moves: ["Nf3"] },
  { eco: "A05", name: "Réti Opening", variation: "Zukertort Attack", moves: ["Nf3", "Nf6", "g3"] },
  { eco: "A15", name: "Réti Opening", variation: "Zukertort Attack", moves: ["Nf3", "d5", "g3"] },
  { eco: "A00", name: "Irregular Opening", moves: ["g3"] },
  { eco: "A00", name: "Irregular Opening", moves: ["b3"] },
  { eco: "A00", name: "Irregular Opening", moves: ["f4"] },
];

export interface OpeningIdentification {
  eco: string;
  name: string;
  variation?: string;
  /** How many plies of the game the match consumed. */
  plies: number;
}

/**
 * Identify the opening for a SAN move sequence.
 *
 * Returns the *longest* matching prefix so `e4 e5 Nf3 Nc6 Bb5 a6` resolves to
 * the Morphy Defence rather than plain Ruy Lopez.
 */
export function identifyOpening(sans: string[]): OpeningIdentification | undefined {
  let best: OpeningIdentification | undefined;

  for (const entry of OPENING_BOOK) {
    if (entry.moves.length > sans.length) continue;
    let matches = true;
    for (let i = 0; i < entry.moves.length; i++) {
      if (entry.moves[i] !== sans[i]) {
        matches = false;
        break;
      }
    }
    if (matches && (!best || entry.moves.length > best.plies)) {
      best = {
        eco: entry.eco,
        name: entry.name,
        variation: entry.variation,
        plies: entry.moves.length,
      };
    }
  }

  return best;
}

/** Format an identification for display, e.g. "Ruy Lopez — Morphy Defence". */
export function formatOpening(id: OpeningIdentification | undefined): string | undefined {
  if (!id) return undefined;
  return id.variation ? `${id.name} — ${id.variation}` : id.name;
}

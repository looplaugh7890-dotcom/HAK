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
  { eco: "C68", name: "Ruy Lopez", variation: "Exchange Variation", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Bxc6", "dxc6"] },
  { eco: "C88", name: "Ruy Lopez", variation: "Closed", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7", "Re1", "b5", "Bb3", "d6", "c3", "O-O", "h3"] },
  { eco: "C63", name: "Ruy Lopez", variation: "Schliemann Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "f5"] },
  { eco: "C55", name: "Two Knights Defence", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"] },
  { eco: "C57", name: "Two Knights Defence", variation: "Ng5 Attack", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5"] },
  { eco: "C51", name: "Italian Game", variation: "Evans Gambit", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "b4"] },
  { eco: "C54", name: "Italian Game", variation: "Classical Variation", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d4"] },
  { eco: "C45", name: "Scotch Game", variation: "Mieses Variation", moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Nf6", "Nc3"] },
  { eco: "C44", name: "Scotch Gambit", moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Bc4"] },
  { eco: "C42", name: "Petrov Defence", variation: "Classical Variation", moves: ["e4", "e5", "Nf3", "Nf6", "Nxe5", "d6", "Nf3", "Nxe4"] },
  { eco: "C41", name: "Philidor Defence", variation: "Exchange Variation", moves: ["e4", "e5", "Nf3", "d6", "d4", "exd4", "Nxd4"] },
  { eco: "C30", name: "King's Gambit Declined", moves: ["e4", "e5", "f4", "Bc5"] },
  { eco: "C31", name: "King's Gambit Declined", variation: "Falkbeer Counter-Gambit", moves: ["e4", "e5", "f4", "d5"] },
  { eco: "C24", name: "Bishop's Opening", variation: "Berlin Defence", moves: ["e4", "e5", "Bc4", "Nf6"] },
  { eco: "C23", name: "Bishop's Opening", variation: "Classical Variation", moves: ["e4", "e5", "Bc4", "Bc5"] },
  { eco: "C29", name: "Vienna Game", variation: "Vienna Gambit", moves: ["e4", "e5", "Nc3", "Nf6", "f4"] },
  { eco: "C22", name: "Center Game", variation: "Accepted", moves: ["e4", "e5", "d4", "exd4", "Qxd4"] },
  { eco: "C21", name: "Danish Gambit", moves: ["e4", "e5", "d4", "exd4", "c3"] },
  { eco: "C40", name: "King's Knight Opening", moves: ["e4", "e5", "Nf3", "Nc6"] },
  { eco: "B10", name: "Caro-Kann Defence", moves: ["e4", "c6"] },
  { eco: "B12", name: "Caro-Kann Defence", variation: "Advance Variation", moves: ["e4", "c6", "d4", "d5", "e5"] },
  { eco: "B18", name: "Caro-Kann Defence", variation: "Classical Variation", moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4"] },
  { eco: "B13", name: "Caro-Kann Defence", variation: "Exchange Variation", moves: ["e4", "c6", "d4", "d5", "exd5", "cxd5"] },
  { eco: "B13", name: "Caro-Kann Defence", variation: "Panov-Botvinnik Attack", moves: ["e4", "c6", "d4", "d5", "exd5", "cxd5", "c4"] },
  { eco: "B13", name: "Caro-Kann Defence", variation: "Classical Variation", moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5"] },
  { eco: "B15", name: "Caro-Kann Defence", variation: "Tartakower Variation", moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Nf6", "Nxf6+", "exf6"] },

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
  { eco: "B51", name: "Sicilian Defence", variation: "Moscow Variation", moves: ["e4", "c5", "Nf3", "d6", "Bb5+"] },
  { eco: "B33", name: "Sicilian Defence", variation: "Sveshnikov Variation", moves: ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "e5"] },
  { eco: "B47", name: "Sicilian Defence", variation: "Taimanov Variation", moves: ["e4", "c5", "Nf3", "e6", "d4", "cxd4", "Nxd4", "Nc6"] },
  { eco: "B56", name: "Sicilian Defence", variation: "Classical Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "Nc6"] },
  { eco: "B80", name: "Sicilian Defence", variation: "Scheveningen Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "e6"] },
  { eco: "B76", name: "Sicilian Defence", variation: "Dragon, Yugoslav Attack", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6", "Be3", "Bg7", "f3", "O-O", "Qd2"] },
  { eco: "B90", name: "Sicilian Defence", variation: "Najdorf, English Attack", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e5", "Nb3"] },
  { eco: "B22", name: "Sicilian Defence", variation: "Alapin Variation", moves: ["e4", "c5", "c3", "Nf6"] },
  { eco: "B21", name: "Sicilian Defence", variation: "Smith-Morra Gambit Accepted", moves: ["e4", "c5", "d4", "cxd4", "c3", "dxc3", "Nxc3"] },
  { eco: "B23", name: "Sicilian Defence", variation: "Grand Prix Attack", moves: ["e4", "c5", "Nc3", "Nc6", "f4"] },

  // --- Semi-open games ------------------------------------------------------
  { eco: "C00", name: "French Defence", moves: ["e4", "e6"] },
  { eco: "C02", name: "French Defence", variation: "Advance Variation", moves: ["e4", "e6", "d4", "d5", "e5"] },
  { eco: "C06", name: "French Defence", variation: "Tarrasch Variation", moves: ["e4", "e6", "d4", "d5", "Nd2"] },
  { eco: "C18", name: "French Defence", variation: "Winawer Variation", moves: ["e4", "e6", "d4", "d5", "Nc3", "Bb4"] },
  { eco: "C11", name: "French Defence", variation: "Classical Variation", moves: ["e4", "e6", "d4", "d5", "Nc3", "Nf6"] },
  { eco: "C01", name: "French Defence", variation: "Exchange Variation", moves: ["e4", "e6", "d4", "d5", "exd5"] },
  { eco: "C02", name: "French Defence", variation: "Advance Variation", moves: ["e4", "e6", "d4", "d5", "e5", "c5"] },
  { eco: "C07", name: "French Defence", variation: "Tarrasch Variation", moves: ["e4", "e6", "d4", "d5", "Nd2", "c5"] },
  { eco: "C11", name: "French Defence", variation: "Steinitz Variation", moves: ["e4", "e6", "d4", "d5", "Nc3", "Nf6", "e5", "Nfd7"] },
  { eco: "B01", name: "Scandinavian Defence", moves: ["e4", "d5"] },
  { eco: "B01", name: "Scandinavian Defence", variation: "Modern Variation", moves: ["e4", "d5", "exd5", "Qxd5"] },
  { eco: "B01", name: "Scandinavian Defence", variation: "Main Line", moves: ["e4", "d5", "exd5", "Qxd5", "Nc3"] },
  { eco: "B07", name: "Pirc Defence", moves: ["e4", "d6", "d4", "Nf6"] },
  { eco: "B08", name: "Pirc Defence", variation: "Classical Variation", moves: ["e4", "d6", "d4", "Nf6", "Nc3", "g6", "Nf3", "Bg7", "Be2", "O-O"] },
  { eco: "B09", name: "Pirc Defence", variation: "Austrian Attack", moves: ["e4", "d6", "d4", "Nf6", "Nc3", "g6", "f4", "Bg7", "Nf3"] },
  { eco: "B06", name: "Modern Defence", moves: ["e4", "g6", "d4", "Bg7"] },
  { eco: "B06", name: "Modern Defence", variation: "Austrian Attack", moves: ["e4", "g6", "d4", "Bg7", "Nc3", "d6", "f4"] },
  { eco: "B02", name: "Alekhine Defence", moves: ["e4", "Nf6"] },
  { eco: "B03", name: "Alekhine Defence", variation: "Four Pawns Attack", moves: ["e4", "Nf6", "e5", "Nd5", "d4", "d6", "c4", "Nb6", "f4"] },
  { eco: "B04", name: "Alekhine Defence", variation: "Modern Variation", moves: ["e4", "Nf6", "e5", "Nd5", "d4", "d6", "Nf3"] },
  { eco: "B05", name: "Alekhine Defence", variation: "Classical Variation", moves: ["e4", "Nf6", "d4", "d5", "Nc3"] },
  { eco: "B00", name: "Nimzowitsch Defence", moves: ["e4", "Nc6"] },
  { eco: "B00", name: "Owen Defence", moves: ["e4", "b6"] },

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
  { eco: "D02", name: "London System", moves: ["d4", "d5", "Nf3", "Nf6", "Bf4"] },
  { eco: "A46", name: "London System", variation: "Main Line", moves: ["d4", "Nf6", "Nf3", "e6", "Bf4", "b6", "e3", "Bb7", "Bd3"] },
  { eco: "D60", name: "Queen's Gambit Declined", variation: "Orthodox Defence", moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3"] },
  { eco: "D26", name: "Queen's Gambit Accepted", variation: "Classical Variation", moves: ["d4", "d5", "c4", "dxc4", "Nf3", "Nf6", "e3", "e6", "Bxc4", "c5"] },
  { eco: "D12", name: "Slav Defence", variation: "Main Line", moves: ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "e3", "Bf5"] },
  { eco: "D48", name: "Semi-Slav Defence", variation: "Meran Variation", moves: ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "Nc3", "e6", "e3", "Nbd7", "Bd3", "dxc4", "Bxc4", "b5"] },
  { eco: "D85", name: "Gruenfeld Defence", variation: "Exchange Variation", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "d5", "cxd5", "Nxd5", "e4", "Nxc3", "bxc3", "Bg7"] },
  { eco: "E40", name: "Nimzo-Indian Defence", variation: "Rubinstein Variation", moves: ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4", "e3"] },
  { eco: "E11", name: "Bogo-Indian Defence", moves: ["d4", "Nf6", "c4", "e6", "Nf3", "Bb4+"] },
  { eco: "E01", name: "Catalan Opening", moves: ["d4", "Nf6", "c4", "e6", "g3", "d5", "Bg2"] },
  { eco: "E81", name: "King's Indian Defence", variation: "Sämisch Variation", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "f3"] },
  { eco: "A81", name: "Dutch Defence", variation: "Classical Variation", moves: ["d4", "f5", "g3", "Nf6", "Bg2", "e6", "Nf3", "Be7", "O-O", "O-O"] },
  { eco: "A45", name: "Trompowsky Attack", moves: ["d4", "Nf6", "Bg5"] },
  { eco: "A60", name: "Benoni Defence", moves: ["d4", "Nf6", "c4", "c5", "d5", "e6"] },
  { eco: "A57", name: "Benko Gambit", moves: ["d4", "Nf6", "c4", "c5", "d5", "b5"] },

  // --- Flank openings -------------------------------------------------------
  { eco: "A10", name: "English Opening", moves: ["c4"] },
  { eco: "A13", name: "English Opening", variation: "Agincourt Variation", moves: ["c4", "e6"] },
  { eco: "A20", name: "English Opening", variation: "King's English Variation", moves: ["c4", "e5"] },
  { eco: "A30", name: "English Opening", variation: "Symmetrical Variation", moves: ["c4", "c5"] },
  { eco: "A22", name: "English Opening", variation: "Reversed Sicilian", moves: ["c4", "e5", "Nc3", "Nf6", "g3"] },
  { eco: "A25", name: "English Opening", variation: "Closed Variation", moves: ["c4", "e5", "Nc3", "Nc6", "g3", "g6", "Bg2", "Bg7", "e4"] },
  { eco: "A29", name: "English Opening", variation: "Four Knights", moves: ["c4", "Nf6", "Nc3", "e5", "Nf3", "Nc6"] },
  { eco: "A46", name: "London System", moves: ["d4", "Nf6", "Nf3", "e6", "Bf4"] },
  { eco: "A04", name: "Réti Opening", moves: ["Nf3"] },
  { eco: "A05", name: "Réti Opening", variation: "Zukertort Attack", moves: ["Nf3", "Nf6", "g3"] },
  { eco: "A15", name: "Réti Opening", variation: "Zukertort Attack", moves: ["Nf3", "d5", "g3"] },
  { eco: "A07", name: "King's Indian Attack", moves: ["Nf3", "d5", "g3", "Nf6", "Bg2", "c5", "O-O"] },
  { eco: "A03", name: "Bird's Opening", moves: ["f4", "d5"] },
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

/**
 * Opening book validity and prefix matching.
 *
 * Every curated line must be legal from the initial position, and its SAN
 * must be canonical (chess.js returns the same string, including `+`/`#`).
 * The book is only useful if it is honest: an illegal or misspelled line
 * would silently stop matching real games.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  formatOpening,
  identifyOpening,
  OPENING_BOOK,
} from "@/lib/chess/openings";

describe("OPENING_BOOK", () => {
  test("every line is legal and uses canonical SAN", () => {
    for (const entry of OPENING_BOOK) {
      const game = new Chess();
      entry.moves.forEach((san, index) => {
        let move;
        try {
          move = game.move(san);
        } catch {
          assert.fail(
            `illegal move ${JSON.stringify(san)} at ply ${index} in ${entry.eco} ${entry.name}${entry.variation ? ` — ${entry.variation}` : ""}: ${entry.moves.join(" ")}`,
          );
        }
        assert.equal(
          move.san,
          san,
          `non-canonical SAN ${JSON.stringify(san)} (chess.js says ${JSON.stringify(move.san)}) in ${entry.name}: ${entry.moves.join(" ")}`,
        );
      });
      assert.ok(entry.moves.length >= 1, `${entry.name} must have moves`);
      assert.match(entry.eco, /^[A-E]\d\d$/);
      assert.ok(entry.name.trim().length > 0);
    }
  });

  test("entries have unique move sequences", () => {
    const seen = new Map<string, string>();
    for (const entry of OPENING_BOOK) {
      const key = entry.moves.join(" ");
      const label = `${entry.eco} ${entry.name}${entry.variation ? ` — ${entry.variation}` : ""}`;
      assert.equal(
        seen.get(key),
        undefined,
        `duplicate line ${key}: ${seen.get(key)} and ${label}`,
      );
      seen.set(key, label);
    }
  });
});

describe("identifyOpening", () => {
  test("returns the longest matching prefix", () => {
    const id = identifyOpening(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]);
    assert.equal(id?.name, "Ruy Lopez");
    assert.equal(id?.variation, "Morphy Defence");
    assert.equal(id?.plies, 6);
    assert.equal(formatOpening(id), "Ruy Lopez — Morphy Defence");
  });

  test("fallback to shorter prefix when the line leaves the book", () => {
    const id = identifyOpening([
      "e4",
      "e5",
      "Nf3",
      "Nc6",
      "Bc4",
      "Bc5",
      "c3",
      "Nf6",
      "d3",
      "d6",
      "O-O",
      "O-O",
    ]);
    assert.equal(id?.name, "Italian Game");
    assert.equal(id?.variation, "Giuoco Pianissimo");
    assert.equal(id?.plies, 9);
  });

  test("london system, caro-kann, sicilian, french and QGD main lines resolve", () => {
    assert.equal(
      formatOpening(
        identifyOpening(["d4", "Nf6", "Nf3", "e6", "Bf4"]),
      ),
      "London System",
    );
    assert.equal(
      formatOpening(identifyOpening(["e4", "c6", "d4", "d5", "e5"])),
      "Caro-Kann Defence — Advance Variation",
    );
    assert.equal(
      formatOpening(
        identifyOpening([
          "e4",
          "c5",
          "Nf3",
          "d6",
          "d4",
          "cxd4",
          "Nxd4",
          "Nf6",
          "Nc3",
          "a6",
        ]),
      ),
      "Sicilian Defence — Najdorf Variation",
    );
    assert.equal(
      formatOpening(
        identifyOpening([
          "e4",
          "e6",
          "d4",
          "d5",
          "Nc3",
          "Bb4",
        ]),
      ),
      "French Defence — Winawer Variation",
    );
    assert.equal(
      formatOpening(
        identifyOpening([
          "d4",
          "d5",
          "c4",
          "e6",
          "Nc3",
          "Nf6",
          "cxd5",
        ]),
      ),
      "Queen's Gambit Declined — Exchange Variation",
    );
  });

  test("unmatched or shorter sequences return undefined", () => {
    assert.equal(identifyOpening([]), undefined);
    assert.equal(identifyOpening(["a3"]), undefined);
    assert.equal(identifyOpening(["e4"]), undefined);
  });

  test("King's Gambit Accepted stays a 4-ply book prefix", () => {
    // The analysis fixture relies on this prefix stopping at 4 so moves from
    // ply 4 onward can receive evidence-based grades.
    const id = identifyOpening([
      "e4",
      "e5",
      "f4",
      "exf4",
      "Nf3",
      "g5",
      "h4",
      "g4",
      "Ng5",
      "h6",
      "Nxf7",
      "Kxf7",
    ]);
    assert.equal(formatOpening(id), "King's Gambit Accepted");
    assert.equal(id?.plies, 4);
  });
});

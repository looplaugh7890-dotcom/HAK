/**
 * Direct analysis links and local-game PGN serialisation.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ANALYSIS_PGN_STORAGE_KEY,
  analysisGameHref,
  analysisPgnHref,
} from "@/lib/analysis/links";
import { buildLocalPgn, formatPgnDate } from "@/lib/chess/localPgn";
import { parsePgnGame } from "@/lib/chess/pgn";

describe("analysis links", () => {
  test("library links encode the game id and request auto-start", () => {
    assert.equal(
      analysisGameHref("64b7f0c2a1b2c3d4e5f60718"),
      "/analysis?gameId=64b7f0c2a1b2c3d4e5f60718&auto=1",
    );
    assert.equal(
      analysisGameHref("id/with space"),
      "/analysis?gameId=id%2Fwith%20space&auto=1",
    );
  });

  test("short PGNs travel in the URL without touching sessionStorage", () => {
    const pgn = '[Event "Local game"]\n\n1. e4 e5 1-0';
    const storage = {
      setItem() {
        throw new Error("should not write for a short PGN");
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: { sessionStorage: storage },
      configurable: true,
    });
    try {
      assert.equal(
        analysisPgnHref(pgn),
        `/analysis?pgn=${encodeURIComponent(pgn)}&auto=1`,
      );
    } finally {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("long PGNs are parked in sessionStorage behind a short marker", () => {
    const pgn = "1. e4 e5 ".repeat(600);
    assert.ok(pgn.length > 3500);
    const store = new Map<string, string>();
    const storage = {
      setItem(key: string, value: string) {
        store.set(key, value);
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: { sessionStorage: storage },
      configurable: true,
    });
    try {
      assert.equal(analysisPgnHref(pgn), "/analysis?storedPgn=1&auto=1");
      assert.equal(store.get(ANALYSIS_PGN_STORAGE_KEY), pgn);
    } finally {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("falls back to the URL when sessionStorage rejects the write", () => {
    const pgn = "1. e4 e5 ".repeat(600);
    const storage = {
      setItem() {
        throw new Error("quota exceeded");
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: { sessionStorage: storage },
      configurable: true,
    });
    try {
      assert.equal(
        analysisPgnHref(pgn),
        `/analysis?pgn=${encodeURIComponent(pgn)}&auto=1`,
      );
    } finally {
      Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("local game PGN", () => {
  const date = new Date(Date.UTC(2026, 11, 27, 15, 30));

  test("formats the PGN date as YYYY.MM.DD", () => {
    assert.equal(formatPgnDate(date), "2026.12.27");
  });

  test("builds a real PGN with headers and the finished result", () => {
    const pgn = buildLocalPgn(["e4", "e5", "Nf3", "Nc6"], {
      result: "1-0",
      date,
    });
    const parsed = parsePgnGame(pgn);
    assert.deepEqual(parsed.sans, ["e4", "e5", "Nf3", "Nc6"]);
    assert.equal(parsed.result, "1-0");
    assert.equal(parsed.whitePlayer, "White");
    assert.equal(parsed.blackPlayer, "Black");
    assert.equal(parsed.event, "Local game");
    assert.equal(parsed.site, "HAK (Horse and King)");
    assert.equal(parsed.date, "2026.12.27");
    assert.equal(parsed.initialFen, undefined);
    assert.match(pgn, /1\. e4 e5 2\. Nf3 Nc6 1-0/);
  });

  test("records a custom starting FEN with SetUp/FEN so analysis restores it", () => {
    const startFen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const pgn = buildLocalPgn(["e5", "Nf3"], {
      startFen,
      result: "0-1",
      date,
    });
    assert.match(pgn, /\[SetUp "1"\]/);
    assert.match(pgn, new RegExp(`\\[FEN "${startFen.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\]`));
    const parsed = parsePgnGame(pgn);
    assert.equal(parsed.initialFen, startFen);
    assert.deepEqual(parsed.sans, ["e5", "Nf3"]);
    assert.equal(parsed.result, "0-1");
  });

  test("uses custom event and player headers for bot games", () => {
    const pgn = buildLocalPgn(["e4", "e5", "Nf3"], {
      result: "*",
      date,
      event: "Bot game",
      white: "You",
      black: "Stockfish Intermediate",
    });
    const parsed = parsePgnGame(pgn);
    assert.equal(parsed.event, "Bot game");
    assert.equal(parsed.whitePlayer, "You");
    assert.equal(parsed.blackPlayer, "Stockfish Intermediate");
    assert.equal(parsed.site, "HAK (Horse and King)");
    assert.deepEqual(parsed.sans, ["e4", "e5", "Nf3"]);
  });

  test("refuses to assemble a PGN from an illegal move sequence", () => {
    assert.throws(() => buildLocalPgn(["e4", "e5", "Qh5", "Qh5"], { date }));
  });
});
